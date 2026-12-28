package com.gridwild.app;

import android.content.Intent;
import android.net.Uri;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/** Keep incoming links out of WebView navigation and the notification tap queue. */
@CapacitorPlugin(name = "GridWildLinks")
public class GridWildLinks extends Plugin {
    private static boolean allowed(Uri uri) {
        return uri != null && "https".equals(uri.getScheme())
            && "www.gridwild.com".equals(uri.getEncodedAuthority())
            && "/open/".equals(uri.getEncodedPath()) && uri.toString().length() <= 4096;
    }

    // Capacitor forwards the initial intent here as well as subsequent taps.
    @Override protected void handleOnNewIntent(Intent intent) {
        if (!Intent.ACTION_VIEW.equals(intent.getAction()) || !allowed(intent.getData())) return;
        JSObject data = new JSObject();
        data.put("url", intent.getDataString());
        intent.setData(null);
        notifyListeners("opened", data, true);
    }

    @PluginMethod public void share(PluginCall call) {
        String url = call.getString("url", "");
        String title = call.getString("title", "");
        String text = call.getString("text", "");
        Uri uri = Uri.parse(url);
        if (!allowed(uri) || uri.getQuery() == null || title.length() > 512 || text.length() > 2000) {
            call.reject("Invalid GridWild link.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                Intent send = new Intent(Intent.ACTION_SEND).setType("text/plain")
                    .putExtra(Intent.EXTRA_SUBJECT, title)
                    .putExtra(Intent.EXTRA_TEXT, (text.isEmpty() ? "" : text + "\n") + url);
                getActivity().startActivity(Intent.createChooser(send, "Share via"));
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Could not open Android sharing.");
            }
        });
    }
}
