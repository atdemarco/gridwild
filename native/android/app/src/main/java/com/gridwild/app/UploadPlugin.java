package com.gridwild.app;

import android.util.Base64;
import androidx.work.WorkManager;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.File;
import java.io.FileOutputStream;
import java.lang.ref.WeakReference;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name="GridWildUploads")
public final class UploadPlugin extends Plugin {
    private static final ExecutorService disk=Executors.newSingleThreadExecutor();
    private static volatile WeakReference<UploadPlugin> current=new WeakReference<>(null);
    @Override public void load(){ current=new WeakReference<>(this); }
    static void changed(){
        UploadPlugin plugin=current.get();
        if(plugin!=null) plugin.notifyListeners("changed",new JSObject());
    }
    @Override protected void handleOnResume(){ changed(); }

    private static JSObject view(UploadStore store,JSONObject row) throws Exception {
        JSObject out=new JSObject();
        for(String key:new String[]{"id","draftId","inatUserId","observationId","uploaded","completedAt","status","error"})
            if(row.has(key)) out.put(key,row.get(key));
        return out.put("uncertain",row.has("pending")).put("busy",row.getString("id").equals(store.active));
    }

    @PluginMethod public void command(PluginCall call) {
        disk.execute(()->{
            try {
                UploadStore store=UploadStore.get(getContext());
                synchronized(store){ call.resolve(execute(store,call)); }
            } catch(Exception failure){call.reject("Couldn’t update the Android outbox. Check storage and your account.");}
        });
    }
    private JSObject execute(UploadStore store,PluginCall call) throws Exception {
        String action=call.getString("action",""), owner=call.getString("owner",""), id=call.getString("id","");
        JSObject out=new JSObject();
        if(action.equals("account")){
            store.select(owner,call.getBoolean("disconnect",false));
            for(JSONObject item:store.jobs()) if(store.owned(item) && UploadStore.live(item))
                SubmissionWorker.schedule(store,item.getString("id"),false);
            return out.put("wifi",store.wifi());
        }
        if(action.equals("wifi")){
            store.prefs.edit().putBoolean("wifi",call.getBoolean("wifi",false)).commit();
            for(JSONObject item:store.jobs()) if(store.owned(item) && UploadStore.live(item))
                SubmissionWorker.schedule(store,item.getString("id"),true);
            return out.put("wifi",store.wifi());
        }
        if (owner.isEmpty() || !store.owner().equals(owner)) throw new IllegalStateException();
        if(action.equals("list")){
            JSONArray rows=new JSONArray();
            for(JSONObject item:store.jobs()) if(store.owned(item)) rows.put(view(store,item));
            return out.put("rows",rows).put("wifi",store.wifi());
        }
        if (!java.util.UUID.fromString(id).toString().equals(id)) throw new IllegalArgumentException();
        JSONObject row=store.find(id);
        if (row!=null && !store.owned(row)) throw new IllegalStateException();
        if(action.equals("begin")){
            if(row!=null && !row.getString("status").equals("preparing")) return view(store,row);
            if(row!=null) store.clearFiles(row);
            JSONObject input=call.getObject("job");
            JSONArray photos=input.getJSONArray("photos");
            if(photos.length()==0 || input.getLong("inatUserId")<=0) throw new IllegalArgumentException();
            for(int i=0;i<photos.length();i++) {
                JSONObject photo=photos.getJSONObject(i);
                if(!photo.getString("mime").matches("image/(jpeg|png|webp)") ||
                   !java.util.UUID.fromString(photo.getString("uuid")).toString().equals(photo.getString("uuid")))
                    throw new IllegalArgumentException();
            }
            row=new JSONObject().put("id",id).put("owner",owner).put("status","preparing")
                .put("draftId",input.getString("draftId")).put("inatUserId",input.getLong("inatUserId"))
                .put("uploaded",input.getJSONObject("uploaded")).put("photos",photos)
                .put("observationId",input.optLong("observationId")).put("payload",input.optJSONObject("payload"));
            if(row.optLong("observationId")<=0) java.util.UUID.fromString(row.getJSONObject("payload")
                .getJSONObject("observation").getString("uuid"));
            store.save(row);
            return view(store,row);
        }
        if(row==null) {
            if(action.equals("forget")) return out;
            throw new IllegalStateException();
        }
        String status=row.getString("status");
        if(action.equals("chunk") && status.equals("preparing")){
            int index=call.getInt("index",-1);
            long size=row.getJSONArray("photos").getJSONObject(index).getLong("size");
            File f=store.file(id,index);
            byte[] bytes=Base64.decode(call.getString("bytes",""),Base64.DEFAULT);
            // Capacitor's getLong ignores JSON integers such as the first offset, 0.
            if(f.length()!=call.getData().optLong("offset",-1L) || f.length()+bytes.length>size) throw new IllegalStateException();
            try(FileOutputStream stream=new FileOutputStream(f,true)){
                stream.write(bytes);
                if(f.length()==size) stream.getFD().sync();
            }
            return out;
        }
        if(action.equals("pause") && !status.equals("completed")){
            row.put("status","paused").put("error","Paused by you.").remove("secret");
            store.save(row);
            WorkManager.getInstance(getContext()).cancelUniqueWork("observation-"+id);
        }else if(action.equals("forget")){
            if(id.equals(store.active) || UploadStore.live(row)) throw new IllegalStateException();
            store.forget(row);
            return out;
        }else if((action.equals("commit") && status.equals("preparing")) ||
                 (action.equals("retry") && (status.equals("paused") || status.equals("needs_attention")))){
            if(id.equals(store.active)) throw new IllegalStateException();
            JSONArray photos=row.getJSONArray("photos");
            for(int i=0;i<photos.length();i++) {
                JSONObject photo=photos.getJSONObject(i);
                if(row.getJSONObject("uploaded").optLong(photo.getString("id"))>0) continue;
                long size=photo.getLong("size");
                if(size<=0 || store.file(id,i).length()!=size) throw new IllegalStateException();
            }
            if(call.getBoolean("approved",false) && row.has("pending")) row.put("approved",row.getString("pending"));
            row.put("secret",UploadStore.seal(id,call.getString("session",""))).put("status","queued").put("error","");
            store.save(row);
            SubmissionWorker.schedule(store,id,true);
        }
        return view(store,row);
    }
}
