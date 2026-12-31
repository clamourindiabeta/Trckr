package app.aura.life;

import android.Manifest;
import android.annotation.SuppressLint;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.hardware.camera2.CameraCharacteristics;
import android.hardware.camera2.CameraManager;
import android.media.AudioManager;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.AlarmClock;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;

@CapacitorPlugin(name = "AuraDeviceControl")
public class AuraDeviceControlPlugin extends Plugin {
    private static final Map<String, String> APP_PACKAGE_MAP = new HashMap<>();

    static {
        APP_PACKAGE_MAP.put("whatsapp", "com.whatsapp");
        APP_PACKAGE_MAP.put("youtube", "com.google.android.youtube");
        APP_PACKAGE_MAP.put("instagram", "com.instagram.android");
        APP_PACKAGE_MAP.put("spotify", "com.spotify.music");
        APP_PACKAGE_MAP.put("chrome", "com.android.chrome");
        APP_PACKAGE_MAP.put("maps", "com.google.android.apps.maps");
        APP_PACKAGE_MAP.put("google maps", "com.google.android.apps.maps");
        APP_PACKAGE_MAP.put("gmail", "com.google.android.gm");
        APP_PACKAGE_MAP.put("mail", "com.google.android.gm");
        APP_PACKAGE_MAP.put("telegram", "org.telegram.messenger");
        APP_PACKAGE_MAP.put("clock", "com.google.android.deskclock");
        APP_PACKAGE_MAP.put("camera", "com.android.camera");
    }

    @PluginMethod
    public void toggleFlashlight(PluginCall call) {
        boolean turnOn = call.getBoolean("on", false);
        try {
            CameraManager cm = (CameraManager) getContext().getSystemService(Context.CAMERA_SERVICE);
            if (cm == null) {
                call.reject("Camera service unavailable.");
                return;
            }
            String torchCameraId = null;
            for (String id : cm.getCameraIdList()) {
                CameraCharacteristics chars = cm.getCameraCharacteristics(id);
                Boolean hasFlash = chars.get(CameraCharacteristics.FLASH_INFO_AVAILABLE);
                Integer facing = chars.get(CameraCharacteristics.LENS_FACING);
                if (Boolean.TRUE.equals(hasFlash)
                    && facing != null
                    && facing == CameraCharacteristics.LENS_FACING_BACK) {
                    torchCameraId = id;
                    break;
                }
            }
            if (torchCameraId == null) {
                call.reject("No rear flashlight found on this device.");
                return;
            }
            cm.setTorchMode(torchCameraId, turnOn);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("on", turnOn);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not toggle flashlight: " + t.getMessage());
        }
    }

