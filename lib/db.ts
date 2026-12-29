import Dexie, { type Table } from 'dexie';
import { STORAGE_KEYS } from './constants';
import type { Playlist, Track } from './types';

/**
 * Dexie/IndexedDB persistence for Sonora.
 *
 * localStorage is kept as the migration source for existing installs:
 * on first run we copy everything into IndexedDB, then keep writing to
 * IndexedDB only. Blob URLs are never persisted (they die with the page);
 * only metadata is stored.
 */

export interface StoredTrack
  extends Omit<Track, 'url' | 'coverUrl' | 'isBlobUrl' | 'isCoverBlobUrl'> {
  url: string;
  coverUrl?: string;
}

export interface StoredPlaylist {
  id: string;
  name: string;
  trackKeys: string[];
  createdAt: number;
}

export interface StoredSetting {
  key: string;
  value: unknown;
}

export interface LibrarySnapshot {
  tracks: StoredTrack[];
  playlists: StoredPlaylist[];
  favorites: string[];
  recent: string[];
  settings: Record<string, unknown>;
}

class SonoraDatabase extends Dexie {
  tracks!: Table<StoredTrack, string>;
  playlists!: Table<StoredPlaylist, string>;
  settings!: Table<StoredSetting, string>;

  constructor() {
    super('sonora');
    this.version(1).stores({
      tracks: 'key, fileName, artist, album, addedAt',
      playlists: 'id, name',
      settings: 'key',
    });
  }
}

let dbInstance: SonoraDatabase | null = null;

function getDb(): SonoraDatabase | null {
  if (typeof window === 'undefined' || !('indexedDB' in window)) return null;
  if (!dbInstance) {
    try {
      dbInstance = new SonoraDatabase();
    } catch {
      return null;
    }
  }
  return dbInstance;
}

/** Strip volatile fields (media/blob URLs) before persisting a track. */
export function toStoredTrack(track: Track): StoredTrack {
  const { isBlobUrl, isCoverBlobUrl, url, coverUrl, ...rest } = track;
  void isBlobUrl;
  void isCoverBlobUrl;
  void url;
  void coverUrl;
  return {
    ...rest,
    url: '',
  };
}

/** Rehydrate a persisted track; media URLs reset so callers know to re-import media. */
export function fromStoredTrack(stored: StoredTrack): Track {
  return {
    ...stored,
    url: '',
    coverUrl: undefined,
    isBlobUrl: false,
    isCoverBlobUrl: false,
  };
}

function safeReadJson(key: string): unknown {
  try {
    const raw = window.localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as unknown) : undefined;
  } catch {
    return undefined;
  }
}

function readLocalSnapshot(): LibrarySnapshot {
  const readStrArr = (key: string): string[] => {
    const v = safeReadJson(key);
    return Array.isArray(v) ? (v as string[]) : [];
  };
  const playlistsRaw = safeReadJson(STORAGE_KEYS.playlists);
  const playlists = Array.isArray(playlistsRaw)
    ? (playlistsRaw as StoredPlaylist[]).filter((p) => p && typeof p.id === 'string')
    : [];
  return {
    tracks: [],
    playlists,
    favorites: readStrArr(STORAGE_KEYS.favorites),
    recent: readStrArr(STORAGE_KEYS.recent),
    settings: {
      [STORAGE_KEYS.eq]: safeReadJson(STORAGE_KEYS.eq),
      [STORAGE_KEYS.customEq]: safeReadJson(STORAGE_KEYS.customEq),
      [STORAGE_KEYS.volume]: safeReadJson(STORAGE_KEYS.volume),
      [STORAGE_KEYS.visualizerMode]: safeReadJson(STORAGE_KEYS.visualizerMode),
      [STORAGE_KEYS.language]: safeReadJson(STORAGE_KEYS.language),
      [STORAGE_KEYS.sort]: safeReadJson(STORAGE_KEYS.sort),
      [STORAGE_KEYS.lastPlayback]: safeReadJson(STORAGE_KEYS.lastPlayback),
    },
  };
}

/**
 * Load the library snapshot: IndexedDB first, falling back to a localStorage
 * migration for existing installs. Returns null when IndexedDB is unavailable.
 */
export async function loadLibrarySnapshot(): Promise<LibrarySnapshot | null> {
  const db = getDb();
  if (!db) return null;
  try {
    const [tracks, playlists, favoritesRow, recentRow, settingRows] = await Promise.all([
      db.tracks.toArray(),
      db.playlists.toArray(),
      db.settings.get(STORAGE_KEYS.favorites),
      db.settings.get(STORAGE_KEYS.recent),
      db.settings.toArray(),
    ]);

    if (tracks.length === 0 && playlists.length === 0 && settingRows.length === 0) {
      // First run (or old install): migrate from localStorage.
      const local = readLocalSnapshot();
      await saveLibrarySnapshot(local);
      return local;
    }

    const settings: Record<string, unknown> = {};
    for (const row of settingRows) {
      if (row.key === STORAGE_KEYS.favorites || row.key === STORAGE_KEYS.recent) continue;
      settings[row.key] = row.value;
    }
    return {
      tracks,
      playlists,
      favorites: Array.isArray(favoritesRow?.value) ? (favoritesRow.value as string[]) : [],
      recent: Array.isArray(recentRow?.value) ? (recentRow.value as string[]) : [],
      settings,
    };
  } catch {
    return null;
  }
}

/** Persist the whole snapshot (settings are written per-key by saveSetting). */
export async function saveLibrarySnapshot(snapshot: LibrarySnapshot): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.transaction('rw', db.tracks, db.playlists, db.settings, async () => {
      await db.tracks.clear();
      await db.tracks.bulkPut(snapshot.tracks);
      await db.playlists.clear();
      await db.playlists.bulkPut(snapshot.playlists);
      await db.settings.put({ key: STORAGE_KEYS.favorites, value: snapshot.favorites });
      await db.settings.put({ key: STORAGE_KEYS.recent, value: snapshot.recent });
    });
  } catch {
    // Storage unavailable (private mode / quota): keep in-memory state working.
  }
}

export async function saveSetting(key: string, value: unknown): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.settings.put({ key, value });
  } catch {
    // Ignore write failures; in-memory state remains source of truth.
  }
}

export async function saveTracks(tracks: StoredTrack[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.tracks.bulkPut(tracks);
  } catch {
    // Ignore write failures.
  }
}

export async function removeTrackRecords(keys: string[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.tracks.bulkDelete(keys);
  } catch {
    // Ignore write failures.
  }
}

export async function savePlaylists(playlists: StoredPlaylist[]): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.transaction('rw', db.playlists, async () => {
      await db.playlists.clear();
      await db.playlists.bulkPut(playlists);
    });
  } catch {
    // Ignore write failures.
  }
}

export async function clearTrackRecords(): Promise<void> {
  const db = getDb();
  if (!db) return;
  try {
    await db.tracks.clear();
  } catch {
    // Ignore write failures.
  }
}

/** localStorage keys that can be dropped after a successful Dexie migration. */
export const MIGRATED_LOCAL_KEYS = [
  STORAGE_KEYS.eq,
  STORAGE_KEYS.customEq,
  STORAGE_KEYS.playlists,
  STORAGE_KEYS.favorites,
  STORAGE_KEYS.recent,
  STORAGE_KEYS.volume,
  STORAGE_KEYS.visualizerMode,
  STORAGE_KEYS.language,
  STORAGE_KEYS.sort,
  STORAGE_KEYS.lastPlayback,
] as const;
