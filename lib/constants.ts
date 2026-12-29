import type { DominantColor, EqPresetId, EqState } from './types';

export const EQ_FREQUENCIES = [32, 64, 125, 250, 500, 1000, 2000, 4000, 8000, 16000] as const;

export const EQ_LABELS = ['32', '64', '125', '250', '500', '1k', '2k', '4k', '8k', '16k'] as const;

export interface EqPreset {
  id: EqPresetId;
  label: string;
  bands: number[];
  preamp: number;
}

export const EQ_PRESETS: EqPreset[] = [
  {
    id: 'flat',
    label: 'Flat',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
  {
    id: 'deep-warm-bass',
    label: 'Deep Warm Bass',
    bands: [5.5, 4.5, 3, 1, 0, -0.5, -1, -2, -1.5, 0],
    preamp: -2,
  },
  {
    id: 'vocal-boost',
    label: 'Vocal Boost',
    bands: [-2, -1.5, -1, 1, 3, 4.5, 3.5, 1.5, 0, -1],
    preamp: -1.5,
  },
  {
    id: 'bass-punch',
    label: 'Bass & Punch',
    bands: [6, 5, 2.5, -1, -1.5, 0, 2, 3.5, 4, 3],
    preamp: -3,
  },
  {
    id: 'auto-bass',
    label: 'Bass Boost',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
  {
    id: 'auto-treble',
    label: 'Treble Boost',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
  {
    id: 'auto-loudness',
    label: 'Loudness',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
  {
    id: 'custom',
    label: 'Custom',
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  },
];

export const DEFAULT_EQ_STATE: EqState = {
  preset: 'flat',
  bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
  preamp: 0,
  bypass: false,
};

export const SUPPORTED_AUDIO_EXTENSIONS = ['flac', 'mp3', 'wav', 'm4a', 'ogg', 'opus', 'aac'] as const;

export const STORAGE_KEYS = {
  eq: 'sonora:eq:v1',
  customEq: 'sonora:eq-custom:v1',
  playlists: 'sonora:playlists:v1',
  favorites: 'sonora:favorites:v1',
  recent: 'sonora:recent:v1',
  volume: 'sonora:volume:v1',
  visualizerMode: 'sonora:viz-mode:v1',
  lastPlayback: 'sonora:last-playback:v1',
  sort: 'sonora:sort:v1',
  lyricsCache: 'sonora:lyrics-cache:v1',
  language: 'sonora:lang:v1',
  savedEqProfiles: 'sonora:eq-profiles:v1',
  lyricsOffsets: 'sonora:lyrics-offsets:v1',
  folderNames: 'sonora:folder-names:v1',
  coverCache: 'sonora:cover-cache:v1',
  audioPrefs: 'sonora:audio-prefs:v1',
  minImportDuration: 'sonora:min-import-duration:v1',
} as const;

export const DEFAULT_ACCENT: DominantColor = { r: 217, g: 138, b: 68 }; // warm copper fallback

export function formatTime(seconds: number): string {
  if (!Number.isFinite(seconds) || seconds < 0) return '0:00';
  const total = Math.floor(seconds);
  const hours = Math.floor(total / 3600);
  const mins = Math.floor((total % 3600) / 60);
  const secs = total % 60;
  if (hours > 0) {
    return `${hours}:${mins.toString().padStart(2, '0')}:${secs.toString().padStart(2, '0')}`;
  }
  return `${mins}:${secs.toString().padStart(2, '0')}`;
}

export function formatDb(db: number): string {
  const rounded = Math.round(db * 2) / 2;
  if (rounded === 0) return '0.0';
  return `${rounded > 0 ? '+' : ''}${rounded.toFixed(1)}`;
}

export function clamp(val: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, val));
}

export function dbToGain(db: number): number {
  return Math.pow(10, db / 20);
}
