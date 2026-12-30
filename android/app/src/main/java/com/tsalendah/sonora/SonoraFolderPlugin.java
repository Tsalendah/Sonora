package com.tsalendah.sonora;

import android.Manifest;
import android.app.Activity;
import android.content.BroadcastReceiver;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.content.pm.PackageInfo;
import android.content.pm.PackageManager;
import android.database.Cursor;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.media.AudioManager;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.SystemClock;
import android.provider.DocumentsContract;
import android.provider.OpenableColumns;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.activity.result.ActivityResult;
import androidx.core.app.ActivityCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URI;
import java.net.URL;
import java.net.URISyntaxException;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashMap;
import java.util.HashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.atomic.AtomicLong;
import java.util.regex.Matcher;
import java.util.regex.Pattern;
import org.json.JSONArray;
import org.json.JSONObject;

@CapacitorPlugin(name = "SonoraFolder")
public class SonoraFolderPlugin extends Plugin {

    public static final String MEDIA_PREFIX = "/__sonora_media__/";
    public static final String COVER_PREFIX = "/__sonora_cover__/";

    private static final String PREFS_NAME = "sonora_folders";
    private static final String PREF_TREE_URIS = "tree_uris";
    private static final String COVER_DIR_NAME = "sonora_covers";
    private static final String META_CACHE_FILE = "sonora_meta_cache.json";
    private static final String GITHUB_LATEST_RELEASE_URL =
        "https://api.github.com/repos/Tsalendah/Sonora/releases/latest";
    private static final String GITHUB_RELEASES_PAGE =
        "https://github.com/Tsalendah/Sonora/releases/latest";
    private static final Pattern APK_VERSION_PATTERN =
        Pattern.compile("sonora-v([0-9]+(?:\\.[0-9]+)*)\\.apk", Pattern.CASE_INSENSITIVE);
    private static final Pattern GENERIC_VERSION_PATTERN =
        Pattern.compile("v?([0-9]+(?:\\.[0-9]+)+)");
    private static final int MAX_SCAN_DEPTH = 8;
    private static final int META_BATCH_SIZE = 8;
    private static final int MAX_COVER_PX = 256;
    private static final int COVER_JPEG_QUALITY = 82;
    private static final long MAX_LRC_BYTES = 512 * 1024;
    public static final int REQ_POST_NOTIFICATIONS = 4021;

    private static final Set<String> AUDIO_EXTENSIONS = new HashSet<>(
        Arrays.asList("flac", "mp3", "wav", "m4a", "ogg", "opus", "aac")
    );

    private static final ConcurrentHashMap<String, MediaEntry> MEDIA_MAP = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, File> COVER_MAP = new ConcurrentHashMap<>();
    private static final Set<String> IN_FLIGHT_META = ConcurrentHashMap.newKeySet();
    private static volatile SonoraFolderPlugin activeInstance;
    private static volatile Intent lastPlaybackIntent;
    private static volatile Uri pendingOpenAudioUri;
    private static volatile String pendingOpenAudioMime;
    private static final Object openAudioLock = new Object();

    private final ExecutorService executor = Executors.newSingleThreadExecutor();
    private final ExecutorService metaExecutor = Executors.newSingleThreadExecutor();
    private final Object cacheLock = new Object();
    private final AtomicLong clearGeneration = new AtomicLong(0);
    private boolean askedNotificationPermission = false;
    private BroadcastReceiver volumeReceiver = null;
    private volatile int lastKnownVolume = -1;
    private volatile long lastAppVolumeSetAt = 0L;
    private static final long APP_VOLUME_ECHO_GUARD_MS = 250L;

    @Override
    public void load() {
        super.load();
        activeInstance = this;
        registerVolumeReceiver();
        final Context ctx = getContext().getApplicationContext();
        try {
            executor.execute(() -> {
                File extBase = ctx.getExternalFilesDir(null);
                if (extBase != null) deleteOldApks(new File(extBase, "updates"), null);
                deleteOldApks(new File(ctx.getFilesDir(), "updates"), null);
            });
        } catch (RejectedExecutionException ignored) {
        }
    }

    private static void deleteOldApks(File dir, String keepFileName) {
        if (dir == null || !dir.isDirectory()) return;
        File[] files = dir.listFiles();
        if (files == null) return;
        for (File f : files) {
            if (!f.isFile()) continue;
            String name = f.getName();
            if (!name.toLowerCase(Locale.ROOT).endsWith(".apk")) continue;
            if (keepFileName != null && name.equalsIgnoreCase(keepFileName)) continue;
            //noinspection ResultOfMethodCallIgnored
            f.delete();
        }
    }

    private void registerVolumeReceiver() {
        if (volumeReceiver != null) return;
        try {
            Context ctx = getContext().getApplicationContext();
            AudioManager initAm = (AudioManager) ctx.getSystemService(Context.AUDIO_SERVICE);
            if (initAm != null) {
                lastKnownVolume = initAm.getStreamVolume(AudioManager.STREAM_MUSIC);
            }
            volumeReceiver = new BroadcastReceiver() {
                @Override
                public void onReceive(Context context, Intent intent) {
                    if (!"android.media.VOLUME_CHANGED_ACTION".equals(intent.getAction())) return;
                    int streamType = intent.getIntExtra(
                        "android.media.EXTRA_VOLUME_STREAM_TYPE",
                        AudioManager.STREAM_MUSIC
                    );
                    if (streamType != AudioManager.STREAM_MUSIC) return;
                    AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
                    if (am == null) return;
                    int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
                    int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
                    if (max <= 0) return;
                    if (lastKnownVolume == cur) return;
                    if (SystemClock.elapsedRealtime() - lastAppVolumeSetAt < APP_VOLUME_ECHO_GUARD_MS) {
                        lastKnownVolume = cur;
                        return;
                    }
                    lastKnownVolume = cur;
                    double frac = (double) cur / (double) max;
                    JSObject data = new JSObject();
                    data.put("volume", frac);
                    notifyListeners("volumeChanged", data);
                }
            };
            IntentFilter filter = new IntentFilter("android.media.VOLUME_CHANGED_ACTION");
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
                ctx.registerReceiver(volumeReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                ctx.registerReceiver(volumeReceiver, filter);
            }
        } catch (Throwable ignored) {
            volumeReceiver = null;
        }
    }

    private void unregisterVolumeReceiver() {
        if (volumeReceiver == null) return;
        try {
            getContext().getApplicationContext().unregisterReceiver(volumeReceiver);
        } catch (Throwable ignored) {
        }
        volumeReceiver = null;
    }

    @Override
    protected void handleOnDestroy() {
        unregisterVolumeReceiver();
        if (activeInstance == this) {
            activeInstance = null;
        }
        clearGeneration.incrementAndGet();
        IN_FLIGHT_META.clear();
        executor.shutdownNow();
        metaExecutor.shutdownNow();
        super.handleOnDestroy();
    }

    public static void dispatchPlaybackAction(String action) {
        SonoraFolderPlugin plugin = activeInstance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", action);
        plugin.notifyListeners("playbackAction", data);
    }

    public static void dispatchSeek(long positionMs) {
        SonoraFolderPlugin plugin = activeInstance;
        if (plugin == null) return;
        JSObject data = new JSObject();
        data.put("action", "seek");
        data.put("positionMs", Math.max(0L, positionMs));
        plugin.notifyListeners("playbackAction", data);
    }

    public static boolean dispatchBackButton() {
        SonoraFolderPlugin plugin = activeInstance;
        if (plugin == null || !plugin.hasListeners("backButton")) return false;
        plugin.notifyListeners("backButton", new JSObject());
        return true;
    }

