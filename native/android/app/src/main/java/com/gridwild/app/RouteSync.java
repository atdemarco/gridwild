package com.gridwild.app;

import android.content.Context;
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.os.SystemClock;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import javax.net.ssl.HttpsURLConnection;
import org.json.JSONArray;
import org.json.JSONObject;

// Lifetime is exactly one opted-in party walk. No persistent worker, alarm,
// new GPS request, wake lock, session on disk or periodic presence heartbeat.
final class RouteSync {
    private static final String URL_PATH =
        "https://www.gridwild.com/.netlify/functions/add-party-route-point";
    private static final ExecutorService network = Executors.newSingleThreadExecutor();
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ConnectivityManager connectivity;
    private final PowerManager power;
    private final WalkStore store;
    private final String owner, party, walk, session;
    private final java.util.function.Consumer<Result> ended;
    private final long started, until;
    private volatile boolean marker;
    private boolean published; // network thread only
    private final Runnable flush = this::flush;
    private ConnectivityManager.NetworkCallback waiting;
    private volatile boolean closed;
    private boolean busy, dirty;
    private long due;
    private int failures;
    private final Cadence cadence = new Cadence();

    RouteSync(Context context, String owner, String party, String walk, String session,
              long started, long until, boolean marker, java.util.function.Consumer<Result> ended) {
        this.owner = owner;
        this.party = party;
        this.walk = walk;
        this.session = session;
        this.until = until;
        this.started = started;
        this.marker = marker;
        this.ended = ended;
        store = WalkStore.get(context);
        connectivity = context.getSystemService(ConnectivityManager.class);
        power = context.getSystemService(PowerManager.class);
    }

    static long delay(boolean saver, int failures) {
        return Math.min(720000L,(saver ? 180000L : 90000L) << Math.min(failures,3));
    }

    // Main thread only. Start each locked stretch at the normal interval.
    // The server rechecks the roster on every successful batch without an
    // extra presence request. Never retain a hint across a foreground visit.
    static final class Cadence {
        private int generation;
        private boolean privateSolo;
        int generation() { return generation; }
        void reset() { generation++; privateSolo = false; }
        void received(int sent, Result result) {
            if (sent == generation) privateSolo = result == Result.PRIVATE_SOLO;
        }
        long next(boolean saver, int failures) {
            return delay(saver || (privateSolo && failures == 0), failures);
        }
    }

    // Called on the main thread only after SQLite commits. Android may suspend
    // handler timers in deep sleep, so use the next natural fix to catch up.
    void added() {
        if (closed || session.isEmpty() || !WalkService.paused) return;
        dirty = true;
        if (busy || waiting != null) return;
        if (due == 0) schedule(cadence.next(power.isPowerSaveMode(), failures));
        else if (SystemClock.elapsedRealtime() >= due) flush();
    }

    private void schedule(long ms) {
        main.removeCallbacks(flush);
        long remaining = until - System.currentTimeMillis();
        if (remaining <= 0) return;
        // One last opportunity before the normal party deadline.
        if (failures == 0 && remaining > 15000) ms = Math.min(ms,remaining-10000);
        due = SystemClock.elapsedRealtime()+ms;
        main.postDelayed(flush,ms);
    }

    private void unwatch() {
        if (waiting == null) return;
        try { connectivity.unregisterNetworkCallback(waiting); }
        catch (RuntimeException ignored) {}
        waiting = null;
    }

