package com.gridwild.app;

import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="GridWildBackups")
public final class BackupPlugin extends Plugin {
    private static final ExecutorService disk=Executors.newSingleThreadExecutor();
    private static volatile WeakReference<BackupPlugin> current=new WeakReference<>(null);
    @Override public void load(){ current=new WeakReference<>(this); }
    static void changed(){
        BackupPlugin plugin=current.get();
        if(plugin!=null) plugin.notifyListeners("changed",new JSObject());
    }
    @Override protected void handleOnResume(){ changed(); }
    @PluginMethod public void command(PluginCall call) {
        disk.execute(()->{
            try {
                UploadStore store=UploadStore.backups(getContext());
                synchronized(store){ call.resolve(execute(store,call)); }
            } catch(Exception failure){call.reject("Couldn’t prepare the private backup. Check storage and sign-in.");}
        });
    }
    private void discard(UploadStore store,JSONObject job) throws Exception {
        store.forget(job);
        WorkManager.getInstance(store.context).cancelUniqueWork("draft-"+job.getString("id"));
    }
    private JSObject execute(UploadStore store,PluginCall call) throws Exception {
        String action=call.getString("action",""), owner=call.getString("owner",""), id=call.getString("id","");
        JSObject out=new JSObject();
        if(action.equals("account")){
            store.prefs.edit().putString("owner",owner).commit();
            for(JSONObject item:store.jobs()) {
                if(!store.owned(item)) discard(store,item);
                else if(UploadStore.live(item)) BackupWorker.schedule(store,item.getString("id"));
            }
            return out;
        }
        if(owner.isEmpty() || !owner.equals(store.owner())) throw new IllegalStateException();
        if(action.equals("list")){
            JSONArray rows=new JSONArray();
            for(JSONObject item:store.jobs()) if(store.owned(item)){
                JSONObject view=new JSONObject();
                for(String key:new String[]{"id","draftId","version","status","base","receipt"})
                    view.put(key,item.opt(key));
                rows.put(view);
            }
            return out.put("rows",rows);
        }
        if(action.equals("delete")){
            for(JSONObject item:store.jobs())
                if(store.owned(item) && item.getString("draftId").equals(call.getString("draftId"))) discard(store,item);
            return out;
        }
        if(!java.util.UUID.fromString(id).toString().equals(id)) throw new IllegalArgumentException();
        JSONObject row=store.find(id);
        if(row!=null && !store.owned(row)) throw new IllegalStateException();
        if(action.equals("forget")){
            if(row!=null) discard(store,row);
            return out;
        }
        if(action.equals("begin")){
            if(row!=null) throw new IllegalStateException();
            JSONObject draft=call.getObject("draft");
            JSONArray files=call.getArray("photos");
            if(files.length()>50 || files.length()!=draft.getJSONArray("photos").length()) throw new IllegalArgumentException();
            for(int i=0;i<files.length();i++){
                JSONObject file=files.getJSONObject(i);
                long size=file.getLong("size");
                if(size<0 || size>5*1024*1024 || (size>0 && (!file.getString("mime").matches("image/(jpeg|png|webp)")
                    || !file.getString("sha256").matches("[a-f0-9]{64}")))) throw new IllegalArgumentException();
            }
            JSONObject mirror=draft.optJSONObject("serverMirror");
            row=new JSONObject().put("id",id).put("owner",owner).put("status","preparing")
                .put("draftId",draft.getString("id")).put("version",draft.getString("updatedAt"))
                .put("base",mirror==null?"":mirror.optString("remoteUpdatedAt",""))
                .put("metadataFile",true).put("photos",files);
            store.save(row);
            // Preview data can be larger than an Android SQLite cursor window.
            try(FileOutputStream stream=new FileOutputStream(store.file(id,files.length()))){
                stream.write(draft.toString().getBytes(StandardCharsets.UTF_8));
                stream.getFD().sync();
            }
            return out;
        }
        if(row==null || !"preparing".equals(row.optString("status"))) throw new IllegalStateException();
        if(action.equals("chunk")){
            store.append(row,call.getInt("index",-1),call.getData().optLong("offset",-1L),call.getString("bytes",""));
        } else if(action.equals("commit")){
            JSONArray files=row.getJSONArray("photos");
            for(int i=0;i<files.length();i++)
                if(store.file(id,i).length()!=files.getJSONObject(i).getLong("size")) throw new IllegalStateException();
            row.put("secret",UploadStore.seal(id,call.getString("session",""))).put("status","queued");
            // Coalesce offline edits. A running request is allowed to finish and pass
            // its acknowledged server revision to the replacement before it runs.
            for(JSONObject prior:store.jobs()){
                if(!prior.getString("draftId").equals(row.getString("draftId")) || prior.getString("id").equals(id)) continue;
                if(prior.getString("id").equals(store.active)){
                    row.put("previous",store.active);
                }else{
                    BackupWorker.inherit(row,prior);
                    discard(store,prior);
                }
            }
            store.save(row);
            BackupWorker.schedule(store,id);
        } else throw new IllegalArgumentException();
        return out;
    }
}