    public static void handleOpenIntent(Intent intent) {
        if (intent == null || !Intent.ACTION_VIEW.equals(intent.getAction())) return;
        if ((intent.getFlags() & Intent.FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY) != 0) return;
        Uri uri = intent.getData();
        if (uri == null) return;
        String scheme = uri.getScheme();
        if (!"content".equalsIgnoreCase(scheme) && !"file".equalsIgnoreCase(scheme)) return;

        String mime = intent.getType();
        SonoraFolderPlugin plugin = activeInstance;
        if (plugin != null && plugin.hasListeners("openAudioTrack")) {
            plugin.resolveAndEmitOpenAudio(uri, mime);
        } else {
            synchronized (openAudioLock) {
                pendingOpenAudioUri = uri;
                pendingOpenAudioMime = mime;
            }
        }
    }

    @PluginMethod
    public void consumePendingOpenAudio(PluginCall call) {
        final Uri uri;
        final String mime;
        synchronized (openAudioLock) {
            uri = pendingOpenAudioUri;
            mime = pendingOpenAudioMime;
            pendingOpenAudioUri = null;
            pendingOpenAudioMime = null;
        }
        if (uri == null) {
            JSObject res = new JSObject();
            res.put("found", false);
            call.resolve(res);
            return;
        }
        final Context ctx = getContext().getApplicationContext();
        try {
            executor.execute(() -> {
                JSObject item = buildOpenAudioTrack(ctx, uri, mime);
                JSObject res = new JSObject();
                if (item != null) {
                    res.put("found", true);
                    res.put("track", item);
                } else {
                    res.put("found", false);
                }
                call.resolve(res);
            });
        } catch (RejectedExecutionException ignored) {
            JSObject res = new JSObject();
            res.put("found", false);
            call.resolve(res);
        }
    }

    private void resolveAndEmitOpenAudio(Uri uri, String intentMime) {
        final Context ctx = getContext().getApplicationContext();
        try {
            executor.execute(() -> {
                JSObject item = buildOpenAudioTrack(ctx, uri, intentMime);
                if (item != null) {
                    JSObject payload = new JSObject();
                    payload.put("track", item);
                    notifyListeners("openAudioTrack", payload);
                }
            });
        } catch (RejectedExecutionException ignored) {
        }
    }

    private JSObject buildOpenAudioTrack(Context ctx, Uri uri, String intentMime) {
        ContentResolver resolver = ctx.getContentResolver();
        String fileName = null;
        long size = 0L;

        if ("content".equalsIgnoreCase(uri.getScheme())) {
            try {
                String[] proj = new String[] {
                    OpenableColumns.DISPLAY_NAME,
                    OpenableColumns.SIZE
                };
                try (Cursor cursor = resolver.query(uri, proj, null, null, null)) {
                    if (cursor != null && cursor.moveToFirst()) {
                        int nameIdx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                        int sizeIdx = cursor.getColumnIndex(OpenableColumns.SIZE);
                        if (nameIdx >= 0 && !cursor.isNull(nameIdx)) {
                            fileName = cursor.getString(nameIdx);
                        }
                        if (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) {
                            size = cursor.getLong(sizeIdx);
                        }
                    }
                }
            } catch (Throwable ignored) {
            }
            if (size <= 0L) {
                try (ParcelFileDescriptor pfd = resolver.openFileDescriptor(uri, "r")) {
                    if (pfd != null) {
                        long st = pfd.getStatSize();
                        if (st > 0L) size = st;
                    }
                } catch (Throwable ignored) {
                }
            }
        } else if ("file".equalsIgnoreCase(uri.getScheme()) && uri.getPath() != null) {
            File f = new File(uri.getPath());
            fileName = f.getName();
            if (f.exists()) size = f.length();
        }

        if (fileName == null || fileName.trim().isEmpty()) {
            String seg = uri.getLastPathSegment();
            fileName = (seg != null && !seg.trim().isEmpty()) ? seg.trim() : "audio_track";
            int slash = fileName.lastIndexOf('/');
            if (slash >= 0) fileName = fileName.substring(slash + 1);
            int colon = fileName.lastIndexOf(':');
            if (colon >= 0) fileName = fileName.substring(colon + 1);
        }

        String ext = getExtension(fileName);
        String resolvedMime = resolveAudioMime(ext, intentMime);
        if (!isSupportedAudio(ext, resolvedMime)) {
            if (intentMime != null && (intentMime.toLowerCase(Locale.ROOT).contains("flac")
                || intentMime.toLowerCase(Locale.ROOT).contains("ogg"))) {
                resolvedMime = intentMime;
            } else {
                return null;
            }
        }

        String id = sha256Hex(fileName.toLowerCase(Locale.ROOT) + "::" + size).substring(0, 24);
        MEDIA_MAP.put(id, new MediaEntry(uri, resolvedMime, size));

        JSObject item = new JSObject();
        item.put("fileName", fileName);
        item.put("size", size);
        item.put("url", MEDIA_PREFIX + id);

        File coverDir = new File(ctx.getCacheDir(), COVER_DIR_NAME);
        if (!coverDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            coverDir.mkdirs();
        }
        extractAndAttachMetadata(resolver, coverDir, uri, item);
        return item;
    }

