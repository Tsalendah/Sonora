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
- **Built-in demo track:** Synthesizes a 32-second stereo WAV test loop with synced lyrics so you can try the EQ and visualizer right away.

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
