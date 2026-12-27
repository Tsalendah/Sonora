package com.tsalendah.sonora;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.drawable.Icon;
import android.media.AudioAttributes;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.media.MediaMetadata;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.IBinder;
import android.os.PowerManager;
import android.os.SystemClock;
import java.io.File;

public class SonoraPlaybackService extends Service {

    public static final String ACTION_UPDATE = "com.tsalendah.sonora.ACTION_PLAYBACK_UPDATE";
    public static final String ACTION_STOP = "com.tsalendah.sonora.ACTION_PLAYBACK_STOP";
    public static final String ACTION_PREV = "com.tsalendah.sonora.ACTION_PLAYBACK_PREV";
    public static final String ACTION_TOGGLE = "com.tsalendah.sonora.ACTION_PLAYBACK_TOGGLE";
    public static final String ACTION_NEXT = "com.tsalendah.sonora.ACTION_PLAYBACK_NEXT";
    public static final String EXTRA_TITLE = "title";
    public static final String EXTRA_ARTIST = "artist";
    public static final String EXTRA_ALBUM = "album";
    public static final String EXTRA_DURATION_MS = "durationMs";
    public static final String EXTRA_POSITION_MS = "positionMs";
    public static final String EXTRA_COVER_PATH = "coverPath";
    public static final String EXTRA_IS_PLAYING = "isPlaying";

    private static final String CHANNEL_ID = "sonora_playback";
    private static final int NOTIFICATION_ID = 1001;
    private static final long WAKELOCK_TIMEOUT_MS = 4L * 60L * 60L * 1000L;

