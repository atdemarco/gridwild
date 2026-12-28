package com.gridwild.app;

import android.Manifest;
import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.location.Location;
import android.location.LocationListener;
import android.location.LocationManager;
import android.os.*;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.UUID;

public final class WalkService extends Service implements LocationListener {
    private static final int NOTIFICATION = 41;
    private static final String CHANNEL = "walks";
    private static final String STOP = "com.gridwild.app.END_WALK";
    // Main thread only. Do not restart a walk after Android kills the app.
    static String pending;
    // Only the in-process service start may consume this token. Keep it out
    // of Android intents, notifications, snapshots and persistent storage.
    private static String pendingSession;
    private static boolean pendingMarker;
    private static String pendingOwner, pendingSource;

    static boolean pendingParty(String owner, String source) {
        return pending != null && owner.equals(pendingOwner) && source.equals(pendingSource);
    }
    static WalkService running;
    static Runnable onChange;
    static volatile boolean paused = true;
    private RouteSync route;
    private RouteSamples samples;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final Runnable timeout = this::expire;
    private LocationManager gps;
    private WalkStore store;
    private String id;
    String owner, kind, source;
    private long lastSample;
    private static final long LIMIT_MS = 4 * 3600000L;
    private long started, deadline, elapsedStart;

    static String unavailable(Context context) {
        NotificationManager notices = context.getSystemService(NotificationManager.class);
        if (Build.VERSION.SDK_INT >= 26) {
            notices.createNotificationChannel(new NotificationChannel(CHANNEL, "Walk tracking",
                NotificationManager.IMPORTANCE_LOW));
            if (notices.getNotificationChannel(CHANNEL).getImportance() == NotificationManager.IMPORTANCE_NONE)
                return "Enable Walk tracking notifications in Android settings.";
        }
        if (!notices.areNotificationsEnabled()) return "Enable GridWild notifications to see the Stop button.";
        if (context.checkSelfPermission(Manifest.permission.ACCESS_FINE_LOCATION) != PackageManager.PERMISSION_GRANTED)
            return "Allow precise location while using GridWild.";
        if (!context.getSystemService(LocationManager.class).isProviderEnabled(LocationManager.GPS_PROVIDER))
            return "Turn on GPS to start a walk.";
        return null;
    }

    static void launch(Context context, String owner, String kind, String source, long until, String session,
                       boolean marker) {
        if (running != null || pending != null) throw new IllegalStateException("A walk is already running.");
        pending = UUID.randomUUID().toString();
        pendingSession = "party".equals(kind) ? session : "";
        pendingMarker = marker;
        pendingOwner = owner;
        pendingSource = "party".equals(kind) ? source : null;
        try {
            ContextCompat.startForegroundService(context, new Intent(context, WalkService.class)
                .putExtra("id",pending).putExtra("owner",owner).putExtra("kind",kind)
                .putExtra("source",source).putExtra("until",until));
        } catch (RuntimeException e) {
            pending = null;
            pendingSession = null;
            throw e;
        }
    }

    static void hideMarker() {
        pendingMarker = false;
        if (running != null && running.route != null) running.route.hideMarker();
    }

    static void stopWalk() {
        pending = null;
        pendingSession = null;
        if (running != null) running.finish(null);
    }

    static void resumeHud() {
        paused = false;
        if (running != null && running.route != null) running.route.resumeHud();
    }

