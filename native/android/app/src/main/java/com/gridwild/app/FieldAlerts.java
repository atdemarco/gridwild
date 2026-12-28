package com.gridwild.app;

import android.Manifest;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.location.Location;
import android.os.Build;
import android.provider.Settings;
import androidx.core.app.NotificationCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import java.util.HashSet;
import java.util.Set;
import java.util.UUID;
import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

@CapacitorPlugin(name="FieldAlerts", permissions={
    @Permission(alias="notice",strings={Manifest.permission.POST_NOTIFICATIONS})
})
public final class FieldAlerts extends Plugin {
    // All notification state changes are serialized on Android's main thread.
    // Append only. Existing notification IDs and pending taps survive upgrades.
    private static final String[] TYPES = {"quest","soon","ended","gps","upload","inbox","direct","party_chat","survey",
        "party_invite","party_join_request","friend_request","chat_request","vista_share"};
    private static java.lang.ref.WeakReference<FieldAlerts> current = new java.lang.ref.WeakReference<>(null);
    private static final String ACTION = "com.gridwild.app.OPEN_ALERT";
    private static Fence fence;
    private Intent openIntent;

    static SharedPreferences prefs(Context c) {
        return c.getSharedPreferences("field_alerts", Context.MODE_PRIVATE);
    }

    private static int number(String type) {
        for (int i=0;i<TYPES.length;i++) if (TYPES[i].equals(type)) return 100+i;
        return -1;
    }

    private static boolean enabled(Context c) {
        return c.getSystemService(NotificationManager.class).areNotificationsEnabled();
    }

    static void dismiss(Context c,String type) {
        c.getSystemService(NotificationManager.class).cancel(number(type));
    }

