package com.gridwild.app;

import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;
import java.io.IOException;

public class UploadEngineTest implements UploadEngine.Port {
    public UploadEngineTest() throws Exception {}
    private final JSONObject job=new JSONObject("{owner:'player',inatUserId:9,payload:{observation:{uuid:'obs'}},photos:[{id:'a',uuid:'first'},{id:'b',uuid:'second'}],uploaded:{}}");
    private String durable=job.toString(), drop="", uncertain="",fail="";
    private int writes,obs,photoA,photoB,reads;
    private int owner=9;
    @Override public void save(){durable=job.toString();}
    private UploadEngine.Reply ok(String text){return new UploadEngine.Reply(200,text,0);}
    @Override public UploadEngine.Reply request(String path,String token,JSONObject body,int photo)throws Exception{
        if(path.equals("inat-token")){
            assertNull(token);
            assertEquals("session",body.getString("session_token"));
            return ok("{connected:true,user:{id:"+owner+"},api_token:'test'}");
        }
        assertEquals("test",token);
        if(body==null){
            reads++;
            if(!uncertain.isEmpty()) return ok("{results:[]}");
            if(path.equals("observations?uuid=obs&per_page=1"))
                return ok("{results:[{user:{id:9},uuid:'obs',id:101}]}");
            assertEquals("observations/101",path);
            return ok("{results:[{user:{id:9},id:101,observation_photos:[{id:201,uuid:'first'},{id:202,uuid:'second'}]}]}");
        }
        String uuid=photo<0?body.getJSONObject("observation").getString("uuid"):body.getString("uuid");
        assertEquals(uuid,new JSONObject(durable).getString("pending"));
        if(photo>=0) assertEquals(101,body.getLong("observation_id"));
        if(!fail.isEmpty()) return new UploadEngine.Reply(Integer.parseInt(fail),"",90000);
        writes++;
        if(photo==-1)obs++; else if(photo==0)photoA++; else photoB++;
        if(uuid.equals(drop)) throw new IOException("lost response");
        return ok(photo<0?"[{id:101}]":"{id:"+(201+photo)+"}");
    }
    private void run()throws Exception{new UploadEngine(job,this).run("session");}
    private void lose(String which)throws Exception{
        drop=which;
        assertThrows(IOException.class,this::run);
        assertEquals(which,new JSONObject(durable).getString("pending"));
        drop="";
    }
    private void complete() throws Exception {
        assertEquals(101,job.getLong("observationId"));
        assertEquals(201,job.getJSONObject("uploaded").getLong("a"));
        assertEquals(202,job.getJSONObject("uploaded").getLong("b"));
        assertFalse(job.has("pending"));
    }
    @Test public void savedCheckpointsSurviveRestart()throws Exception{
        lose("obs");lose("first");lose("second");run();run();
        complete();
        assertEquals(3,reads);
        assertEquals(1,obs);assertEquals(1,photoA);assertEquals(1,photoB);
        assertFalse(durable.contains("session"));
    }
    @Test public void missingPhotoReceiptRequiresReview()throws Exception{
        lose("first");uncertain="first";
        assertThrows(UploadEngine.Attention.class,this::run);
        assertEquals(2,writes);
        job.put("approved","first");
        run();complete();
        assertFalse(job.has("approved"));
        assertEquals(2,photoA);assertEquals(1,obs);
    }
    @Test public void approvalStillChecksForReceipt()throws Exception{
        lose("second");job.put("approved","second");run();complete();
        assertEquals(1,photoB);
    }
    @Test public void differentAccountCannotSubmit()throws Exception{
        owner=11;assertThrows(UploadEngine.Attention.class,this::run);assertEquals(0,writes);
    }
    @Test public void rateLimitIsSafeToRetry()throws Exception{
        fail="429";assertEquals(90000,assertThrows(UploadEngine.Retry.class,this::run).delay);
        assertFalse(job.has("pending")); fail=""; run();complete(); assertEquals(0,reads);
    }
    @Test public void ambiguousServerFailure()throws Exception{
        fail="503";assertThrows(UploadEngine.Retry.class,this::run);
        fail="";uncertain="obs";assertThrows(UploadEngine.Attention.class,this::run);
        assertEquals(0,writes);
    }
    @Test public void rejectionNeedsUserAttention()throws Exception{
        fail="422";assertThrows(UploadEngine.Attention.class,this::run);
        assertFalse(job.has("pending"));assertEquals(0,writes);
    }
}