    private Notification notification(String kind) {
        int flags = PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE;
        PendingIntent open = PendingIntent.getActivity(this, 0, new Intent(this, MainActivity.class)
            .setFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP), flags);
        PendingIntent stop = PendingIntent.getService(this, 0, new Intent(this, WalkService.class)
            .setAction(STOP).putExtra("id",id), flags);
        String label = kind.equals("party") ? "Party" : "Quest";
        NotificationCompat.Builder notice = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_walk).setContentTitle("GridWild · " + label + " GPS active")
            .setContentText(kind.equals("party") ? "Recording for the party route" : "Tracking visited squares for your quest")
            .setContentIntent(open).setDeleteIntent(stop).setOngoing(true).setOnlyAlertOnce(true)
            .setSilent(true)
            .setUsesChronometer(true).setWhen(started)
            .addAction(R.drawable.ic_walk, "Stop tracking", stop);
        return AlertPreferences.privacy(this,notice,CHANNEL,AlertPreferences.store(this,owner),"Walk GPS active").build();
    }

    void refreshNotice() {
        if (running==this && id!=null) {
            try { getSystemService(NotificationManager.class).notify(NOTIFICATION,notification(kind)); }
            catch (SecurityException ignored) { /* Android notification access changed. */ }
        }
    }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        String token = intent == null ? null : intent.getStringExtra("id");
        if (intent != null && STOP.equals(intent.getAction())) {
            if (id != null && id.equals(token)) finish(null);
            else if (running == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        if (token == null || !token.equals(pending) || running != null) {
            if (running == null) stopSelf(startId);
            return START_NOT_STICKY;
        }
        pending = null;
        String session = pendingSession;
        pendingSession = null;
        started = System.currentTimeMillis();
        elapsedStart = SystemClock.elapsedRealtime();
        deadline = Math.min(intent.getLongExtra("until",0),started + LIMIT_MS);
        kind = intent.getStringExtra("kind");
        owner = intent.getStringExtra("owner");
        source = intent.getStringExtra("source");
        try {
            String error = unavailable(this);
            if (error != null || deadline <= started) {
                finish(error != null ? error : "The tracking period has ended.");
                return START_NOT_STICKY;
            }
            id = token;
            running = this;
            startForeground(NOTIFICATION, notification(kind));
            store = WalkStore.get(this);
            if ("party".equals(kind) && session != null && !session.isEmpty()) {
                samples = new RouteSamples();
                route = new RouteSync(this,owner,source,id,session,started,deadline,pendingMarker,result -> {
                    if (running != this || !token.equals(id)) return;
                    android.content.SharedPreferences prefs = FieldAlerts.prefs(this);
                    if (owner.equals(prefs.getString("owner","")) && source.equals(prefs.getString("party",""))) {
                        if (result == RouteSync.Result.ENDED) PartyAlarm.complete(this,source);
                        else if (result == RouteSync.Result.STOP) PartyAlarm.cancel(this);
                    }
                    finish(result == RouteSync.Result.REAUTH ? "Tracking stopped. Sign in again." : null);
                });
            }
            gps = getSystemService(LocationManager.class);
            gps.requestLocationUpdates(LocationManager.GPS_PROVIDER, 4000, 4, this, Looper.getMainLooper());
            main.postDelayed(timeout, deadline-started);
            changed();
        } catch (RuntimeException e) {
            finish("Couldn’t start walk GPS. Check location and notification permissions.");
        }
        return START_NOT_STICKY;
    }

    private void write(Runnable operation) {
        WalkStore.io.execute(() -> {
            try { operation.run(); }
            catch (RuntimeException e) {
                main.post(() -> { if (running == this) finish("Walk storage unavailable. Check free space."); });
            }
        });
    }

    @Override public void onLocationChanged(Location fix) {
        if (running != this) return;
        long now = System.currentTimeMillis(), elapsed = SystemClock.elapsedRealtime();
        if (now >= deadline || elapsed-elapsedStart >= deadline-started) { expire(); return; }
        long fixElapsed = fix.getElapsedRealtimeNanos()/1000000;
        // The foreground watch already records the visible portion of the route.
        if (!paused || fixElapsed < elapsedStart || fixElapsed <= lastSample ||
            elapsed - fixElapsed > 15000 || elapsed < fixElapsed || !fix.hasAccuracy() ||
            !(fix.getAccuracy() > 0 && fix.getAccuracy() <= 60)) return;
        lastSample = fixElapsed;
        FieldAlerts.location(this,owner,fix);
        long time = now - (elapsed-fixElapsed);
        RouteSync sender = route;
        boolean accepted = sender != null && samples.accept(fix.getLatitude(),fix.getLongitude(),fix.getAccuracy(),time);
        String player = owner, type = kind, destination = source, walk = id;
        write(() -> {
            store.visit(player,type,destination,fix,time,walk,sender == null ? null : accepted ? "pending" : "done");
            if (accepted) main.post(sender::added);
        });
    }

    @Override public void onProviderDisabled(String provider) { finish("Walk ended because GPS was turned off."); }
    @Override public void onProviderEnabled(String provider) {}
    @Override public void onStatusChanged(String provider, int status, Bundle extras) {}
    @Override public IBinder onBind(Intent intent) { return null; }

    private static void changed() { if (onChange != null) onChange.run(); }

    private void expire() {
        PartyAlarm.check(this);
        finish(null);
    }

    private void finish(String error) {
        if (error != null && running == this) FieldAlerts.interrupted(this,owner,id);
        if (error != null) android.widget.Toast.makeText(this,error,android.widget.Toast.LENGTH_LONG).show();
        cleanup();
        stopSelf();
    }

    private void cleanup() {
        main.removeCallbacks(timeout);
        if (route != null) route.close();
        route = null;
        samples = null;
        if (gps != null) gps.removeUpdates(this);
        if (running == this) {
            running = null;
            stopForeground(STOP_FOREGROUND_REMOVE);
        }
        changed();
    }

    @Override public void onDestroy() {
        if (running == this) {
            FieldAlerts.interrupted(this,owner,id);
            cleanup();
        }
        super.onDestroy();
    }
}
