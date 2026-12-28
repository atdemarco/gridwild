package com.gridwild.app;

import org.json.JSONArray;
import org.json.JSONObject;
import org.junit.Test;
import static org.junit.Assert.*;

public class SocialReadTest {
    private JSONObject read(String kind) throws Exception {
        return new JSONObject().put("kind",kind).put("since",200L).put("id","a");
    }
    @Test public void exactResponse() throws Exception {
        JSONObject r=read("handled");
        assertTrue(SocialRead.matches("party_invite","a",100,r));
        assertTrue(SocialRead.matches("friend_request","a",0,r));
        assertFalse(SocialRead.matches("friend_request","b",100,r));
        assertFalse(SocialRead.matches("quest","a",100,r));
        assertFalse(SocialRead.matches("gps","a",100,r));
    }
    @Test public void refreshClearsOnlyPreviouslyResolved() throws Exception {
        JSONArray rows=new JSONArray().put("b");
        JSONObject r=read("inbox").put("pending",rows);
        assertTrue(SocialRead.matches("vista_share","a",0,r));
        assertFalse(SocialRead.matches("party_join_request","b",100,r));
        assertFalse(SocialRead.matches("party_invite","a",201,r));
        assertFalse(SocialRead.matches("direct","a",100,r));
        assertFalse(SocialRead.matches("inbox","inbox",100,r));
        assertTrue(SocialRead.matches("inbox","inbox",100,read("opened")));
        while(rows.length()<30) rows.put("x");
        assertFalse(SocialRead.matches("chat_request","a",100,r));
    }
    @Test public void chatIsScopedToRoomAndTime() throws Exception {
        JSONObject r=read("party_chat");
        assertTrue(SocialRead.matches("party_chat","a",150,r));
        assertFalse(SocialRead.matches("party_chat","b",150,r));
        assertFalse(SocialRead.matches("party_chat","a",201,r));
        assertFalse(SocialRead.matches("direct","a",150,r));
        assertTrue(SocialRead.matches("direct","a",150,read("direct")));
    }
}
