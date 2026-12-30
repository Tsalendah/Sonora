# Sonora

Client-side local music player built with Next.js, React, Tailwind CSS, and the Web Audio API, packaged for **Web**, **Android (Capacitor)**, and **Windows Desktop (Electron)**. Everything runs locally with no backend, no account, and no API keys required.

## Downloads

Get the latest Android APK (`.apk`) and Windows installer (`.exe`) from [GitHub Releases](https://github.com/Tsalendah/Sonora/releases/latest).

## Features

- **Local lossless playback:** FLAC, MP3, WAV, M4A, OGG, OPUS, and AAC via file picker, recursive folder import, or drag-and-drop. Audio is decoded natively without lossy transcoding.
- **Metadata & cover art:** Reads ID3v2 (MP3) and FLAC tags/embedded artwork locally, adapts the accent color to the current cover, and includes a track `⋮` menu (**Info**, **Cover**, **Queue/Playlist**, **Delete**).
- **Online cover art search:** Search and apply album covers via the iTunes Search API (no API key) with cached `https://` URLs stored in IndexedDB.
- **10-band EQ & audio output:** Web Audio API parametric EQ (32 Hz to 16 kHz) with draggable response curve, preamp, bypass, AutoEQ, approximate tuning style presets, multiple named custom profiles, **AutoEq/Wavelet `GraphicEQ:` import**, **Balance L/R**, **Stereo/Mono toggle**, and **Smooth Fade** transitions.
- **Real-time visualizer:** Switchable spectrum `Bars` and `Wave` canvas modes.
- **Synced lyrics:** Auto-pairs matching `.lrc` files on import, fetches online lyrics via [lrclib.net](https://lrclib.net), supports per-track **offset adjustment (`-0.5s` / `+0.5s`)**, and click-to-seek.
- **Library & persistence:** Persists library metadata, playlists, favorites, history, EQ profiles, lyric offsets, folder names, and cached cover URLs in **IndexedDB (Dexie)** with automatic `localStorage` migration and **JSON Backup/Restore**.
- **Browsing & queue:** Views for folder name / All Tracks, **Artists**, **Albums**, Favorites, Recently Played, and Playlists (`.m3u8` export), plus format filters, sorting, smart re-import, queue sync, reorder (up/down), and Clear Queue.
- **Now Playing Sheet:** Full-screen player (2-column on desktop) with **audio quality badge**, **cover swipe** (Next/Prev), **inline synced/plain lyrics** toggle, and overlay **Equalizer / Queue** drawer without exiting Now Playing.
- **Settings dialog:** Compact sidebar footer with Settings modal containing Language (`ID` / `EN`), **Min Import Length** (`All` / `15s+` / `30s+`), Backup/Restore JSON, desktop **Windows Volume Sync** / **Minimize to Tray** toggles, Check for Update, and Clear Library.
- **In-app update check:** Detects the latest GitHub Release on both Android (`.apk` download/install) and Windows Electron (`.exe` in-app download with progress and installer launch), with automatic cleanup of old downloaded installers.
- **Android native integration:** SAF recursive folder persistence, `ACTION_VIEW` **"Open with"**, foreground notification/MediaSession controls, hardware volume sync, **Delete from Device** confirmation, and layered Back button navigation (including Settings, AutoEQ, and Artist/Album sub-views).
- **Windows desktop (Electron):** Persistent `app://sonora/` origin (preserves IndexedDB across restarts), **persistent recursive folder restore** (saved folder paths in `folders.json`, served via local byte-range streaming), **disk-cached cover thumbnails** + sidecar `cover.jpg`/`folder.jpg` fallback + FLAC `PICTURE` blocks past 6 MB, optional **Minimize to System Tray**, single-instance lock, remembered window bounds, toggleable **Windows system volume sync** (CoreAudio COM bridge), and user data on `D:\Sonora Data` (override via `SONORA_DATA_DIR`, fallback to `%APPDATA%`).

## Builds & Releases (GitHub Actions)

- Pushing a version tag (`v*`, e.g. `v1.8.7`) builds **both** the signed Android APK (`sonora-vX.Y.Z.apk`) and the Windows NSIS installer (`sonora-vX.Y.Z-setup-x64.exe`) and publishes them to the **`Latest`** GitHub Release.
- Pushing to `main` builds the Android APK and updates the rolling `latest` pre-release tag without moving the `Latest` badge.

### Local Android Build (Capacitor)

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleRelease
```

Signed release APKs require `SONORA_KEYSTORE_PATH`, `SONORA_KEYSTORE_PASSWORD`, `SONORA_KEY_ALIAS`, and `SONORA_KEY_PASSWORD` (plus optional `SONORA_VERSION_NAME` / `SONORA_VERSION_CODE`).

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Left` / `Right` | Seek -5s / +5s |
| `Up` / `Down` | Volume +5% / -5% |
| `M` | Mute / Unmute |
| `/` | Focus search |
| `N` / `P` | Next / Previous track |
| `F` | Toggle favorite on current track |
| `S` | Toggle shuffle |
| `R` | Cycle repeat mode (off / all / one) |
| `L` | Toggle Lyrics panel |
| `Esc` | Close active dialog/menu/panel |

## Quick Start

**Prerequisite:** Node.js 20+

```bash
npm install
npm run dev
```

Open http://localhost:3000 in your browser. No environment variables or API keys are needed.

## Scripts

- `npm run dev` - Start the development server
- `npm run build` - Run linting, typechecking, and build the static export (`out/`)
- `npm start` - Serve the production build
- `npm run lint` - Run ESLint
- `npm test` - Run unit tests (`node --test tests/*.test.mjs`)
- `npm run electron:dev` - Run the Electron desktop app in dev mode
- `npm run electron:build` - Build the Windows NSIS installer with `electron-builder`