    static boolean post(Context c,String type,String id,String title,String message) {
        if (!enabled(c) || id.isEmpty() || number(type)<0) return false;
        NotificationManager manager = c.getSystemService(NotificationManager.class);
        SharedPreferences options = AlertPreferences.store(c,prefs(c).getString("owner",""));
        String mode = AlertPreferences.mode(options,type);
        // Consume muted events too. A later GPS fix must not replay an old arrival.
        if ("off".equals(mode)) return true;
        String channel = AlertPreferences.channel(type);
        if (!AlertPreferences.ensureChannel(c,channel)) return false;
        // Only an immutable, locally issued intent can redeem this destination.
        String token = UUID.randomUUID().toString();
        prefs(c).edit().putString(type+"Token",token).putString(type+"Dest",id)
            .putLong(type+"Posted",System.currentTimeMillis()).apply();
        Intent intent = new Intent(c,MainActivity.class).setAction(ACTION)
            .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP)
            .putExtra("type",type).putExtra("ticket",token);
        PendingIntent tap = PendingIntent.getActivity(c,number(type),intent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        try {
            NotificationCompat.Builder notice = new NotificationCompat.Builder(c,channel)
                .setSmallIcon(R.drawable.ic_walk).setContentTitle(title).setContentText(message)
                .setAutoCancel(true)
                .setPriority(type.equals("quest") ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
                .setDefaults(NotificationCompat.DEFAULT_ALL).setSilent("silent".equals(mode)).setContentIntent(tap);
            manager.notify(number(type),AlertPreferences.privacy(c,notice,channel,options,title).build());
            return true;
        } catch (SecurityException denied) { return false; }
    }

    @Override public void load() {
        current = new java.lang.ref.WeakReference<>(this);
        openIntent = getActivity().getIntent();
    }

    static void tokenChanged() {
        FieldAlerts active = current.get();
        if (active != null) active.notifyListeners("tokenChanged",new JSObject());
    }

    @PluginMethod public void social(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Context c = getContext();
            if (!owns(call)) { call.reject("Account changed"); return; }
            String binding = call.getString("binding","");
            SharedPreferences p = prefs(c);
            if (binding.isEmpty()) {
                p.edit().remove("pushBinding").apply();
                for (String type : AlertPreferences.SOCIAL) dismiss(c,type);
                dismiss(c,"inbox");
                call.resolve();
                return;
            }
            if (!enabled(c) || !binding.matches("[a-f0-9-]{36}")) { call.reject("Enable alerts first"); return; }
            try {
                com.google.firebase.messaging.FirebaseMessaging.getInstance().getToken()
                    .addOnCompleteListener(task -> {
                        if (!task.isSuccessful() || !owns(call) || !enabled(c)) {
                            call.reject("Messaging unavailable");
                            return;
                        }
                        call.resolve(new JSObject().put("token",task.getResult()));
                    });
            } catch (IllegalStateException unavailable) { call.reject("Messaging unavailable"); }
        });
    }

    @PluginMethod public void bindSocial(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            String binding = call.getString("binding","");
            if (!owns(call) || !binding.matches("[a-f0-9-]{36}")) { call.reject("Account changed"); return; }
            prefs(getContext()).edit().putString("pushBinding",binding).apply();
            call.resolve();
        });
    }

    @Override protected void handleOnNewIntent(Intent intent) {
        if (ACTION.equals(intent.getAction())) {
            openIntent = intent;
            notifyListeners("opened",new JSObject());
        }
    }

    @Override protected void handleOnResume() {
        notifyListeners("resumed",new JSObject());
    }

    @PluginMethod public void take(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            SharedPreferences p = prefs(getContext());
            Intent tap = openIntent;
            if (tap != null && ACTION.equals(tap.getAction()) && owns(call)) {
                openIntent = null;
                String type = tap.getStringExtra("type");
                String token = tap.getStringExtra("ticket");
                if (number(type)>=0 && token != null && token.equals(p.getString(type+"Token",""))) {
                    String id = p.getString(type+"Dest","");
                    p.edit().remove(type+"Token").remove(type+"Dest").apply();
                    String destination = AlertPreferences.channel(type).equals("inbox") ? "inbox" : type;
                    call.resolve(new JSObject().put("type",destination).put("id",id));
                    return;
                }
            }
            call.resolve(new JSObject());
        });
    }

    private boolean owns(PluginCall call) {
        String owner = call.getString("owner","");
        return !owner.isEmpty() && owner.equals(prefs(getContext()).getString("owner",""));
    }

    @PluginMethod public void acknowledge(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!owns(call)) { call.resolve(); return; }
            Context c = getContext();
            SharedPreferences p = prefs(c);
            JSONObject read = call.getData();
            for (String type : TYPES) {
                String id = p.getString(type+"Dest","");
                if (!SocialRead.matches(type,id,p.getLong(type+"Posted",0),read)) continue;
                dismiss(c,type);
                p.edit().remove(type+"Token").remove(type+"Dest").remove(type+"Posted").apply();
            }
            call.resolve();
        });
    }

    @PluginMethod public void account(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            Context c = getContext();
            String owner = call.getString("owner","");
            if (!owner.equals(prefs(c).getString("owner",""))) {
                PartyAlarm.cancel(c);
                for (String type : TYPES) dismiss(c,type);
                fence = null;
                prefs(c).edit().clear().putString("owner",owner).apply();
            }
            call.resolve(new JSObject().put("enabled",enabled(c)));
        });
    }

    @PluginMethod public void permission(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!enabled(getContext()) && Build.VERSION.SDK_INT >= 33 &&
                getContext().checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED)
                requestPermissionForAlias("notice",call,"noticeResult");
            else noticeResult(call);
        });
    }

    @PermissionCallback private void noticeResult(PluginCall call) {
        call.resolve(new JSObject().put("enabled",enabled(getContext())));
    }

    @PluginMethod public void preferences(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (!owns(call)) { call.reject("Account changed"); return; }
            Context c = getContext();
            SharedPreferences options = AlertPreferences.store(c,call.getString("owner",""));
            if (call.getData().has("values")) {
                String previous = options.getString("privacy","type");
                if (!AlertPreferences.save(options,call.getObject("values"))) { call.reject("Invalid settings"); return; }
                boolean changed = !previous.equals(options.getString("privacy","type"));
                for (String type:TYPES)
                    if (changed || options.getString(type,"alert").equals("off")) dismiss(c,type);
                if (changed && WalkService.running!=null) WalkService.running.refreshNotice();
            }
            call.resolve(AlertPreferences.read(options));
        });
    }

    @PluginMethod public void settings(PluginCall call) {
        Context c = getContext();
        for (String type : TYPES) AlertPreferences.ensureChannel(c,AlertPreferences.channel(type));
        Intent intent = Build.VERSION.SDK_INT >= 26
            ? new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE,c.getPackageName())
            : new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,android.net.Uri.parse("package:"+c.getPackageName()));
        getActivity().startActivity(intent);
        call.resolve();
    }

    @PluginMethod public void party(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (owns(call)) {
                String id = call.getString("id","");
                if (call.getBoolean("finished",false)) PartyAlarm.complete(getContext(),id);
                else PartyAlarm.set(getContext(),id,call.getLong("end",0L));
            }
            call.resolve();
        });
    }

    @PluginMethod public void upload(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (owns(call)) {
                String id = call.getString("id","");
                if (call.getBoolean("failed",false))
                    post(getContext(),"upload",id,"Upload needs attention","Open Draft Observations to review your submission.");
                else if (id.equals(prefs(getContext()).getString("uploadDest",""))) dismiss(getContext(),"upload");
            }
            call.resolve();
        });
    }

    private static final class Fence {
        final String id;
        int x,y;
        double radius;
        Set<String> cells;
        double[][][] rings;

        Fence(String id,JSONObject raw) throws JSONException {
            this.id = id;
            switch(raw.getString("mode")) {
                case "target_set":
                    cells = new HashSet<>();
                    JSONArray keys = raw.getJSONArray("keys");
                    for (int i=0;i<keys.length();i++) cells.add(keys.getString(i));
                    break;
                case "patch_polygon":
                    JSONArray parts = raw.getJSONArray("rings");
                    rings = new double[parts.length()][][];
                    for (int i=0;i<parts.length();i++) {
                        JSONArray ring = parts.getJSONArray(i);
                        rings[i] = new double[ring.length()][2];
                        for (int j=0;j<ring.length();j++) {
                            JSONObject point = ring.getJSONObject(j);
                            rings[i][j][0]=point.getDouble("lat");
                            rings[i][j][1]=point.getDouble("lng");
                        }
                    }
                    break;
                default:
                    x = raw.getInt("ix");
                    y = raw.getInt("iy");
                    radius = Math.max(0,raw.optDouble("radiusCells",0));
            }
        }
    }

    @PluginMethod public void quest(PluginCall call) {
        String id = call.getString("id","");
        Fence parsed = null;
        if (!id.isEmpty()) {
            try { parsed = new Fence(id,call.getData().getJSONObject("target")); }
            catch (JSONException invalid) { /* Clear any previous geometry. */ }
        }
        Fence next = parsed;
        getActivity().runOnUiThread(() -> {
            if (owns(call)) {
                fence = next;
                if (next == null) dismiss(getContext(),"quest");
            }
            call.resolve();
        });
    }

    @PluginMethod public void arrived(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            boolean sent = owns(call) && arrive(getContext(),call.getString("id",""));
            call.resolve(new JSObject().put("sent",sent));
        });
    }

    private static SharedPreferences arrivals(Context c) {
        return c.getSharedPreferences("quest_arrivals",Context.MODE_PRIVATE);
    }

    private static String visitKey(Context c, String id) {
        return prefs(c).getString("owner","") + ":" + id;
    }

    private static boolean arrive(Context c,String id) {
        if (fence == null || !id.equals(fence.id)) return false;
        SharedPreferences p = arrivals(c);
        if (p.getBoolean(visitKey(c,id),false)) return true;
        if (!post(c,"quest",id,"You’ve arrived at your quest location","Open Quest Status for the next step.")) return false;
        p.edit().putBoolean(visitKey(c,id),true).apply();
        return true;
    }

    static void location(Context c,String owner,Location fix) {
        if (!owner.equals(prefs(c).getString("owner",""))) return;
        PartyAlarm.check(c);
        Fence f = fence;
        if (f != null && !arrivals(c).getBoolean(visitKey(c,f.id),false) &&
            AlertRules.contains(fix.getLatitude(),fix.getLongitude(),f.x,f.y,f.radius,f.cells,f.rings))
            arrive(c,f.id);
    }

    static void interrupted(Context c,String owner,String id) {
        if (owner.equals(prefs(c).getString("owner","")))
            post(c,"gps",id,"Walk GPS interrupted","Open Layer Controls to check tracking.");
    }
}
