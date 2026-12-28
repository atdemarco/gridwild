package com.gridwild.app;

import android.content.Context;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.util.Map;

// Data-only messages. Never display server-provided text or launch arbitrary links.
public final class SocialMessages extends FirebaseMessagingService {
    @Override public void onMessageReceived(RemoteMessage message) {
        Map<String,String> data = message.getData();
        new Handler(Looper.getMainLooper()).post(() -> receive(getApplicationContext(), data));
    }

    @Override public void onNewToken(String token) {
        // The signed-in HUD will re-register with its existing account session.
        new Handler(Looper.getMainLooper()).post(() -> FieldAlerts.tokenChanged());
    }

    static void receive(Context c, Map<String,String> data) {
        SharedPreferences p = FieldAlerts.prefs(c);
        String binding = p.getString("pushBinding","");
        if (binding.isEmpty() || !binding.equals(data.get("binding"))) return;
        String kind = data.get("kind"), id = data.get("id"), event = data.get("event");
        if (kind == null || id == null || id.isEmpty() || id.length()>256 || event == null ||
            event.isEmpty() || event.length()>80 || event.equals(p.getString("lastPush:"+kind,""))) return;
        String title;
        switch (kind) {
            case "test": title = "GridWild social alerts are working"; break;
            case "party_invite": title = "Field Party invitation"; break;
            case "party_join_request": title = "Someone wants to join your party"; break;
            case "friend_request": title = "New friend request"; break;
            case "chat_request": title = "New chat request"; break;
            case "vista_share": title = "Someone shared a Vista"; break;
            case "direct": title = "New GridWild message"; break;
            case "party_chat": title = "New party message"; break;
            case "survey": title = "A survey you joined has changed"; break;
            default: return;
        }
        String type = kind.equals("test") ? "inbox" : kind;
        if (FieldAlerts.post(c,type,id,title,AlertPreferences.channel(type).equals("inbox") ?
                "Tap to open your inbox." : "Tap to view in GridWild.")) {
            p.edit().putString("lastPush:"+kind,event).apply();
        }
    }
}
