import { STORAGE_KEYS } from './constants';

export interface CachedLyricsEntry {
  synced?: string;
  plain?: string;
}

export interface OnlineLyricsResult {
  syncedLyrics?: string;
  plainLyrics?: string;
}

interface LrclibRecord {
  syncedLyrics?: string | null;
  plainLyrics?: string | null;
  duration?: number | null;
}

const LRCLIB_HEADERS = {
  'Lrclib-Client': 'Sonora/1.0 (https://github.com/Tsalendah/Sonora)',
};
const MAX_CACHED_LYRICS = 60;

export function cleanTrackText(text: string): string {
  return text
    .replace(
      /\s*[\(\[【](?:official\s*(?:music\s*)?(?:video|audio|lyric\s*video|lyrics?|mv|visualizer)?|lyrics?|audio|hd|4k|hq|mv|remastered(?:\s+\d{4})?|feat\.?[^\]\)】]*|ft\.?[^\]\)】]*)[\)\]】]/gi,
      ''
    )
    .replace(/\s{2,}/g, ' ')
    .trim();
}

function readCacheMap(): Record<string, CachedLyricsEntry> {
  try {
    const raw = window.localStorage.getItem(STORAGE_KEYS.lyricsCache);
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === 'object' ? (parsed as Record<string, CachedLyricsEntry>) : {};
  } catch {
    return {};
  }
}

export function getCachedLyrics(trackKey: string): CachedLyricsEntry | null {
  if (typeof window === 'undefined') return null;
  const map = readCacheMap();
  const entry = map[trackKey];
  if (!entry || (!entry.synced && !entry.plain)) return null;
  return entry;
}

export function saveCachedLyrics(trackKey: string, entry: CachedLyricsEntry): void {
  if (typeof window === 'undefined' || (!entry.synced && !entry.plain)) return;
  try {
    const map = readCacheMap();
    delete map[trackKey];
    map[trackKey] = entry;
    const keys = Object.keys(map);
    if (keys.length > MAX_CACHED_LYRICS) {
      for (const oldKey of keys.slice(0, keys.length - MAX_CACHED_LYRICS)) {
        delete map[oldKey];
      }
    }
    window.localStorage.setItem(STORAGE_KEYS.lyricsCache, JSON.stringify(map));
  } catch {
    // Ignore storage quota or private browsing errors.
  }
}

function toResult(rec: LrclibRecord | null | undefined): OnlineLyricsResult | null {
  if (!rec) return null;
  const synced = typeof rec.syncedLyrics === 'string' ? rec.syncedLyrics.trim() : '';
  const plain = typeof rec.plainLyrics === 'string' ? rec.plainLyrics.trim() : '';
  if (!synced && !plain) return null;
  return {
    syncedLyrics: synced || undefined,
    plainLyrics: plain || undefined,
  };
}

export async function fetchOnlineLyrics(
  track: { title: string; artist: string; album?: string; duration?: number },
  signal?: AbortSignal
): Promise<OnlineLyricsResult | null> {
  const cleanTitle = cleanTrackText(track.title);
  const rawArtist = track.artist.trim();
  const hasArtist = Boolean(rawArtist) && rawArtist.toLowerCase() !== 'unknown artist';
  const durationSec = track.duration && track.duration > 0 ? Math.round(track.duration) : 0;

  if (cleanTitle && hasArtist) {
    const params = new URLSearchParams({
      track_name: cleanTitle,
      artist_name: rawArtist,
    });
    if (track.album && track.album.trim() && track.album !== 'Local Library') {
      params.set('album_name', track.album.trim());
    }
    if (durationSec > 0) {
      params.set('duration', String(durationSec));
    }

    const res = await fetch(`https://lrclib.net/api/get?${params.toString()}`, {
      method: 'GET',
      headers: LRCLIB_HEADERS,
      signal,
    });
    if (res.ok) {
      const exact = toResult((await res.json()) as LrclibRecord);
      if (exact) return exact;
    } else if (res.status !== 404) {
      throw new Error(`LRCLIB returned HTTP ${res.status}`);
    }
  }

  const query = [hasArtist ? rawArtist : '', cleanTitle || track.title].filter(Boolean).join(' ').trim();
  if (!query) return null;

  const searchRes = await fetch(`https://lrclib.net/api/search?q=${encodeURIComponent(query)}`, {
    method: 'GET',
    headers: LRCLIB_HEADERS,
    signal,
  });
  if (!searchRes.ok) {
    throw new Error(`LRCLIB search returned HTTP ${searchRes.status}`);
  }

  const list = (await searchRes.json()) as LrclibRecord[];
  if (!Array.isArray(list) || list.length === 0) return null;

  const withSynced = list.filter(
    (item) => typeof item.syncedLyrics === 'string' && item.syncedLyrics.trim().length > 0
  );
  if (withSynced.length > 0) {
    if (durationSec > 0) {
      const close = withSynced
        .filter((item) => typeof item.duration === 'number' && Math.abs(item.duration - durationSec) <= 6)
        .sort((a, b) => Math.abs((a.duration ?? 0) - durationSec) - Math.abs((b.duration ?? 0) - durationSec));
      if (close.length > 0) return toResult(close[0]);
    }
    return toResult(withSynced[0]);
  }

  const withPlain = list.find(
    (item) => typeof item.plainLyrics === 'string' && item.plainLyrics.trim().length > 0
  );
  return toResult(withPlain);
}
