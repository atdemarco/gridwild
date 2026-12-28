package com.gridwild.app;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class RouteSyncTest {
    @Test public void quietAndMoving() {
        RouteSamples s = new RouteSamples();
        assertTrue(s.accept(0,0,4,1000));
        assertFalse(s.accept(0,0.000001,4,5000));
        assertTrue(s.accept(0,0.000001,4,9000));
        assertTrue(s.accept(0,0.00007,4,13000));
        assertFalse(s.accept(0,0.00008,61,17000));
        assertFalse(s.accept(Double.NaN,0,4,18000));
        assertFalse(s.accept(0,0.00008,5,12000));
    }

    @Test public void holdUnconfirmedJump() {
        RouteSamples s = new RouteSamples();
        assertTrue(s.accept(0,0,6,1000));
        assertFalse(s.accept(0.01,0,6,5000));
        assertTrue(s.accept(0,0.0001,6,9000));
        assertFalse(s.accept(0.01,0,6,13000));
        assertTrue(s.accept(0.01001,0,6,17000));
        assertTrue(s.accept(0.09,0,6,120000));
    }

    @Test public void boundedBackoff() {
        assertEquals(90000,RouteSync.delay(false,0));
        assertEquals(180000,RouteSync.delay(true,0));
        assertEquals(360000,RouteSync.delay(false,2));
        assertEquals(720000,RouteSync.delay(true,12));
    }

    @Test public void requireMatchingReceipt() throws Exception {
        JSONArray batch = new JSONArray().put(new JSONObject().put("time",50));
        JSONObject receipt = new JSONObject().put("processed",1).put("through",50)
            .put("accepted",new JSONArray());
        assertEquals(RouteSync.Result.RETRY,RouteSync.receipt(500,receipt,batch));
        assertEquals(RouteSync.Result.REAUTH,RouteSync.receipt(401,receipt,batch));
        assertEquals(RouteSync.Result.RETRY,RouteSync.receipt(200,new JSONObject(),batch));
        assertEquals(RouteSync.Result.OK,RouteSync.receipt(200,receipt,batch));
        assertEquals(RouteSync.Result.RETRY,RouteSync.receipt(200,receipt.put("through",60),batch));
        assertEquals(RouteSync.Result.STOP,RouteSync.receipt(403,
            new JSONObject().put("error","Join this party to access it."),batch));
        assertEquals(RouteSync.Result.STOP,RouteSync.receipt(403,
            new JSONObject().put("error","Walk no longer active."),batch));
        assertEquals(RouteSync.Result.STOP,RouteSync.receipt(404,
            new JSONObject().put("error","Party not found."),batch));
        assertEquals(RouteSync.Result.ENDED,RouteSync.receipt(200,
            receipt.put("through",50).put("ended",true),batch));
        while (batch.length() < 100) batch.put(new JSONObject().put("time",50+batch.length()));
        assertEquals(RouteSync.Result.MORE,RouteSync.receipt(200,
            receipt.put("ended",false).put("processed",100).put("through",149),batch));
    }
}
