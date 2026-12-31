package app.aura.life;

import android.Manifest;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.media.AudioManager;
import android.media.ToneGenerator;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;
import android.util.Log;
import androidx.annotation.Nullable;
import androidx.core.app.NotificationCompat;
import androidx.core.content.ContextCompat;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

/**
 * Always-on foreground service (`foregroundServiceType="microphone"`) that listens for
 * Aura wake phrases using Android's native SpeechRecognizer even when the app is minimized
 * or the screen locks. Shows a low-priority persistent notification with a Stop button.
 */
public class AuraWakeWordService extends Service {
    private static final String TAG = "AuraWakeWordService";
    public static final String CHANNEL_ID = "aura_wake_word_channel";
    public static final int NOTIFICATION_ID = 4401;
    public static final String ACTION_START = "app.aura.life.WAKE_START";
    public static final String ACTION_STOP = "app.aura.life.WAKE_STOP";
    public static final String EXTRA_PHRASES = "wake_phrases";
    public static final String EXTRA_WAKE_TRIGGERED = "aura_wake_triggered";
    public static final String EXTRA_WAKE_PHRASE = "aura_wake_phrase";
    public static final String EXTRA_WAKE_COMMAND = "aura_wake_command";

    private static final String PREFS_NAME = "aura_wake_service_prefs";
    private static final String KEY_PHRASES = "custom_phrases";
    private static final long[] ERROR_BACKOFF_MS = new long[] { 500L, 1500L, 3000L, 5000L };
    private static final long SILENCE_RESTART_MS = 220L;
    private static final long COOLDOWN_MS = 1800L;

    private static final String[] DEFAULT_PHRASES = new String[] {
        "hey aura", "hey ora", "hey order", "hey laura", "hey aurora", "hey are a",
        "hey or a", "hey error", "ok aura", "hi aura",
        "i feel the aura", "i feel the order", "i feel the ora", "feel the aura",
        "wake up", "jarvis", "baby"
    };

    private static volatile boolean running = false;

    private Handler mainHandler;
    private SpeechRecognizer recognizer;
    private PowerManager.WakeLock wakeLock;
    private Set<String> activePhrases = new HashSet<>();
    private int errorRetryIndex = 0;
    private long lastTriggerMs = 0L;
    private boolean destroyed = false;
    private boolean isListening = false;

    public static boolean isRunning() {
        return running;
    }

