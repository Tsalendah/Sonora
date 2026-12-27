package com.tsalendah.sonora;

import android.app.Activity;
import android.content.ContentResolver;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.UriPermission;
import android.database.Cursor;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.ParcelFileDescriptor;
import android.provider.DocumentsContract;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import androidx.activity.result.ActivityResult;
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

@CapacitorPlugin(name = "SonoraFolder")
public class SonoraFolderPlugin extends Plugin {

    public static final String MEDIA_PREFIX = "/__sonora_media__/";
    public static final String COVER_PREFIX = "/__sonora_cover__/";

    private static final String PREFS_NAME = "sonora_folders";
    private static final String PREF_TREE_URIS = "tree_uris";
    private static final String COVER_DIR_NAME = "sonora_covers";
    private static final int MAX_SCAN_DEPTH = 8;
    private static final long MAX_LRC_BYTES = 512 * 1024;

    private static final Set<String> AUDIO_EXTENSIONS = new HashSet<>(
        Arrays.asList("flac", "mp3", "wav", "m4a", "ogg", "opus", "aac")
    );

    private static final ConcurrentHashMap<String, MediaEntry> MEDIA_MAP = new ConcurrentHashMap<>();
    private static final ConcurrentHashMap<String, File> COVER_MAP = new ConcurrentHashMap<>();

    private final ExecutorService executor = Executors.newSingleThreadExecutor();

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

    private static final class BoundedPfdInputStream extends InputStream {
        private final FileInputStream fis;
        private final ParcelFileDescriptor pfd;
        private long remaining;

        BoundedPfdInputStream(FileInputStream fis, ParcelFileDescriptor pfd, long remaining) {
            this.fis = fis;
            this.pfd = pfd;
            this.remaining = remaining;
        }

        @Override
        public int read() throws IOException {
            if (remaining <= 0) return -1;
            int b = fis.read();
            if (b != -1) remaining--;
            return b;
        }

        @Override
        public int read(byte[] buffer, int off, int len) throws IOException {
            if (remaining <= 0) return -1;
            int toRead = (int) Math.min(len, remaining);
            int n = fis.read(buffer, off, toRead);
            if (n > 0) remaining -= n;
            return n;
        }

        @Override
        public long skip(long n) throws IOException {
            if (remaining <= 0 || n <= 0) return 0;
            long skipped = fis.skip(Math.min(n, remaining));
            if (skipped > 0) remaining -= skipped;
            return skipped;
        }

        @Override
        public int available() throws IOException {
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
            Intent.FLAG_GRANT_PERSISTABLE_URI_PERMISSION |
            Intent.FLAG_GRANT_PREFIX_URI_PERMISSION
        );
        startActivityForResult(call, intent, "handleFolderPicked");
    }