    private void waitForNetwork() {
        waiting = new ConnectivityManager.NetworkCallback() {
            @Override public void onCapabilitiesChanged(Network n, NetworkCapabilities caps) {
                if (caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED))
                    main.post(() -> {
                        if (waiting != this) return;
                        unwatch();
                        schedule(2000);
                    });
            }
        };
        try { connectivity.registerDefaultNetworkCallback(waiting); }
        catch (RuntimeException unavailable) {
            waiting = null;
            schedule(delay(true,++failures));
        }
    }

    void resumeHud() {
        cadence.reset();
        main.removeCallbacks(flush);
        due = 0;
        dirty = false;
        unwatch();
    }

    void hideMarker() {
        if (!marker) return;
        marker = false;
        // Serialize removal behind any upload in progress. Never wake the
        // radio for retries. The database expires the marker independently.
        network.execute(() -> {
            if (!published) return;
            try {
                Network link = connectivity.getActiveNetwork();
                if (link != null) post(link, null);
            } catch (Exception ignored) {}
        });
    }

    void close() {
        closed = true;
        resumeHud();
        hideMarker();
    }

    private boolean allowed() {
        return !closed && WalkService.paused && System.currentTimeMillis() < until;
    }

    private void flush() {
        main.removeCallbacks(flush);
        due = 0;
        if (!allowed() || !dirty || busy) return;
        Network link = connectivity.getActiveNetwork();
        NetworkCapabilities caps = link == null ? null : connectivity.getNetworkCapabilities(link);
        if (caps == null || !caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_VALIDATED)) {
            waitForNetwork();
            return;
        }
        busy = true;
        dirty = false;
        int generation = cadence.generation();
        network.execute(() -> {
            Result result;
            try { result = send(link); }
            catch (Exception unavailable) { result = Result.RETRY; }
            Result outcome = result;
            main.post(() -> complete(outcome, generation));
        });
    }

    enum Result { OK, PRIVATE_SOLO, MORE, RETRY, STOP, ENDED, REAUTH }
    private void complete(Result result, int generation) {
        busy = false;
        if (closed) return;
        if (result == Result.STOP || result == Result.ENDED || result == Result.REAUTH) {
            if (result != Result.REAUTH) marker = false; // Already excluded by the server.
            ended.accept(result);
            return;
        }
        if (!allowed()) return;
        cadence.received(generation, result);
        failures = result == Result.RETRY ? failures+1 : 0;
        if (result == Result.MORE) {
            dirty = true;
            schedule(2000); // drain an offline backlog while the radio is already active
        } else if (dirty || failures > 0) added();
    }

    static Result receipt(int code, JSONObject body, JSONArray points) {
        if (code == 401) return Result.REAUTH;
        if (code == 403 && (body.optString("error").contains("Join this party") ||
            "Walk no longer active.".equals(body.optString("error")))) return Result.STOP;
        if (code == 404 && "Party not found.".equals(body.optString("error"))) return Result.STOP;
        int count = points.length();
        if (code != 200 || count == 0 || body.optInt("processed",-1) != count ||
            body.optLong("through",-1) != points.optJSONObject(count-1).optLong("time") ||
            body.optJSONArray("accepted") == null) return Result.RETRY;
        if (body.optBoolean("ended")) return Result.ENDED;
        if (count == 100) return Result.MORE;
        return Boolean.TRUE.equals(body.opt("private_solo")) ? Result.PRIVATE_SOLO : Result.OK;
    }

    private Result send(Network link) throws Exception {
        WalkStore.Batch batch = store.pending(owner,party,walk);
        if (batch.points.length() == 0 || !allowed()) return Result.OK;
        return post(link,batch);
    }

    private Result post(Network link, WalkStore.Batch batch) throws Exception {
        boolean clearing = batch == null;
        boolean share = !clearing && marker;
        JSONObject payload = new JSONObject().put("player_id",owner).put("party_id",party)
            .put("session_token",session).put("walk_id",walk);
        if (clearing) payload.put("close_walk",true);
        else payload.put("background_points",batch.points).put("walk_started",started)
            .put("party_marker",share).put("adaptive_sync",true);
        byte[] bytes = payload.toString().getBytes(StandardCharsets.UTF_8);
        HttpsURLConnection c = (HttpsURLConnection)link.openConnection(new URL(URL_PATH));
        try {
            c.setInstanceFollowRedirects(false);
            c.setUseCaches(false);
            c.setConnectTimeout(10000);
            c.setReadTimeout(15000);
            c.setRequestMethod("POST");
            c.setDoOutput(true);
            c.setRequestProperty("Content-Type","application/json");
            c.setFixedLengthStreamingMode(bytes.length);
            if (!clearing && !allowed()) return Result.OK;
            try (OutputStream out = c.getOutputStream()) {
                if (!clearing && !allowed()) return Result.OK;
                if (share) published = true;
                out.write(bytes);
            }
            int status = c.getResponseCode();
            if (clearing) return Result.OK;
            if (status == 401) return Result.REAUTH;
            ByteArrayOutputStream response = new ByteArrayOutputStream();
            try (InputStream in = status == 200 ? c.getInputStream() : c.getErrorStream()) {
                if (in == null) return Result.RETRY;
                byte[] buffer = new byte[2048];
                for (int n; (n=in.read(buffer)) != -1;) {
                    if (response.size()+n > 32768) return Result.RETRY;
                    response.write(buffer,0,n);
                }
            }
            JSONObject body = new JSONObject(response.toString("UTF-8"));
            Result result = receipt(status,body,batch.points);
            if (status == 200 && result != Result.RETRY)
                store.delivered(owner,party,walk,batch.through);
            return result;
        } finally {
            c.disconnect();
        }
    }
}
