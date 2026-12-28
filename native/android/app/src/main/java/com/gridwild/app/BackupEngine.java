package com.gridwild.app;

import java.net.URL;
import org.json.JSONArray;
import org.json.JSONObject;

// One immutable saved revision. The server compares remoteUpdatedAt and
// recognizes a replay after a lost acknowledgment, including individual photos.
final class BackupEngine {
    interface Port {
        JSONObject post(String function,JSONObject fields) throws Exception;
        void put(URL signed,int index,String mime) throws Exception;
        void checkpoint(JSONObject receipt) throws Exception;
    }
    static class Conflict extends Exception {}
    private final Port port;
    private final JSONObject draft;
    private final JSONArray files;
    BackupEngine(Port port,JSONObject draft,JSONArray files){
        this.port=port; this.draft=draft; this.files=files;
    }
    static URL destination(String address,String hash) throws Exception {
        URL url=new URL(address);
        if(!"https".equals(url.getProtocol()) || url.getUserInfo()!=null || url.getPort()!=-1 ||
           !"kobwzvhhiiffatdzzpyk.supabase.co".equals(url.getHost()) ||
           !url.getPath().startsWith("/storage/v1/object/upload/sign/gridwild-draft-photos/") ||
           url.getPath().contains("..") || !hash.matches("[0-9a-f]{64}") ||
           !url.getPath().matches(".*/"+hash+"\\.(jpg|png|webp)") || url.getQuery()==null)
            throw new SecurityException();
        return url;
    }
    private JSONObject receipt(JSONObject remote) throws Exception {
        JSONObject mirror=remote.getJSONObject("serverMirror");
        if(!draft.getString("id").equals(remote.getString("id")) ||
           !draft.getString("updatedAt").equals(remote.getString("updatedAt")) ||
           !draft.getString("updatedAt").equals(mirror.getString("clientUpdatedAt")) ||
           mirror.getString("remoteUpdatedAt").isEmpty()) throw new Conflict();
        JSONArray photos=remote.getJSONArray("photos"), slim=new JSONArray();
        if(photos.length()!=files.length()) throw new Conflict();
        for(int i=0;i<photos.length();i++){
            JSONObject p=photos.getJSONObject(i), file=files.getJSONObject(i);
            if(!file.getString("id").equals(p.getString("id")) ||
               !file.optString("sha256","").equals(p.optString("contentSha256",""))) throw new Conflict();
            slim.put(new JSONObject().put("id",p.getString("id"))
                .put("contentSha256",p.opt("contentSha256")).put("backup",p.opt("backup")));
        }
        JSONObject result=new JSONObject().put("id",remote.getString("id")).put("updatedAt",remote.getString("updatedAt"))
            .put("serverMirror",mirror).put("photos",slim);
        port.checkpoint(result);
        return result;
    }
    private boolean backed(JSONObject result,int i) throws Exception {
        JSONObject backup=result.getJSONArray("photos").getJSONObject(i).optJSONObject("backup");
        return backup!=null && files.getJSONObject(i).getString("sha256").equals(backup.optString("sha256"));
    }
    JSONObject run() throws Exception {
        JSONObject result=receipt(port.post("upsert-draft-observations",
            new JSONObject().put("drafts",new JSONArray().put(draft))).getJSONArray("drafts").getJSONObject(0));
        for(int i=0;i<files.length();i++){
            JSONObject file=files.getJSONObject(i);
            if(file.getLong("size")==0 || backed(result,i)) continue;
            String hash=file.getString("sha256"),mime=file.getString("mime");
            JSONObject params=new JSONObject().put("draft_id",draft.getString("id")).put("photo_id",file.getString("id"))
                .put("sha256",hash).put("byte_length",file.getLong("size")).put("mime_type",mime);
            JSONObject reply=port.post("draft-photo",params.put("action","prepare"));
            if(!reply.optBoolean("uploaded")) port.put(destination(reply.getString("uploadUrl"),hash),i,mime);
            result=receipt(port.post("draft-photo",params.put("action","complete")).getJSONObject("draft"));
            if(!backed(result,i)) throw new IllegalStateException();
        }
        return result;
    }
}
