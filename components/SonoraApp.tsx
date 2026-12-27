'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Search,
  Play,
  Pause,
  Heart,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  Upload,
  FolderOpen,
  FileAudio,
  ListPlus,
  Trash2,
  Download,
  PlayCircle,
  Plus,
  PanelRight,
  AudioWaveform,
  Check,
  X,
} from 'lucide-react';
import {
  DEFAULT_ACCENT,
  DEFAULT_EQ_STATE,
  EQ_PRESETS,
  STORAGE_KEYS,
  clamp,
  formatTime,
} from '@/lib/constants';
import { audioEngine } from '@/lib/audio-engine';
import { createDemoTrack } from '@/lib/demo-track';
import {
  collectDroppedFiles,
  detectFormat,
  exportPlaylistToM3U8,
  extractDominantColor,
  getExtension,
  isSupportedAudioFile,
  makeTrackKey,
  normalizeBaseKey,
  parseFileNameFallback,
  parseLrc,
  probeAudioDuration,
  readAudioMetadata,
} from '@/lib/metadata';
import type {
  AudioFormat,
  DominantColor,
  EqPresetId,
  EqState,
  NavView,
  Playlist,
  RepeatMode,
  RightTab,
  SortDir,
  SortField,
  Track,
  VisualizerMode,
} from '@/lib/types';
import { CoverArt } from './CoverArt';
import { PlayerBar } from './PlayerBar';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { Visualizer } from './Visualizer';
import { cn } from '@/lib/utils';

