import { cleanTrackText } from './lyrics';

export interface OnlineCoverCandidate {
  id: string;
  trackName: string;
  artistName: string;
  collectionName: string;
  thumbUrl: string;
  coverUrl: string;
}

interface ItunesSearchResult {
  trackId?: number;
  collectionId?: number;
  trackName?: string;
  artistName?: string;
  collectionName?: string;
  artworkUrl100?: string;
}

interface ItunesSearchResponse {
  results?: ItunesSearchResult[];
}

function upgradeArtworkUrl(url: string, size: number): string {
  return url.replace(/\/\d+x\d+bb(\.[a-z]+)$/i, `/${size}x${size}bb$1`);
}

function scoreMatch(item: ItunesSearchResult, title: string, artist: string): number {
  const tNorm = title.toLowerCase();
  const aNorm = artist.toLowerCase();
  const itemTitle = (item.trackName ?? '').toLowerCase();
  const itemArtist = (item.artistName ?? '').toLowerCase();

  let score = 0;
  if (tNorm && itemTitle === tNorm) score += 4;
  else if (tNorm && itemTitle.includes(tNorm)) score += 2;
  if (aNorm && itemArtist === aNorm) score += 4;
  else if (aNorm && itemArtist.includes(aNorm)) score += 2;
  return score;
}

export async function searchOnlineCovers(
  track: { title: string; artist: string; album?: string },
  signal?: AbortSignal
): Promise<OnlineCoverCandidate[]> {
  const cleanTitle = cleanTrackText(track.title);
  const rawArtist = track.artist.trim();
  const hasArtist = Boolean(rawArtist) && rawArtist.toLowerCase() !== 'unknown artist';
  const query = [hasArtist ? rawArtist : '', cleanTitle || track.title]
    .filter(Boolean)
    .join(' ')
    .trim();

  if (!query) return [];

  const params = new URLSearchParams({
    term: query,
    media: 'music',
    entity: 'song',
    limit: '8',
  });

  const res = await fetch(`https://itunes.apple.com/search?${params.toString()}`, {
    method: 'GET',
    signal,
  });

  if (!res.ok) {
    throw new Error(`Cover search returned HTTP ${res.status}`);
  }

  const data = (await res.json()) as ItunesSearchResponse;
  const results = Array.isArray(data.results) ? data.results : [];

  const seenArtwork = new Set<string>();
  const ranked = results
    .filter((item) => typeof item.artworkUrl100 === 'string' && item.artworkUrl100.length > 0)
    .sort((a, b) => scoreMatch(b, cleanTitle, hasArtist ? rawArtist : '') - scoreMatch(a, cleanTitle, hasArtist ? rawArtist : ''));

  const candidates: OnlineCoverCandidate[] = [];
  for (const item of ranked) {
    const rawArt = item.artworkUrl100!;
    const coverUrl = upgradeArtworkUrl(rawArt, 600);
    if (seenArtwork.has(coverUrl)) continue;
    seenArtwork.add(coverUrl);
    candidates.push({
      id: String(item.collectionId ?? item.trackId ?? candidates.length),
      trackName: item.trackName ?? cleanTitle,
      artistName: item.artistName ?? rawArtist,
      collectionName: item.collectionName ?? '',
      thumbUrl: upgradeArtworkUrl(rawArt, 200),
      coverUrl,
    });
    if (candidates.length >= 6) break;
  }

  return candidates;
}
