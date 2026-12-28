package com.gridwild.app;

import java.net.URL;
import java.io.IOException;
import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class BackupEngineTest implements BackupEngine.Port {
    private final String hash="a".repeat(64);
    private final String url="https://kobwzvhhiiffatdzzpyk.supabase.co/storage/v1/object/upload/sign/gridwild-draft-photos/me/a/b/"+hash+".jpg?token=test";
    private final JSONObject draft=new JSONObject("{id:'d',updatedAt:'t'}");
    private final JSONArray files=new JSONArray("[{id:'a',mime:'image/jpeg',size:100,sha256:'"+hash+"'}]");
    private final JSONObject remote=new JSONObject("{id:'d',updatedAt:'t',serverMirror:{clientUpdatedAt:'t',remoteUpdatedAt:'r'},photos:[{id:'a',preview:'huge',contentSha256:'"+hash+"'}]}");
    private int puts,prepares;
    private boolean lost;
    private JSONObject checkpoint;
    public BackupEngineTest() throws Exception {}
    public void checkpoint(JSONObject receipt){checkpoint=receipt;}
    public JSONObject post(String name,JSONObject body) throws Exception {
        if(name.equals("upsert-draft-observations"))
            return new JSONObject().put("drafts",new JSONArray().put(remote));
        assertEquals("draft-photo",name);
        assertEquals("d",body.getString("draft_id"));
        assertEquals(hash,body.getString("sha256"));
        if(body.getString("action").equals("prepare")){
            prepares++;
            return new JSONObject().put("uploaded",puts>0).put("uploadUrl",url);
        }
        assertEquals("complete",body.getString("action"));
        remote.getJSONArray("photos").getJSONObject(0).put("backup",new JSONObject().put("sha256",hash));
        return new JSONObject().put("draft",remote);
    }
    public void put(URL signed,int index,String mime) throws Exception {
        assertEquals(url,signed.toString());
        assertEquals(0,index);
        assertEquals("image/jpeg",mime);
        puts++;
        if(lost) throw new IOException();
    }
    @Test public void lostPutResponseRechecksBeforeUploading() throws Exception {
        lost=true;
        try {new BackupEngine(this,draft,files).run();fail();}catch(IOException expected){}
        assertNotNull(checkpoint);
        JSONObject receipt=new BackupEngine(this,draft,files).run();
        assertFalse(receipt.toString().contains("preview"));
        assertTrue(receipt.toString().contains("backup"));
        new BackupEngine(this,draft,files).run();
        assertEquals(1,puts);
        assertEquals(2,prepares);
    }
    @Test public void otherRevisionStopsBeforePhoto() throws Exception {
        remote.put("updatedAt","different");
        try {new BackupEngine(this,draft,files).run();fail();}catch(BackupEngine.Conflict expected){}
        assertEquals(0,prepares);
    }
    @Test public void rejectsOtherPhotoDestinations() throws Exception {
        for(String address:new String[]{url.replace("https:","http:"),url.replace(".co/",".co.example/"),
            url.replace(hash,"wrong"),url.replace("gridwild-draft-photos","public")}){
            try {BackupEngine.destination(address,hash);fail();}catch(SecurityException expected){}
        }
    }
}
