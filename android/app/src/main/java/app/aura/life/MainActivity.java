package app.aura.life;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.net.Uri;
import android.os.Bundle;
import android.provider.Settings;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import androidx.activity.EdgeToEdge;
import androidx.annotation.NonNull;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;
import java.util.Arrays;

public class MainActivity extends BridgeActivity {

    private static final int REQUEST_AUDIO_PERMISSION_CODE = 101;
    private static final String PREFS_NAME = "aura_permissions_prefs";
    private static final String KEY_MIC_PROMPTED = "mic_permission_prompted";
    private PermissionRequest pendingPermissionRequest = null;
    private boolean webChromeInstalled = false;

    @SuppressLint("JavascriptInterface")
    @Override
    protected void onCreate(Bundle savedInstanceState) {
        registerPlugin(AuraDeviceControlPlugin.class);
        super.onCreate(savedInstanceState);
        EdgeToEdge.enable(this);

        if (
            ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
                != PackageManager.PERMISSION_GRANTED
        ) {
            getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                .edit()
                .putBoolean(KEY_MIC_PROMPTED, true)
                .apply();
            ActivityCompat.requestPermissions(
                this,
                new String[] { Manifest.permission.RECORD_AUDIO },
                REQUEST_AUDIO_PERMISSION_CODE
            );
        }

        installAuraWebChromeAndBridge();
        dispatchWakeIntentIfPresent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        dispatchWakeIntentIfPresent(intent);
    }

    private void dispatchWakeIntentIfPresent(Intent intent) {
        if (intent == null || !intent.getBooleanExtra(AuraWakeWordService.EXTRA_WAKE_TRIGGERED, false)) {
            return;
        }
        intent.removeExtra(AuraWakeWordService.EXTRA_WAKE_TRIGGERED);
        final String phrase = intent.getStringExtra(AuraWakeWordService.EXTRA_WAKE_PHRASE);
        final String command = intent.getStringExtra(AuraWakeWordService.EXTRA_WAKE_COMMAND);
        if (getBridge() == null || getBridge().getWebView() == null) return;
        final String safePhrase = phrase != null ? phrase.replace("\"", "\\\"").replace("'", "\\'") : "";
        final String safeCommand = command != null ? command.replace("\"", "\\\"").replace("'", "\\'") : "";
        final String js = "window.dispatchEvent(new CustomEvent('aura:native-wake',{detail:{phrase:'"
            + safePhrase + "',command:'" + safeCommand + "'}}));";
        getBridge().getWebView().post(() -> getBridge().getWebView().evaluateJavascript(js, null));
    }

    @Override
    public void onStart() {
        super.onStart();
        installAuraWebChromeAndBridge();
    }

    private boolean hasRecordAudioPermission() {
        return ContextCompat.checkSelfPermission(
            this,
            Manifest.permission.RECORD_AUDIO
        ) == PackageManager.PERMISSION_GRANTED;
    }

    private boolean sameOrigin(Uri a, Uri b) {
        if (a == null || b == null) return false;
        String schemeA = a.getScheme();
        String schemeB = b.getScheme();
        String hostA = a.getHost();
        String hostB = b.getHost();
        if (schemeA == null || schemeB == null || hostA == null || hostB == null) {
            return false;
        }
        return schemeA.equalsIgnoreCase(schemeB)
            && hostA.equalsIgnoreCase(hostB)
            && a.getPort() == b.getPort();
    }

    private boolean isAllowedMicOrigin(Uri origin) {
        if (origin == null || getBridge() == null) return false;
        String serverUrl = getBridge().getServerUrl();
        if (serverUrl != null && !serverUrl.isEmpty()) {
            if (sameOrigin(origin, Uri.parse(serverUrl))) return true;
        }
        String localUrl = getBridge().getLocalUrl();
        if (localUrl != null && !localUrl.isEmpty()) {
            if (sameOrigin(origin, Uri.parse(localUrl))) return true;
        }
        return false;
    }

    private void installAuraWebChromeAndBridge() {
        if (webChromeInstalled || getBridge() == null) return;
        WebView webView = getBridge().getWebView();
        if (webView == null) return;
        webChromeInstalled = true;

        webView.getSettings().setJavaScriptEnabled(true);
        webView.getSettings().setDomStorageEnabled(true);
        webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
        webView.addJavascriptInterface(new AuraNativeBridge(), "AuraNative");
        webView.setWebChromeClient(new BridgeWebChromeClient(getBridge()) {
            @Override
            public void onPermissionRequest(final PermissionRequest request) {
                boolean wantsAudio = Arrays.asList(request.getResources())
                    .contains(PermissionRequest.RESOURCE_AUDIO_CAPTURE);

                if (wantsAudio) {
                    if (!isAllowedMicOrigin(request.getOrigin())) {
                        runOnUiThread(request::deny);
                        return;
                    }
                    final String[] audioOnly = new String[] {
                        PermissionRequest.RESOURCE_AUDIO_CAPTURE
                    };
                    if (hasRecordAudioPermission()) {
                        runOnUiThread(() -> request.grant(audioOnly));
                    } else {
                        if (pendingPermissionRequest != null) {
                            final PermissionRequest previous = pendingPermissionRequest;
                            runOnUiThread(previous::deny);
                        }
                        pendingPermissionRequest = request;
                        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
                            .edit()
                            .putBoolean(KEY_MIC_PROMPTED, true)
                            .apply();
                        ActivityCompat.requestPermissions(
                            MainActivity.this,
                            new String[] { Manifest.permission.RECORD_AUDIO },
                            REQUEST_AUDIO_PERMISSION_CODE
                        );
                    }
                    return;
                }

                super.onPermissionRequest(request);
            }
        });
    }

    @Override
    public void onRequestPermissionsResult(
        int requestCode,
        @NonNull String[] permissions,
        @NonNull int[] grantResults
    ) {
        super.onRequestPermissionsResult(requestCode, permissions, grantResults);
        if (requestCode == REQUEST_AUDIO_PERMISSION_CODE && pendingPermissionRequest != null) {
            final PermissionRequest req = pendingPermissionRequest;
            pendingPermissionRequest = null;
            final boolean granted =
                grantResults.length > 0 && grantResults[0] == PackageManager.PERMISSION_GRANTED;
            final String[] audioOnly = new String[] {
                PermissionRequest.RESOURCE_AUDIO_CAPTURE
            };
            runOnUiThread(() -> {
                if (granted) {
                    req.grant(audioOnly);
                } else {
                    req.deny();
                }
            });
        }
    }

    private class AuraNativeBridge {
        @JavascriptInterface
        public void openAppSettings() {
            runOnUiThread(() -> {
                Intent intent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                Uri uri = Uri.fromParts("package", getPackageName(), null);
                intent.setData(uri);
                intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                startActivity(intent);
            });
        }

        @JavascriptInterface
        public String checkMicPermission() {
            if (hasRecordAudioPermission()) return "granted";
            SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
            return prefs.getBoolean(KEY_MIC_PROMPTED, false) ? "denied" : "prompt";
        }
    }
}