    private final BroadcastReceiver noisyReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (AudioManager.ACTION_AUDIO_BECOMING_NOISY.equals(intent.getAction())) {
                SonoraFolderPlugin.dispatchPlaybackAction("pause");
            }
        }
    };

    private boolean noisyRegistered = false;
    private MediaSession mediaSession;
    private PowerManager.WakeLock wakeLock;
    private AudioManager audioManager;
    private AudioFocusRequest focusRequest;
    private String lastCoverPath;
    private Bitmap lastCoverBitmap;
    private boolean lastIsPlaying = false;
    private long lastPositionMs = 0L;

    @Override
    public void onCreate() {
        super.onCreate();
        ensureChannel();

        try {
            IntentFilter filter = new IntentFilter(AudioManager.ACTION_AUDIO_BECOMING_NOISY);
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                registerReceiver(noisyReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(noisyReceiver, filter);
            }
            noisyRegistered = true;
        } catch (Exception ignored) {
        }

        mediaSession = new MediaSession(this, "SonoraPlayback");
        mediaSession.setCallback(new MediaSession.Callback() {
            @Override
            public void onPlay() {
                SonoraFolderPlugin.dispatchPlaybackAction("play");
            }

            @Override
            public void onPause() {
                SonoraFolderPlugin.dispatchPlaybackAction("pause");
            }

            @Override
            public void onSkipToNext() {
                SonoraFolderPlugin.dispatchPlaybackAction("next");
            }

            @Override
            public void onSkipToPrevious() {
                SonoraFolderPlugin.dispatchPlaybackAction("prev");
            }

            @Override
            public void onSeekTo(long pos) {
                lastPositionMs = Math.max(0L, pos);
                updateSessionPlaybackState(lastIsPlaying, lastPositionMs);
                SonoraFolderPlugin.dispatchSeek(lastPositionMs);
            }

            @Override
            public void onStop() {
                SonoraFolderPlugin.dispatchPlaybackAction("pause");
            }
        });
        mediaSession.setActive(true);

        PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
        if (pm != null) {
            wakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "Sonora:Playback");
            wakeLock.setReferenceCounted(false);
        }

        audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        if (audioManager != null) {
            AudioAttributes attrs = new AudioAttributes.Builder()
                .setUsage(AudioAttributes.USAGE_MEDIA)
                .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                .build();
            focusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN)
                .setAudioAttributes(attrs)
                .setOnAudioFocusChangeListener(change -> {
                    if (
                        change == AudioManager.AUDIOFOCUS_LOSS ||
                        change == AudioManager.AUDIOFOCUS_LOSS_TRANSIENT
                    ) {
                        SonoraFolderPlugin.dispatchPlaybackAction("pause");
                    }
                })
                .build();
        }
    }

    @Override
    public void onDestroy() {
        releaseWakeLock();
        abandonAudioFocus();
        if (noisyRegistered) {
            try {
                unregisterReceiver(noisyReceiver);
            } catch (Exception ignored) {
            }
            noisyRegistered = false;
        }
        if (mediaSession != null) {
            try {
                mediaSession.setActive(false);
                mediaSession.release();
            } catch (Exception ignored) {
            }
            mediaSession = null;
        }
        recycleCoverBitmap();
        super.onDestroy();
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP.equals(intent.getAction())) {
            releaseWakeLock();
            abandonAudioFocus();
            stopForeground(STOP_FOREGROUND_REMOVE);
            stopSelf();
            return START_NOT_STICKY;
        }

        String action = intent.getAction();
        if (ACTION_PREV.equals(action)) {
            SonoraFolderPlugin.dispatchPlaybackAction("prev");
            return START_NOT_STICKY;
        }
        if (ACTION_TOGGLE.equals(action)) {
            SonoraFolderPlugin.dispatchPlaybackAction("toggle");
            return START_NOT_STICKY;
        }
        if (ACTION_NEXT.equals(action)) {
            SonoraFolderPlugin.dispatchPlaybackAction("next");
            return START_NOT_STICKY;
        }

        String title = intent.getStringExtra(EXTRA_TITLE);
        String artist = intent.getStringExtra(EXTRA_ARTIST);
        String album = intent.getStringExtra(EXTRA_ALBUM);
        long durationMs = intent.getLongExtra(EXTRA_DURATION_MS, 0L);
        long positionMs = Math.max(0L, intent.getLongExtra(EXTRA_POSITION_MS, 0L));
        String coverPath = intent.getStringExtra(EXTRA_COVER_PATH);
        boolean isPlaying = intent.getBooleanExtra(EXTRA_IS_PLAYING, true);
        lastIsPlaying = isPlaying;
        lastPositionMs = positionMs;

        if (title == null || title.trim().isEmpty()) title = "Sonora";
        if (artist == null || artist.trim().isEmpty()) {
            artist = isPlaying ? "Playing local audio" : "Paused";
        }

        Bitmap coverBitmap = loadCoverBitmap(coverPath);

        if (isPlaying) {
            acquireWakeLock();
            requestAudioFocus();
        } else {
            releaseWakeLock();
        }

        if (mediaSession != null) {
            mediaSession.setActive(true);
            MediaMetadata.Builder metaBuilder = new MediaMetadata.Builder()
                .putString(MediaMetadata.METADATA_KEY_TITLE, title)
                .putString(MediaMetadata.METADATA_KEY_ARTIST, artist);
            if (album != null && !album.trim().isEmpty()) {
                metaBuilder.putString(MediaMetadata.METADATA_KEY_ALBUM, album.trim());
            }
            if (durationMs > 0) {
                metaBuilder.putLong(MediaMetadata.METADATA_KEY_DURATION, durationMs);
            }
            if (coverBitmap != null) {
                metaBuilder.putBitmap(MediaMetadata.METADATA_KEY_ALBUM_ART, coverBitmap);
            }
            mediaSession.setMetadata(metaBuilder.build());
            updateSessionPlaybackState(isPlaying, positionMs);
        }

        Intent openApp = new Intent(this, MainActivity.class);
        openApp.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        PendingIntent contentIntent = PendingIntent.getActivity(
            this,
            0,
            openApp,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );

        PendingIntent prevIntent = serviceActionIntent(ACTION_PREV, 1);
        PendingIntent toggleIntent = serviceActionIntent(ACTION_TOGGLE, 2);
        PendingIntent nextIntent = serviceActionIntent(ACTION_NEXT, 3);

        Notification.Builder builder = new Notification.Builder(this, CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_sonora)
            .setContentTitle(title)
            .setContentText(artist)
            .setOngoing(isPlaying)
            .setOnlyAlertOnce(true)
            .setCategory(Notification.CATEGORY_TRANSPORT)
            .setVisibility(Notification.VISIBILITY_PUBLIC)
            .setContentIntent(contentIntent)
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_previous),
                    "Previous",
                    prevIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(
                        this,
                        isPlaying ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play
                    ),
                    isPlaying ? "Pause" : "Play",
                    toggleIntent
                ).build()
            )
            .addAction(
                new Notification.Action.Builder(
                    Icon.createWithResource(this, android.R.drawable.ic_media_next),
                    "Next",
                    nextIntent
                ).build()
            );

        if (album != null && !album.trim().isEmpty()) {
            builder.setSubText(album.trim());
        }
        if (coverBitmap != null) {
            builder.setLargeIcon(coverBitmap);
        }
        if (mediaSession != null) {
            builder.setStyle(
                new Notification.MediaStyle()
                    .setMediaSession(mediaSession.getSessionToken())
                    .setShowActionsInCompactView(0, 1, 2)
            );
        }

        Notification notification = builder.build();

        if (isPlaying) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(
                    NOTIFICATION_ID,
                    notification,
                    ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK
                );
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } else {
            stopForeground(STOP_FOREGROUND_DETACH);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.notify(NOTIFICATION_ID, notification);
            }
        }

        return START_NOT_STICKY;
    }

    private void updateSessionPlaybackState(boolean isPlaying, long positionMs) {
        if (mediaSession == null) return;
        long actions =
            PlaybackState.ACTION_PLAY |
            PlaybackState.ACTION_PAUSE |
            PlaybackState.ACTION_PLAY_PAUSE |
            PlaybackState.ACTION_SKIP_TO_PREVIOUS |
            PlaybackState.ACTION_SKIP_TO_NEXT |
            PlaybackState.ACTION_SEEK_TO |
            PlaybackState.ACTION_STOP;
        PlaybackState state = new PlaybackState.Builder()
            .setActions(actions)
            .setState(
                isPlaying ? PlaybackState.STATE_PLAYING : PlaybackState.STATE_PAUSED,
                Math.max(0L, positionMs),
                isPlaying ? 1.0f : 0.0f,
                SystemClock.elapsedRealtime()
            )
            .build();
        mediaSession.setPlaybackState(state);
    }

    private Bitmap loadCoverBitmap(String coverPath) {
        if (coverPath == null || coverPath.isEmpty()) {
            recycleCoverBitmap();
            return null;
        }
        if (coverPath.equals(lastCoverPath) && lastCoverBitmap != null && !lastCoverBitmap.isRecycled()) {
            return lastCoverBitmap;
        }
        recycleCoverBitmap();
        try {
            File file = new File(coverPath);
            if (!file.exists()) return null;
            Bitmap decoded = BitmapFactory.decodeFile(file.getAbsolutePath());
            if (decoded != null) {
                lastCoverPath = coverPath;
                lastCoverBitmap = decoded;
            }
            return decoded;
        } catch (Throwable ignored) {
            return null;
        }
    }

    private void recycleCoverBitmap() {
        lastCoverPath = null;
        if (lastCoverBitmap != null) {
            if (!lastCoverBitmap.isRecycled()) {
                lastCoverBitmap.recycle();
            }
            lastCoverBitmap = null;
        }
    }

    private void acquireWakeLock() {
        try {
            if (wakeLock != null && !wakeLock.isHeld()) {
                wakeLock.acquire(WAKELOCK_TIMEOUT_MS);
            }
        } catch (Exception ignored) {
        }
    }

    private void releaseWakeLock() {
        try {
            if (wakeLock != null && wakeLock.isHeld()) {
                wakeLock.release();
            }
        } catch (Exception ignored) {
        }
    }

    private void requestAudioFocus() {
        try {
            if (audioManager != null && focusRequest != null) {
                audioManager.requestAudioFocus(focusRequest);
            }
        } catch (Exception ignored) {
        }
    }

    private void abandonAudioFocus() {
        try {
            if (audioManager != null && focusRequest != null) {
                audioManager.abandonAudioFocusRequest(focusRequest);
            }
        } catch (Exception ignored) {
        }
    }

    private PendingIntent serviceActionIntent(String action, int requestCode) {
        Intent intent = new Intent(this, SonoraPlaybackService.class);
        intent.setAction(action);
        return PendingIntent.getService(
            this,
            requestCode,
            intent,
            PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureChannel() {
        NotificationManager manager = getSystemService(NotificationManager.class);
        if (manager == null || manager.getNotificationChannel(CHANNEL_ID) != null) return;
        NotificationChannel channel = new NotificationChannel(
            CHANNEL_ID,
            "Playback",
            NotificationManager.IMPORTANCE_LOW
        );
        channel.setDescription("Keeps audio playing while the screen is off");
        channel.setSound(null, null);
        channel.enableVibration(false);
        channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
        manager.createNotificationChannel(channel);
    }
}
