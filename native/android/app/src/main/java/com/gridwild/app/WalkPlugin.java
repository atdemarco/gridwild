package com.gridwild.app;

import android.Manifest;
import android.content.pm.PackageManager;
import android.os.Build;
import androidx.lifecycle.Lifecycle;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;

@CapacitorPlugin(name="GridWildWalk", permissions={
    @Permission(alias="gps",strings={Manifest.permission.ACCESS_COARSE_LOCATION,Manifest.permission.ACCESS_FINE_LOCATION}),
    @Permission(alias="notice",strings={Manifest.permission.POST_NOTIFICATIONS})
})
public final class WalkPlugin extends Plugin {
    private final Runnable changed = () -> notifyListeners("changed",new JSObject());
    private PluginCall starting;

    @Override public void load() { WalkService.onChange = changed; }

    @Override protected void handleOnPause() { WalkService.paused = true; }
    @Override protected void handleOnResume() {
        WalkService.resumeHud();
        if (WalkService.running != null && WalkService.unavailable(getContext()) != null)
            WalkService.stopWalk();
        changed.run();
    }

    @Override protected void handleOnDestroy() {
        if (WalkService.onChange == changed) WalkService.onChange = null;
        starting = null;
    }

    private boolean missing(String permission) {
        return getContext().checkSelfPermission(permission) != PackageManager.PERMISSION_GRANTED;
    }

    @PluginMethod public void start(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            if (starting != null || WalkService.running != null || WalkService.pending != null) {
                call.reject("A walk is already starting or active.");
                return;
            }
            starting = call;
            if (missing(Manifest.permission.ACCESS_FINE_LOCATION))
                requestPermissionForAlias("gps",call,"gpsReady");
            else gpsReady(call);
        });
    }

    @PermissionCallback private void gpsReady(PluginCall call) {
        if (call != starting) return;
        if (missing(Manifest.permission.ACCESS_FINE_LOCATION)) {
            starting = null;
            call.reject("Allow precise location while using GridWild to track a walk.");
        } else if (Build.VERSION.SDK_INT >= 33 && missing(Manifest.permission.POST_NOTIFICATIONS)) {
            requestPermissionForAlias("notice",call,"launch");
        } else launch(call);
    }

    @PermissionCallback private void launch(PluginCall call) {
        if (call != starting) return;
        starting = null;
        String owner = call.getString("owner","");
        String kind = call.getString("kind","");
        String source = call.getString("source","");
        long until = call.getLong("until",0L);
        if (owner.isEmpty() || !kind.matches("party|quest") || source.isEmpty() || until <= System.currentTimeMillis()) {
            call.reject("This walk is no longer available.");
            return;
        }
        if (!getActivity().getLifecycle().getCurrentState().isAtLeast(Lifecycle.State.STARTED)) {
            call.reject("Open GridWild to start tracking.");
            return;
        }
        try {
            String reason = WalkService.unavailable(getContext());
            if (reason != null) { call.reject(reason); return; }
            WalkService.launch(getContext(),owner,kind,source,until,call.getString("session",""),
                call.getBoolean("partyMarker",false));
            call.resolve();
        } catch (RuntimeException e) {
            call.reject("Couldn’t start tracking. Open GridWild and check GPS permissions.");
        }
    }

    @PluginMethod public void hideMarker(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            WalkService.hideMarker();
            call.resolve();
        });
    }

    @PluginMethod public void stop(PluginCall call) {
        getActivity().runOnUiThread(() -> {
            // A party finish must not interrupt a quest or another player's walk.
            String source = call.getString("source","");
            if (!source.isEmpty()) {
                String owner = call.getString("owner","");
                WalkService running = WalkService.running;
                boolean matching = running != null && "party".equals(running.kind) &&
                    owner.equals(running.owner) && source.equals(running.source);
                boolean requesting = starting != null && "party".equals(starting.getString("kind")) &&
                    owner.equals(starting.getString("owner")) && source.equals(starting.getString("source"));
                if (!matching && !requesting && !WalkService.pendingParty(owner,source)) {
                    call.resolve();
                    return;
                }
            }
            PluginCall pending = starting;
            starting = null;
            if (pending != null) pending.reject("Walk canceled.");
            WalkService.stopWalk();
            call.resolve();
        });
    }

    @PluginMethod public void snapshot(PluginCall call) {
        WalkStore store = WalkStore.get(getContext());
        WalkStore.io.execute(() -> {
            try {
                String owner = call.getString("owner","");
                JSObject data = store.snapshot(owner);
                getActivity().runOnUiThread(() -> {
                    WalkService active = WalkService.running;
                    if (active != null && owner.equals(active.owner)) {
                        data.put("active",new JSObject().put("kind",active.kind).put("source",active.source));
                    }
                    call.resolve(data);
                });
            }
            catch (RuntimeException e) { call.reject("Couldn’t read pending GPS points."); }
        });
    }

    @PluginMethod public void confirm(PluginCall call) {
        WalkStore store = WalkStore.get(getContext());
        WalkStore.io.execute(() -> {
            try {
                store.confirm(call.getString("owner",""),call.getData().optLong("through",0));
                call.resolve();
            } catch (RuntimeException e) { call.reject("Couldn’t finish saving visited squares."); }
        });
    }

}
