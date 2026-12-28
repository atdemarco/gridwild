package com.gridwild.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.net.NetworkRequest;
import android.os.Build;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import androidx.work.*;
import java.io.*;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.TimeUnit;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONObject;

public final class SubmissionWorker extends Worker implements UploadEngine.Port {
    private static final Object serial=new Object();
    private static long lastRequest;
    private final UploadStore store;
    private final String id;
    private JSONObject data;
    private volatile HttpsURLConnection current;
    private static final String API="https://api.inaturalist.org/v1/";
    private static final String LOGIN="https://www.gridwild.com/.netlify/functions/inat-token";

    public SubmissionWorker(Context c,WorkerParameters params){
        super(c,params);
        store=UploadStore.get(c);
        id=getInputData().getString("id");
    }

    static Constraints constraints(boolean wifi) {
        Constraints.Builder limits=new Constraints.Builder().setRequiredNetworkType(NetworkType.CONNECTED);
        if (wifi && Build.VERSION.SDK_INT>=28)
            limits.setRequiredNetworkRequest(new NetworkRequest.Builder()
                .addTransportType(NetworkCapabilities.TRANSPORT_WIFI)
                .addCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET).build(),NetworkType.CONNECTED);
        return limits.build();
    }
    static void schedule(UploadStore store,String id,boolean replace) {
        OneTimeWorkRequest task=new OneTimeWorkRequest.Builder(SubmissionWorker.class)
            .setConstraints(constraints(store.wifi())).setInputData(new Data.Builder().putString("id",id).build())
            .setBackoffCriteria(BackoffPolicy.EXPONENTIAL,30,TimeUnit.SECONDS).build();
        WorkManager.getInstance(store.context).enqueueUniqueWork("observation-"+id,
            replace?ExistingWorkPolicy.REPLACE:ExistingWorkPolicy.KEEP,task);
    }

    private void guard() throws Exception {
        JSONObject row=store.find(id);
        if(isStopped() || row==null || !store.owned(row) || !UploadStore.live(row)) throw new InterruptedException();
    }

    @Override public Result doWork(){
        synchronized(serial){
            String finalStatus="completed",error="";
            long wait=0;
            try {
                String session;
                synchronized(store) {
                    guard();
                    if(store.prefs.getLong("cooldown",0)>System.currentTimeMillis()) return Result.retry();
                    data=store.find(id);
                    store.active=id;
                    data.put("status","uploading").put("error","");
                    store.save(data);
                    session=UploadStore.open(data);
                    UploadPlugin.changed();
                }
                new UploadEngine(data,this).run(session);
            } catch(UploadEngine.Attention e) {
                finalStatus="needs_attention"; error=e.getMessage();
            } catch(IOException | InterruptedException e) {
                finalStatus="queued";
                if(e instanceof UploadEngine.Retry) wait=((UploadEngine.Retry)e).delay;
                error="Waiting to retry on a suitable connection.";
            } catch(Exception e) {
                finalStatus="needs_attention";
                error="Couldn’t resume this upload. Check your login and device storage.";
            }
            synchronized(store) {
                try {
                    JSONObject row=store.find(id);
                    if(row==null || !store.owned(row) || !UploadStore.live(row)) return Result.success();
                    if(wait>0) store.prefs.edit().putLong("cooldown",System.currentTimeMillis()+wait).apply();
                    if(!"queued".equals(finalStatus)) row.remove("secret");
                    row.put("status",finalStatus).put("error",error);
                    if("completed".equals(finalStatus)) row.put("completedAt",System.currentTimeMillis());
                    store.save(row);
                    if("completed".equals(finalStatus)) store.clearFiles(row);
                    if("needs_attention".equals(finalStatus)) {
                        String owner=row.getString("owner"),draft=row.getString("draftId");
                        new Handler(Looper.getMainLooper()).post(()->{
                            if(owner.equals(FieldAlerts.prefs(store.context).getString("owner","")))
                                FieldAlerts.post(store.context,"upload",draft,"Upload needs attention",
                                    "Open Draft Observations to review your submission.");
                        });
                    }
                    return "queued".equals(finalStatus)?Result.retry():Result.success();
                } catch(Exception failure){ return Result.retry(); }
                finally {store.active=null;UploadPlugin.changed();}
            }
        }
    }

    @Override public void save() throws Exception {
        synchronized(store){
            // Keep receipts for a request already in flight when the player paused.
            JSONObject row=store.find(id);
            if(row==null) throw new InterruptedException();
            for(String key:new String[]{"pending","approved","observationId","uploaded"})
                row.put(key,data.opt(key));
            store.save(row);
            UploadPlugin.changed();
            guard();
        }
    }

    @Override public void onStopped(){
        HttpsURLConnection request=current;
        if(request!=null) request.disconnect();
    }

    static Network network(Context context,boolean wifi) throws IOException {
        ConnectivityManager cm=context.getSystemService(ConnectivityManager.class);
        Network network=cm.getActiveNetwork();
        NetworkCapabilities caps=network==null?null:cm.getNetworkCapabilities(network);
        if(caps==null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED) ||
                (wifi && !caps.hasTransport(NetworkCapabilities.TRANSPORT_WIFI))) throw new IOException();
        return network;
    }

    @Override public UploadEngine.Reply request(String path,String token,JSONObject body,int photo) throws Exception {
        boolean login=path.equals("inat-token");
        if(!login){
            long wait=1100-(SystemClock.elapsedRealtime()-lastRequest);
            if(wait>0) Thread.sleep(wait);
        }
        synchronized(store){ guard(); }
        Network network=network(store.context,store.wifi());
        HttpsURLConnection c=(HttpsURLConnection)network.openConnection(new URL(login?LOGIN:API+path));
        current=c;
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(15000);
            c.setReadTimeout(45000);
            c.setRequestProperty("Accept","application/json");
            c.setRequestProperty("User-Agent","GridWild Android/0.4");
            if(!login){
                c.setRequestProperty("Authorization","Bearer "+token);
                lastRequest=SystemClock.elapsedRealtime();
            }
            if(body!=null){
                c.setRequestMethod("POST");
                c.setDoOutput(true);
                if(photo<0){
                    byte[] bytes=body.toString().getBytes(StandardCharsets.UTF_8);
                    c.setRequestProperty("Content-Type","application/json");
                    c.setFixedLengthStreamingMode(bytes.length);
                    try(OutputStream out=c.getOutputStream()){
                        synchronized(store){ guard(); }
                        out.write(bytes);
                    }
                }else{
                    String boundary="gw"+java.util.UUID.randomUUID();
                    File image=store.file(id,photo);
                    if(!image.isFile() || image.length()!=data.getJSONArray("photos").getJSONObject(photo).getLong("size"))
                        throw new UploadEngine.Attention("The queued photo is missing or incomplete. Review the saved draft.");
                    String part="--"+boundary+"\r\nContent-Disposition: form-data; name=\"";
                    String mime=data.getJSONArray("photos").getJSONObject(photo).getString("mime");
                    byte[] prefix=(part+"observation_photo[observation_id]\"\r\n\r\n"+body.getLong("observation_id")+"\r\n"+
                        part+"observation_photo[uuid]\"\r\n\r\n"+body.getString("uuid")+"\r\n"+
                        part+"file\"; filename=\"gridwild."+mime.substring(6)+"\"\r\nContent-Type: "+mime+"\r\n\r\n").getBytes(StandardCharsets.UTF_8);
                    byte[] suffix=("\r\n--"+boundary+"--\r\n").getBytes(StandardCharsets.UTF_8);
                    c.setRequestProperty("Content-Type","multipart/form-data; boundary="+boundary);
                    c.setFixedLengthStreamingMode(prefix.length+image.length()+suffix.length);
                    try(InputStream in=new FileInputStream(image);OutputStream out=new BufferedOutputStream(c.getOutputStream())){
                        out.write(prefix);
                        byte[] buf=new byte[65536];
                        for(int n;(n=in.read(buf))!=-1;){
                            synchronized(store){ guard(); }
                            out.write(buf,0,n);
                        }
                        out.write(suffix);
                    }
                }
            }
            int status=c.getResponseCode();
            long delay=0;
            if(status==429 || status==503) {
                try { delay=Long.parseLong(c.getHeaderField("Retry-After"))*1000L; }
                catch(NumberFormatException ignored){delay=c.getHeaderFieldDate("Retry-After",0)-System.currentTimeMillis();}
                delay=Math.max(delay,60000);
            }
            if(status<0) throw new IOException();
            if(status>=300) return new UploadEngine.Reply(status,"",delay);
            try(InputStream in=c.getInputStream();ByteArrayOutputStream out=new ByteArrayOutputStream()){
                byte[] buf=new byte[8192];
                for(int n;(n=in.read(buf))!=-1;){
                    if(out.size()>4000000) throw new IOException();
                    out.write(buf,0,n);
                }
                return new UploadEngine.Reply(status,out.toString("UTF-8"),0);
            }
        }finally{current=null;c.disconnect();}
    }
}
