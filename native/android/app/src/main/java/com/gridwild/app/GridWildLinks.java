package com.gridwild.app;

import android.content.Intent;
import android.net.Uri;
import androidx.browser.customtabs.CustomTabsClient;
import androidx.browser.customtabs.CustomTabsIntent;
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

    // Keep third-party pages in the browser process, outside Capacitor's WebView.
    @PluginMethod public void openObservation(PluginCall call) {
        String id = call.getString("id", "");
        if (!id.matches("[1-9][0-9]{0,18}")) {
            call.reject("Invalid observation ID.");
            return;
        }
        getActivity().runOnUiThread(() -> {
            try {
                String browser = CustomTabsClient.getPackageName(getActivity(), null);
                if (browser == null) {
                    call.reject("No browser tab available.");
                    return;
                }
                CustomTabsIntent tab = new CustomTabsIntent.Builder().setShowTitle(true).build();
                tab.intent.setPackage(browser);
                tab.launchUrl(getActivity(), Uri.parse("https://www.inaturalist.org/observations/" + id));
                call.resolve();
            } catch (RuntimeException e) {
                call.reject("Could not open this observation.");
            }
        });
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