    @PluginMethod
    public void setVolume(PluginCall call) {
        double level = call.getDouble("level", 50.0);
        String streamName = call.getString("stream", "music").toLowerCase(Locale.US);
        int streamType = AudioManager.STREAM_MUSIC;
        if ("ring".equals(streamName)) streamType = AudioManager.STREAM_RING;
        else if ("alarm".equals(streamName)) streamType = AudioManager.STREAM_ALARM;

        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                call.reject("Audio service unavailable.");
                return;
            }
            int max = am.getStreamMaxVolume(streamType);
            int clampedPct = (int) Math.max(0, Math.min(100, Math.round(level)));
            int target = Math.round((clampedPct / 100f) * max);
            am.setStreamVolume(streamType, target, AudioManager.FLAG_SHOW_UI);

            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("level", clampedPct);
            ret.put("stream", streamName);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not set volume: " + t.getMessage());
        }
    }

    @PluginMethod
    public void openApp(PluginCall call) {
        String input = call.getString("packageNameOrLabel", "").trim();
        if (input.isEmpty()) {
            call.reject("App name or package is required.");
            return;
        }
        String key = input.toLowerCase(Locale.US);
        if ("settings".equals(key)) {
            Intent settingsIntent = new Intent(Settings.ACTION_SETTINGS);
            settingsIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(settingsIntent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("app", "settings");
            call.resolve(ret);
            return;
        }
        if ("camera".equals(key)) {
            Intent camIntent = new Intent("android.media.action.STILL_IMAGE_CAMERA");
            camIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            try {
                getContext().startActivity(camIntent);
                JSObject ret = new JSObject();
                ret.put("ok", true);
                ret.put("app", "camera");
                call.resolve(ret);
                return;
            } catch (Throwable ignored) {
                // Fall through to package lookup.
            }
        }

        PackageManager pm = getContext().getPackageManager();
        String pkg = APP_PACKAGE_MAP.containsKey(key) ? APP_PACKAGE_MAP.get(key) : input;
        Intent launch = pkg != null ? pm.getLaunchIntentForPackage(pkg) : null;
        if (launch == null) {
            call.reject("App not found or not installed: " + input);
            return;
        }
        launch.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
        getContext().startActivity(launch);
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("packageName", pkg);
        call.resolve(ret);
    }

    @PluginMethod
    public void openSettings(PluginCall call) {
        String section = call.getString("section", "wifi").toLowerCase(Locale.US);
        String action;
        switch (section) {
            case "wifi":
                action = Settings.ACTION_WIFI_SETTINGS;
                break;
            case "bluetooth":
                action = Settings.ACTION_BLUETOOTH_SETTINGS;
                break;
            case "brightness":
                action = Settings.ACTION_DISPLAY_SETTINGS;
                break;
            case "sound":
                action = Settings.ACTION_SOUND_SETTINGS;
                break;
            case "accessibility":
                action = Settings.ACTION_ACCESSIBILITY_SETTINGS;
                break;
            default:
                action = Settings.ACTION_SETTINGS;
                break;
        }
        try {
            Intent intent = new Intent(action);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("section", section);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not open settings: " + t.getMessage());
        }
    }

    @PluginMethod
    public void setTimerOrAlarm(PluginCall call) {
        Integer hour = call.getInt("hour");
        Integer minute = call.getInt("minute");
        Integer seconds = call.getInt("seconds");
        String label = call.getString("label", "Aura Reminder");

        try {
            Intent intent;
            if (seconds != null && seconds > 0 && hour == null) {
                intent = new Intent(AlarmClock.ACTION_SET_TIMER)
                    .putExtra(AlarmClock.EXTRA_LENGTH, seconds)
                    .putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, true);
            } else {
                int h = hour != null ? Math.max(0, Math.min(23, hour)) : 7;
                int m = minute != null ? Math.max(0, Math.min(59, minute)) : 0;
                intent = new Intent(AlarmClock.ACTION_SET_ALARM)
                    .putExtra(AlarmClock.EXTRA_HOUR, h)
                    .putExtra(AlarmClock.EXTRA_MINUTES, m)
                    .putExtra(AlarmClock.EXTRA_MESSAGE, label)
                    .putExtra(AlarmClock.EXTRA_SKIP_UI, false);
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not set alarm/timer: " + t.getMessage());
        }
    }

    @PluginMethod
    public void startBackgroundWakeWord(PluginCall call) {
        if (ContextCompat.checkSelfPermission(getContext(), Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            call.reject("Microphone permission is required for background wake word.");
            return;
        }
        Intent serviceIntent = new Intent(getContext(), AuraWakeWordService.class);
        serviceIntent.setAction(AuraWakeWordService.ACTION_START);
        JSArray phrasesArr = call.getArray("phrases");
        if (phrasesArr != null && phrasesArr.length() > 0) {
            ArrayList<String> list = new ArrayList<>();
            for (int i = 0; i < phrasesArr.length(); i++) {
                try {
                    String item = phrasesArr.getString(i);
                    if (item != null && !item.trim().isEmpty()) list.add(item.trim());
                } catch (Exception ignored) {
                    // Skip invalid entry.
                }
            }
            if (!list.isEmpty()) {
                serviceIntent.putStringArrayListExtra(AuraWakeWordService.EXTRA_PHRASES, list);
            }
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                getContext().startForegroundService(serviceIntent);
            } else {
                getContext().startService(serviceIntent);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            ret.put("running", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not start background service: " + t.getMessage());
        }
    }

    @PluginMethod
    public void stopBackgroundWakeWord(PluginCall call) {
        Intent serviceIntent = new Intent(getContext(), AuraWakeWordService.class);
        serviceIntent.setAction(AuraWakeWordService.ACTION_STOP);
        try {
            getContext().stopService(serviceIntent);
        } catch (Throwable ignored) {
            // Ignore.
        }
        JSObject ret = new JSObject();
        ret.put("ok", true);
        ret.put("running", false);
        call.resolve(ret);
    }

    @PluginMethod
    public void getBackgroundStatus(PluginCall call) {
        Context ctx = getContext();
        PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
        boolean batteryUnrestricted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || (pm != null && pm.isIgnoringBatteryOptimizations(ctx.getPackageName()));
        boolean overlayGranted = Build.VERSION.SDK_INT < Build.VERSION_CODES.M
            || Settings.canDrawOverlays(ctx);
        boolean micGranted = ContextCompat.checkSelfPermission(ctx, Manifest.permission.RECORD_AUDIO)
            == PackageManager.PERMISSION_GRANTED;

        JSObject ret = new JSObject();
        ret.put("batteryUnrestricted", batteryUnrestricted);
        ret.put("overlayGranted", overlayGranted);
        ret.put("micGranted", micGranted);
        ret.put("serviceRunning", AuraWakeWordService.isRunning());
        call.resolve(ret);
    }

    @SuppressLint("BatteryLife")
    @PluginMethod
    public void requestOverlayAndBatteryExemption(PluginCall call) {
        Context ctx = getContext();
        String target = call.getString("target", "both").toLowerCase(Locale.US);
        try {
            if (("battery".equals(target) || "both".equals(target))
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
                if (pm != null && !pm.isIgnoringBatteryOptimizations(ctx.getPackageName())) {
                    Intent batIntent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                    batIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                    batIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    ctx.startActivity(batIntent);
                }
            }
            if (("overlay".equals(target) || "both".equals(target))
                && Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                && !Settings.canDrawOverlays(ctx)) {
                Intent ovIntent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + ctx.getPackageName())
                );
                ovIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(ovIntent);
            }
            if ("mic".equals(target)) {
                Intent appIntent = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                appIntent.setData(Uri.parse("package:" + ctx.getPackageName()));
                appIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                ctx.startActivity(appIntent);
            }
            JSObject ret = new JSObject();
            ret.put("ok", true);
            call.resolve(ret);
        } catch (Throwable t) {
            call.reject("Could not open permission screen: " + t.getMessage());
        }
    }
}