    @ActivityCallback
    private void handleFolderPicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK || result.getData() == null) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            res.put("tracks", new JSArray());
            res.put("lyrics", new JSArray());
            call.resolve(res);
            return;
        }

        Uri treeUri = result.getData().getData();
        if (treeUri == null) {
            JSObject res = new JSObject();
            res.put("cancelled", true);
            res.put("tracks", new JSArray());
            res.put("lyrics", new JSArray());
            call.resolve(res);
            return;
        }

        Context ctx = getContext().getApplicationContext();
        try {
            ctx.getContentResolver().takePersistableUriPermission(
                treeUri,
                Intent.FLAG_GRANT_READ_URI_PERMISSION
            );
        } catch (SecurityException ignored) {
            // Some document providers only grant temporary read access for the current session.
        }

        saveTreeUri(ctx, treeUri.toString());

        executor.execute(() -> {
            try {
                JSObject payload = scanTreeUris(ctx, Arrays.asList(treeUri));
                call.resolve(payload);
            } catch (Exception e) {
                call.reject("Failed to scan selected folder: " + e.getMessage(), e);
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

        executor.execute(() -> {
            try {
                JSObject payload = scanTreeUris(ctx, validUris);
                call.resolve(payload);
            } catch (Exception e) {
                call.reject("Failed to restore saved folders: " + e.getMessage(), e);
            }
        });
    }

    @PluginMethod
    public void clearSavedFolders(PluginCall call) {
        Context ctx = getContext().getApplicationContext();
        ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            .edit()
            .remove(PREF_TREE_URIS)
            .apply();
        MEDIA_MAP.clear();
        COVER_MAP.clear();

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

        JSObject res = new JSObject();
        res.put("ok", true);
        call.resolve(res);
    }

    private void saveTreeUri(Context ctx, String uriString) {
        SharedPreferences prefs = ctx.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
        Set<String> updated = new HashSet<>(prefs.getStringSet(PREF_TREE_URIS, new HashSet<>()));
        updated.add(uriString);
        prefs.edit().putStringSet(PREF_TREE_URIS, updated).apply();
    }

    private JSObject scanTreeUris(Context ctx, List<Uri> treeUris) {
        ContentResolver resolver = ctx.getContentResolver();
        File coverDir = new File(ctx.getCacheDir(), COVER_DIR_NAME);
        if (!coverDir.exists()) {
            //noinspection ResultOfMethodCallIgnored
            coverDir.mkdirs();
        }

        JSArray tracks = new JSArray();
        JSArray lyrics = new JSArray();
        Set<String> seenIds = new HashSet<>();

        for (Uri treeUri : treeUris) {
            String rootDocId;
            try {
                rootDocId = DocumentsContract.getTreeDocumentId(treeUri);
            } catch (Exception e) {
                continue;
            }
            scanDirectory(resolver, coverDir, treeUri, rootDocId, 0, tracks, lyrics, seenIds);
        }

        JSObject payload = new JSObject();
        payload.put("cancelled", false);
        payload.put("tracks", tracks);
        payload.put("lyrics", lyrics);
        return payload;
    }

    private void scanDirectory(
        ContentResolver resolver,
        File coverDir,
        Uri treeUri,
        String parentDocId,
        int depth,
        JSArray tracks,
        JSArray lyrics,
        Set<String> seenIds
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
            if (cursor == null) return;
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
                    scanDirectory(resolver, coverDir, treeUri, docId, depth + 1, tracks, lyrics, seenIds);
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
                extractAndAttachMetadata(resolver, coverDir, docUri, item);
                tracks.put(item);
            }
        } catch (Exception ignored) {
            // Skip unreadable subdirectories without aborting the whole folder import.
        }
    }

    private void extractAndAttachMetadata(
        ContentResolver resolver,
        File coverDir,
        Uri docUri,
        JSObject item
    ) {
        MediaMetadataRetriever mmr = new MediaMetadataRetriever();
        ParcelFileDescriptor pfd = null;
        try {
            pfd = resolver.openFileDescriptor(docUri, "r");
            if (pfd == null) return;
            mmr.setDataSource(pfd.getFileDescriptor());

            String title = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_TITLE);
            String artist = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ARTIST);
            String album = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_ALBUM);
            String durationStr = mmr.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION);

            if (title != null && !title.trim().isEmpty()) item.put("title", title.trim());
            if (artist != null && !artist.trim().isEmpty()) item.put("artist", artist.trim());
            if (album != null && !album.trim().isEmpty()) item.put("album", album.trim());
            if (durationStr != null) {
                try {
                    double durSec = Long.parseLong(durationStr.trim()) / 1000.0;
                    if (durSec > 0) item.put("duration", durSec);
                } catch (NumberFormatException ignored) {
                }
            }

            byte[] picture = mmr.getEmbeddedPicture();
            if (picture != null && picture.length > 32) {
                String coverId = sha256Hex(picture).substring(0, 20);
                File coverFile = new File(coverDir, coverId + ".jpg");
                if (!coverFile.exists()) {
                    try (FileOutputStream fos = new FileOutputStream(coverFile)) {
                        fos.write(picture);
                    }
                }
                COVER_MAP.put(coverId, coverFile);
                item.put("coverUrl", COVER_PREFIX + coverId);
            }
        } catch (Exception ignored) {
            // Fall back cleanly to filename parsing on the JS side.
        } finally {
            try {
                mmr.release();
            } catch (Exception ignored) {
            }
            if (pfd != null) {
                try {
                    pfd.close();
                } catch (IOException ignored) {
                }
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
            String rangeHeader = reqHeaders.get("Range");
            if (rangeHeader == null) rangeHeader = reqHeaders.get("range");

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
                fis.getChannel().position(start);
                respHeaders.put("Content-Range", "bytes " + start + "-" + end + "/" + totalSize);
                respHeaders.put("Content-Length", String.valueOf(length));

                return new WebResourceResponse(
                    entry.mimeType,
                    null,
                    206,
                    "Partial Content",
                    respHeaders,
                    new BoundedPfdInputStream(fis, pfd, length)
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
                    new BoundedPfdInputStream(fis, pfd, totalSize)
                );
            }

            return new WebResourceResponse(
                entry.mimeType,
                null,
                200,
                "OK",
                respHeaders,
                new BoundedPfdInputStream(fis, pfd, Long.MAX_VALUE)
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
