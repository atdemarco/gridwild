package com.gridwild.app;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Handler;
import android.os.Looper;

// Only one active party. Both the in-process timer and the inexact Android
// alarm consult the same persisted state, so stale callbacks cannot announce it twice.
public final class PartyAlarm extends BroadcastReceiver {
    private static final Handler timer = new Handler(Looper.getMainLooper());
    private static Runnable next;

    @Override public void onReceive(Context context, Intent intent) { check(context); }

    private static PendingIntent alarm(Context c) {
        return PendingIntent.getBroadcast(c, 0, new Intent(c, PartyAlarm.class),
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    static void cancel(Context c) {
        if (next != null) timer.removeCallbacks(next);
        next = null;
        c.getSystemService(AlarmManager.class).cancel(alarm(c));
        FieldAlerts.prefs(c).edit().remove("party").remove("end").remove("warned").apply();
        FieldAlerts.dismiss(c,"soon");
    }

    static void set(Context c, String id, long end) {
        SharedPreferences prefs = FieldAlerts.prefs(c);
        if (id.equals(prefs.getString("party","")) && end == prefs.getLong("end",0)) {
            check(c);
            return;
        }
        cancel(c);
        if (id.isEmpty() || end <= 0 || id.equals(prefs.getString("finished",""))) return;
        prefs.edit().putString("party",id).putLong("end",end).apply();
        check(c);
    }

    static void complete(Context c, String id) {
        SharedPreferences prefs = FieldAlerts.prefs(c);
        if (id.isEmpty() || !id.equals(prefs.getString("party",""))) return;
        cancel(c);
        prefs.edit().putString("finished",id).apply();
        FieldAlerts.post(c,"ended",id,"Field Party ended","Open your party recap.");
    }

    static void check(Context context) {
        Context c = context.getApplicationContext();
        SharedPreferences prefs = FieldAlerts.prefs(c);
        String id = prefs.getString("party","");
        if (id.isEmpty()) return;
        long end = prefs.getLong("end",0), now = System.currentTimeMillis();
        boolean warned = prefs.getBoolean("warned",false);
        switch (AlertRules.partyStage(now,end,warned)) {
            case "expired": cancel(c); return;
            case "ended": complete(c,id); return;
            case "soon":
                int minutes = (int)Math.ceil((end-now)/60000.0);
                FieldAlerts.post(c,"soon",id,"Field Party ending soon",
                    "About " + minutes + (minutes == 1 ? " minute left." : " minutes left."));
                prefs.edit().putBoolean("warned",true).apply();
                warned = true;
                break;
            default: if (next != null) return;
        }
        long at = warned ? end : end - AlertRules.FIVE_MINUTES;
        if (next != null) timer.removeCallbacks(next);
        next = () -> { next = null; check(c); };
        timer.postDelayed(next, Math.max(1,at-now));
        c.getSystemService(AlarmManager.class).setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP,at,alarm(c));
    }
}
