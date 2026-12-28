package com.gridwild.app;

import android.net.Uri;
import android.os.Bundle;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import androidx.activity.OnBackPressedCallback;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebViewClient;

public class MainActivity extends BridgeActivity {
    @Override
    public void onCreate(Bundle state) {
        registerPlugin(WalkPlugin.class);
        registerPlugin(FieldAlerts.class);
        registerPlugin(UploadPlugin.class);
        registerPlugin(BackupPlugin.class);
        registerPlugin(RegionPlugin.class);
        registerPlugin(GridWildLinks.class);
        super.onCreate(state);
        // The packaged UI uses the production origin for existing API calls,
        // CDN allowlists and public share links. Never load a remote app shell.
        bridge.setWebViewClient(new BridgeWebViewClient(bridge) {
            @Override
            public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                if (!request.isForMainFrame() && "https".equals(url.getScheme())
                        && "www.gridwild.com".equals(url.getAuthority())) {
                    String path = url.getPath();
                    if ("/connection-check.json".equals(path)
                            || (path != null && path.startsWith("/.netlify/functions/"))) {
                        return null;
                    }
                }
                return super.shouldInterceptRequest(view, request);
            }
        });
        getOnBackPressedDispatcher().addCallback(this, new OnBackPressedCallback(true) {
            @Override
            public void handleOnBackPressed() {
                bridge.getWebView().evaluateJavascript(
                    "(() => { const detail = document.querySelector('#gwTripReplay .gw-trip-detail[open]'); " +
                    "if (detail) { detail.querySelector('button').click(); return true; } " +
                    "const panel = document.querySelector('#gwAlertPreferences[open],#gwTripReplay[open]'); " +
                    "if (panel) {panel.close(); return true;} const sheets = window.GridWildSheets; " +
                    "if (!sheets?.getOpen()) return false; sheets.closeAll(); return true; })()",
                    result -> {
                        if (!"true".equals(result)) moveTaskToBack(true);
                    });
            }
        });
    }
}
