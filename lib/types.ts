export interface LyricLine {
  time: number; // seconds
  text: string;
}

export type AudioFormat = 'FLAC' | 'MP3' | 'WAV' | 'M4A' | 'OGG' | 'AUDIO';

export interface Track {
  id: string;
  key: string; // stable fingerprint for favorites/playlists across reloads if re-imported
  fileName: string;
  title: string;
  artist: string;
  album: string;
  format: AudioFormat;
  duration: number; // seconds
  fileSize: number; // bytes
  bitrate?: number; // kbps
  sampleRate?: number; // Hz
  url: string;
  coverUrl?: string;
  lyrics?: LyricLine[];
  plainLyrics?: string;
  lyricsFileName?: string;
  addedAt: number;
  /** Track whether url / coverUrl are blob URLs that need URL.revokeObjectURL */
  isBlobUrl?: boolean;
  isCoverBlobUrl?: boolean;
}

export interface Playlist {
  id: string;
  name: string;
  trackKeys: string[];
  createdAt: number;
}

export type IemTargetId =
  | 'iem-harman-ie-2019'
  | 'iem-diffuse-field'
  | 'iem-bass-head'
  | 'iem-neutral-bright'
  | 'iem-vocal-focus'
  | 'iem-7hz-timeless'
  | 'iem-7hz-chronos'
  | 'iem-7hz-zero-2'
  | 'iem-7hz-zero-3'
  | 'iem-moondrop-vdsf'
  | 'iem-kinera-nanna'
  | 'iem-kinera-wyvern-black'
  | 'iem-kinera-wyvern-white'
  | 'iem-kinera-wyvern-black-cat';

export type EqPresetId =
  | 'flat'
  | 'deep-warm-bass'
  | 'vocal-boost'
  | 'bass-punch'
  | 'auto-bass'
  | 'auto-treble'
  | 'auto-loudness'
  | IemTargetId
  | 'custom';

export interface EqState {
  preset: EqPresetId;
  bands: number[]; // 10 values in dB (-12 to +12)
  preamp: number; // dB (-12 to +12)
  bypass: boolean;
}

export interface SavedEqProfile {
  id: string;
  name: string;
  bands: number[];
  preamp: number;
  createdAt: number;
}

export interface AudioPrefs {
  balance: number; // -1 (left) to +1 (right)
  mono: boolean;
  fadeSec: number; // 0, 1, 2, 4
}

export type NavView = 'all' | 'artists' | 'albums' | 'favorites' | 'recent' | 'playlists' | `playlist:${string}`;
export type RightTab = 'lyrics' | 'equalizer' | 'queue';
export type SortField = 'title' | 'artist' | 'album' | 'fileName' | 'duration' | 'format' | 'addedAt';
export type SortDir = 'asc' | 'desc';
export type RepeatMode = 'off' | 'all' | 'one';
export type VisualizerMode = 'bars' | 'wave';
export type Language = 'en' | 'id';

export interface DominantColor {
  r: number;
  g: number;
  b: number;
}
