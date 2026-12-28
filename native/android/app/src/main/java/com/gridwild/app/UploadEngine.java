package com.gridwild.app;

import org.json.JSONArray;
import org.json.JSONObject;
import org.json.JSONTokener;
import java.io.IOException;

// Provider protocol, isolated from Android so loss of any response can be tested.
// Before each write, save the exact UUID whose receipt may need reconciliation.
final class UploadEngine {
    static final String OBS="observations", PHOTOS="observation_photos";
    static final String CHECK="iNaturalist may have saved this upload. Check your observations before retrying.";
    static final String AUTH="Reconnect the original iNaturalist account, then retry.";
    static class Attention extends Exception { Attention(String message){super(message);} }
    static class Retry extends IOException {
        final long delay;
        Retry(long delay){this.delay=delay;}
    }
    interface Port {
        void save() throws Exception;
        Reply request(String path, String token, JSONObject body, int photo) throws Exception;
    }
    static final class Reply {
        final int code;
        final String text;
        final long delay;
        Reply(int code,String text,long delay){this.code=code;this.text=text;this.delay=delay;}
        JSONObject first() {
            try {
                Object raw=new JSONTokener(text).nextValue();
                if (raw instanceof JSONObject && ((JSONObject)raw).has("results"))
                    raw=((JSONObject)raw).getJSONArray("results");
                if (raw instanceof JSONArray) raw=((JSONArray)raw).optJSONObject(0);
                if (raw instanceof JSONObject) return (JSONObject)raw;
            } catch (Exception ignored) {}
            return new JSONObject();
        }
    }

    private final JSONObject data;
    private final Port port;
    private String token;
    UploadEngine(JSONObject data,Port port) { this.data=data;this.port=port; }

    private JSONObject read(String path,JSONObject body) throws Exception {
        Reply r=port.request(path,token,body,-1);
        if (r.code==429 || r.code>=500 || r.code==408) throw new Retry(r.delay);
        if (r.code==401 || r.code==403) throw new Attention(AUTH);
        if (r.code==404) return new JSONObject();
        if (r.code!=200) throw new Attention("Couldn’t verify the upload. Check your connection and account.");
        return r.first();
    }

    private long receipt(String uuid,boolean photo) throws Exception {
        long obs=data.optLong("observationId");
        JSONObject result=read(OBS+(photo?"/"+obs:"?uuid="+uuid+"&per_page=1"),null);
        JSONObject user=result.optJSONObject("user");
        if (user==null || user.optLong("id")!=data.getLong("inatUserId")) return 0;
        if (!photo) return uuid.equalsIgnoreCase(result.optString("uuid")) ? result.optLong("id") : 0;
        if (result.optLong("id")!=obs) return 0;
        JSONArray photos=result.optJSONArray("observation_photos");
        for(int i=0;photos!=null && i<photos.length();i++) {
            JSONObject item=photos.getJSONObject(i);
            if (uuid.equalsIgnoreCase(item.optString("uuid"))) return item.optLong("id");
        }
        return 0;
    }

    private long write(String path,JSONObject body,String uuid,int photo) throws Exception {
        if (!data.optString("pending").isEmpty()) {
            if (!uuid.equals(data.getString("pending"))) throw new Attention(CHECK);
            long id=receipt(uuid,photo>=0);
            if(id>0) return id;
            if(!uuid.equals(data.optString("approved"))) throw new Attention(CHECK);
        }
        data.remove("approved");
        data.put("pending",uuid);
        port.save();
        Reply r=port.request(path,token,body,photo);
        if(r.code>=200 && r.code<300) {
            long id=r.first().optLong("id");
            if(id>0) return id;
            throw new Retry(30000);
        }
        if(r.code==408 || r.code>=500 || r.code==409) throw new Retry(r.delay);
        // A definitive rejection can be retried without searching for a receipt.
        data.remove("pending");
        port.save();
        if(r.code==429) throw new Retry(Math.max(60000,r.delay));
        if(r.code==401 || r.code==403) throw new Attention(AUTH);
        throw new Attention("iNaturalist rejected this submission (HTTP "+r.code+"). Review it before retrying.");
    }

    private void checkpoint() throws Exception {
        data.remove("pending"); data.remove("approved");
        port.save();
    }

    void run(String session) throws Exception {
        JSONObject auth=read("inat-token",new JSONObject().put("player_id",data.getString("owner"))
            .put("session_token",session));
        JSONObject user=auth.optJSONObject("user");
        if(!auth.optBoolean("connected") || user==null || user.optLong("id")!=data.getLong("inatUserId")
                || auth.optString("api_token").isEmpty()) throw new Attention(AUTH);
        token=auth.getString("api_token");
        if(data.optLong("observationId")<=0) {
            JSONObject body=data.getJSONObject("payload");
            long id=write(OBS,body,body.getJSONObject("observation").getString("uuid"),-1);
            data.put("observationId",id);
            checkpoint();
        }
        JSONArray photos=data.getJSONArray("photos");
        JSONObject uploaded=data.getJSONObject("uploaded");
        for(int i=0;i<photos.length();i++){
            JSONObject photo=photos.getJSONObject(i);
            String key=photo.getString("id"),uuid=photo.getString("uuid");
            if(uploaded.optLong(key)>0) continue;
            long id=write(PHOTOS,new JSONObject().put("observation_id",data.getLong("observationId"))
                .put("uuid",uuid),uuid,i);
            uploaded.put(key,id);
            checkpoint();
        }
    }
}
