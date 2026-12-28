package com.gridwild.app;

import android.content.Context;
import android.net.Network;
import androidx.work.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class BackupWorker extends Worker implements BackupEngine.Port {
    private static final Object serial=new Object();
    private static final String API="https://www.gridwild.com/.netlify/functions/";
    private final UploadStore store;
    private final String id;
    private String owner,session;
    private volatile HttpsURLConnection current;
    public BackupWorker(Context c,WorkerParameters params){
        super(c,params);
        store=UploadStore.backups(c);
        id=getInputData().getString("id");
    }
    static void schedule(UploadStore store,String id){
        OneTimeWorkRequest task=new OneTimeWorkRequest.Builder(BackupWorker.class)
            .setConstraints(SubmissionWorker.constraints(true)).setInputData(new Data.Builder().putString("id",id).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build();
        WorkManager.getInstance(store.context).enqueueUniqueWork("draft-"+id,ExistingWorkPolicy.KEEP,task);
    }
    private JSONObject guard() throws Exception {
        synchronized(store){
            JSONObject row=store.find(id);
            if(isStopped() || row==null || !store.owned(row) || !UploadStore.live(row)) throw new InterruptedException();
            return row;
        }
    }
    static void inherit(JSONObject next,JSONObject prior) throws Exception {
        if(!next.getString("base").equals(prior.getString("base"))) return;
        JSONObject receipt=prior.optJSONObject("receipt");
        if(receipt!=null) next.put("nextBase",receipt.getJSONObject("serverMirror").getString("remoteUpdatedAt"));
        else if(prior.has("nextBase")) next.put("nextBase",prior.getString("nextBase"));
    }
    @Override public void checkpoint(JSONObject receipt) throws Exception {
        synchronized(store){store.save(guard().put("receipt",receipt));}
    }
    @Override public Result doWork(){
        synchronized(serial){
            String status="completed";
            try{
                JSONObject row;
                synchronized(store){
                    row=guard();
                    // Recover an interrupted handoff if Android stopped the process mid-save.
                    if(row.has("previous")){
                        JSONObject prior=store.find(row.getString("previous"));
                        if(prior!=null){
                            inherit(row,prior);
                            store.save(row);
                            store.forget(prior);
                        }
                    }
                    store.active=id;
                    owner=store.owner();
                    session=UploadStore.open(row);
                }
                File file=store.file(id,row.getJSONArray("photos").length());
                JSONObject draft;
                try(InputStream in=new FileInputStream(file)){draft=read(in);}
                if(row.has("nextBase")) draft.put("baseRemoteUpdatedAt",row.getString("nextBase")).remove("serverMirror");
                new BackupEngine(this,draft,row.getJSONArray("photos")).run();
            }catch(BackupEngine.Conflict conflict){status="conflict";}
            catch(IOException | InterruptedException transientError){status="queued";}
            catch(Exception error){status="needs_attention";}
            synchronized(store){
                try {
                    JSONObject row=store.find(id);
                    if(row==null || !store.owned(row)) return Result.success();
                    for(JSONObject next:store.jobs()) if(id.equals(next.optString("previous"))){
                        inherit(next,row);
                        next.remove("previous");
                        store.save(next);
                        store.forget(row);
                        return Result.success();
                    }
                    if(status.equals("queued")) return Result.retry();
                    row.remove("secret");
                    store.save(row.put("status",status));
                    store.clearFiles(row);
                    return Result.success();
                }catch(Exception failure){return Result.retry();}
                finally {store.active=null;session=null;BackupPlugin.changed();}
            }
        }
    }
    @Override public void onStopped(){
        HttpsURLConnection request=current;
        if(request!=null) request.disconnect();
    }
    private static JSONObject read(InputStream in) throws Exception {
        ByteArrayOutputStream bytes=new ByteArrayOutputStream();
        byte[] buf=new byte[8192];
        for(int n;(n=in.read(buf))!=-1;){
            if(bytes.size()+n>12*1024*1024) throw new IllegalArgumentException();
            bytes.write(buf,0,n);
        }
        return new JSONObject(bytes.toString("UTF-8"));
    }
    private HttpsURLConnection connect(URL url,String method,String type,long length) throws Exception {
        guard();
        // Bind every request, including previews, to Wi-Fi even on older Android.
        Network wifi=SubmissionWorker.network(store.context,true);
        HttpsURLConnection c=(HttpsURLConnection)wifi.openConnection(url);
        current=c;
        c.setInstanceFollowRedirects(false);
        c.setUseCaches(false);
        c.setConnectTimeout(15000);
        c.setReadTimeout(60000);
        c.setRequestMethod(method);
        c.setRequestProperty("Content-Type",type);
        c.setDoOutput(true);
        c.setFixedLengthStreamingMode(length);
        return c;
    }
    private void check(int status) throws Exception {
        if(status<0 || status==408 || status==429 || status>=500) throw new IOException();
        if(status==409) throw new BackupEngine.Conflict();
        if(status<200 || status>=300) throw new IllegalStateException();
    }
    @Override public JSONObject post(String function,JSONObject fields) throws Exception {
        byte[] body=fields.put("player_id",owner).put("session_token",session).toString().getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection c=connect(new URL(API+function),"POST","application/json",body.length);
        try{
            try(OutputStream out=c.getOutputStream()){guard();out.write(body);}
            check(c.getResponseCode());
            try(InputStream in=c.getInputStream()){return read(in);}
        }finally{current=null;c.disconnect();}
    }
    @Override public void put(URL signed,int index,String mime) throws Exception {
        File file=store.file(id,index);
        long size=guard().getJSONArray("photos").getJSONObject(index).getLong("size");
        if(!file.exists() || file.length()!=size) throw new IllegalStateException();
        HttpsURLConnection c=connect(signed,"PUT",mime,size);
        try{
            c.setRequestProperty("x-upsert","false");
            try(InputStream in=new FileInputStream(file);OutputStream out=new BufferedOutputStream(c.getOutputStream())){
                byte[] buf=new byte[65536];
                for(int n;(n=in.read(buf))!=-1;){guard();out.write(buf,0,n);}
            }
            int status=c.getResponseCode();
            // A prior PUT may have succeeded. The complete endpoint checks the object.
            if(status!=400 && status!=409) check(status);
        }finally{current=null;c.disconnect();}
    }
}
