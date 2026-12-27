# Sonora

Client-side local music player built with Next.js, React, Tailwind CSS, and the Web Audio API. Everything runs in the browser with no backend, no account, and no API keys required.

## Features

- **Local audio playback:** FLAC, MP3, WAV, M4A, OGG, OPUS, and AAC via file picker, folder import, or drag-and-drop.
- **Metadata & cover art:** Reads ID3v2 (MP3) and FLAC tags/embedded artwork locally and adapts the accent color to the current cover.
- **10-band equalizer:** Web Audio API parametric EQ (32 Hz to 16 kHz) with preamp, bypass toggle, presets, and automatic `Custom` saving in `localStorage`.
- **Real-time visualizer:** Switchable spectrum `Bars` and `Wave` canvas modes.
- **Synced lyrics:** Automatically pairs matching `.lrc` files on import or loads them manually; click any line to seek.
- **Library & playlists:** Search, format filtering, sorting, Favorites, Recently Played, Queue, and `.m3u8` playlist export.
- **OS MediaSession:** Hardware media key and lock-screen metadata support.
- **In-app update (Android):** Check for Update downloads and installs the latest APK from GitHub Releases without leaving the app.
- **Desktop (Electron):** `npm run electron:build` produces a Windows NSIS installer; user data lives on `D:\Sonora Data` (override via `SONORA_DATA_DIR`).

## Android build (Capacitor)

The APK is built automatically by GitHub Actions on every push to `main` and published to the rolling `latest` release tag. To build locally:

```bash
npm run build
npx cap sync android
cd android
./gradlew assembleRelease
```

Signed release APKs require the `SONORA_KEYSTORE_PATH`, `SONORA_KEYSTORE_PASSWORD`, `SONORA_KEY_ALIAS`, and `SONORA_KEY_PASSWORD` secrets (or local equivalents via `SONORA_VERSION_NAME` / `SONORA_VERSION_CODE` env vars).

## Online lyrics (LRCLIB)

The "Online" button in the lyrics panel searches [lrclib.net](https://lrclib.net) using the track's title, artist, and duration. It works best when files have proper ID3/FLAC tags (or "Artist - Title" filenames), since the API matches on metadata rather than audio content.

## Internationalization

The UI supports English and Bahasa Indonesia; switch it from the sidebar language menu.

## Keyboard Shortcuts

| Key | Action |
| --- | --- |
| `Space` | Play / Pause |
| `Left` / `Right` | Seek -5s / +5s |
| `Up` / `Down` | Volume +5% / -5% |
| `M` | Mute / Unmute |

## Quick Start

**Prerequisite:** Node.js 20+

```bash
npm install
npm run dev
```

Open http://localhost:3000 in your browser. No environment variables or `GEMINI_API_KEY` are needed.

## Scripts

- `npm run dev` — Start the development server
- `npm run build` — Run linting, typechecking, and build for production
- `npm start` — Run the production build
- `npm run lint` — Run ESLint
- `npm test` — Run unit tests for the metadata, `.lrc`, and `.m3u8` parsers (`node --test`)
- `npm run electron:dev` — Run the Electron desktop wrapper in dev mode
- `npm run electron:build` — Build the Windows installer with electron-builder