    @Override
    public void onCreate() {
        super.onCreate();
        mainHandler = new Handler(Looper.getMainLooper());
        createNotificationChannel();
        loadSavedPhrases();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent != null && ACTION_STOP.equals(intent.getAction())) {
            stopSelf();
            return START_NOT_STICKY;
        }

        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            Log.w(TAG, "RECORD_AUDIO not granted; stopping wake-word service.");
            stopSelf();
            return START_NOT_STICKY;
        }

        if (intent != null) {
            ArrayList<String> incoming = intent.getStringArrayListExtra(EXTRA_PHRASES);
            if (incoming != null && !incoming.isEmpty()) {
                savePhrases(incoming);
                loadSavedPhrases();
            }
        }

        Notification notification = buildNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Throwable t) {
            Log.e(TAG, "Failed to start foreground microphone service", t);
            stopSelf();
            return START_NOT_STICKY;
        }

        running = true;
        destroyed = false;
        mainHandler.post(this::startListeningInternal);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        destroyed = true;
        running = false;
        mainHandler.removeCallbacksAndMessages(null);
        destroyRecognizer();
        releaseWakeLock();
        super.onDestroy();
    }

    @Nullable
    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void loadSavedPhrases() {
        Set<String> set = new HashSet<>(Arrays.asList(DEFAULT_PHRASES));
        SharedPreferences prefs = getSharedPreferences(PREFS_NAME, MODE_PRIVATE);
        Set<String> custom = prefs.getStringSet(KEY_PHRASES, null);
        if (custom != null) {
            for (String p : custom) {
                String clean = normalize(p);
                if (!clean.isEmpty()) set.add(clean);
            }
        }
        activePhrases = set;
    }

    private void savePhrases(ArrayList<String> incoming) {
        Set<String> cleaned = new HashSet<>();
        for (String p : incoming) {
            String n = normalize(p);
            if (!n.isEmpty()) cleaned.add(n);
        }
        getSharedPreferences(PREFS_NAME, MODE_PRIVATE)
            .edit()
            .putStringSet(KEY_PHRASES, cleaned)
            .apply();
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Aura Background Wake Word",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Keeps Aura listening hands-free for your wake phrase.");
        channel.setShowBadge(false);
        NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (nm != null) nm.createNotificationChannel(channel);
    }

    private Notification buildNotification() {
        Intent openIntent = new Intent(this, MainActivity.class);
        openIntent.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        PendingIntent openPending = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        Intent stopIntent = new Intent(this, AuraWakeWordService.class);
        stopIntent.setAction(ACTION_STOP);
        PendingIntent stopPending = PendingIntent.getService(
            this,
            1,
            stopIntent,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        return new NotificationCompat.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.mipmap.ic_launcher)
            .setContentTitle("Aura is listening hands-free")
            .setContentText("Say \"Hey Aura\" anytime or tap Stop.")
            .setContentIntent(openPending)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setOngoing(true)
            .setSilent(true)
            .addAction(android.R.drawable.ic_menu_close_clear_cancel, "Stop", stopPending)
            .build();
    }

    private void startListeningInternal() {
        if (destroyed || isListening) return;
        if (!SpeechRecognizer.isRecognitionAvailable(this)) {
            Log.w(TAG, "SpeechRecognizer unavailable on this device.");
            return;
        }
        destroyRecognizer();
        try {
            recognizer = SpeechRecognizer.createSpeechRecognizer(this);
            recognizer.setRecognitionListener(listener);

            Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
            intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, "en-IN");
            intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
            intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
            intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, getPackageName());

            isListening = true;
            recognizer.startListening(intent);
        } catch (Throwable t) {
            isListening = false;
            Log.e(TAG, "startListening failed", t);
            scheduleRestart(true);
        }
    }

    private void destroyRecognizer() {
        isListening = false;
        if (recognizer != null) {
            try {
                recognizer.cancel();
                recognizer.destroy();
            } catch (Throwable ignored) {
                // Ignore cleanup error.
            }
            recognizer = null;
        }
    }

    private void scheduleRestart(boolean isError) {
        if (destroyed) return;
        isListening = false;
        mainHandler.removeCallbacks(restartRunnable);
        long delay = SILENCE_RESTART_MS;
        if (isError) {
            int idx = Math.min(errorRetryIndex, ERROR_BACKOFF_MS.length - 1);
            delay = ERROR_BACKOFF_MS[idx];
            errorRetryIndex = Math.min(errorRetryIndex + 1, ERROR_BACKOFF_MS.length - 1);
        }
        mainHandler.postDelayed(restartRunnable, delay);
    }

    private final Runnable restartRunnable = this::startListeningInternal;

    private final RecognitionListener listener = new RecognitionListener() {
        @Override
        public void onReadyForSpeech(Bundle params) {
            errorRetryIndex = 0;
        }

        @Override public void onBeginningOfSpeech() {}
        @Override public void onRmsChanged(float rmsdB) {}
        @Override public void onBufferReceived(byte[] buffer) {}

        @Override
        public void onEndOfSpeech() {
            isListening = false;
        }

        @Override
        public void onError(int error) {
            isListening = false;
            if (error == SpeechRecognizer.ERROR_NO_MATCH
                || error == SpeechRecognizer.ERROR_SPEECH_TIMEOUT) {
                scheduleRestart(false);
            } else {
                scheduleRestart(true);
            }
        }

        @Override
        public void onResults(Bundle results) {
            isListening = false;
            errorRetryIndex = 0;
            checkBundle(results);
            scheduleRestart(false);
        }

        @Override
        public void onPartialResults(Bundle partialResults) {
            errorRetryIndex = 0;
            checkBundle(partialResults);
        }

        @Override public void onEvent(int eventType, Bundle params) {}
    };

    private void checkBundle(@Nullable Bundle bundle) {
        if (bundle == null || destroyed) return;
        ArrayList<String> matches = bundle.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (matches == null || matches.isEmpty()) return;

        long now = System.currentTimeMillis();
        if (now - lastTriggerMs < COOLDOWN_MS) return;

        for (String raw : matches) {
            String clean = normalize(raw);
            if (clean.isEmpty()) continue;
            for (String phrase : activePhrases) {
                int idx = clean.indexOf(phrase);
                if (idx >= 0) {
                    lastTriggerMs = now;
                    String trailing = clean.substring(idx + phrase.length()).trim();
                    onWakeMatched(phrase, trailing);
                    return;
                }
            }
        }
    }

    private void onWakeMatched(String matchedPhrase, String trailingCommand) {
        acquireBriefWakeLock();
        playInstantChime();
        destroyRecognizer();

        Intent launch = new Intent(this, MainActivity.class);
        launch.addFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        launch.putExtra(EXTRA_WAKE_TRIGGERED, true);
        launch.putExtra(EXTRA_WAKE_PHRASE, matchedPhrase);
        if (trailingCommand != null && !trailingCommand.isEmpty()) {
            launch.putExtra(EXTRA_WAKE_COMMAND, trailingCommand);
        }
        try {
            startActivity(launch);
        } catch (Throwable t) {
            Log.e(TAG, "Failed launching MainActivity from wake word", t);
        }

        // Resume background listening calmly after Aura gets focus to handle the turn.
        mainHandler.postDelayed(this::startListeningInternal, 2500L);
    }

    private void acquireBriefWakeLock() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            releaseWakeLock();
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Aura:WakeWordLock");
            wakeLock.acquire(8000L);
        } catch (Throwable ignored) {
            // Best-effort brief wake lock.
        }
    }

    private void releaseWakeLock() {
        if (wakeLock != null) {
            try {
                if (wakeLock.isHeld()) wakeLock.release();
            } catch (Throwable ignored) {
                // Ignore.
            }
            wakeLock = null;
        }
    }

    private void playInstantChime() {
        try {
            ToneGenerator tg = new ToneGenerator(AudioManager.STREAM_NOTIFICATION, 55);
            tg.startTone(ToneGenerator.TONE_PROP_BEEP, 120);
            mainHandler.postDelayed(tg::release, 220L);
        } catch (Throwable ignored) {
            // Ignore audio feedback errors.
        }
    }

    private static String normalize(String raw) {
        if (raw == null) return "";
        return raw.toLowerCase(Locale.US)
            .replaceAll("[^a-z0-9\\s]", " ")
            .replaceAll("\\s+", " ")
            .trim();
    }
}