function safeReadJson<T>(key: string, fallback: T): T {
  try {
    const raw = window.localStorage.getItem(key);
    if (!raw) return fallback;
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

function safeWriteJson(key: string, value: unknown): void {
  try {
    window.localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Ignore storage quota or private browsing errors
  }
}

function revokeTrackUrls(list: Track[]): void {
  for (const t of list) {
    if (t.isBlobUrl) URL.revokeObjectURL(t.url);
    if (t.isCoverBlobUrl && t.coverUrl) URL.revokeObjectURL(t.coverUrl);
  }
}

const IMPORT_CONCURRENCY = 6;

export function SonoraApp() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const tracksRef = useRef<Track[]>([]);

  // Core library & playback state
  const [tracks, setTracks] = useState<Track[]>([]);
  const [currentTrackId, setCurrentTrackId] = useState<string | null>(null);
  const [isPlaying, setIsPlaying] = useState(false);
  const [duration, setDuration] = useState(0);
  const [volume, setVolume] = useState(0.82);
  const [muted, setMuted] = useState(false);
  const [shuffle, setShuffle] = useState(false);
  const [repeat, setRepeat] = useState<RepeatMode>('off');
  const [queueIds, setQueueIds] = useState<string[]>([]);

  // Persisted collections & preferences
  const [favoriteKeys, setFavoriteKeys] = useState<string[]>([]);
  const [recentKeys, setRecentKeys] = useState<string[]>([]);
  const [playlists, setPlaylists] = useState<Playlist[]>([]);
  const [eq, setEq] = useState<EqState>(DEFAULT_EQ_STATE);
  const [customEq, setCustomEq] = useState<{ bands: number[]; preamp: number }>({
    bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
    preamp: 0,
  });
  const [visualizerMode, setVisualizerMode] = useState<VisualizerMode>('bars');

  // UI state
  const [activeView, setActiveView] = useState<NavView>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [formatFilter, setFormatFilter] = useState<'ALL' | AudioFormat>('ALL');
  const [sortField, setSortField] = useState<SortField>('title');
  const [sortDir, setSortDir] = useState<SortDir>('asc');
  const [rightPanelOpen, setRightPanelOpen] = useState(true);
  const [rightTab, setRightTab] = useState<RightTab>('lyrics');
  const [showVisualizer, setShowVisualizer] = useState(true);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [extractedAccent, setExtractedAccent] = useState<DominantColor>(DEFAULT_ACCENT);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [toast, setToast] = useState<string | null>(null);

  const dragCounterRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const playedInShuffleRef = useRef<Set<string>>(new Set());
  const importGenRef = useRef(0);
  const activeImportsRef = useRef(0);

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Hydrate persisted state from localStorage on mount & adapt right panel on smaller screens
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      const savedEq = safeReadJson<EqState | null>(STORAGE_KEYS.eq, null);
      if (savedEq && Array.isArray(savedEq.bands) && savedEq.bands.length === 10) {
        setEq(savedEq);
        audioEngine.applyEq(savedEq);
      }
      const savedCustom = safeReadJson<{ bands: number[]; preamp: number } | null>(
        STORAGE_KEYS.customEq,
        null
      );
      if (savedCustom && Array.isArray(savedCustom.bands) && savedCustom.bands.length === 10) {
        setCustomEq(savedCustom);
      }
      const savedFavs = safeReadJson<string[]>(STORAGE_KEYS.favorites, []);
      if (Array.isArray(savedFavs)) setFavoriteKeys(savedFavs);
      const savedRecent = safeReadJson<string[]>(STORAGE_KEYS.recent, []);
      if (Array.isArray(savedRecent)) setRecentKeys(savedRecent);
      const savedPlaylists = safeReadJson<Playlist[]>(STORAGE_KEYS.playlists, []);
      if (Array.isArray(savedPlaylists)) setPlaylists(savedPlaylists);
      const savedVol = safeReadJson<number | null>(STORAGE_KEYS.volume, null);
      if (typeof savedVol === 'number' && Number.isFinite(savedVol)) {
        setVolume(clamp(savedVol, 0, 1));
      }
      const savedViz = safeReadJson<VisualizerMode | null>(STORAGE_KEYS.visualizerMode, null);
      if (savedViz === 'bars' || savedViz === 'wave') {
        setVisualizerMode(savedViz);
      }
      if (window.innerWidth < 1280) {
        setRightPanelOpen(false);
      }
      hydratedRef.current = true;
    });
    return () => {
      cancelled = true;
    };
  }, []);

  // Cleanup all created object URLs on unmount to avoid memory leaks
  useEffect(() => {
    return () => {
      importGenRef.current += 1;
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      revokeTrackUrls(tracksRef.current);
    };
  }, []);

  // Persist changes to localStorage only after hydration finishes
  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.eq, eq);
    audioEngine.applyEq(eq);
  }, [eq]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.customEq, customEq);
  }, [customEq]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.favorites, favoriteKeys);
  }, [favoriteKeys]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.recent, recentKeys);
  }, [recentKeys]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.playlists, playlists);
  }, [playlists]);

  useEffect(() => {
    if (audioRef.current) audioRef.current.volume = muted ? 0 : volume;
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.volume, volume);
  }, [volume, muted]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.visualizerMode, visualizerMode);
  }, [visualizerMode]);

  // Close add-to-playlist popover on outside click
  useEffect(() => {
    if (!playlistMenuTrackId) return;
    const handleClick = () => setPlaylistMenuTrackId(null);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [playlistMenuTrackId]);

  const currentTrack = useMemo(
    () => tracks.find((t) => t.id === currentTrackId) ?? null,
    [tracks, currentTrackId]
  );

  // Extract dominant color whenever currentTrack cover changes
  useEffect(() => {
    const coverUrl = currentTrack?.coverUrl;
    if (!coverUrl) return;
    let cancelled = false;
    extractDominantColor(coverUrl).then((color) => {
      if (!cancelled) setExtractedAccent(color);
    });
    return () => {
      cancelled = true;
    };
  }, [currentTrack?.coverUrl]);

  const accent = currentTrack?.coverUrl ? extractedAccent : DEFAULT_ACCENT;

  // Initialize Web Audio API graph and attach audio element
  const ensureAudioReady = useCallback(async () => {
    const el = audioRef.current;
    if (!el) return;
    audioEngine.init(el);
    audioEngine.applyEq(eq);
    await audioEngine.resume();
  }, [eq]);

  const playTrack = useCallback(
    async (track: Track, autoPlay = true, nextQueueIds?: string[]) => {
      const el = audioRef.current;
      if (!el) return;

      if (nextQueueIds) {
        setQueueIds(nextQueueIds);
        playedInShuffleRef.current.clear();
      }

      setCurrentTrackId(track.id);
      setDuration(track.duration || 0);
      setRecentKeys((prev) => [track.key, ...prev.filter((k) => k !== track.key)].slice(0, 50));

      if (el.src !== track.url) {
        el.src = track.url;
        el.load();
      } else {
        el.currentTime = 0;
      }
      el.volume = muted ? 0 : volume;

      if (autoPlay) {
        await ensureAudioReady();
        try {
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        }
      }
    },
    [ensureAudioReady, muted, volume]
  );

  const playTrackById = useCallback(
    async (trackId: string, autoPlay = true, nextQueueIds?: string[]) => {
      const track = tracksRef.current.find((t) => t.id === trackId);
      if (!track) return;
      await playTrack(track, autoPlay, nextQueueIds);
    },
    [playTrack]
  );

  const activeQueueTracks = useMemo(() => {
    const map = new Map(tracks.map((t) => [t.id, t]));
    return queueIds.map((id) => map.get(id)).filter((t): t is Track => Boolean(t));
  }, [tracks, queueIds]);

  const togglePlay = useCallback(async () => {
    const el = audioRef.current;
    if (!el) return;
    if (!currentTrack) {
      const nextTrack = activeQueueTracks[0] ?? tracksRef.current[0];
      if (nextTrack) {
        const seedQueue =
          activeQueueTracks.length === 0 ? tracksRef.current.map((t) => t.id) : undefined;
        await playTrack(nextTrack, true, seedQueue);
      }
      return;
    }

    await ensureAudioReady();
    if (el.paused) {
      if (!el.src || el.src !== currentTrack.url) {
        el.src = currentTrack.url;
      }
      try {
        await el.play();
        setIsPlaying(true);
      } catch {
        setIsPlaying(false);
      }
    } else {
      el.pause();
      setIsPlaying(false);
    }
  }, [activeQueueTracks, currentTrack, ensureAudioReady, playTrack]);

  const handleSeek = useCallback((time: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(time)) return;
    const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
    const clamped = clamp(time, 0, maxDur || 0);
    el.currentTime = clamped;
  }, [duration]);

  const handleNext = useCallback(async () => {
    const list = activeQueueTracks;
    if (list.length === 0) return;

    if (shuffle && list.length > 1) {
      if (currentTrackId) {
        playedInShuffleRef.current.add(currentTrackId);
      }
      let unplayed = list.filter((t) => !playedInShuffleRef.current.has(t.id));
      if (unplayed.length === 0) {
        if (repeat === 'off') {
          const el = audioRef.current;
          if (el) {
            el.pause();
            el.currentTime = 0;
          }
          setIsPlaying(false);
          playedInShuffleRef.current.clear();
          return;
        }
        playedInShuffleRef.current.clear();
        if (currentTrackId) {
          playedInShuffleRef.current.add(currentTrackId);
        }
        unplayed = list.filter((t) => t.id !== currentTrackId);
      }
      const next = unplayed[Math.floor(Math.random() * unplayed.length)];
      await playTrack(next, true);
      return;
    }

    const idx = list.findIndex((t) => t.id === currentTrackId);
    if (idx < 0) {
      await playTrack(list[0], true);
      return;
    }
    const nextIdx = (idx + 1) % list.length;
    if (nextIdx === 0 && repeat === 'off' && idx === list.length - 1) {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.currentTime = 0;
      }
      setIsPlaying(false);
      return;
    }
    await playTrack(list[nextIdx], true);
  }, [activeQueueTracks, currentTrackId, playTrack, repeat, shuffle]);

  const handlePrev = useCallback(async () => {
    const el = audioRef.current;
    if (el && el.currentTime > 3) {
      handleSeek(0);
      return;
    }
    const list = activeQueueTracks;
    if (list.length === 0) return;
    const idx = list.findIndex((t) => t.id === currentTrackId);
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    await playTrack(list[prevIdx], true);
  }, [activeQueueTracks, currentTrackId, handleSeek, playTrack]);

  const handleTrackEnded = useCallback(() => {
    if (repeat === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }
    void handleNext();
  }, [handleNext, repeat]);

  // OS MediaSession integration
  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    const ms = navigator.mediaSession;
    if (!currentTrack) {
      ms.metadata = null;
      return;
    }
    try {
      ms.metadata = new MediaMetadata({
        title: currentTrack.title,
        artist: currentTrack.artist,
        album: currentTrack.album,
        artwork: currentTrack.coverUrl
          ? [{ src: currentTrack.coverUrl, sizes: '512x512', type: 'image/jpeg' }]
          : [],
      });
    } catch {
      // Ignore if MediaMetadata unavailable
    }

    const bind = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        ms.setActionHandler(action, handler);
      } catch {
        // Unsupported action on platform
      }
    };

    bind('play', () => {
      if (audioRef.current?.paused) void togglePlay();
    });
    bind('pause', () => {
      if (audioRef.current && !audioRef.current.paused) void togglePlay();
    });
    bind('previoustrack', () => void handlePrev());
    bind('nexttrack', () => void handleNext());
    bind('seekto', (details) => {
      if (typeof details.seekTime === 'number') handleSeek(details.seekTime);
    });

    return () => {
      bind('play', null);
      bind('pause', null);
      bind('previoustrack', null);
      bind('nexttrack', null);
      bind('seekto', null);
    };
  }, [currentTrack, handleNext, handlePrev, handleSeek, togglePlay]);

  useEffect(() => {
    if (typeof navigator === 'undefined' || !('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.playbackState = !currentTrack
        ? 'none'
        : isPlaying
          ? 'playing'
          : 'paused';
    } catch {
      // Ignore if playbackState is unsupported
    }
  }, [currentTrack, isPlaying]);

  // Keyboard shortcuts (Space, Left/Right 5s, Up/Down volume, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      const target = e.target as HTMLElement | null;
      if (
        target &&
        (target.tagName === 'INPUT' ||
          target.tagName === 'TEXTAREA' ||
          target.tagName === 'SELECT' ||
          target.isContentEditable)
      ) {
        return;
      }

      if (e.code === 'Space') {
        if (
          target &&
          (target.tagName === 'BUTTON' ||
            target.tagName === 'A' ||
            target.getAttribute('role') === 'button')
        ) {
          return;
        }
        e.preventDefault();
        void togglePlay();
      } else if (e.code === 'ArrowRight') {
        e.preventDefault();
        handleSeek((audioRef.current?.currentTime ?? 0) + 5);
      } else if (e.code === 'ArrowLeft') {
        e.preventDefault();
        handleSeek((audioRef.current?.currentTime ?? 0) - 5);
      } else if (e.code === 'ArrowUp') {
        e.preventDefault();
        setMuted(false);
        setVolume((v) => clamp(Math.round((v + 0.05) * 100) / 100, 0, 1));
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        setVolume((v) => clamp(Math.round((v - 0.05) * 100) / 100, 0, 1));
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        setMuted((m) => !m);
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSeek, togglePlay]);

  // ---------- Import Pipeline (Files, Folders, Drag & Drop, LRC Auto-pairing) ----------

  const ingestFiles = useCallback(
    async (fileList: File[]) => {
      if (fileList.length === 0) return;
      const myGen = importGenRef.current;
      activeImportsRef.current += 1;
      setImporting(true);

      try {
        const audioFiles: File[] = [];
        const lrcFiles: File[] = [];

        for (const file of fileList) {
          const ext = getExtension(file.name);
          if (ext === 'lrc') {
            lrcFiles.push(file);
          } else if (isSupportedAudioFile(file)) {
            audioFiles.push(file);
          }
        }

        // Build lookup map for .lrc files
        const lrcMap = new Map<string, { raw: string; fileName: string }>();
        for (const lf of lrcFiles) {
          try {
            const text = await lf.text();
            lrcMap.set(normalizeBaseKey(lf.name), { raw: text, fileName: lf.name });
          } catch {
            // ignore unreadable lrc
          }
        }

        if (importGenRef.current !== myGen) return;

        const existingKeys = new Set(tracksRef.current.map((t) => t.key));
        const filesToProcess: Array<{ file: File; key: string }> = [];
        for (const file of audioFiles) {
          const key = makeTrackKey(file.name, file.size);
          if (existingKeys.has(key)) continue;
          existingKeys.add(key);
          filesToProcess.push({ file, key });
        }

        const newTracks: Track[] = [];
        for (let i = 0; i < filesToProcess.length; i += IMPORT_CONCURRENCY) {
          const chunk = filesToProcess.slice(i, i + IMPORT_CONCURRENCY);
          const built = await Promise.all(
            chunk.map(async ({ file, key }): Promise<Track> => {
              const url = URL.createObjectURL(file);
              const fallback = parseFileNameFallback(file.name);
              const [tags, dur] = await Promise.all([
                readAudioMetadata(file),
                probeAudioDuration(url),
              ]);
              const baseKey = normalizeBaseKey(file.name);
              const matchedLrc = lrcMap.get(baseKey);

              return {
                id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                key,
                fileName: file.name,
                title: tags.title || fallback.title,
                artist: tags.artist || fallback.artist,
                album: tags.album || 'Local Library',
                format: detectFormat(file.name),
                duration: dur,
                fileSize: file.size,
                url,
                coverUrl: tags.coverUrl,
                lyrics: matchedLrc ? parseLrc(matchedLrc.raw) : undefined,
                lyricsFileName: matchedLrc?.fileName,
                addedAt: Date.now(),
                isBlobUrl: true,
                isCoverBlobUrl: Boolean(tags.coverUrl),
              };
            })
          );

          newTracks.push(...built);
          if (importGenRef.current !== myGen) {
            revokeTrackUrls(newTracks);
            return;
          }
        }

        // Re-check duplicates against latest library in case another import finished first
        const latestKeys = new Set(tracksRef.current.map((t) => t.key));
        const uniqueNewTracks: Track[] = [];
        const dupTracks: Track[] = [];
        for (const t of newTracks) {
          if (latestKeys.has(t.key)) {
            dupTracks.push(t);
          } else {
            latestKeys.add(t.key);
            uniqueNewTracks.push(t);
          }
        }
        if (dupTracks.length > 0) revokeTrackUrls(dupTracks);

        // Also auto-pair any dropped .lrc files with already-imported tracks
        const pairedExisting =
          lrcMap.size > 0
            ? tracksRef.current.filter((t) => lrcMap.has(normalizeBaseKey(t.fileName))).length
            : 0;
        const pairedNew = uniqueNewTracks.filter((t) => Boolean(t.lyrics)).length;
        const totalPaired = pairedNew + pairedExisting;

        if (lrcMap.size > 0) {
          setTracks((prev) => {
            const updated = prev.map((t) => {
              const match = lrcMap.get(normalizeBaseKey(t.fileName));
              if (match) {
                return {
                  ...t,
                  lyrics: parseLrc(match.raw),
                  lyricsFileName: match.fileName,
                };
              }
              return t;
            });
            return [...updated, ...uniqueNewTracks];
          });
        } else if (uniqueNewTracks.length > 0) {
          setTracks((prev) => [...prev, ...uniqueNewTracks]);
        }

        if (uniqueNewTracks.length > 0) {
          setQueueIds((prev) => [...prev, ...uniqueNewTracks.map((t) => t.id)]);
          const msg =
            uniqueNewTracks.length === 1
              ? `Imported "${uniqueNewTracks[0].title}"`
              : `Imported ${uniqueNewTracks.length} tracks`;
          const lrcNote = totalPaired > 0 ? ` · ${totalPaired} .lrc paired` : '';
          showToast(msg + lrcNote);
        } else if (pairedExisting > 0) {
          showToast(`Paired ${pairedExisting} .lrc file${pairedExisting > 1 ? 's' : ''}`);
        } else if (audioFiles.length === 0 && lrcFiles.length === 0) {
          showToast('No supported audio files found (FLAC, MP3, WAV, M4A, OGG)');
        } else {
          showToast('Tracks are already in your library');
        }
      } finally {
        activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
        if (activeImportsRef.current === 0) setImporting(false);
      }
    },
    [showToast]
  );

  const handleManualLrcFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentTrackId) return;
    try {
      const text = await file.text();
      const parsed = parseLrc(text);
      if (parsed.length === 0) {
        showToast('No valid [mm:ss.xx] timestamps found in .lrc file');
        return;
      }
      setTracks((prev) =>
        prev.map((t) =>
          t.id === currentTrackId
            ? { ...t, lyrics: parsed, lyricsFileName: file.name }
            : t
        )
      );
      showToast(`Loaded ${parsed.length} synced lines from ${file.name}`);
    } catch {
      showToast('Could not read .lrc file');
    }
  };

  const handleLoadDemoTrack = useCallback(async () => {
    const existing = tracksRef.current.find((t) => t.isDemo);
    if (existing) {
      await playTrack(existing, true);
      setRightPanelOpen(true);
      setRightTab('lyrics');
      return;
    }
    const demo = createDemoTrack();
    tracksRef.current = [demo, ...tracksRef.current];
    setTracks((prev) => (prev.some((t) => t.id === demo.id) ? prev : [demo, ...prev]));
    setQueueIds((prev) => (prev.includes(demo.id) ? prev : [demo.id, ...prev]));
    setRightPanelOpen(true);
    setRightTab('lyrics');
    showToast('Loaded demo track with synced lyrics');
    await playTrack(demo, true);
  }, [playTrack, showToast]);

  // Drag & drop handlers
  const handleDragEnter = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current += 1;
    if (e.dataTransfer.types.includes('Files')) {
      setIsDragging(true);
    }
  };

  const handleDragLeave = (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = Math.max(0, dragCounterRef.current - 1);
    if (dragCounterRef.current === 0) setIsDragging(false);
  };

  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
  };

  const handleDrop = async (e: React.DragEvent) => {
    e.preventDefault();
    dragCounterRef.current = 0;
    setIsDragging(false);
    const files = await collectDroppedFiles(e.dataTransfer);
    await ingestFiles(files);
  };

  // ---------- Equalizer Handlers ----------

  const handleEqBandChange = (index: number, db: number) => {
    const nextBands = [...eq.bands];
    nextBands[index] = clamp(db, -12, 12);
    setCustomEq({ bands: nextBands, preamp: eq.preamp });
    setEq((prev) => ({
      ...prev,
      preset: 'custom',
      bands: nextBands,
      bypass: false,
    }));
  };

  const handleEqPreampChange = (db: number) => {
    const val = clamp(db, -12, 12);
    setCustomEq({ bands: [...eq.bands], preamp: val });
    setEq((prev) => ({
      ...prev,
      preset: 'custom',
      preamp: val,
      bypass: false,
    }));
  };

  const handleEqPresetChange = (presetId: EqPresetId) => {
    if (presetId === 'custom') {
      setEq((prev) => ({
        ...prev,
        preset: 'custom',
        bands: [...customEq.bands],
        preamp: customEq.preamp,
        bypass: false,
      }));
      return;
    }
    const found = EQ_PRESETS.find((p) => p.id === presetId);
    if (!found) return;
    setEq((prev) => ({
      ...prev,
      preset: found.id,
      bands: [...found.bands],
      preamp: found.preamp,
      bypass: false,
    }));
  };

  const handleEqReset = () => {
    setEq({
      preset: 'flat',
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      preamp: 0,
      bypass: false,
    });
  };

  // ---------- Playlist & Track Management ----------

  const toggleFavorite = (trackKey: string) => {
    setFavoriteKeys((prev) =>
      prev.includes(trackKey) ? prev.filter((k) => k !== trackKey) : [...prev, trackKey]
    );
  };

  const createPlaylist = (name: string, initialTrackKeys: string[] = []) => {
    const pl: Playlist = {
      id: `pl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      name,
      trackKeys: initialTrackKeys,
      createdAt: Date.now(),
    };
    setPlaylists((prev) => [...prev, pl]);
    showToast(`Created playlist "${name}"`);
  };

  const deletePlaylist = (id: string) => {
    setPlaylists((prev) => prev.filter((p) => p.id !== id));
    if (activeView === `playlist:${id}`) setActiveView('all');
    showToast('Playlist deleted');
  };

  const toggleTrackInPlaylist = (playlistId: string, trackKey: string) => {
    setPlaylists((prev) =>
      prev.map((pl) => {
        if (pl.id !== playlistId) return pl;
        const exists = pl.trackKeys.includes(trackKey);
        return {
          ...pl,
          trackKeys: exists
            ? pl.trackKeys.filter((k) => k !== trackKey)
            : [...pl.trackKeys, trackKey],
        };
      })
    );
  };

  const exportPlaylist = (playlist: Playlist) => {
    const map = new Map(tracks.map((t) => [t.key, t]));
    const plTracks = playlist.trackKeys
      .map((k) => map.get(k))
      .filter((t): t is Track => Boolean(t));
    if (plTracks.length === 0) {
      showToast('Playlist has no loaded tracks to export');
      return;
    }
    exportPlaylistToM3U8(playlist.name, plTracks);
    showToast(`Exported ${playlist.name}.m3u8`);
  };

  const removeTrack = (trackId: string) => {
    const target = tracks.find((t) => t.id === trackId);
    if (!target) return;
    if (target.isBlobUrl) URL.revokeObjectURL(target.url);
    if (target.isCoverBlobUrl && target.coverUrl) URL.revokeObjectURL(target.coverUrl);

    if (currentTrackId === trackId) {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.src = '';
      }
      setCurrentTrackId(null);
      setIsPlaying(false);
      setDuration(0);
    }
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    setQueueIds((prev) => prev.filter((id) => id !== trackId));
  };

  const clearLibrary = () => {
    importGenRef.current += 1;
    activeImportsRef.current = 0;
    setImporting(false);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.src = '';
    }
    revokeTrackUrls(tracks);
    setTracks([]);
    setQueueIds([]);
    setCurrentTrackId(null);
    setIsPlaying(false);
    setDuration(0);
    showToast('Library cleared and object URLs released');
  };

  // ---------- Filtering & Sorting ----------

  const tracksByKey = useMemo(() => new Map(tracks.map((t) => [t.key, t])), [tracks]);

  const activePlaylist = useMemo(() => {
    if (!activeView.startsWith('playlist:')) return null;
    const id = activeView.slice('playlist:'.length);
    return playlists.find((p) => p.id === id) ?? null;
  }, [activeView, playlists]);

  const filteredTracks = useMemo(() => {
    let list = tracks;

    if (activeView === 'favorites') {
      const favSet = new Set(favoriteKeys);
      list = list.filter((t) => favSet.has(t.key));
    } else if (activeView === 'recent') {
      const byKey = new Map(list.map((t) => [t.key, t]));
      list = recentKeys.map((k) => byKey.get(k)).filter((t): t is Track => Boolean(t));
    } else if (activePlaylist) {
      const keySet = new Set(activePlaylist.trackKeys);
      list = list.filter((t) => keySet.has(t.key));
    }

    if (formatFilter !== 'ALL') {
      list = list.filter((t) => t.format === formatFilter);
    }

    const q = searchQuery.trim().toLowerCase();
    if (q) {
      list = list.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          t.artist.toLowerCase().includes(q) ||
          t.album.toLowerCase().includes(q) ||
          t.format.toLowerCase().includes(q)
      );
    }

    if (activeView !== 'recent') {
      const sorted = [...list].sort((a, b) => {
        let cmp = 0;
        if (sortField === 'duration') {
          cmp = (a.duration || 0) - (b.duration || 0);
        } else {
          cmp = a[sortField].localeCompare(b[sortField]);
        }
        return sortDir === 'asc' ? cmp : -cmp;
      });
      return sorted;
    }
    return list;
  }, [tracks, activeView, favoriteKeys, recentKeys, activePlaylist, formatFilter, searchQuery, sortField, sortDir]);

  const handleSort = (field: SortField) => {
    if (sortField === field) {
      setSortDir((d) => (d === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortField(field);
      setSortDir('asc');
    }
  };

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  };

  const viewTitle = activePlaylist
    ? activePlaylist.name
    : activeView === 'favorites'
      ? 'Favorites'
      : activeView === 'recent'
        ? 'Recently Played'
        : activeView === 'playlists'
          ? 'Playlists'
          : 'All Tracks';

  const favoriteSet = useMemo(() => new Set(favoriteKeys), [favoriteKeys]);
  const favoriteLoadedCount = useMemo(
    () => tracks.filter((t) => favoriteSet.has(t.key)).length,
    [tracks, favoriteSet]
  );
  const recentLoadedCount = useMemo(() => {
    const keySet = new Set(tracks.map((t) => t.key));
    return recentKeys.filter((k) => keySet.has(k)).length;
  }, [tracks, recentKeys]);

  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-zinc-950 text-zinc-100 overflow-hidden">
      {/* Hidden audio element wired to Web Audio API */}
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            if (currentTrackId) {
              setTracks((prev) =>
                prev.map((t) => (t.id === currentTrackId && !t.duration ? { ...t, duration: d } : t))
              );
            }
          }
        }}
        onPlay={() => setIsPlaying(true)}
        onPause={() => setIsPlaying(false)}
        onEnded={handleTrackEnded}
      />

      {/* Hidden file pickers */}
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept=".flac,.mp3,.wav,.m4a,.ogg,.opus,.aac,.lrc,audio/*"
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          void ingestFiles(files);
        }}
      />
      <input
        ref={folderInputRef}
        type="file"
        multiple
        {...({ webkitdirectory: '', directory: '' } as React.InputHTMLAttributes<HTMLInputElement>)}
        className="hidden"
        onChange={(e) => {
          const files = Array.from(e.target.files || []);
          e.target.value = '';
          void ingestFiles(files);
        }}
      />
      <input
        ref={lrcInputRef}
        type="file"
        accept=".lrc,text/plain"
        className="hidden"
        onChange={handleManualLrcFile}
      />

      {/* Main 3-area workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Sidebar
          activeView={activeView}
          onSelectView={setActiveView}
          totalTracks={tracks.length}
          favoriteCount={favoriteLoadedCount}
          recentCount={recentLoadedCount}
          playlists={playlists}
          onImportFiles={() => fileInputRef.current?.click()}
          onImportFolder={() => folderInputRef.current?.click()}
          onCreatePlaylist={createPlaylist}
          onDeletePlaylist={deletePlaylist}
          onExportPlaylist={exportPlaylist}
          onClearLibrary={clearLibrary}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        {/* Center Main Content Area with Drag & Drop */}
        <main
          className="relative flex-1 min-w-0 flex flex-col overflow-hidden bg-zinc-950"
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          {/* Dynamic dominant-color ambient header gradient */}
          <div
            className="pointer-events-none absolute inset-x-0 top-0 h-56 transition-opacity duration-500"
            style={{
              background: `radial-gradient(ellipse 80% 70% at 25% 0%, rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.20), transparent 72%)`,
            }}
            aria-hidden="true"
          />

          {/* Top Workspace Header */}
          <header className="relative z-10 shrink-0 px-4 sm:px-6 pt-4 pb-3 border-b border-white/[0.06] backdrop-blur-sm">
            <div className="flex items-center justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Open navigation"
                  className="lg:hidden p-2 -ml-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.06]"
                >
                  <Menu className="h-5 w-5" />
                </button>
                <div className="min-w-0">
                  <h1 className="font-[family-name:var(--font-display)] text-lg sm:text-2xl font-semibold tracking-tight text-zinc-50 truncate">
                    {viewTitle}
                  </h1>
                  <p className="text-xs text-zinc-400 flex items-center gap-1.5 mt-0.5">
                    <span className="font-mono tabular-nums">
                      {activeView === 'playlists'
                        ? `${playlists.length} playlists`
                        : `${filteredTracks.length} ${filteredTracks.length === 1 ? 'track' : 'tracks'}`}
                    </span>
                    {importing && (
                      <>
                        <span aria-hidden="true" className="text-zinc-600">·</span>
                        <span className="text-zinc-200">Reading metadata...</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-2 shrink-0">
                {activePlaylist && (
                  <button
                    type="button"
                    onClick={() => exportPlaylist(activePlaylist)}
                    className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-900 border border-white/[0.08] text-xs font-medium text-zinc-200 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span className="hidden sm:inline">Export .M3U</span>
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => setShowVisualizer((v) => !v)}
                  aria-label="Toggle visualizer"
                  className="sm:hidden p-2 rounded-lg text-zinc-300 hover:bg-white/[0.06]"
                >
                  <AudioWaveform className="h-4 w-4" />
                </button>

                <button
                  type="button"
                  onClick={handleLoadDemoTrack}
                  className="flex items-center gap-1.5 h-9 px-3 rounded-lg bg-zinc-900/90 border border-white/[0.1] text-xs font-medium text-zinc-100 hover:bg-zinc-800 transition-colors whitespace-nowrap shrink-0"
                >
                  <PlayCircle className="h-3.5 w-3.5" style={{ color: accentCss }} />
                  <span className="hidden sm:inline">Load Demo Track</span>
                  <span className="sm:hidden">Demo</span>
                </button>

                <button
                  type="button"
                  onClick={() => setRightPanelOpen((o) => !o)}
                  aria-label="Toggle side panel"
                  className="hidden sm:flex xl:hidden p-2 rounded-lg bg-zinc-900 border border-white/[0.08] text-zinc-200 hover:bg-zinc-800"
                >
                  <PanelRight className="h-4 w-4" />
                </button>
              </div>
            </div>

            {/* Search & filter controls */}
            {activeView !== 'playlists' && (
              <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-zinc-500" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder="Search title, artist, album, or format..."
                    className="w-full h-9 pl-9 pr-8 rounded-lg bg-zinc-900/80 border border-white/[0.07] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/[0.2] transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 p-1 text-zinc-500 hover:text-zinc-200"
                    >
                      <X className="h-3.5 w-3.5" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0 shrink-0">
                  {(['ALL', 'FLAC', 'MP3', 'WAV', 'M4A', 'OGG'] as const).map((fmt) => {
                    const active = formatFilter === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        onClick={() => setFormatFilter(fmt)}
                        className={cn(
                          'h-8 px-2.5 rounded-lg text-xs font-mono transition-colors whitespace-nowrap shrink-0',
                          active
                            ? 'bg-zinc-100 text-zinc-950 font-medium'
                            : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
                        )}
                      >
                        {fmt === 'ALL' ? 'All' : fmt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </header>

          {/* Optional collapsible real-time Audio Visualizer */}
          {showVisualizer && (
            <div className="relative z-10 shrink-0">
              <Visualizer
                isPlaying={isPlaying}
                mode={visualizerMode}
                accent={accent}
                onModeChange={setVisualizerMode}
                onClose={() => setShowVisualizer(false)}
              />
            </div>
          )}

          {/* Content Scroll Area */}
          <div className="relative z-10 flex-1 min-h-0 overflow-y-auto px-3 sm:px-6 py-4">
            {activeView === 'playlists' ? (
              <div className="space-y-6 max-w-4xl">
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    const trimmed = newPlaylistName.trim();
                    if (!trimmed) return;
                    createPlaylist(trimmed);
                    setNewPlaylistName('');
                  }}
                  className="flex items-center gap-2"
                >
                  <input
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder="New playlist name..."
                    maxLength={48}
                    className="flex-1 max-w-xs h-9 px-3 rounded-lg bg-zinc-900 border border-white/[0.08] text-sm text-zinc-100 placeholder:text-zinc-500 focus:outline-none focus:border-white/[0.2]"
                  />
                  <button
                    type="submit"
                    className="flex items-center gap-1.5 h-9 px-4 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors whitespace-nowrap shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Create</span>
                  </button>
                </form>

                {playlists.length === 0 ? (
                  <div className="py-16 text-center">
                    <p className="text-sm text-zinc-300 font-medium mb-1">No playlists created yet</p>
                    <p className="text-xs text-zinc-500">
                      Create a playlist above, add local tracks from the table, and export standard .m3u8 files.
                    </p>
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-3">
                    {playlists.map((pl) => {
                      const plLoadedTracks = pl.trackKeys
                        .map((k) => tracksByKey.get(k))
                        .filter((t): t is Track => Boolean(t));
                      return (
                        <div
                          key={pl.id}
                          className="p-4 rounded-xl bg-zinc-900/60 border border-white/[0.06] flex flex-col justify-between gap-4 hover:border-white/[0.12] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => setActiveView(`playlist:${pl.id}`)}
                            className="text-left min-w-0"
                          >
                            <h2 className="text-sm font-semibold text-zinc-100 truncate">{pl.name}</h2>
                            <p className="text-xs text-zinc-500 font-mono tabular-nums mt-1">
                              {pl.trackKeys.length} saved · {plLoadedTracks.length} loaded
                            </p>
                          </button>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-white/[0.05]">
                            <button
                              type="button"
                              onClick={() => {
                                if (plLoadedTracks.length > 0) {
                                  void playTrack(
                                    plLoadedTracks[0],
                                    true,
                                    plLoadedTracks.map((t) => t.id)
                                  );
                                } else {
                                  setActiveView(`playlist:${pl.id}`);
                                }
                              }}
                              className="flex items-center gap-1.5 text-xs font-medium text-zinc-200 hover:text-white"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" />
                              <span>Play</span>
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => exportPlaylist(pl)}
                                className="flex items-center gap-1 px-2 py-1 rounded-md text-xs text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]"
                              >
                                <Download className="h-3.5 w-3.5" />
                                <span>.M3U</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => deletePlaylist(pl.id)}
                                aria-label={`Delete ${pl.name}`}
                                className="p-1.5 rounded-md text-zinc-500 hover:text-rose-400 hover:bg-white/[0.06]"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            ) : filteredTracks.length === 0 ? (
              <div className="h-full min-h-[280px] flex flex-col items-center justify-center px-4 text-center">
                <div
                  className="h-14 w-14 rounded-2xl border border-white/[0.08] flex items-center justify-center mb-4 bg-zinc-900/70"
                  style={{
                    boxShadow: `0 0 40px -10px rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.45)`,
                  }}
                >
                  <Upload className="h-6 w-6 text-zinc-300" strokeWidth={1.5} />
                </div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-zinc-100 mb-1">
                  {tracks.length === 0 ? 'Drop your music library here' : 'No matching tracks'}
                </h2>
                <p className="text-sm text-zinc-400 max-w-md leading-relaxed mb-6">
                  {tracks.length === 0
                    ? 'Plays FLAC, MP3, WAV, M4A, and OGG directly in your browser. Folders with matching .lrc files pair automatically.'
                    : 'Adjust your search query or format filter to see more tracks.'}
                </p>
                {tracks.length === 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => folderInputRef.current?.click()}
                      className="flex items-center gap-2 h-10 px-4 rounded-lg bg-zinc-100 text-zinc-950 text-xs font-medium hover:bg-white transition-colors"
                    >
                      <FolderOpen className="h-4 w-4" />
                      <span>Import Folder</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-2 h-10 px-4 rounded-lg bg-zinc-900 border border-white/[0.1] text-zinc-100 text-xs font-medium hover:bg-zinc-800 transition-colors"
                    >
                      <FileAudio className="h-4 w-4" />
                      <span>Import Files</span>
                    </button>
                    <button
                      type="button"
                      onClick={handleLoadDemoTrack}
                      className="flex items-center gap-2 h-10 px-4 rounded-lg bg-zinc-900/60 border border-white/[0.08] text-zinc-200 text-xs font-medium hover:bg-zinc-800 transition-colors"
                    >
                      <PlayCircle className="h-4 w-4" style={{ color: accentCss }} />
                      <span>Load Demo Track</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full">
                {/* Table Header */}
                <div className="hidden md:grid grid-cols-[2.25rem_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4.5rem_4.5rem_5.5rem] items-center gap-3 px-3 pb-2 border-b border-white/[0.06] text-xs font-medium text-zinc-500 select-none">
                  <span className="text-center">#</span>
                  <button
                    type="button"
                    onClick={() => handleSort('title')}
                    className="flex items-center gap-1.5 text-left hover:text-zinc-200 transition-colors"
                  >
                    <span>Title</span>
                    {renderSortIcon('title')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('artist')}
                    className="flex items-center gap-1.5 text-left hover:text-zinc-200 transition-colors"
                  >
                    <span>Artist</span>
                    {renderSortIcon('artist')}
                  </button>
                  <span className="truncate">Album</span>
                  <button
                    type="button"
                    onClick={() => handleSort('format')}
                    className="flex items-center gap-1 text-left hover:text-zinc-200 transition-colors"
                  >
                    <span>Format</span>
                    {renderSortIcon('format')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('duration')}
                    className="flex items-center justify-end gap-1 hover:text-zinc-200 transition-colors"
                  >
                    <span>Time</span>
                    {renderSortIcon('duration')}
                  </button>
                  <span className="text-right">Actions</span>
                </div>

                {/* Track Rows */}
                <div className="divide-y divide-white/[0.03] mt-1">
                  {filteredTracks.map((track, idx) => {
                    const isCurrent = currentTrackId === track.id;
                    const fav = favoriteSet.has(track.key);
                    return (
                      <div
                        key={track.id}
                        className={cn(
                          'group relative grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[2.25rem_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4.5rem_4.5rem_5.5rem] items-center gap-3 px-2.5 sm:px-3 py-2 rounded-lg transition-colors',
                          isCurrent ? 'bg-white/[0.06]' : 'hover:bg-white/[0.035]'
                        )}
                      >
                        {/* Index / Play button (desktop) */}
                        <button
                          type="button"
                          onClick={() =>
                            isCurrent
                              ? void togglePlay()
                              : void playTrackById(
                                  track.id,
                                  true,
                                  filteredTracks.map((t) => t.id)
                                )
                          }
                          aria-label={isCurrent && isPlaying ? `Pause ${track.title}` : `Play ${track.title}`}
                          className="hidden md:flex items-center justify-center h-8 w-8 rounded-md font-mono text-xs tabular-nums text-zinc-500 hover:text-zinc-100"
                        >
                          {isCurrent && isPlaying ? (
                            <Pause className="h-3.5 w-3.5 fill-current" style={{ color: accentCss }} />
                          ) : isCurrent ? (
                            <Play className="h-3.5 w-3.5 fill-current" style={{ color: accentCss }} />
                          ) : (
                            <>
                              <span className="group-hover:hidden">{idx + 1}</span>
                              <Play className="hidden group-hover:block h-3.5 w-3.5 fill-current text-zinc-100" />
                            </>
                          )}
                        </button>

                        {/* Cover + Title (clickable to play) */}
                        <button
                          type="button"
                          onClick={() =>
                            isCurrent
                              ? void togglePlay()
                              : void playTrackById(
                                  track.id,
                                  true,
                                  filteredTracks.map((t) => t.id)
                                )
                          }
                          className="flex items-center gap-3 min-w-0 text-left"
                        >
                          <CoverArt src={track.coverUrl} alt={track.title} size="xs" />
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                'text-sm truncate leading-tight',
                                isCurrent ? 'font-semibold text-zinc-50' : 'font-medium text-zinc-100'
                              )}
                              style={isCurrent ? { color: accentCss } : undefined}
                            >
                              {track.title}
                            </p>
                            <p className="text-xs text-zinc-400 truncate md:hidden mt-0.5">
                              {track.artist} · <span className="font-mono text-[10px] text-zinc-500">{track.format}</span>
                              {track.lyrics && track.lyrics.length > 0 && (
                                <span className="text-zinc-500"> · LRC</span>
                              )}
                            </p>
                            {track.lyrics && track.lyrics.length > 0 && (
                              <span className="hidden md:inline text-[10px] text-zinc-500">
                                Synced lyrics
                              </span>
                            )}
                          </div>
                        </button>

                        {/* Artist (desktop) */}
                        <span className="hidden md:block text-sm text-zinc-400 truncate">
                          {track.artist}
                        </span>

                        {/* Album (desktop) */}
                        <span className="hidden md:block text-sm text-zinc-500 truncate">
                          {track.album}
                        </span>

                        {/* Format (clean unboxed typographic label) */}
                        <span className="hidden md:block font-mono text-[11px] text-zinc-400">
                          {track.format}
                        </span>

                        {/* Duration */}
                        <span className="hidden md:block font-mono text-xs tabular-nums text-zinc-400 text-right">
                          {formatTime(track.duration)}
                        </span>

                        {/* Row actions */}
                        <div className="flex items-center justify-end gap-0.5">
                          <span className="md:hidden font-mono text-[11px] tabular-nums text-zinc-500 mr-1.5">
                            {formatTime(track.duration)}
                          </span>
                          <button
                            type="button"
                            onClick={() => toggleFavorite(track.key)}
                            aria-label={fav ? 'Remove favorite' : 'Add favorite'}
                            className={cn(
                              'p-1.5 rounded-md transition-colors',
                              fav ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'
                            )}
                          >
                            <Heart className={cn('h-3.5 w-3.5', fav && 'fill-current')} />
                          </button>

                          <div className="relative">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPlaylistMenuTrackId((prev) => (prev === track.id ? null : track.id));
                              }}
                              aria-label="Add to playlist"
                              className="p-1.5 rounded-md text-zinc-500 hover:text-zinc-100 transition-colors"
                            >
                              <ListPlus className="h-3.5 w-3.5" />
                            </button>

                            {playlistMenuTrackId === track.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-8 z-40 w-48 rounded-xl bg-zinc-900 border border-white/[0.1] shadow-2xl p-1.5 space-y-0.5"
                              >
                                <p className="px-2 py-1 text-[11px] font-medium text-zinc-500">
                                  Add to playlist
                                </p>
                                {playlists.length === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      createPlaylist('Favorites Mix', [track.key]);
                                      setPlaylistMenuTrackId(null);
                                    }}
                                    className="w-full text-left px-2 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06]"
                                  >
                                    + Create &quot;Favorites Mix&quot;
                                  </button>
                                ) : (
                                  playlists.map((pl) => {
                                    const inPl = pl.trackKeys.includes(track.key);
                                    return (
                                      <button
                                        key={pl.id}
                                        type="button"
                                        onClick={() => toggleTrackInPlaylist(pl.id, track.key)}
                                        className="w-full flex items-center justify-between gap-2 px-2 py-1.5 rounded-lg text-xs text-zinc-200 hover:bg-white/[0.06]"
                                      >
                                        <span className="truncate">{pl.name}</span>
                                        {inPl && <Check className="h-3.5 w-3.5 text-zinc-100 shrink-0" />}
                                      </button>
                                    );
                                  })
                                )}
                              </div>
                            )}
                          </div>

                          <button
                            type="button"
                            onClick={() =>
                              activePlaylist
                                ? toggleTrackInPlaylist(activePlaylist.id, track.key)
                                : removeTrack(track.id)
                            }
                            aria-label={activePlaylist ? 'Remove from playlist' : 'Remove track'}
                            className="hidden sm:flex p-1.5 rounded-md text-zinc-600 hover:text-rose-400 transition-colors"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>

          {/* Drag-and-drop overlay */}
          {isDragging && (
            <div className="pointer-events-none absolute inset-3 z-40 rounded-2xl border-2 border-dashed border-zinc-300/60 bg-zinc-950/85 backdrop-blur-md flex flex-col items-center justify-center text-center p-6">
              <Upload className="h-9 w-9 text-zinc-100 mb-3" strokeWidth={1.5} />
              <p className="font-[family-name:var(--font-display)] text-lg font-semibold text-zinc-50">
                Drop audio files or folders
              </p>
              <p className="text-xs text-zinc-400 mt-1">
                FLAC, MP3, WAV, M4A, OGG and matching .lrc lyrics
              </p>
            </div>
          )}

          {/* Subtle toast notification */}
          {toast && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-lg bg-zinc-900/95 border border-white/[0.1] text-xs text-zinc-100 shadow-2xl backdrop-blur-md whitespace-nowrap max-w-[90%]"
            >
              <span className="truncate block">{toast}</span>
            </div>
          )}
        </main>

        {/* Right Collapsible Panel (Lyrics / Equalizer / Queue) */}
        <RightPanel
          open={rightPanelOpen}
          onClose={() => setRightPanelOpen(false)}
          tab={rightTab}
          onTabChange={setRightTab}
          currentTrack={currentTrack}
          audioRef={audioRef}
          isPlaying={isPlaying}
          accent={accent}
          onSeek={handleSeek}
          onLoadLrcClick={() => lrcInputRef.current?.click()}
          eq={eq}
          onEqBandChange={handleEqBandChange}
          onEqPreampChange={handleEqPreampChange}
          onEqPresetChange={handleEqPresetChange}
          onEqBypassToggle={() => setEq((prev) => ({ ...prev, bypass: !prev.bypass }))}
          onEqReset={handleEqReset}
          queue={activeQueueTracks}
          onPlayTrack={(id) => {
            playedInShuffleRef.current.clear();
            void playTrackById(id, true);
          }}
          onRemoveFromQueue={(id) => setQueueIds((prev) => prev.filter((qid) => qid !== id))}
        />
      </div>

      {/* Persistent Bottom Player Bar */}
      <PlayerBar
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        audioRef={audioRef}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        isFavorite={Boolean(currentTrack && favoriteSet.has(currentTrack.key))}
        showVisualizer={showVisualizer}
        rightPanelOpen={rightPanelOpen}
        accent={accent}
        onTogglePlay={() => void togglePlay()}
        onPrev={() => void handlePrev()}
        onNext={() => void handleNext()}
        onSeek={handleSeek}
        onVolumeChange={(v) => {
          setMuted(false);
          setVolume(clamp(v, 0, 1));
        }}
        onToggleMute={() => setMuted((m) => !m)}
        onToggleShuffle={() => {
          playedInShuffleRef.current.clear();
          setShuffle((s) => !s);
        }}
        onCycleRepeat={() =>
          setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'))
        }
        onToggleFavorite={() => {
          if (currentTrack) toggleFavorite(currentTrack.key);
        }}
        onToggleVisualizer={() => setShowVisualizer((v) => !v)}
        onToggleRightPanel={() => setRightPanelOpen((o) => !o)}
      />
    </div>
  );
}
