package com.gridwild.app;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.content.Context;
import android.content.SharedPreferences;
import android.os.Build;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import java.util.Calendar;

// Read from Android storage at delivery time, even when the WebView isn't running.
final class AlertPreferences {
    static final String[] SOCIAL = {"party_invite","party_join_request","party_chat","friend_request",
        "chat_request","direct","vista_share","survey"};
    static final String[] FIELD = {"quest","soon","ended","gps","upload"};
    private static final int START=22*60, END=7*60;

    static SharedPreferences store(Context c, String owner) {
        return c.getSharedPreferences("notification_options_"+owner,Context.MODE_PRIVATE);
    }

    static JSObject read(SharedPreferences p) {
        JSObject out = new JSObject();
        for (String[] group : new String[][]{FIELD,SOCIAL}) {
            for (String key : group) out.put(key,p.getString(key,"alert"));
        }
        return out.put("quiet",p.getBoolean("quiet",false))
            .put("start",p.getInt("start",START)).put("end",p.getInt("end",END))
            .put("privacy",p.getString("privacy","type"));
    }

    static boolean save(SharedPreferences p, JSObject data) {
        if (data == null || !(data.opt("quiet") instanceof Boolean)) return false;
        String privacy = data.optString("privacy","");
        if (!privacy.equals("type") && !privacy.equals("generic") && !privacy.equals("hidden")) return false;
        int start=data.optInt("start",-1), end=data.optInt("end",-1);
        if (!AlertRules.validWindow(start,end)) return false;
        SharedPreferences.Editor change=p.edit();
        for (String[] group : new String[][]{FIELD,SOCIAL}) {
            for (String key : group) {
                String mode=data.optString(key,"");
                if (!mode.equals("alert") && !mode.equals("silent") && !mode.equals("off")) return false;
                change.putString(key,mode);
            }
        }
        change.putBoolean("quiet",data.optBoolean("quiet")).putInt("start",start).putInt("end",end)
            .putString("privacy",privacy).apply();
        return true;
    }

    static String mode(SharedPreferences p,String type) {
        String mode=p.getString(type,"alert");
        if (!p.getBoolean("quiet",false)) return mode;
        Calendar now=Calendar.getInstance();
        return AlertRules.delivery(mode,p.getInt("start",START),p.getInt("end",END),
            now.get(Calendar.HOUR_OF_DAY)*60+now.get(Calendar.MINUTE));
    }

    static NotificationCompat.Builder privacy(Context c, NotificationCompat.Builder b, String channel,
                                               SharedPreferences p, String title) {
        String privacy=p.getString("privacy","type");
        if (privacy.equals("hidden")) return b.setVisibility(NotificationCompat.VISIBILITY_SECRET);
        // Android can show the full notification on a lock screen. In generic mode
        // omit the original copy there and in the tray as well.
        if (privacy.equals("generic")) {
            title="GridWild";
            b.setContentTitle(title).setContentText("Open GridWild for details.");
        }
        return b.setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setPublicVersion(
            new NotificationCompat.Builder(c,channel).setSmallIcon(R.drawable.ic_walk)
              .setContentTitle(title).setVisibility(NotificationCompat.VISIBILITY_PUBLIC).build());
    }

    // Retain the 3B channel IDs so a system-level mute survives the update.
    static String channel(String type) {
        switch(type) {
            case "soon": case "ended": return "party";
            case "quest": case "gps": case "upload": case "direct": case "party_chat": case "survey": return type;
            default: return "inbox";
        }
    }

    static boolean ensureChannel(Context c,String channel) {
        if (Build.VERSION.SDK_INT<26) return true;
        NotificationManager manager=c.getSystemService(NotificationManager.class);
        NotificationChannel existing=manager.getNotificationChannel(channel);
        if (existing!=null) return existing.getImportance()!=NotificationManager.IMPORTANCE_NONE;
        String name;
        switch(channel) {
            case "party": name="Party timers"; break;
            case "quest": name="Quest arrivals"; break;
            case "gps": name="GPS interruptions"; break;
            case "inbox": name="Invitations and mail"; break;
            case "direct": name="Direct messages"; break;
            case "party_chat": name="Party chat"; break;
            case "survey": name="Survey updates"; break;
            default: name="Upload problems";
        }
        NotificationChannel config=new NotificationChannel(channel,name,
            channel.equals("quest") ? NotificationManager.IMPORTANCE_HIGH : NotificationManager.IMPORTANCE_DEFAULT);
        config.enableVibration(true);
        manager.createNotificationChannel(config);
        return manager.getNotificationChannel(channel).getImportance()!=NotificationManager.IMPORTANCE_NONE;
    }
}
