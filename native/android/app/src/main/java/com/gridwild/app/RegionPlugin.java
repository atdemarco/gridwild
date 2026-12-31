package com.gridwild.app;

import android.net.Network;
import android.util.Base64;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.URL;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.zip.GZIPOutputStream;
import javax.net.ssl.HttpsURLConnection;

// Only explicit region downloads use this bridge. Bind each request to validated
// Wi-Fi so losing the access point can never move a region download to cellular.
@CapacitorPlugin(name="GridWildRegions")
public final class RegionPlugin extends Plugin {
    private static final ExecutorService pool=Executors.newFixedThreadPool(3);
    static URL source(String value,long offset,int length) throws Exception {
        URL url=new URL(value);
        boolean metadata=value.matches("https://assets\\.gridwild\\.com/previews/[\\w-]+/regions/-?\\d+_-?\\d+/metadata/shards/[\\w-]+\\.json\\.gz");
        if((!metadata && !value.matches("https://assets\\.gridwild\\.com/(osm/protomaps|previews|terrain/us-m1-g2-v1)/[a-zA-Z0-9_./-]+\\.(json|bin|pmtiles)"))
           || value.contains("..") || offset<0 || offset>1L<<45 || length<0 || length>4*1024*1024 ||
           (length>0)!=value.endsWith(".pmtiles")) throw new IllegalArgumentException();
        return url;
    }
    @PluginMethod public void read(PluginCall call){
        pool.execute(()->{
            HttpsURLConnection c=null;
            try {
                String value=call.getString("url","");
                long offset=call.getData().optLong("offset",0);
                int length=call.getInt("length",0);
                URL url=source(value,offset,length);
                Network network=SubmissionWorker.network(getContext(),true);
                c=(HttpsURLConnection)network.openConnection(url);
                c.setUseCaches(false);
                c.setInstanceFollowRedirects(false);
                c.setConnectTimeout(12000);
                c.setReadTimeout(25000);
                String range=offset+"-"+(offset+length-1);
                if(value.endsWith(".json.gz")) c.setRequestProperty("Accept-Encoding","identity");
                if(length>0){
                    c.setRequestProperty("Range","bytes="+range);
                    c.setRequestProperty("Accept-Encoding","identity");
                }
                int status=c.getResponseCode();
                String contentRange=c.getHeaderField("Content-Range");
                if(length>0 ? status!=206 || contentRange==null || !contentRange.startsWith("bytes "+range+"/") : status!=200)
                    throw new IOException();
                int max=length>0?length:value.endsWith(".bin")?262144:12*1024*1024;
                try(InputStream in=c.getInputStream();ByteArrayOutputStream bytes=new ByteArrayOutputStream()){
                    byte[] buffer=new byte[32768];
                    for(int n;(n=in.read(buffer))!=-1;){
                        if(bytes.size()+n>max) throw new IOException();
                        bytes.write(buffer,0,n);
                    }
                    if(length>0 && bytes.size()!=length) throw new IOException();
                    JSObject result=new JSObject();
                    if(value.endsWith(".json") && bytes.size()>131072){
                        // The national indexes are several MB. Keep the WebView bridge message small.
                        ByteArrayOutputStream packed=new ByteArrayOutputStream();
                        try(GZIPOutputStream gzip=new GZIPOutputStream(packed)){bytes.writeTo(gzip);}
                        result.put("gzip",Base64.encodeToString(packed.toByteArray(),Base64.NO_WRAP));
                    }else if(value.endsWith(".json")) result.put("json",bytes.toString("UTF-8"));
                    else result.put("bytes",Base64.encodeToString(bytes.toByteArray(),Base64.NO_WRAP));
                    String etag=c.getHeaderField("ETag");
                    if(etag!=null) result.put("etag",etag);
                    call.resolve(result);
                }
            }catch(Exception error){
                call.reject("Download interrupted. Check Wi-Fi and resume.");
            }finally{if(c!=null) c.disconnect();}
        });
    }
}