    @PluginMethod
    public void setSystemVolume(PluginCall call) {
        Double vol = call.getDouble("volume");
        if (vol == null) {
            call.reject("volume is required");
            return;
        }
        double v = Math.max(0.0, Math.min(1.0, vol));
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                call.reject("AudioManager unavailable");
                return;
            }
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            if (max <= 0) {
                call.resolve();
                return;
            }
            int target = (int) Math.round(v * max);
            int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
            lastKnownVolume = target;
            lastAppVolumeSetAt = SystemClock.elapsedRealtime();
            if (cur != target) {
                am.setStreamVolume(AudioManager.STREAM_MUSIC, target, 0);
            }
            call.resolve();
        } catch (Throwable t) {
            call.reject("Could not set system volume: " + t.getMessage());
        }
    }

    @PluginMethod
    public void getSystemVolume(PluginCall call) {
        try {
            AudioManager am = (AudioManager) getContext().getSystemService(Context.AUDIO_SERVICE);
            if (am == null) {
                call.reject("AudioManager unavailable");
                return;
            }
            int max = am.getStreamMaxVolume(AudioManager.STREAM_MUSIC);
            int cur = am.getStreamVolume(AudioManager.STREAM_MUSIC);
            lastKnownVolume = cur;
            JSObject res = new JSObject();
            res.put("volume", max > 0 ? (double) cur / (double) max : 0.0);
            call.resolve(res);
        } catch (Throwable t) {
            call.reject("Could not read system volume: " + t.getMessage());
        }
    }

    @PluginMethod
    public void minimizeApp(PluginCall call) {
        Activity activity = getActivity();
        if (activity != null) {
            activity.runOnUiThread(() -> activity.moveTaskToBack(true));
        }
        call.resolve();
    }

    public static void repostLastPlaybackState(Context ctx) {
        Intent saved = lastPlaybackIntent;
        if (saved == null || ctx == null) return;
        Context appCtx = ctx.getApplicationContext();
        Intent svc = new Intent(saved);
        if (SonoraPlaybackService.updateIfRunning(svc)) {
            return;
        }
        boolean isPlaying = svc.getBooleanExtra(SonoraPlaybackService.EXTRA_IS_PLAYING, false);
        try {
            if (isPlaying) {
                ContextCompat.startForegroundService(appCtx, svc);
            } else {
                appCtx.startService(svc);
            }
        } catch (Exception ignored) {
            try {
                appCtx.startService(svc);
            } catch (Exception alsoIgnored) {
            }
        }
    }

    private static final class MediaEntry {
        final Uri uri;
        final String mimeType;
        final long size;

        MediaEntry(Uri uri, String mimeType, long size) {
            this.uri = uri;
            this.mimeType = mimeType;
            this.size = size;
        }
    }

    private static final class CacheState {
        final File file;
        final JSONObject root;
        boolean dirty = false;

        CacheState(File file, JSONObject root) {
            this.file = file;
            this.root = root;
        }
    }

    private static final class PendingMeta {
        final String id;
        final String fileName;
        final long size;
        final Uri docUri;

        PendingMeta(String id, String fileName, long size, Uri docUri) {
            this.id = id;
            this.fileName = fileName;
            this.size = size;
            this.docUri = docUri;
        }
    }

    private static final class ScanOutcome {
        final JSObject payload;
        final List<PendingMeta> pending;

        ScanOutcome(JSObject payload, List<PendingMeta> pending) {
            this.payload = payload;
            this.pending = pending;
        }
    }

    private static final class PfdInputStream extends InputStream {
        private static final int READ_AHEAD_BYTES = 65536;

        private final FileInputStream fis;
        private final ParcelFileDescriptor pfd;
        private final long limit;
        private final byte[] buf = new byte[READ_AHEAD_BYTES];
        private int bufPos = 0;
        private int bufLen = 0;
        private long pos = 0;

        PfdInputStream(FileInputStream fis, ParcelFileDescriptor pfd, long limit) {
            this.fis = fis;
            this.pfd = pfd;
            this.limit = limit;
        }

        private int refill() throws IOException {
            long remaining = limit - pos;
            if (remaining <= 0) return -1;
            int maxFill = (int) Math.min(READ_AHEAD_BYTES, remaining);
            int filled = fis.read(buf, 0, maxFill);
            if (filled <= 0) return -1;
            bufPos = 0;
            bufLen = filled;
            return filled;
        }

        @Override
        public int read() throws IOException {
            if (pos >= limit) return -1;
            if (bufPos >= bufLen && refill() <= 0) return -1;
            pos++;
            return buf[bufPos++] & 0xff;
        }

        @Override
        public int read(byte[] buffer, int off, int len) throws IOException {
            long remaining = limit - pos;
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            if (bufPos < bufLen) {
                int n = Math.min(toRead, bufLen - bufPos);
                System.arraycopy(buf, bufPos, buffer, off, n);
                bufPos += n;
                pos += n;
                return n;
            }
            if (toRead >= READ_AHEAD_BYTES) {
                int n = fis.read(buffer, off, toRead);
                if (n > 0) pos += n;
                return n;
            }
            if (refill() <= 0) return -1;
            int n = Math.min(toRead, bufLen);
            System.arraycopy(buf, 0, buffer, off, n);
            bufPos = n;
            pos += n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            long remaining = limit - pos;
            if (remaining <= 0 || n <= 0) return 0;
            long toSkip = Math.min(n, remaining);
            int buffered = bufLen - bufPos;
            if (toSkip <= buffered) {
                bufPos += (int) toSkip;
                pos += toSkip;
                return toSkip;
            }
            bufPos = 0;
            bufLen = 0;
            long target = pos + toSkip;
            try {
                fis.getChannel().position(target);
                pos = target;
                return toSkip;
            } catch (IOException ignored) {
                long skipped = fis.skip(toSkip - buffered);
                long total = buffered + Math.max(0L, skipped);
                pos += total;
                return total;
            }
        }

        @Override
        public int available() throws IOException {
            long remaining = limit - pos;
            if (remaining <= 0) return 0;
            return (int) Math.min(remaining, Integer.MAX_VALUE);
        }

        @Override
        public void close() throws IOException {
            IOException firstError = null;
            try {
                fis.close();
            } catch (IOException e) {
                firstError = e;
            }
            try {
                pfd.close();
            } catch (IOException e) {
                if (firstError == null) firstError = e;
            }
            if (firstError != null) throw firstError;
        }
    }

    @PluginMethod
    public void pickFolder(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT_TREE);
        intent.addFlags(
            Intent.FLAG_GRANT_READ_URI_PERMISSION |
            Intent.FLAG_GRANT_WRITE_URI_PERMISSION |
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
            Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleFolderPicked");
    }

    @ActivityCallback
    private void handleFolderPicked(PluginCall call, ActivityResult result) {
        if (result == null || result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            if (call != null) {
                JSObject res = new JSObject();
                res.put("cancelled", true);
                res.put("tracks", new JSArray());
                res.put("lyrics", new JSArray());
                call.resolve(res);
            }
            return;
        }

        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            if (call != null) {
                JSObject res = new JSObject();
                res.put("cancelled", true);
                res.put("tracks", new JSArray());
                res.put("lyrics", new JSArray());
                call.resolve(res);
            }
            return;
        }

        Context ctx = getContext().getApplicationContext();
        try {
            ctx.getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_GRANT_WRITE_URI_PERMISSION
            );
        } catch (SecurityException ignored) {
            try {
                ctx.getContentResolver().takePersistableUriPermission(
                    treeUri,
                    Intent.FLAG_GRANT_READ_URI_PERMISSION
                );
            } catch (SecurityException alsoIgnored) {
                // Some document providers only grant temporary read access for the current session.
            }
        }

        saveTreeUri(ctx, treeUri.toString());

        long myClearGen = clearGeneration.get();
        executor.execute(() -> {
            try {
                ScanOutcome outcome = scanTreeUrisFast(ctx, Arrays.asList(treeUri));
                if (call != null) {
                    call.resolve(outcome.payload);
                } else {
                    notifyListeners("folderImported", outcome.payload);
                }
                if (!outcome.pending.isEmpty()) {
                    enqueueMetadataEnrichment(ctx, outcome.pending, myClearGen);
                }
            } catch (Throwable t) {
                if (call != null) {
                    call.reject("Failed to scan selected folder: " + t.getMessage());
                }
            }
        });
    }

    @PluginMethod
    public void restoreSavedFolders(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> saved = new HashSet<>(prefs.getStringSet(PREF_TREE_URIS, new HashSet<>()));
        if (saved.isEmpty()) {
            JSObject res = new JSObject();
            res.put("cancelled", false);
            res.put("tracks", new JSArray());
            res.put("lyrics", new JSArray());
            call.resolve(res);
            return;
        }

        Set<String> persisted = new HashSet<>();
        for (UriPermission perm : ctx.getContentResolver().getPersistedUriPermissions()) {
            if (perm.isReadPermission() && perm.getUri() != null) {
                persisted.add(perm.getUri().toString());
            }
        }

        List<Uri> validUris = new ArrayList<>();
        Set<String> retained = new HashSet<>();
        for (String uriStr : saved) {
            if (persisted.contains(uriStr)) {
                retained.add(uriStr);
                validUris.add(Uri.parse(uriStr));
            }
        }

        if (retained.size() != saved.size()) {
            prefs.edit().putStringSet(PREF_TREE_URIS, retained).apply();
        }

        if (validUris.isEmpty()) {
            JSObject res = new JSObject();
            res.put("cancelled", false);
            res.put("tracks", new JSArray());
            res.put("lyrics", new JSArray());
            call.resolve(res);
            return;
        }

        long myClearGen = clearGeneration.get();
        executor.execute(() -> {
            try {
                ScanOutcome outcome = scanTreeUrisFast(ctx, validUris);
                call.resolve(outcome.payload);
                if (!outcome.pending.isEmpty()) {
                    enqueueMetadataEnrichment(ctx, outcome.pending, myClearGen);
                }
            } catch (Throwable t) {
                call.reject("Failed to restore saved folders: " + t.getMessage());
            }
        });
    }

    @PluginMethod
    public void deleteTrack(PluginCall call) {
        String mediaUrl = call.getString("url");
        if (mediaUrl != null && !mediaUrl.startsWith(MEDIA_PREFIX)) {
            int idx = mediaUrl.indexOf(MEDIA_PREFIX);
            if (idx >= 0) {
                mediaUrl = mediaUrl.substring(idx);
            }
        }
        if (mediaUrl == null || mediaUrl.isEmpty() || !mediaUrl.startsWith(MEDIA_PREFIX)) {
            call.reject("url must be a Sonora media url");
            return;
        }
        final String id = mediaUrl.substring(MEDIA_PREFIX.length());
        final MediaEntry entry = MEDIA_MAP.get(id);
        if (entry == null) {
            call.reject("Track is not loaded in this session");
            return;
        }
        final Context appCtx = getContext().getApplicationContext();
        executor.execute(() -> {
            boolean deleted = false;
            boolean permissionDenied = false;
            String error = null;
            try {
                final Uri uri = entry.uri;
                if (DocumentsContract.isDocumentUri(appCtx, uri)) {
                    deleted = DocumentsContract.deleteDocument(appCtx.getContentResolver(), uri);
                } else {
                    String path = uri.getPath();
                    deleted = "file".equals(uri.getScheme()) && path != null && new File(path).delete();
                }
            } catch (SecurityException se) {
                permissionDenied = true;
                error = se.getMessage() != null ? se.getMessage() : "SecurityException";
            } catch (Throwable t) {
                error = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            }
            if (!deleted && !permissionDenied && DocumentsContract.isDocumentUri(appCtx, entry.uri)) {
                boolean hasAnyWrite = false;
                for (UriPermission perm : appCtx.getContentResolver().getPersistedUriPermissions()) {
                    if (perm.isWritePermission()) {
                        hasAnyWrite = true;
                        break;
                    }
                }
                if (!hasAnyWrite) {
                    permissionDenied = true;
                }
            }
            if (deleted) {
                MEDIA_MAP.remove(id);
            }
            JSObject res = new JSObject();
            res.put("ok", deleted);
            if (error != null) res.put("error", error);
            if (deleted) {
                call.resolve(res);
            } else {
                String prefix = permissionDenied ? "PERMISSION_DENIED: " : "Could not delete file: ";
                call.reject(prefix + (error != null ? error : "unknown"));
            }
        });
    }

    @PluginMethod
    public void clearSavedFolders(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        clearGeneration.incrementAndGet();
        IN_FLIGHT_META.clear();
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(PREF_TREE_URIS)
            .apply();
        MEDIA_MAP.clear();
        COVER_MAP.clear();
        lastPlaybackIntent = null;

        synchronized (cacheLock) {
            File coverDir = new File(ctx.getCacheDir(), COVER_DIR_NAME);
            if (coverDir.exists() && coverDir.isDirectory()) {
                File[] files = coverDir.listFiles();
                if (files != null) {
                    for (File f : files) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }

            File cacheFile = new File(ctx.getCacheDir(), META_CACHE_FILE);
            if (cacheFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                cacheFile.delete();
            }

            File tempCacheFile = new File(ctx.getCacheDir(), META_CACHE_FILE + ".tmp");
            if (tempCacheFile.exists()) {
                //noinspection ResultOfMethodCallIgnored
                tempCacheFile.delete();
            }
        }

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    @PluginMethod
    public void setPlaybackState(PluginCall call) {
        boolean isPlaying = Boolean.TRUE.equals(call.getBoolean("isPlaying", false));
        boolean hasTrack = Boolean.TRUE.equals(call.getBoolean("hasTrack", isPlaying));
        String title = call.getString("title", "Sonora");
        String artist = call.getString("artist", "Playing local audio");
        String album = call.getString("album", "");
        Double durationSec = call.getDouble("duration", 0.0);
        long durationMs = (durationSec != null && durationSec > 0) ? Math.round(durationSec * 1000.0) : 0L;
        Double positionSec = call.getDouble("position", 0.0);
        long positionMs = (positionSec != null && positionSec > 0) ? Math.round(positionSec * 1000.0) : 0L;
        String coverUrl = call.getString("coverUrl", null);
        String coverPath = resolveCoverPath(coverUrl);

        Context ctx = getContext().getApplicationContext();
        if (!hasTrack) {
            lastPlaybackIntent = null;
            try {
                ctx.stopService(new Intent(ctx, SonoraPlaybackService.class));
            } catch (Exception ignored) {
            }
            call.resolve();
            return;
        }

        Intent svc = new Intent(ctx, SonoraPlaybackService.class);
        svc.setAction(SonoraPlaybackService.ACTION_UPDATE);
        svc.putExtra(SonoraPlaybackService.EXTRA_TITLE, title);
        svc.putExtra(SonoraPlaybackService.EXTRA_ARTIST, artist);
        svc.putExtra(SonoraPlaybackService.EXTRA_ALBUM, album != null ? album : "");
        svc.putExtra(SonoraPlaybackService.EXTRA_DURATION_MS, durationMs);
        svc.putExtra(SonoraPlaybackService.EXTRA_POSITION_MS, positionMs);
        if (coverPath != null) {
            svc.putExtra(SonoraPlaybackService.EXTRA_COVER_PATH, coverPath);
        }
        svc.putExtra(SonoraPlaybackService.EXTRA_IS_PLAYING, isPlaying);
        lastPlaybackIntent = new Intent(svc);

        if (isPlaying) {
            if (
                Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU &&
                !askedNotificationPermission &&
                ContextCompat.checkSelfPermission(ctx, Manifest.permission.POST_NOTIFICATIONS)
                    != PackageManager.PERMISSION_GRANTED
            ) {
                askedNotificationPermission = true;
                Activity activity = getActivity();
                if (activity != null) {
                    ActivityCompat.requestPermissions(
                        activity,
                        new String[] { Manifest.permission.POST_NOTIFICATIONS },
                        REQ_POST_NOTIFICATIONS
                    );
                }
            }
        }

        if (SonoraPlaybackService.updateIfRunning(svc)) {
            call.resolve();
            return;
        }

        if (isPlaying) {
            try {
                ContextCompat.startForegroundService(ctx, svc);
            } catch (Exception ignored) {
                // Background start restrictions on certain OEM skins should never crash playback.
                try {
                    ctx.startService(svc);
                } catch (Exception alsoIgnored) {
                }
            }
        } else {
            try {
                ctx.startService(svc);
            } catch (Exception ignored) {
            }
        }

        call.resolve();
    }

    private static String resolveCoverPath(String coverUrl) {
        if (coverUrl == null) return null;
        int idx = coverUrl.indexOf(COVER_PREFIX);
        if (idx < 0) return null;
        String coverId = coverUrl.substring(idx + COVER_PREFIX.length());
        int qIdx = coverId.indexOf('?');
        if (qIdx >= 0) coverId = coverId.substring(0, qIdx);
        File file = COVER_MAP.get(coverId);
        return (file != null && file.exists()) ? file.getAbsolutePath() : null;
    }

    @PluginMethod
    public void getAppInfo(PluginCall call) {
        try {
            Context ctx = getContext().getApplicationContext();
            PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
            long versionCode = Build.VERSION.SDK_INT >= Build.VERSION_CODES.P
                ? info.getLongVersionCode()
                : info.versionCode;
            JSObject res = new JSObject();
            res.put("versionName", info.versionName != null ? info.versionName : "1.0.0");
            res.put("versionCode", versionCode);
            call.resolve(res);
        } catch (Throwable t) {
            call.reject("Could not read app info: " + t.getMessage());
        }
    }

    @PluginMethod
    public void checkForUpdate(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        executor.execute(() -> {
            HttpURLConnection conn = null;
            try {
                PackageInfo info = ctx.getPackageManager().getPackageInfo(ctx.getPackageName(), 0);
                String currentVersion = info.versionName != null ? info.versionName : "1.0.0";

                URL url = new URL(GITHUB_LATEST_RELEASE_URL);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setRequestProperty("Accept", "application/vnd.github+json");
                conn.setRequestProperty("User-Agent", "Sonora-Android");
                conn.setConnectTimeout(10000);
                conn.setReadTimeout(10000);

                int status = conn.getResponseCode();
                if (status < 200 || status >= 300) {
                    call.reject("GitHub returned HTTP " + status);
                    return;
                }

                ByteArrayOutputStream out = new ByteArrayOutputStream();
                try (InputStream is = conn.getInputStream()) {
                    byte[] buf = new byte[4096];
                    int n;
                    while ((n = is.read(buf)) != -1) {
                        out.write(buf, 0, n);
                    }
                }

                JSONObject json = new JSONObject(out.toString(StandardCharsets.UTF_8.name()));
                String releaseName = json.optString("name", "");
                String tagName = json.optString("tag_name", "");
                String releaseUrl = json.optString("html_url", GITHUB_RELEASES_PAGE);

                String apkName = "";
                String downloadUrl = releaseUrl;
                JSONArray assets = json.optJSONArray("assets");
                if (assets != null) {
                    for (int i = 0; i < assets.length(); i++) {
                        JSONObject asset = assets.optJSONObject(i);
                        if (asset == null) continue;
                        String name = asset.optString("name", "");
                        if (name.toLowerCase(Locale.ROOT).endsWith(".apk")) {
                            apkName = name;
                            downloadUrl = asset.optString("browser_download_url", releaseUrl);
                            break;
                        }
                    }
                }

                String latestVersion = extractVersion(apkName, releaseName, tagName);
                boolean hasUpdate =
                    !latestVersion.isEmpty() && compareVersions(latestVersion, currentVersion) > 0;

                JSObject res = new JSObject();
                res.put("currentVersion", currentVersion);
                res.put("latestVersion", latestVersion.isEmpty() ? currentVersion : latestVersion);
                res.put("hasUpdate", hasUpdate);
                if (!apkName.isEmpty()) res.put("apkName", apkName);
                res.put("downloadUrl", downloadUrl);
                res.put("releaseUrl", releaseUrl);
                call.resolve(res);
            } catch (Throwable t) {
                call.reject("Could not check for updates: " + t.getMessage());
            } finally {
                if (conn != null) conn.disconnect();
            }
        });
    }

    @PluginMethod
    public void openExternalUrl(PluginCall call) {
        String url = call.getString("url", "");
        if (url == null || !url.startsWith("https://")) {
            call.reject("Invalid URL");
            return;
        }
        try {
            Intent intent = new Intent(Intent.ACTION_VIEW, Uri.parse(url));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            JSObject res = new JSObject();
            res.put("ok", true);
            call.resolve(res);
        } catch (Throwable t) {
            call.reject("Could not open link: " + t.getMessage());
        }
    }

    @PluginMethod
    public void downloadAndInstallUpdate(PluginCall call) {
        String url = call.getString("url", "");
        String fileName = call.getString("fileName", "");
        if (!isTrustedUpdateUrl(url)) {
            call.reject("Invalid update URL");
            return;
        }
        final String safeFileName = sanitizeApkFileName(fileName);

        final Context ctx = getContext().getApplicationContext();
        final String apkFileName = safeFileName;
        try {
            File targetDir = new File(
                ctx.getExternalFilesDir(null) != null ? ctx.getExternalFilesDir(null) : ctx.getFilesDir(),
                "updates");
            if (!targetDir.exists()) {
                //noinspection ResultOfMethodCallIgnored
                targetDir.mkdirs();
            }
            final File destFile = new File(targetDir, apkFileName);

            // Download directly to the app-private dir with a plain HTTP stream so
            // we can track progress and re-use the file for the install intent.
            executor.execute(() -> {
                deleteOldApks(targetDir, apkFileName);
                HttpURLConnection conn = null;
                try {
                    URL target = new URL(url);
                    conn = (HttpURLConnection) target.openConnection();
                    conn.setRequestMethod("GET");
                    conn.setConnectTimeout(15000);
                    conn.setReadTimeout(30000);
                    conn.setInstanceFollowRedirects(true);

                    int status = conn.getResponseCode();
                    if (status < 200 || status >= 300) {
                        call.reject("GitHub returned HTTP " + status);
                        return;
                    }

                    long totalLength = conn.getContentLength();
                    long downloaded = 0;
                    int lastPercent = -1;
                    try (InputStream is = conn.getInputStream();
                         FileOutputStream fos = new FileOutputStream(destFile)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = is.read(buf)) != -1) {
                            fos.write(buf, 0, n);
                            downloaded += n;
                            if (totalLength > 0) {
                                int percent = (int) ((downloaded * 100) / totalLength);
                                if (percent != lastPercent) {
                                    lastPercent = percent;
                                    JSObject progress = new JSObject();
                                    progress.put("downloadId", apkFileName);
                                    progress.put("progress", percent);
                                    progress.put("downloaded", downloaded);
                                    progress.put("total", totalLength);
                                    notifyListeners("updateDownloadProgress", progress);
                                }
                            }
                        }
                    }

                    JSObject done = new JSObject();
                    done.put("path", destFile.getAbsolutePath());
                    done.put("fileName", apkFileName);
                    done.put("size", destFile.length());
                    notifyListeners("updateDownloadComplete", done);

                    // Hand off to the Android package installer. On Android 8+ the
                    // user must have granted "Install unknown apps" for Sonora once.
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                        && !ctx.getPackageManager().canRequestPackageInstalls()) {
                        JSObject needPerm = new JSObject();
                        needPerm.put("path", destFile.getAbsolutePath());
                        needPerm.put("fileName", apkFileName);
                        needPerm.put("size", destFile.length());
                        needPerm.put("installPrompted", false);
                        needPerm.put("needsInstallPermission", true);
                        notifyListeners("updateDownloadComplete", needPerm);
                        Intent settings = new Intent(android.provider.Settings.ACTION_MANAGE_UNKNOWN_APP_SOURCES);
                        settings.setData(Uri.parse("package:" + ctx.getPackageName()));
                        settings.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        try {
                            getContext().startActivity(settings);
                        } catch (Throwable ignored) {
                        }
                        call.resolve(needPerm);
                        return;
                    }
                    Uri apkUri;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                        apkUri = androidx.core.content.FileProvider.getUriForFile(
                            ctx, ctx.getPackageName() + ".fileprovider", destFile);
                    } else {
                        apkUri = Uri.fromFile(destFile);
                    }

                    Intent install = new Intent(Intent.ACTION_VIEW);
                    install.setDataAndType(apkUri, "application/vnd.android.package-archive");
                    install.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                    install.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    try {
                        getContext().startActivity(install);
                        done.put("installPrompted", true);
                    } catch (Throwable t) {
                        done.put("installPrompted", false);
                        done.put("installError", t.getMessage());
                    }
                    call.resolve(done);
                } catch (Throwable t) {
                    //noinspection ResultOfMethodCallIgnored
                    destFile.delete();
                    call.reject("Could not download update: " + t.getMessage());
                } finally {
                    if (conn != null) conn.disconnect();
                }
            });
        } catch (Throwable t) {
            call.reject("Could not start update download: " + t.getMessage());
        }
    }

    private static boolean isTrustedUpdateUrl(String url) {
        if (url == null || !url.startsWith("https://")) return false;
        try {
            String host = new URI(url).getHost();
            if (host == null) return false;
            host = host.toLowerCase(Locale.ROOT);
            return host.equals("github.com")
                || host.equals("objects.githubusercontent.com")
                || host.equals("release-assets.githubusercontent.com")
                || host.endsWith(".githubusercontent.com");
        } catch (URISyntaxException ignored) {
            return false;
        }
    }

    private static String sanitizeApkFileName(String fileName) {
        if (fileName == null || fileName.isEmpty()) return "sonora-update.apk";
        // Strip any directory components and keep only safe characters.
        String base = new File(fileName).getName();
        base = base.replaceAll("[^a-zA-Z0-9._-]", "_");
        if (!base.toLowerCase(Locale.ROOT).endsWith(".apk")) base = base + ".apk";
        if (base.equals(".apk") || base.isEmpty()) return "sonora-update.apk";
        return base;
    }

    private static String extractVersion(String apkName, String releaseName, String tagName) {
        if (apkName != null && !apkName.isEmpty()) {
            Matcher m = APK_VERSION_PATTERN.matcher(apkName);
            if (m.find()) return m.group(1);
        }
        if (releaseName != null && !releaseName.isEmpty()) {
            Matcher m = GENERIC_VERSION_PATTERN.matcher(releaseName);
            if (m.find()) return m.group(1);
        }
        if (tagName != null && !tagName.isEmpty()) {
            Matcher m = GENERIC_VERSION_PATTERN.matcher(tagName);
            if (m.find()) return m.group(1);
        }
        return "";
    }

    private static int compareVersions(String a, String b) {
        String[] pa = a.split("\\.");
        String[] pb = b.split("\\.");
        int len = Math.max(pa.length, pb.length);
        for (int i = 0; i < len; i++) {
            int va = i < pa.length ? safeParseInt(pa[i]) : 0;
            int vb = i < pb.length ? safeParseInt(pb[i]) : 0;
            if (va != vb) return Integer.compare(va, vb);
        }
        return 0;
    }

    private static int safeParseInt(String part) {
        try {
            return Integer.parseInt(part.replaceAll("[^0-9]", ""));
        } catch (Exception ignored) {
            return 0;
        }
    }

    private void saveTreeUri(Context ctx, String uriString) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> updated = new HashSet<>(prefs.getStringSet(PREF_TREE_URIS, new HashSet<>()));
        updated.add(uriString);
        prefs.edit().putStringSet(PREF_TREE_URIS, updated).apply();
    }

    private CacheState loadMetaCache(Context ctx) {
        File cacheFile = new File(ctx.getCacheDir(), META_CACHE_FILE);
        if (!cacheFile.exists()) {
            return new CacheState(cacheFile, new JSONObject());
        }
        try (FileInputStream fis = new FileInputStream(cacheFile)) {
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int n;
            while ((n = fis.read(buf)) != -1) {
                out.write(buf, 0, n);
            }
            return new CacheState(cacheFile, new JSONObject(out.toString(StandardCharsets.UTF_8.name())));
        } catch (Exception ignored) {
            return new CacheState(cacheFile, new JSONObject());
        }
    }

    private void saveMetaCache(CacheState cache) {
        if (!cache.dirty) return;
        File tempFile = new File(cache.file.getParentFile(), cache.file.getName() + ".tmp");
        byte[] data = cache.root.toString().getBytes(StandardCharsets.UTF_8);
        try (FileOutputStream fos = new FileOutputStream(tempFile)) {
            fos.write(data);
            fos.flush();
            if (!tempFile.renameTo(cache.file)) {
                try (FileOutputStream direct = new FileOutputStream(cache.file)) {
                    direct.write(data);
                }
                //noinspection ResultOfMethodCallIgnored
                tempFile.delete();
            }
            cache.dirty = false;
        } catch (Throwable ignored) {
            //noinspection ResultOfMethodCallIgnored
            tempFile.delete();
        }
    }

    private ScanOutcome scanTreeUrisFast(Context ctx, List<Uri> treeUris) {
        ContentResolver resolver = ctx.getContentResolver();
        File coverDir = new File(ctx.getCacheDir(), COVER_DIR_NAME);
        if (!coverDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            coverDir.mkdirs();
        }

        CacheState cache;
        synchronized (cacheLock) {
            cache = loadMetaCache(ctx);
        }

        JSArray tracks = new JSArray();
        JSArray lyrics = new JSArray();
        JSArray folderNames = new JSArray();
        Set<String> seenFolderNames = new HashSet<>();
        List<PendingMeta> pending = new ArrayList<>();
        Set<String> seenIds = new HashSet<>();
        String[] rootError = new String[1];

        for (Uri treeUri : treeUris) {
            String rootDocId;
            try {
                rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            } catch (Throwable t) {
                if (rootError[0] == null) {
                    rootError[0] = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
                }
                continue;
            }
            String folderName = extractFolderName(rootDocId);
            if (folderName != null && !folderName.isEmpty() && seenFolderNames.add(folderName)) {
                folderNames.put(folderName);
            }
            scanDirectoryFast(
                resolver,
                coverDir,
                cache,
                treeUri,
                rootDocId,
                0,
                tracks,
                lyrics,
                pending,
                seenIds,
                rootError
            );
        }

        JSObject payload = new JSObject();
        payload.put("cancelled", false);
        payload.put("tracks", tracks);
        payload.put("lyrics", lyrics);
        payload.put("folderNames", folderNames);
        if (tracks.length() == 0 && rootError[0] != null) {
            payload.put("error", rootError[0]);
        }
        return new ScanOutcome(payload, pending);
    }

    private static String extractFolderName(String docId) {
        if (docId == null || docId.isEmpty()) return null;
        int colonIdx = docId.lastIndexOf(':');
        String rel = colonIdx >= 0 ? docId.substring(colonIdx + 1) : docId;
        while (rel.endsWith("/") && rel.length() > 1) {
            rel = rel.substring(0, rel.length() - 1);
        }
        int slashIdx = rel.lastIndexOf('/');
        String name = slashIdx >= 0 ? rel.substring(slashIdx + 1) : rel;
        name = name.trim();
        return name.isEmpty() || "/".equals(name) ? null : name;
    }

    private void scanDirectoryFast(
        ContentResolver resolver,
        File coverDir,
        CacheState cache,
        Uri treeUri,
        String parentDocId,
        int depth,
        JSArray tracks,
        JSArray lyrics,
        List<PendingMeta> pending,
        Set<String> seenIds,
        String[] rootError
    ) {
        if (depth > MAX_SCAN_DEPTH) return;

        Uri childrenUri = DocumentsContract.buildChildDocumentsUriUsingTree(treeUri, parentDocId);
        String[] projection = new String[] {
            DocumentsContract.Document.COLUMN_DOCUMENT_ID,
            DocumentsContract.Document.COLUMN_DISPLAY_NAME,
            DocumentsContract.Document.COLUMN_MIME_TYPE,
            DocumentsContract.Document.COLUMN_SIZE
        };

        try (Cursor cursor = resolver.query(childrenUri, projection, null, null, null)) {
            if (cursor == null) {
                if (depth == 0 && rootError[0] == null) {
                    rootError[0] = "Folder provider returned no cursor";
                }
                return;
            }
            int idIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DOCUMENT_ID);
            int nameIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_DISPLAY_NAME);
            int mimeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_MIME_TYPE);
            int sizeIdx = cursor.getColumnIndex(DocumentsContract.Document.COLUMN_SIZE);

            while (cursor.moveToNext()) {
                if (idIdx < 0 || nameIdx < 0 || mimeIdx < 0) continue;
                String docId = cursor.getString(idIdx);
                String name = cursor.getString(nameIdx);
                String mime = cursor.getString(mimeIdx);
                long size = (sizeIdx >= 0 && !cursor.isNull(sizeIdx)) ? cursor.getLong(sizeIdx) : 0L;

                if (docId == null || name == null) continue;
                if (DocumentsContract.Document.MIME_TYPE_DIR.equals(mime)) {
                    scanDirectoryFast(
                        resolver,
                        coverDir,
                        cache,
                        treeUri,
                        docId,
                        depth + 1,
                        tracks,
                        lyrics,
                        pending,
                        seenIds,
                        rootError
                    );
                    continue;
                }

                String ext = getExtension(name);
                Uri docUri = DocumentsContract.buildDocumentUriUsingTree(treeUri, docId);

                if ("lrc".equals(ext)) {
                    if (size <= MAX_LRC_BYTES) {
                        String text = readUtf8Text(resolver, docUri);
                        if (text != null && !text.isEmpty()) {
                            JSObject lyricObj = new JSObject();
                            lyricObj.put("name", name);
                            lyricObj.put("text", text);
                            lyrics.put(lyricObj);
                        }
                    }
                    continue;
                }

                if (!isSupportedAudio(ext, mime)) continue;

                String id = sha256Hex(name.toLowerCase(Locale.ROOT) + "::" + size).substring(0, 24);
                if (!seenIds.add(id)) continue;

                String resolvedMime = resolveAudioMime(ext, mime);
                MEDIA_MAP.put(id, new MediaEntry(docUri, resolvedMime, size));

                JSObject item = new JSObject();
                item.put("fileName", name);
                item.put("size", size);
                item.put("url", MEDIA_PREFIX + id);

                JSONObject cached = cache.root.optJSONObject(id);
                if (cached != null) {
                    applyCachedMetadata(coverDir, cached, item);
                } else if (IN_FLIGHT_META.add(id)) {
                    pending.add(new PendingMeta(id, name, size, docUri));
                }
                tracks.put(item);
            }
        } catch (Throwable t) {
            if (depth == 0 && rootError[0] == null) {
                rootError[0] = t.getMessage() != null ? t.getMessage() : t.getClass().getSimpleName();
            }
        }
    }

    private void enqueueMetadataEnrichment(Context ctx, List<PendingMeta> pending, long myClearGen) {
        try {
            metaExecutor.execute(() -> runMetadataEnrichment(ctx, pending, myClearGen));
        } catch (RejectedExecutionException ignored) {
            for (PendingMeta pm : pending) {
                IN_FLIGHT_META.remove(pm.id);
            }
        }
    }

    private void runMetadataEnrichment(Context ctx, List<PendingMeta> pending, long myClearGen) {
        if (clearGeneration.get() != myClearGen) {
            for (PendingMeta pm : pending) {
                IN_FLIGHT_META.remove(pm.id);
            }
            return;
        }

        ContentResolver resolver = ctx.getContentResolver();
        File coverDir = new File(ctx.getCacheDir(), COVER_DIR_NAME);
        if (!coverDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            coverDir.mkdirs();
        }

        CacheState cache;
        synchronized (cacheLock) {
            cache = loadMetaCache(ctx);
        }

        JSArray batchUpdates = new JSArray();
        for (int i = 0; i < pending.size(); i++) {
            PendingMeta pm = pending.get(i);
            if (clearGeneration.get() != myClearGen || Thread.currentThread().isInterrupted()) {
                for (int j = i; j < pending.size(); j++) {
                    IN_FLIGHT_META.remove(pending.get(j).id);
                }
                return;
            }

            try {
                JSObject updateObj = new JSObject();
                JSONObject savedMeta = extractAndAttachMetadata(resolver, coverDir, pm.docUri, updateObj);

                if (clearGeneration.get() != myClearGen) {
                    return;
                }

                synchronized (cacheLock) {
                    if (clearGeneration.get() != myClearGen) {
                        return;
                    }
                    try {
                        cache.root.put(pm.id, savedMeta);
                        cache.dirty = true;
                    } catch (Throwable ignored) {
                    }
                }

                boolean hasMeta =
                    updateObj.has("title") ||
                    updateObj.has("artist") ||
                    updateObj.has("album") ||
                    updateObj.has("duration") ||
                    updateObj.has("bitrate") ||
                    updateObj.has("sampleRate") ||
                    updateObj.has("coverUrl");
                if (hasMeta) {
                    updateObj.put("fileName", pm.fileName);
                    updateObj.put("size", pm.size);
                    batchUpdates.put(updateObj);
                }
            } catch (Throwable ignored) {
                // Keep enriching remaining tracks even if one file fails or runs low on memory.
            } finally {
                IN_FLIGHT_META.remove(pm.id);
            }

            if (batchUpdates.length() >= META_BATCH_SIZE) {
                synchronized (cacheLock) {
                    if (clearGeneration.get() != myClearGen) return;
                    saveMetaCache(cache);
                }
                emitMetadataBatch(batchUpdates);
                batchUpdates = new JSArray();
            }
        }

        synchronized (cacheLock) {
            if (clearGeneration.get() != myClearGen) return;
            saveMetaCache(cache);
        }
        if (batchUpdates.length() > 0) {
            emitMetadataBatch(batchUpdates);
        }
    }

    private void emitMetadataBatch(JSArray batchUpdates) {
        JSObject evt = new JSObject();
        evt.put("updates", batchUpdates);
        notifyListeners("metadataBatch", evt);
    }

    private void applyCachedMetadata(File coverDir, JSONObject cached, JSObject item) {
        String title = cached.optString("title", "");
        String artist = cached.optString("artist", "");
        String album = cached.optString("album", "");
        double duration = cached.optDouble("duration", 0.0);
        int bitrate = cached.optInt("bitrate", 0);
        int sampleRate = cached.optInt("sampleRate", 0);
        String coverId = cached.optString("coverId", "");

        if (!title.isEmpty()) item.put("title", title);
        if (!artist.isEmpty()) item.put("artist", artist);
        if (!album.isEmpty()) item.put("album", album);
        if (duration > 0) item.put("duration", duration);
        if (bitrate > 0) item.put("bitrate", bitrate);
        if (sampleRate > 0) item.put("sampleRate", sampleRate);

        if (!coverId.isEmpty()) {
            File coverFile = new File(coverDir, coverId + ".jpg");
            if (coverFile.exists()) {
                COVER_MAP.put(coverId, coverFile);
                item.put("coverUrl", COVER_PREFIX + coverId);
            }
        }
    }

    private JSONObject extractAndAttachMetadata(
        ContentResolver resolver,
        File coverDir,
        Uri docUri,
        JSObject item
    ) {
        JSONObject cacheEntry = new JSONObject();
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        ParcelFileDescriptor pfd = null;
        try {
            pfd = resolver.openFileDescriptor(docUri, "r");
            if (pfd == null) return cacheEntry;
            mmr.setDataSource(pfd.getFileDescriptor());

            String title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            String album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String durationStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);
            String bitrateStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_BITRATE);
            String sampleRateStr = Build.VERSION.SDK_INT >= Build.VERSION_CODES.S
                ? mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_SAMPLERATE)
                : null;

            if (title != null && !title.trim().isEmpty()) {
                String val = title.trim();
                item.put("title", val);
                cacheEntry.put("title", val);
            }
            if (artist != null && !artist.trim().isEmpty()) {
                String val = artist.trim();
                item.put("artist", val);
                cacheEntry.put("artist", val);
            }
            if (album != null && !album.trim().isEmpty()) {
                String val = album.trim();
                item.put("album", val);
                cacheEntry.put("album", val);
            }
            if (durationStr != null) {
                try {
                    double durSec = Long.parseLong(durationStr.trim()) / 1000.0;
                    if (durSec > 0) {
                        item.put("duration", durSec);
                        cacheEntry.put("duration", durSec);
                    }
                } catch (NumberFormatException ignored) {
                }
            }
            if (bitrateStr != null) {
                try {
                    int kbps = (int) Math.round(Long.parseLong(bitrateStr.trim()) / 1000.0);
                    if (kbps > 0) {
                        item.put("bitrate", kbps);
                        cacheEntry.put("bitrate", kbps);
                    }
                } catch (NumberFormatException ignored) {
                }
            }
            if (sampleRateStr != null) {
                try {
                    int hz = Integer.parseInt(sampleRateStr.trim());
                    if (hz > 0) {
                        item.put("sampleRate", hz);
                        cacheEntry.put("sampleRate", hz);
                    }
                } catch (NumberFormatException ignored) {
                }
            }

            byte[] picture = mmr.getEmbeddedPicture();
            if (picture != null && picture.length > 32) {
                String coverId = sha256Hex(picture).substring(0, 20);
                File coverFile = new File(coverDir, coverId + ".jpg");
                if (!coverFile.exists()) {
                    saveDownscaledCover(picture, coverFile);
                }
                if (coverFile.exists()) {
                    COVER_MAP.put(coverId, coverFile);
                    item.put("coverUrl", COVER_PREFIX + coverId);
                    cacheEntry.put("coverId", coverId);
                }
            }
        } catch (Throwable ignored) {
            // Fall back cleanly to filename parsing on the JS side.
        } finally {
            try {
                mmr.release();
            } catch (Throwable ignored) {
            }
            if (pfd != null) {
                try {
                    pfd.close();
                } catch (IOException ignored) {
                }
            }
        }
        return cacheEntry;
    }

    private static void saveDownscaledCover(byte[] rawBytes, File destFile) {
        Bitmap decoded = null;
        Bitmap scaled = null;
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, bounds);

            int sampleSize = 1;
            int maxDim = Math.max(bounds.outWidth, bounds.outHeight);
            while (maxDim / sampleSize > MAX_COVER_PX * 2) {
                sampleSize *= 2;
            }

            BitmapFactory.Options opts = new BitmapFactory.Options();
            opts.inSampleSize = sampleSize;
            decoded = BitmapFactory.decodeByteArray(rawBytes, 0, rawBytes.length, opts);
            if (decoded == null) {
                try (FileOutputStream fos = new FileOutputStream(destFile)) {
                    fos.write(rawBytes);
                }
                return;
            }

            int w = decoded.getWidth();
            int h = decoded.getHeight();
            Bitmap toSave = decoded;
            if (w > MAX_COVER_PX || h > MAX_COVER_PX) {
                float ratio = Math.min((float) MAX_COVER_PX / w, (float) MAX_COVER_PX / h);
                int nw = Math.max(1, Math.round(w * ratio));
                int nh = Math.max(1, Math.round(h * ratio));
                scaled = Bitmap.createScaledBitmap(decoded, nw, nh, true);
                toSave = scaled;
            }

            try (FileOutputStream fos = new FileOutputStream(destFile)) {
                toSave.compress(Bitmap.CompressFormat.JPEG, COVER_JPEG_QUALITY, fos);
            }
        } catch (Throwable ignored) {
            try (FileOutputStream fos = new FileOutputStream(destFile)) {
                fos.write(rawBytes);
            } catch (Throwable ignoredInner) {
            }
        } finally {
            if (scaled != null && scaled != decoded && !scaled.isRecycled()) {
                scaled.recycle();
            }
            if (decoded != null && !decoded.isRecycled()) {
                decoded.recycle();
            }
        }
    }

    public static WebResourceResponse handleRequest(Context ctx, WebResourceRequest request) {
        if (request == null || request.getUrl() == null) return null;
        String path = request.getUrl().getPath();
        if (path == null) return null;

        if (path.startsWith(COVER_PREFIX)) {
            return handleCoverRequest(path.substring(COVER_PREFIX.length()));
        }
        if (path.startsWith(MEDIA_PREFIX)) {
            return handleMediaRequest(ctx, request, path.substring(MEDIA_PREFIX.length()));
        }
        return null;
    }

    private static WebResourceResponse handleCoverRequest(String coverId) {
        File file = COVER_MAP.get(coverId);
        if (file == null || !file.exists()) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
        try {
            Map<String, String> headers = new HashMap<>();
            headers.put("Cache-Control", "max-age=3600");
            headers.put("Content-Length", String.valueOf(file.length()));
            return new WebResourceResponse("image/jpeg", null, 200, "OK", headers, new FileInputStream(file));
        } catch (IOException e) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private static WebResourceResponse handleMediaRequest(
        Context ctx,
        WebResourceRequest request,
        String id
    ) {
        MediaEntry entry = MEDIA_MAP.get(id);
        if (entry == null) {
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }

        ParcelFileDescriptor pfd = null;
        FileInputStream fis = null;
        try {
            pfd = ctx.getContentResolver().openFileDescriptor(entry.uri, "r");
            if (pfd == null) {
                return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
            }

            long statSize = pfd.getStatSize();
            long totalSize = statSize > 0 ? statSize : entry.size;
            Map<String, String> reqHeaders = request.getRequestHeaders();
            String rangeHeader = null;
            if (reqHeaders != null) {
                for (Map.Entry<String, String> h : reqHeaders.entrySet()) {
                    if ("Range".equalsIgnoreCase(h.getKey())) {
                        rangeHeader = h.getValue();
                        break;
                    }
                }
            }

            Map<String, String> respHeaders = new HashMap<>();
            respHeaders.put("Accept-Ranges", "bytes");

            fis = new FileInputStream(pfd.getFileDescriptor());

            if (rangeHeader != null && totalSize > 0 && rangeHeader.startsWith("bytes=")) {
                String spec = rangeHeader.substring(6).trim();
                int comma = spec.indexOf(',');
                if (comma >= 0) spec = spec.substring(0, comma).trim();
                int dash = spec.indexOf('-');
                if (dash < 0) {
                    closeQuietly(fis, pfd);
                    return rangeNotSatisfiable(totalSize);
                }

                String startPart = spec.substring(0, dash).trim();
                String endPart = spec.substring(dash + 1).trim();
                long start;
                long end;

                if (startPart.isEmpty()) {
                    long suffix = Long.parseLong(endPart);
                    start = Math.max(0, totalSize - suffix);
                    end = totalSize - 1;
                } else {
                    start = Long.parseLong(startPart);
                    end = endPart.isEmpty() ? totalSize - 1 : Math.min(Long.parseLong(endPart), totalSize - 1);
                }

                if (start < 0 || start >= totalSize || start > end) {
                    closeQuietly(fis, pfd);
                    return rangeNotSatisfiable(totalSize);
                }

                long length = end - start + 1;
                // Android WebView's AndroidStreamReaderURLLoader calls skip(start) itself; keep fis at byte 0.
                respHeaders.put("Content-Range", "bytes " + start + "-" + end + "/" + totalSize);
                respHeaders.put("Content-Length", String.valueOf(length));

                return new WebResourceResponse(
                    entry.mimeType,
                    null,
                    206,
                    "Partial Content",
                    respHeaders,
                    new PfdInputStream(fis, pfd, end + 1)
                );
            }

            if (totalSize > 0) {
                respHeaders.put("Content-Length", String.valueOf(totalSize));
                return new WebResourceResponse(
                    entry.mimeType,
                    null,
                    200,
                    "OK",
                    respHeaders,
                    new PfdInputStream(fis, pfd, totalSize)
                );
            }

            return new WebResourceResponse(
                entry.mimeType,
                null,
                200,
                "OK",
                respHeaders,
                new PfdInputStream(fis, pfd, Long.MAX_VALUE)
            );
        } catch (Exception e) {
            closeQuietly(fis, pfd);
            return new WebResourceResponse("text/plain", "UTF-8", 404, "Not Found", null, null);
        }
    }

    private static WebResourceResponse rangeNotSatisfiable(long totalSize) {
        Map<String, String> headers = new HashMap<>();
        headers.put("Content-Range", "bytes */" + totalSize);
        return new WebResourceResponse("text/plain", "UTF-8", 416, "Range Not Satisfiable", headers, null);
    }

    private static void closeQuietly(FileInputStream fis, ParcelFileDescriptor pfd) {
        if (fis != null) {
            try {
                fis.close();
            } catch (IOException ignored) {
            }
        }
        if (pfd != null) {
            try {
                pfd.close();
            } catch (IOException ignored) {
            }
        }
    }

    private static String readUtf8Text(ContentResolver resolver, Uri uri) {
        try (InputStream is = resolver.openInputStream(uri)) {
            if (is == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buf = new byte[4096];
            int n;
            long total = 0;
            while ((n = is.read(buf)) != -1) {
                total += n;
                if (total > MAX_LRC_BYTES) return null;
                out.write(buf, 0, n);
            }
            return out.toString(StandardCharsets.UTF_8.name());
        } catch (Exception e) {
            return null;
        }
    }

    private static String getExtension(String name) {
        int idx = name.lastIndexOf('.');
        return idx >= 0 ? name.substring(idx + 1).toLowerCase(Locale.ROOT) : "";
    }

    private static boolean isSupportedAudio(String ext, String mime) {
        if (AUDIO_EXTENSIONS.contains(ext)) return true;
        return mime != null && mime.toLowerCase(Locale.ROOT).startsWith("audio/");
    }

    private static String resolveAudioMime(String ext, String mime) {
        switch (ext) {
            case "flac": return "audio/flac";
            case "mp3": return "audio/mpeg";
            case "wav": return "audio/wav";
            case "m4a": return "audio/mp4";
            case "aac": return "audio/aac";
            case "ogg":
            case "opus": return "audio/ogg";
            default: return (mime != null && !mime.isEmpty()) ? mime : "application/octet-stream";
        }
    }

    private static String sha256Hex(String input) {
        return sha256Hex(input.getBytes(StandardCharsets.UTF_8));
    }

    private static String sha256Hex(byte[] bytes) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(bytes);
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.ROOT, "%02x", b));
            }
            return sb.toString();
        } catch (Exception e) {
            return String.valueOf(Arrays.hashCode(bytes));
        }
    }
}
