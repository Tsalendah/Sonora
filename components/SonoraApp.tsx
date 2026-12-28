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
  Plus,
  PanelRight,
  AudioWaveform,
  Check,
  X,
  AlertCircle,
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
import { IEM_TARGETS } from '@/lib/iem-targets';
import { getCopy } from '@/lib/i18n';
import { fetchOnlineLyrics, getCachedLyrics, saveCachedLyrics } from '@/lib/lyrics';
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
import {
  checkNativeAppUpdate,
  clearNativeFolders,
  downloadAndInstallNativeUpdate,
  getNativeAppInfo,
  getNativeSystemVolume,
  isNativeAndroid,
  minimizeNativeApp,
  onNativeBackButton,
  onNativeFolderImported,
  onNativeMetadataBatch,
  onNativePlaybackAction,
  onNativeVolumeChanged,
  onUpdateDownloadComplete,
  onUpdateDownloadProgress,
  openNativeExternalUrl,
  pickNativeFolder,
  restoreNativeFolders,
  setNativePlaybackState,
  setNativeSystemVolume,
  type AppUpdateInfo,
  type NativeFolderResult,
  type NativeMetadataUpdate,
} from '@/lib/native-folder';
import type {
  AudioFormat,
  DominantColor,
  EqPresetId,
  EqState,
  Language,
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
import { NowPlayingSheet } from './NowPlayingSheet';
import { PlayerBar } from './PlayerBar';
import { RightPanel } from './RightPanel';
import { Sidebar } from './Sidebar';
import { Visualizer } from './Visualizer';
import { cn } from '@/lib/utils';

function compareVersionStrings(a: string, b: string): number {
  const pa = a.split('.').map((p) => parseInt(p.replace(/[^0-9]/g, ''), 10) || 0);
  const pb = b.split('.').map((p) => parseInt(p.replace(/[^0-9]/g, ''), 10) || 0);
  const len = Math.max(pa.length, pb.length);
  for (let i = 0; i < len; i++) {
    const va = i < pa.length ? pa[i] : 0;
    const vb = i < pb.length ? pb[i] : 0;
    if (va !== vb) return va - vb;
  }
  return 0;
}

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
const TRACK_PAGE_SIZE = 80;

const SORT_FIELDS_ORDER: SortField[] = [
  'title',
  'artist',
  'album',
  'fileName',
  'duration',
  'format',
  'addedAt',
];
const VALID_SORT_FIELDS = new Set<string>(SORT_FIELDS_ORDER);

export function SonoraApp() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const tracksRef = useRef<Track[]>([]);
  const currentTrackIdRef = useRef<string | null>(null);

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
  const [sortMenuOpen, setSortMenuOpen] = useState(false);
  const [language, setLanguage] = useState<Language>('id');
  const t = getCopy(language);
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
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [extraPages, setExtraPages] = useState<{ key: string; count: number }>({
    key: '',
    count: TRACK_PAGE_SIZE,
  });
  const [isAndroidApp, setIsAndroidApp] = useState(false);
  const [appVersion, setAppVersion] = useState<string | null>(null);
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [sleepMode, setSleepMode] = useState<'off' | 'end-of-track' | 'timer'>('off');
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [autoEqBusy, setAutoEqBusy] = useState<EqPresetId | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lyricsAbortRef = useRef<AbortController | null>(null);

  const dragCounterRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const playedInShuffleRef = useRef<Set<string>>(new Set());
  const importGenRef = useRef(0);
  const activeImportsRef = useRef(0);
  const pendingResumeRef = useRef<{ trackKey: string; time: number } | null>(null);
  const pendingSeekRef = useRef<number | null>(null);
  const switchingTrackRef = useRef(false);
  const sleepBaseVolRef = useRef<number>(0.82);
  const volumeRef = useRef<number>(0.82);
  const mutedRef = useRef<boolean>(false);
  const lastNonZeroVolRef = useRef<number>(0.82);
  const backHandlerRef = useRef<() => void>(() => {});
  const playbackHandlersRef = useRef<{
    togglePlay: () => Promise<void>;
    handleNext: () => Promise<void>;
    handlePrev: () => Promise<void>;
    handleSeek: (time: number) => void;
  }>({
    togglePlay: async () => {},
    handleNext: async () => {},
    handlePrev: async () => {},
    handleSeek: () => {},
  });

  useEffect(() => {
    tracksRef.current = tracks;
  }, [tracks]);

  useEffect(() => {
    currentTrackIdRef.current = currentTrackId;
    lyricsAbortRef.current?.abort();
  }, [currentTrackId]);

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
      if (!isNativeAndroid()) {
        const savedVol = safeReadJson<number | null>(STORAGE_KEYS.volume, null);
        if (typeof savedVol === 'number' && Number.isFinite(savedVol)) {
          setVolume(clamp(savedVol, 0, 1));
        }
      }
      const savedViz = safeReadJson<VisualizerMode | null>(STORAGE_KEYS.visualizerMode, null);
      if (savedViz === 'bars' || savedViz === 'wave') {
        setVisualizerMode(savedViz);
      }
      const savedLang = safeReadJson<string | null>(STORAGE_KEYS.language, null);
      if (savedLang === 'en' || savedLang === 'id') {
        setLanguage(savedLang);
      }
      const savedSort = safeReadJson<{ field?: unknown; dir?: unknown } | null>(
        STORAGE_KEYS.sort,
        null
      );
      if (
        savedSort &&
        typeof savedSort.field === 'string' &&
        VALID_SORT_FIELDS.has(savedSort.field) &&
        (savedSort.dir === 'asc' || savedSort.dir === 'desc')
      ) {
        setSortField(savedSort.field as SortField);
        setSortDir(savedSort.dir);
      }
      const savedLast = safeReadJson<{ trackKey?: unknown; time?: unknown } | null>(
        STORAGE_KEYS.lastPlayback,
        null
      );
      if (savedLast && typeof savedLast.trackKey === 'string' && typeof savedLast.time === 'number') {
        pendingResumeRef.current = {
          trackKey: savedLast.trackKey,
          time: Math.max(0, savedLast.time),
        };
      }
      setIsAndroidApp(isNativeAndroid());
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
      lyricsAbortRef.current?.abort();
      if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
      revokeTrackUrls(tracksRef.current);
    };
  }, []);

  // Persist changes to localStorage only after hydration finishes.
  // eq writes are debounced so dragging the EQ sliders does not
  // stringify + write localStorage and push 11 AudioParams every pointermove.
  const eqWriteTimerRef = useRef<number | null>(null);
  const eqRef = useRef(eq);
  useEffect(() => {
    eqRef.current = eq;
    if (!hydratedRef.current) return;
    audioEngine.applyEq(eq);
    if (eqWriteTimerRef.current !== null) window.clearTimeout(eqWriteTimerRef.current);
    eqWriteTimerRef.current = window.setTimeout(() => {
      eqWriteTimerRef.current = null;
      safeWriteJson(STORAGE_KEYS.eq, eqRef.current);
    }, 300);
    return () => {
      if (eqWriteTimerRef.current !== null) {
        window.clearTimeout(eqWriteTimerRef.current);
        eqWriteTimerRef.current = null;
      }
    };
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
    volumeRef.current = volume;
    mutedRef.current = muted;
    if (volume > 0) lastNonZeroVolRef.current = volume;
    if (audioRef.current) {
      // On Android, hardware STREAM_MUSIC already controls output loudness; keep
      // the HTMLAudioElement at unity gain unless muted so we don't attenuate twice.
      audioRef.current.volume = muted ? 0 : isNativeAndroid() ? 1 : volume;
    }
    if (!hydratedRef.current || isNativeAndroid()) return;
    safeWriteJson(STORAGE_KEYS.volume, volume);
  }, [volume, muted]);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const clamped = clamp(nextVolume, 0, 1);
    setMuted(clamped === 0);
    setVolume(clamped);
    if (isNativeAndroid()) {
      setNativeSystemVolume(clamped).catch(() => {});
    }
  }, []);

  const handleToggleMute = useCallback(() => {
    const nextMuted = !mutedRef.current;
    const targetVol = volumeRef.current > 0
      ? volumeRef.current
      : lastNonZeroVolRef.current > 0
        ? lastNonZeroVolRef.current
        : 0.5;
    setMuted(nextMuted);
    if (!nextMuted && volumeRef.current <= 0) {
      setVolume(targetVol);
    }
    if (isNativeAndroid()) {
      setNativeSystemVolume(nextMuted ? 0 : targetVol).catch(() => {});
    }
  }, []);

  // Sync Android system media volume back to app (phone -> app only).
  // App -> phone sync happens solely in user-initiated handlers above so
  // delayed Android volume broadcasts can never echo back into a feedback loop.
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let disposed = false;
    let cleanup: (() => void) | null = null;
    // Initial read so app slider matches the phone on launch.
    getNativeSystemVolume()
      .then(({ volume: sysVol }) => {
        if (!disposed && typeof sysVol === 'number') {
          const clamped = clamp(sysVol, 0, 1);
          setVolume(clamped);
          setMuted(clamped === 0);
        }
      })
      .catch(() => {});
    onNativeVolumeChanged((sysVol) => {
      if (disposed) return;
      const clamped = clamp(sysVol, 0, 1);
      setVolume(clamped);
      setMuted(clamped === 0);
    })
      .then((off) => {
        if (disposed) off();
        else cleanup = off;
      })
      .catch(() => {});
    return () => {
      disposed = true;
      if (cleanup) cleanup();
    };
  }, []);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.visualizerMode, visualizerMode);
  }, [visualizerMode]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.sort, { field: sortField, dir: sortDir });
  }, [sortField, sortDir]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    safeWriteJson(STORAGE_KEYS.language, language);
  }, [language]);

  // Close sort popover on outside click
  useEffect(() => {
    if (!sortMenuOpen) return;
    const handleClick = () => setSortMenuOpen(false);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [sortMenuOpen]);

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

  const syncNativePlayback = useCallback(
    (overridePosSec?: number, overrideDurSec?: number, overrideIsPlaying?: boolean) => {
      if (!isNativeAndroid()) return;
      const el = audioRef.current;
      const effectiveDur =
        overrideDurSec !== undefined
          ? overrideDurSec
          : Number.isFinite(el?.duration) && (el?.duration ?? 0) > 0
            ? (el?.duration ?? 0)
            : duration > 0
              ? duration
              : currentTrack?.duration ?? 0;
      const effectivePos =
        overridePosSec !== undefined
          ? overridePosSec
          : Number.isFinite(el?.currentTime) && (el?.currentTime ?? 0) > 0
            ? (el?.currentTime ?? 0)
            : 0;
      void setNativePlaybackState({
        isPlaying: overrideIsPlaying ?? isPlaying,
        hasTrack: Boolean(currentTrack),
        title: currentTrack?.title,
        artist: currentTrack?.artist,
        album: currentTrack?.album,
        duration: effectiveDur,
        position: effectivePos,
        coverUrl: currentTrack?.coverUrl,
      }).catch(() => {});
    },
    [currentTrack, duration, isPlaying]
  );

  // Keep Android foreground playback service in sync so audio survives screen lock
  useEffect(() => {
    syncNativePlayback();
  }, [syncNativePlayback]);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    getNativeAppInfo()
      .then((info) => setAppVersion(info.versionName))
      .catch(() => {});
    return () => {
      void setNativePlaybackState({ isPlaying: false, hasTrack: false }).catch(() => {});
    };
  }, []);

  // Listen to native headset disconnect (auto-pause) and notification controls
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void onNativePlaybackAction((action, positionMs) => {
      if (action === 'play') {
        if (audioRef.current?.paused) {
          void playbackHandlersRef.current.togglePlay();
        }
      } else if (action === 'pause') {
        const el = audioRef.current;
        if (el && !el.paused) {
          el.pause();
          setIsPlaying(false);
        }
      } else if (action === 'toggle') {
        void playbackHandlersRef.current.togglePlay();
      } else if (action === 'next') {
        void playbackHandlersRef.current.handleNext();
      } else if (action === 'prev') {
        void playbackHandlersRef.current.handlePrev();
      } else if (action === 'seek' && typeof positionMs === 'number') {
        playbackHandlersRef.current.handleSeek(positionMs / 1000);
      }
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  // Layered Android hardware/gesture Back button handling
  useEffect(() => {
    backHandlerRef.current = () => {
      if (sortMenuOpen) {
        setSortMenuOpen(false);
        return;
      }
      if (sleepMenuOpen) {
        setSleepMenuOpen(false);
        return;
      }
      if (playlistMenuTrackId) {
        setPlaylistMenuTrackId(null);
        return;
      }
      if (nowPlayingOpen) {
        setNowPlayingOpen(false);
        return;
      }
      if (mobileSidebarOpen) {
        setMobileSidebarOpen(false);
        return;
      }
      if (rightPanelOpen && window.innerWidth < 1280) {
        setRightPanelOpen(false);
        return;
      }
      if (searchQuery.trim().length > 0) {
        setSearchQuery('');
        return;
      }
      if (activeView !== 'all') {
        setActiveView('all');
        return;
      }
      void minimizeNativeApp().catch(() => {});
    };
  }, [
    activeView,
    mobileSidebarOpen,
    nowPlayingOpen,
    playlistMenuTrackId,
    rightPanelOpen,
    searchQuery,
    sleepMenuOpen,
    sortMenuOpen,
  ]);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void onNativeBackButton(() => {
      backHandlerRef.current();
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);
  const persistLastPlayback = useCallback(() => {
    if (!hydratedRef.current || !currentTrack) return;
    const t = audioRef.current?.currentTime ?? 0;
    safeWriteJson(STORAGE_KEYS.lastPlayback, {
      trackKey: currentTrack.key,
      time: Number.isFinite(t) && t > 0 ? Math.floor(t) : 0,
    });
  }, [currentTrack]);

  useEffect(() => {
    const onVisibility = () => {
      if (document.hidden) persistLastPlayback();
      syncNativePlayback();
    };
    const onPageHide = () => persistLastPlayback();
    document.addEventListener('visibilitychange', onVisibility);
    window.addEventListener('pagehide', onPageHide);
    return () => {
      document.removeEventListener('visibilitychange', onVisibility);
      window.removeEventListener('pagehide', onPageHide);
    };
  }, [persistLastPlayback, syncNativePlayback]);

  // Restore last played track once matching tracks are loaded (without auto-playing)
  useEffect(() => {
    const pending = pendingResumeRef.current;
    if (!pending || currentTrackId || tracks.length === 0) return;
    const match = tracks.find((t) => t.key === pending.trackKey);
    if (!match) return;
    pendingResumeRef.current = null;
    pendingSeekRef.current = pending.time > 0 ? pending.time : null;
    queueMicrotask(() => {
      setCurrentTrackId(match.id);
      setDuration(match.duration || 0);
      const el = audioRef.current;
      if (el && el.src !== match.url) {
        el.src = match.url;
        el.load();
      }
    });
  }, [tracks, currentTrackId]);

  // Close sleep timer popover on outside click
  useEffect(() => {
    if (!sleepMenuOpen) return;
    const handleClick = () => setSleepMenuOpen(false);
    window.addEventListener('click', handleClick);
    return () => window.removeEventListener('click', handleClick);
  }, [sleepMenuOpen]);

  // Sleep timer countdown with 5-second fade-out
  useEffect(() => {
    if (sleepMode !== 'timer' || !sleepEndsAt) return;
    const tick = () => {
      const remMs = sleepEndsAt - Date.now();
      const remSec = Math.max(0, Math.ceil(remMs / 1000));
      setSleepRemainingSec(remSec);
      const el = audioRef.current;
      if (el && remMs > 0 && remMs <= 5000 && !muted) {
        el.volume = clamp(sleepBaseVolRef.current * (remMs / 5000), 0, 1);
      }
      if (remMs <= 0) {
        if (el) {
          el.pause();
          el.volume = muted ? 0 : sleepBaseVolRef.current;
        }
        setIsPlaying(false);
        setSleepMode('off');
        setSleepEndsAt(null);
        setSleepRemainingSec(0);
        showToast('Sleep timer ended');
      }
    };
    tick();
    const timerId = window.setInterval(tick, 1000);
    return () => window.clearInterval(timerId);
  }, [muted, showToast, sleepEndsAt, sleepMode]);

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
    await audioEngine.resume();
  }, []);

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
      setPlaybackError(null);
      setRecentKeys((prev) => [track.key, ...prev.filter((k) => k !== track.key)].slice(0, 50));

      if (autoPlay) {
        switchingTrackRef.current = true;
      }
      if (el.src !== track.url) {
        el.src = track.url;
        el.load();
      } else {
        el.currentTime = 0;
      }
      el.volume = muted ? 0 : isNativeAndroid() ? 1 : volume;

      if (autoPlay) {
        try {
          await ensureAudioReady();
          await el.play();
          setIsPlaying(true);
        } catch {
          setIsPlaying(false);
        } finally {
          switchingTrackRef.current = false;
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

  const handleSeek = useCallback(
    (time: number) => {
      const el = audioRef.current;
      if (!el || !Number.isFinite(time)) return;
      const maxDur = Number.isFinite(el.duration) && el.duration > 0 ? el.duration : duration;
      const clamped = clamp(time, 0, maxDur || 0);
      el.currentTime = clamped;
      syncNativePlayback(clamped);
    },
    [duration, syncNativePlayback]
  );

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
    if (sleepMode === 'end-of-track') {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.currentTime = 0;
      }
      setIsPlaying(false);
      setSleepMode('off');
      setSleepEndsAt(null);
      setSleepRemainingSec(0);
      showToast('Sleep timer ended');
      return;
    }
    if (repeat === 'one' && audioRef.current) {
      audioRef.current.currentTime = 0;
      audioRef.current.play().catch(() => setIsPlaying(false));
      return;
    }
    void handleNext();
  }, [handleNext, repeat, showToast, sleepMode]);

  useEffect(() => {
    playbackHandlersRef.current = { togglePlay, handleNext, handlePrev, handleSeek };
  }, [togglePlay, handleNext, handlePrev, handleSeek]);

  // OS MediaSession integration. On Android the native SonoraPlaybackService owns the
  // MediaSession, so the web MediaSession is disabled there to avoid duplicate controls.
  useEffect(() => {
    if (isNativeAndroid()) return;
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
    if (isNativeAndroid()) return;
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

  // Keyboard shortcuts (Escape, Space, Left/Right 5s, Up/Down volume, M mute)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        if (sortMenuOpen) {
          setSortMenuOpen(false);
          return;
        }
        if (sleepMenuOpen) {
          setSleepMenuOpen(false);
          return;
        }
        if (playlistMenuTrackId) {
          setPlaylistMenuTrackId(null);
          return;
        }
        if (nowPlayingOpen) {
          setNowPlayingOpen(false);
          return;
        }
        if (mobileSidebarOpen) {
          setMobileSidebarOpen(false);
          return;
        }
        if (rightPanelOpen && window.innerWidth < 1280) {
          setRightPanelOpen(false);
          return;
        }
      }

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
        handleVolumeChange(Math.round((volumeRef.current + 0.05) * 100) / 100);
      } else if (e.code === 'ArrowDown') {
        e.preventDefault();
        handleVolumeChange(Math.round((volumeRef.current - 0.05) * 100) / 100);
      } else if (e.key.toLowerCase() === 'm' && !e.metaKey && !e.ctrlKey) {
        e.preventDefault();
        handleToggleMute();
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [handleSeek, handleToggleMute, handleVolumeChange, mobileSidebarOpen, nowPlayingOpen, playlistMenuTrackId, rightPanelOpen, sleepMenuOpen, sortMenuOpen, togglePlay]);

  // Import pipeline (files, folders, drag and drop, .lrc auto-pairing)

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
              const cachedLyr = !matchedLrc ? getCachedLyrics(key) : null;
              const cachedSynced = cachedLyr?.synced ? parseLrc(cachedLyr.synced) : undefined;
              const hasCachedSynced = Boolean(cachedSynced && cachedSynced.length > 0);

              const format = detectFormat(file.name);
              const bitrate =
                tags.bitrate ??
                (format === 'FLAC' && dur > 0
                  ? Math.round((file.size * 8) / (dur * 1000))
                  : undefined);

              return {
                id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
                key,
                fileName: file.name,
                title: tags.title || fallback.title,
                artist: tags.artist || fallback.artist,
                album: tags.album || 'Local Library',
                format,
                duration: dur,
                fileSize: file.size,
                ...(bitrate && bitrate > 0 ? { bitrate } : {}),
                ...(tags.sampleRate && tags.sampleRate > 0 ? { sampleRate: tags.sampleRate } : {}),
                url,
                coverUrl: tags.coverUrl,
                lyrics: matchedLrc
                  ? parseLrc(matchedLrc.raw)
                  : hasCachedSynced
                    ? cachedSynced
                    : undefined,
                plainLyrics: !matchedLrc && !hasCachedSynced ? cachedLyr?.plain : undefined,
                lyricsFileName:
                  matchedLrc?.fileName ??
                  (hasCachedSynced || cachedLyr?.plain ? 'LRCLIB (cached)' : undefined),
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
            ? { ...t, lyrics: parsed, plainLyrics: undefined, lyricsFileName: file.name }
            : t
        )
      );
      showToast(`Loaded ${parsed.length} synced lines from ${file.name}`);
    } catch {
      showToast('Could not read .lrc file');
    }
  };

  const ingestNativeFolderResult = useCallback(
    (result: NativeFolderResult, silentIfEmpty = false) => {
      if (result.cancelled) return;

      if (result.error && result.tracks.length === 0 && !silentIfEmpty) {
        showToast(`Could not read selected folder: ${result.error}`);
        return;
      }

      const lrcMap = new Map<string, { raw: string; fileName: string }>();
      for (const lf of result.lyrics) {
        if (lf.name && lf.text) {
          lrcMap.set(normalizeBaseKey(lf.name), { raw: lf.text, fileName: lf.name });
        }
      }

      const existingKeys = new Set(tracksRef.current.map((t) => t.key));
      const newTracks: Track[] = [];
      for (const item of result.tracks) {
        const key = makeTrackKey(item.fileName, item.size);
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const fallback = parseFileNameFallback(item.fileName);
        const matchedLrc = lrcMap.get(normalizeBaseKey(item.fileName));
        const cachedLyr = !matchedLrc ? getCachedLyrics(key) : null;
        const cachedSynced = cachedLyr?.synced ? parseLrc(cachedLyr.synced) : undefined;
        const hasCachedSynced = Boolean(cachedSynced && cachedSynced.length > 0);
        const absUrl = new URL(item.url, window.location.origin).href;
        const absCoverUrl = item.coverUrl
          ? new URL(item.coverUrl, window.location.origin).href
          : undefined;

        newTracks.push({
          id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          key,
          fileName: item.fileName,
          title: item.title || fallback.title,
          artist: item.artist || fallback.artist,
          album: item.album || 'Local Library',
          format: detectFormat(item.fileName),
          duration: item.duration ?? 0,
          fileSize: item.size,
          ...(item.bitrate && item.bitrate > 0 ? { bitrate: item.bitrate } : {}),
          ...(item.sampleRate && item.sampleRate > 0 ? { sampleRate: item.sampleRate } : {}),
          url: absUrl,
          coverUrl: absCoverUrl,
          lyrics: matchedLrc
            ? parseLrc(matchedLrc.raw)
            : hasCachedSynced
              ? cachedSynced
              : undefined,
          plainLyrics: !matchedLrc && !hasCachedSynced ? cachedLyr?.plain : undefined,
          lyricsFileName:
            matchedLrc?.fileName ??
            (hasCachedSynced || cachedLyr?.plain ? 'LRCLIB (cached)' : undefined),
          addedAt: Date.now(),
          isBlobUrl: false,
          isCoverBlobUrl: false,
        });
      }

      const pairedExisting =
        lrcMap.size > 0
          ? tracksRef.current.filter((t) => lrcMap.has(normalizeBaseKey(t.fileName))).length
          : 0;
      const pairedNew = newTracks.filter((t) => Boolean(t.lyrics)).length;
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
          return [...updated, ...newTracks];
        });
      } else if (newTracks.length > 0) {
        setTracks((prev) => [...prev, ...newTracks]);
      }

      if (newTracks.length > 0) {
        setQueueIds((prev) => [...prev, ...newTracks.map((t) => t.id)]);
        const msg =
          newTracks.length === 1
            ? `Imported "${newTracks[0].title}"`
            : `Imported ${newTracks.length} tracks`;
        const lrcNote = totalPaired > 0 ? ` · ${totalPaired} .lrc paired` : '';
        showToast(msg + lrcNote);
      } else if (pairedExisting > 0) {
        showToast(`Paired ${pairedExisting} .lrc file${pairedExisting > 1 ? 's' : ''}`);
      } else if (!silentIfEmpty) {
        if (result.tracks.length === 0 && result.lyrics.length === 0) {
          showToast('No supported audio files found in that folder');
        } else {
          showToast('Tracks are already in your library');
        }
      }
    },
    [showToast]
  );

  const handleImportFolderClick = useCallback(async () => {
    if (!isNativeAndroid()) {
      folderInputRef.current?.click();
      return;
    }

    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    setImporting(true);
    try {
      const result = await pickNativeFolder();
      if (importGenRef.current !== myGen) return;
      ingestNativeFolderResult(result, false);
    } catch {
      if (importGenRef.current === myGen) {
        showToast('Could not open or scan the selected folder');
      }
    } finally {
      activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
      if (activeImportsRef.current === 0) setImporting(false);
    }
  }, [ingestNativeFolderResult, showToast]);

  // Restore persisted Android SAF folders once on app start
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cancelled = false;
    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    queueMicrotask(() => {
      if (!cancelled) setImporting(true);
    });
    restoreNativeFolders()
      .then((result) => {
        if (!cancelled && importGenRef.current === myGen) {
          ingestNativeFolderResult(result, true);
        }
      })
      .catch(() => {
        // Ignore restore failures if permissions were revoked by Android.
      })
      .finally(() => {
        activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
        if (!cancelled && activeImportsRef.current === 0) setImporting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [ingestNativeFolderResult]);

  // Apply background metadata updates progressively without interrupting playback
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void onNativeMetadataBatch((updates) => {
      const updateMap = new Map<string, NativeMetadataUpdate>();
      for (const u of updates) {
        if (!u.fileName) continue;
        updateMap.set(makeTrackKey(u.fileName, u.size), u);
      }
      if (updateMap.size === 0) return;

      setTracks((prev) => {
        let changed = false;
        const next = prev.map((t) => {
          const u = updateMap.get(t.key);
          if (!u) return t;
          const nextTitle = u.title || t.title;
          const nextArtist = u.artist || t.artist;
          const nextAlbum = u.album || t.album;
          const nextDuration = u.duration && u.duration > 0 ? u.duration : t.duration;
          const nextBitrate = u.bitrate && u.bitrate > 0 ? u.bitrate : t.bitrate;
          const nextSampleRate = u.sampleRate && u.sampleRate > 0 ? u.sampleRate : t.sampleRate;
          const nextCoverUrl = u.coverUrl
            ? new URL(u.coverUrl, window.location.origin).href
            : t.coverUrl;
          if (
            nextTitle === t.title &&
            nextArtist === t.artist &&
            nextAlbum === t.album &&
            nextDuration === t.duration &&
            nextBitrate === t.bitrate &&
            nextSampleRate === t.sampleRate &&
            nextCoverUrl === t.coverUrl
          ) {
            return t;
          }
          changed = true;
          return {
            ...t,
            title: nextTitle,
            artist: nextArtist,
            album: nextAlbum,
            duration: nextDuration,
            ...(nextBitrate !== undefined ? { bitrate: nextBitrate } : {}),
            ...(nextSampleRate !== undefined ? { sampleRate: nextSampleRate } : {}),
            coverUrl: nextCoverUrl,
          };
        });
        return changed ? next : prev;
      });

      const activeId = currentTrackIdRef.current;
      if (activeId) {
        const activeTrack = tracksRef.current.find((t) => t.id === activeId);
        const activeUpdate = activeTrack ? updateMap.get(activeTrack.key) : undefined;
        const elDur = audioRef.current?.duration;
        if (
          activeTrack &&
          !activeTrack.duration &&
          activeUpdate?.duration &&
          activeUpdate.duration > 0 &&
          (!Number.isFinite(elDur) || (elDur ?? 0) <= 0)
        ) {
          setDuration(activeUpdate.duration);
        }
      }
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, []);

  // Fallback receiver if Android recreated the Activity while the folder picker was open
  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void onNativeFolderImported((result) => {
      ingestNativeFolderResult(result, false);
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [ingestNativeFolderResult]);

  const handleRescanFolders = useCallback(async () => {
    if (!isNativeAndroid()) return;
    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    setImporting(true);
    try {
      const result = await restoreNativeFolders();
      if (importGenRef.current !== myGen) return;
      const existingKeys = new Set(tracksRef.current.map((t) => t.key));
      const addedCount = result.tracks.filter(
        (item) => !existingKeys.has(makeTrackKey(item.fileName, item.size))
      ).length;
      if (addedCount === 0) {
        showToast('Library is up to date');
      } else {
        ingestNativeFolderResult(result, false);
      }
    } catch {
      if (importGenRef.current === myGen) {
        showToast('Could not rescan saved folders');
      }
    } finally {
      activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
      if (activeImportsRef.current === 0) setImporting(false);
    }
  }, [ingestNativeFolderResult, showToast]);

  const handleFetchOnlineLyrics = useCallback(async () => {
    if (!currentTrack) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('No internet connection');
      return;
    }

    lyricsAbortRef.current?.abort();
    const controller = new AbortController();
    lyricsAbortRef.current = controller;
    setFetchingLyrics(true);

    try {
      const res = await fetchOnlineLyrics(
        {
          title: currentTrack.title,
          artist: currentTrack.artist,
          album: currentTrack.album,
          duration: currentTrack.duration,
        },
        controller.signal
      );
      if (controller.signal.aborted) return;

      if (res?.syncedLyrics) {
        const parsed = parseLrc(res.syncedLyrics);
        if (parsed.length > 0) {
          setTracks((prev) =>
            prev.map((t) =>
              t.id === currentTrack.id
                ? {
                    ...t,
                    lyrics: parsed,
                    plainLyrics: undefined,
                    lyricsFileName: 'LRCLIB (synced)',
                  }
                : t
            )
          );
          saveCachedLyrics(currentTrack.key, { synced: res.syncedLyrics });
          showToast(`Loaded ${parsed.length} synced lines`);
          return;
        }
      }

      if (res?.plainLyrics) {
        setTracks((prev) =>
          prev.map((t) =>
            t.id === currentTrack.id
              ? {
                  ...t,
                  lyrics: undefined,
                  plainLyrics: res.plainLyrics,
                  lyricsFileName: 'LRCLIB (plain)',
                }
              : t
          )
        );
        saveCachedLyrics(currentTrack.key, { plain: res.plainLyrics });
        showToast('Loaded online lyrics');
        return;
      }

      showToast(`No lyrics found for "${currentTrack.title}"`);
    } catch {
      if (!controller.signal.aborted) {
        showToast('Could not fetch online lyrics');
      }
    } finally {
      if (lyricsAbortRef.current === controller) {
        lyricsAbortRef.current = null;
        setFetchingLyrics(false);
      }
    }
  }, [currentTrack, showToast]);

  const handleCheckForUpdate = useCallback(async () => {
    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      showToast('No internet connection');
      return;
    }
    setCheckingUpdate(true);
    try {
      let info: AppUpdateInfo;
      if (isNativeAndroid()) {
        info = await checkNativeAppUpdate();
      } else {
        const res = await fetch('https://api.github.com/repos/Tsalendah/Sonora/releases/latest', {
          headers: { Accept: 'application/vnd.github+json' },
        });
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const json = (await res.json()) as {
          name?: string;
          tag_name?: string;
          html_url?: string;
          assets?: Array<{ name?: string; browser_download_url?: string }>;
        };
        const apk = json.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
        const releaseUrl = json.html_url || 'https://github.com/Tsalendah/Sonora/releases/latest';
        const match =
          apk?.name?.match(/sonora-v([0-9]+(?:\.[0-9]+)*)\.apk/i) ||
          json.name?.match(/v?([0-9]+(?:\.[0-9]+)+)/) ||
          json.tag_name?.match(/v?([0-9]+(?:\.[0-9]+)+)/);
        const latestVersion = match?.[1] || '';
        const currentVersion = appVersion ?? 'web';
        const hasUpdate =
          latestVersion !== '' &&
          currentVersion !== 'web' &&
          compareVersionStrings(latestVersion, currentVersion) > 0;
        info = {
          currentVersion,
          latestVersion: latestVersion || 'latest',
          hasUpdate,
          apkName: apk?.name,
          downloadUrl: apk?.browser_download_url || releaseUrl,
          releaseUrl,
        };
      }

      if (info.hasUpdate) {
        setAvailableUpdate(info);
        showToast(`Update v${info.latestVersion} available`);
      } else {
        setAvailableUpdate(null);
        showToast(`Sonora v${info.currentVersion} is up to date`);
      }
    } catch {
      showToast('Could not check for updates');
    } finally {
      setCheckingUpdate(false);
    }
  }, [appVersion, showToast]);

  const handleDownloadUpdate = useCallback(() => {
    if (!availableUpdate || downloadingUpdate) return;
    const targetUrl = availableUpdate.downloadUrl || availableUpdate.releaseUrl;
    if (isNativeAndroid()) {
      const fileName = availableUpdate.apkName || 'sonora-update.apk';
      setDownloadingUpdate(true);
      setUpdateProgress(0);
      void downloadAndInstallNativeUpdate(targetUrl, fileName)
        .then((result) => {
          if (result.installPrompted === false) {
            showToast('Downloaded. Open the APK to install.');
          } else {
            showToast('Update downloaded. Confirm the install prompt.');
          }
        })
        .catch(() => {
          showToast('Could not download update');
        })
        .finally(() => {
          setDownloadingUpdate(false);
          setUpdateProgress(null);
        });
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }, [availableUpdate, downloadingUpdate, showToast]);

  useEffect(() => {
    if (!isNativeAndroid()) return;
    let cleanupProgress: (() => void) | null = null;
    let cleanupComplete: (() => void) | null = null;
    let cancelled = false;
    void onUpdateDownloadProgress((data) => {
      if (!cancelled) setUpdateProgress(Math.max(0, Math.min(100, Math.round(data.progress))));
    }).then((cleanup) => {
      if (cancelled) cleanup();
      else cleanupProgress = cleanup;
    });
    void onUpdateDownloadComplete(() => {
      if (!cancelled) setUpdateProgress(100);
    }).then((cleanup) => {
      if (cancelled) cleanup();
      else cleanupComplete = cleanup;
    });
    return () => {
      cancelled = true;
      cleanupProgress?.();
      cleanupComplete?.();
    };
  }, []);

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

  // Equalizer handlers

  const handleEqBandChange = (index: number, db: number) => {
    const val = clamp(db, -12, 12);
    setEq((prev) => {
      const nextBands = [...prev.bands];
      nextBands[index] = val;
      return {
        ...prev,
        preset: 'custom',
        bands: nextBands,
        bypass: false,
      };
    });
    setCustomEq((prev) => {
      const nextBands = [...prev.bands];
      nextBands[index] = val;
      return { ...prev, bands: nextBands };
    });
  };

  const handleEqPreampChange = (db: number) => {
    const val = clamp(db, -12, 12);
    setCustomEq({ bands: [...eqRef.current.bands], preamp: val });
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
    const iemTarget = IEM_TARGETS.find((p) => p.id === presetId);
    if (iemTarget) {
      setCustomEq({ bands: [...iemTarget.bands], preamp: iemTarget.preamp });
      setEq((prev) => ({
        ...prev,
        preset: iemTarget.id,
        bands: [...iemTarget.bands],
        preamp: iemTarget.preamp,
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

  // AutoEQ: analyze the live spectrum of the current track, then tilt the
  // curve toward the chosen target (bass / treble / loudness) so it sounds
  // balanced without crushing the track's own character.
  const handleAutoEq = async (presetId: Extract<EqPresetId, 'auto-bass' | 'auto-treble' | 'auto-loudness'>) => {
    if (autoEqBusy) return;
    if (!currentTrack || !isPlaying) {
      showToast(
        language === 'id'
          ? 'Putar lagu dulu supaya AutoEQ bisa menganalisis.'
          : 'Play a track first so AutoEQ can analyze it.'
      );
      return;
    }
    setAutoEqBusy(presetId);
    try {
      const result = await audioEngine.analyzeSpectrum(2200);
      if (!result) {
        showToast(language === 'id' ? 'Analyser belum siap, putar lagu dulu.' : 'Analyser not ready, play a track first.');
        return;
      }
      const bands = result.energyDb.map((db, i) => {
        const norm = result.energy[i]; // 0..1, 1 = loudest band
        const level = db <= -55 ? 0 : Math.max(0, Math.min(1, (db + 55) / 55));
        let tilt: number;
        if (presetId === 'auto-bass') {
          tilt = (i < 3 ? 5.5 : i < 5 ? 2.5 : i < 7 ? -0.5 : -2.5);
        } else if (presetId === 'auto-treble') {
          tilt = (i < 3 ? -2.5 : i < 5 ? -0.5 : i < 7 ? 2.5 : 5.5);
        } else {
          tilt = i < 3 ? 4 : i < 5 ? 0 : i < 7 ? 1.5 : 4.5; // loudness: smile curve
        }
        const deficit = (1 - norm) * 4 * level; // lift bands quieter than the loudest
        const val = tilt * 0.6 + deficit;
        return Math.round(clamp(val, -12, 12) * 2) / 2;
      });
      const preamp = -Math.max(...bands.map((v) => Math.abs(v))) * 0.5;
      const roundedPreamp = Math.round(preamp * 2) / 2;
      setCustomEq({ bands: [...bands], preamp: roundedPreamp });
      setEq((prev) => ({
        ...prev,
        preset: presetId,
        bands,
        preamp: roundedPreamp,
        bypass: false,
      }));
    } catch {
      showToast(language === 'id' ? 'AutoEQ gagal, coba lagi.' : 'AutoEQ failed, try again.');
    } finally {
      setAutoEqBusy(null);
    }
  };

  const handleEqReset = () => {
    setEq({
      preset: 'flat',
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      preamp: 0,
      bypass: false,
    });
  };

  // Playlist and track management

  const playNext = (trackId: string) => {
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;
    setQueueIds((prev) => {
      const filtered = prev.filter((id) => id !== trackId);
      if (!currentTrackId) return [trackId, ...filtered];
      const idx = filtered.indexOf(currentTrackId);
      if (idx < 0) return [trackId, ...filtered];
      return [...filtered.slice(0, idx + 1), trackId, ...filtered.slice(idx + 1)];
    });
    showToast(`Playing "${target.title}" next`);
  };

  const addToQueue = (trackId: string) => {
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;
    setQueueIds((prev) => (prev.includes(trackId) ? prev : [...prev, trackId]));
    showToast(`Added "${target.title}" to queue`);
  };

  const startSleepTimer = useCallback(
    (mode: 'off' | 'end-of-track' | number) => {
      setSleepMenuOpen(false);
      if (audioRef.current) {
        audioRef.current.volume = muted ? 0 : isNativeAndroid() ? 1 : volume;
      }
      if (mode === 'off') {
        setSleepMode('off');
        setSleepEndsAt(null);
        setSleepRemainingSec(0);
        showToast('Sleep timer off');
        return;
      }
      if (mode === 'end-of-track') {
        setSleepMode('end-of-track');
        setSleepEndsAt(null);
        setSleepRemainingSec(0);
        showToast('Stopping at end of track');
        return;
      }
      sleepBaseVolRef.current = isNativeAndroid() ? 1 : volume;
      setSleepMode('timer');
      setSleepEndsAt(Date.now() + mode * 60_000);
      setSleepRemainingSec(mode * 60);
      showToast(`Sleep timer set for ${mode} min`);
    },
    [muted, showToast, volume]
  );

  const sleepLabel =
    sleepMode === 'end-of-track'
      ? t.sleepEndShort
      : sleepMode === 'timer' && sleepRemainingSec > 0
        ? formatTime(sleepRemainingSec)
        : null;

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
    setNowPlayingOpen(false);
    setIsPlaying(false);
    setDuration(0);
    setPlaybackError(null);
    pendingResumeRef.current = null;
    pendingSeekRef.current = null;
    safeWriteJson(STORAGE_KEYS.lastPlayback, null);
    if (isNativeAndroid()) void clearNativeFolders();
    showToast('Library cleared and object URLs released');
  };

  // Filtering and sorting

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
          t.format.toLowerCase().includes(q) ||
          t.fileName.toLowerCase().includes(q)
      );
    }

    if (activeView !== 'recent') {
      const sorted = [...list].sort((a, b) => {
        let cmp = 0;
        if (sortField === 'duration') {
          cmp = (a.duration || 0) - (b.duration || 0);
        } else if (sortField === 'addedAt') {
          cmp = (a.addedAt || 0) - (b.addedAt || 0);
        } else {
          cmp = a[sortField].localeCompare(b[sortField], undefined, {
            numeric: true,
            sensitivity: 'base',
          });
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
      setSortDir(field === 'addedAt' ? 'desc' : 'asc');
    }
  };

  const activeSortLabels = t.sortFields[sortField] ?? t.sortFields.title;
  const ascHint =
    sortField === 'duration' ? t.shortest : sortField === 'addedAt' ? t.oldest : 'A-Z';
  const descHint =
    sortField === 'duration' ? t.longest : sortField === 'addedAt' ? t.newest : 'Z-A';

  const renderSortIcon = (field: SortField) => {
    if (sortField !== field) return <ArrowUpDown className="h-3 w-3 opacity-40" />;
    return sortDir === 'asc' ? <ArrowUp className="h-3 w-3" /> : <ArrowDown className="h-3 w-3" />;
  };

  const viewTitle = activePlaylist
    ? activePlaylist.name
    : activeView === 'favorites'
      ? t.favorites
      : activeView === 'recent'
        ? t.recent
        : activeView === 'playlists'
          ? t.playlists
          : t.allTracks;

  const favoriteSet = useMemo(() => new Set(favoriteKeys), [favoriteKeys]);
  const favoriteLoadedCount = useMemo(
    () => tracks.filter((t) => favoriteSet.has(t.key)).length,
    [tracks, favoriteSet]
  );
  const recentLoadedCount = useMemo(() => {
    const keySet = new Set(tracks.map((t) => t.key));
    return recentKeys.filter((k) => keySet.has(k)).length;
  }, [tracks, recentKeys]);
  const totalDuration = useMemo(
    () =>
      filteredTracks.reduce(
        (sum, t) => sum + (Number.isFinite(t.duration) && t.duration > 0 ? t.duration : 0),
        0
      ),
    [filteredTracks]
  );

  const listStateKey = `${activeView}|${formatFilter}|${searchQuery}|${sortField}|${sortDir}`;
  const visibleCount = extraPages.key === listStateKey ? extraPages.count : TRACK_PAGE_SIZE;
  const visibleTracks = useMemo(
    () => filteredTracks.slice(0, visibleCount),
    [filteredTracks, visibleCount]
  );
  const hasMoreTracks = visibleCount < filteredTracks.length;

  useEffect(() => {
    if (!hasMoreTracks) return;
    const node = loadMoreRef.current;
    if (!node || typeof IntersectionObserver === 'undefined') return;
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setExtraPages((prev) => ({
            key: listStateKey,
            count: (prev.key === listStateKey ? prev.count : TRACK_PAGE_SIZE) + TRACK_PAGE_SIZE,
          }));
        }
      },
      { rootMargin: '240px' }
    );
    observer.observe(node);
    return () => observer.disconnect();
  }, [hasMoreTracks, listStateKey, visibleCount]);

  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;

  return (
    <div className="h-[100dvh] w-full flex flex-col bg-[#0e0e0d] text-[#f3efe6] overflow-hidden">
      <audio
        ref={audioRef}
        preload="metadata"
        onLoadedMetadata={(e) => {
          const el = e.currentTarget;
          const d = el.duration;
          if (Number.isFinite(d) && d > 0) {
            setDuration(d);
            if (currentTrackId) {
              setTracks((prev) =>
                prev.map((t) => (t.id === currentTrackId && !t.duration ? { ...t, duration: d } : t))
              );
            }
            if (pendingSeekRef.current !== null) {
              el.currentTime = clamp(pendingSeekRef.current, 0, d);
              pendingSeekRef.current = null;
            }
            syncNativePlayback(el.currentTime, d);
          }
        }}
        onPlay={() => {
          setPlaybackError(null);
          setIsPlaying(true);
        }}
        onPlaying={(e) => {
          setPlaybackError(null);
          setIsPlaying(true);
          syncNativePlayback(e.currentTarget.currentTime, undefined, true);
        }}
        onPause={(e) => {
          if (switchingTrackRef.current || e.currentTarget.ended) return;
          setIsPlaying(false);
          persistLastPlayback();
        }}
        onEnded={handleTrackEnded}
        onSeeked={(e) => {
          syncNativePlayback(e.currentTarget.currentTime);
        }}
        onError={() => {
          if (!currentTrack) return;
          setIsPlaying(false);
          setPlaybackError(
            `Could not play "${currentTrack.title}". The file may be unsupported or corrupted.`
          );
        }}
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
          onImportFolder={() => void handleImportFolderClick()}
          onRescanFolders={isAndroidApp ? () => void handleRescanFolders() : undefined}
          importing={importing}
          onCreatePlaylist={createPlaylist}
          onDeletePlaylist={deletePlaylist}
          onExportPlaylist={exportPlaylist}
          onClearLibrary={clearLibrary}
          appVersion={appVersion}
          checkingUpdate={checkingUpdate}
          availableUpdate={availableUpdate}
          updateProgress={updateProgress}
          downloadingUpdate={downloadingUpdate}
          onCheckForUpdate={() => void handleCheckForUpdate()}
          onDownloadUpdate={handleDownloadUpdate}
          language={language}
          onLanguageChange={setLanguage}
          mobileOpen={mobileSidebarOpen}
          onCloseMobile={() => setMobileSidebarOpen(false)}
        />

        <main
          className="relative flex-1 min-w-0 flex flex-col overflow-hidden bg-[#0e0e0d]"
          onDragEnter={handleDragEnter}
          onDragLeave={handleDragLeave}
          onDragOver={handleDragOver}
          onDrop={handleDrop}
        >
          <header className="relative z-20 shrink-0 px-4 sm:px-6 pt-4 pb-3 border-b border-[rgba(243,239,230,0.08)] bg-[#141412]">
            <div className="flex items-center justify-between gap-2 sm:gap-3">
              <div className="flex items-center gap-2 sm:gap-3 min-w-0">
                <button
                  type="button"
                  onClick={() => setMobileSidebarOpen(true)}
                  aria-label="Open library menu"
                  aria-expanded={mobileSidebarOpen}
                  className="lg:hidden min-h-[44px] px-2.5 -ml-2 flex items-center gap-1.5 rounded-md border border-[rgba(243,239,230,0.1)] bg-[#1c1b18] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                >
                  <Menu className="h-4 w-4" aria-hidden="true" />
                  <span>{t.menu}</span>
                </button>
                <div className="min-w-0">
                  <h1 className="font-[family-name:var(--font-display)] text-lg sm:text-2xl font-semibold tracking-tight text-[#f3efe6] truncate leading-tight">
                    {viewTitle}
                  </h1>
                  <p className="text-xs text-[#b8b1a6] flex items-center gap-1.5 mt-0.5 truncate">
                    <span className="font-mono tabular-nums">
                      {activeView === 'playlists'
                        ? t.playlistsCount(playlists.length)
                        : t.tracksCount(filteredTracks.length)}
                    </span>
                    {activeView !== 'playlists' && totalDuration > 0 && (
                      <>
                        <span aria-hidden="true" className="text-[#9e978c]">·</span>
                        <span className="font-mono tabular-nums">{formatTime(totalDuration)}</span>
                      </>
                    )}
                    {importing && (
                      <>
                        <span aria-hidden="true" className="text-[#9e978c]">·</span>
                        <span className="text-[#f3efe6]">{t.scanning}</span>
                      </>
                    )}
                  </p>
                </div>
              </div>

              <div className="flex items-center gap-1.5 sm:gap-2 shrink-0">
                {activePlaylist && (
                  <button
                    type="button"
                    onClick={() => exportPlaylist(activePlaylist)}
                    className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Download className="h-3.5 w-3.5" aria-hidden="true" />
                    <span className="hidden sm:inline">{t.exportM3u8}</span>
                  </button>
                )}

                <button
                  type="button"
                  aria-pressed={showVisualizer}
                  onClick={() => setShowVisualizer((v) => !v)}
                  aria-label="Toggle visualizer"
                  className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                >
                  <AudioWaveform className="h-4 w-4" aria-hidden="true" />
                </button>

                {activeView !== 'playlists' && activeView !== 'recent' && (
                  <div className="relative shrink-0" onClick={(e) => e.stopPropagation()}>
                    <button
                      type="button"
                      aria-haspopup="menu"
                      aria-expanded={sortMenuOpen}
                      aria-label={t.sortBy}
                      onClick={() => setSortMenuOpen((o) => !o)}
                      className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-2.5 sm:px-3 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.12)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      {sortDir === 'asc' ? (
                        <ArrowUp className="h-3.5 w-3.5 text-[#b8b1a6]" aria-hidden="true" />
                      ) : (
                        <ArrowDown className="h-3.5 w-3.5 text-[#b8b1a6]" aria-hidden="true" />
                      )}
                      <span className="hidden sm:inline">
                        {t.sortPrefix}: {activeSortLabels.label}
                      </span>
                      <span className="sm:hidden">{activeSortLabels.shortLabel}</span>
                    </button>

                    {sortMenuOpen && (
                      <div
                        role="menu"
                        aria-label={t.sortBy}
                        className="absolute right-0 top-full mt-1.5 z-30 w-52 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.12)] shadow-xl py-1"
                      >
                        <p className="px-3 py-1 text-[11px] font-medium text-[#9e978c]">{t.sortBy}</p>
                        {SORT_FIELDS_ORDER.map((field) => {
                          const active = sortField === field;
                          return (
                            <button
                              key={field}
                              type="button"
                              role="menuitemradio"
                              aria-checked={active}
                              onClick={() => {
                                if (sortField !== field) {
                                  setSortField(field);
                                  setSortDir(field === 'addedAt' ? 'desc' : 'asc');
                                }
                                setSortMenuOpen(false);
                              }}
                              className={cn(
                                'w-full min-h-[40px] sm:min-h-[34px] px-3 flex items-center justify-between text-xs text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3efe6]/70',
                                active
                                  ? 'bg-[#1c1b18] text-[#f3efe6] font-medium'
                                  : 'text-[#b8b1a6] hover:bg-[#1c1b18] hover:text-[#f3efe6]'
                              )}
                            >
                              <span>{t.sortFields[field].label}</span>
                              {active && (
                                <Check
                                  className="h-3.5 w-3.5"
                                  style={{ color: accentCss }}
                                  aria-hidden="true"
                                />
                              )}
                            </button>
                          );
                        })}

                        <div className="my-1 border-t border-[rgba(243,239,230,0.08)]" />

                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={sortDir === 'asc'}
                          onClick={() => {
                            setSortDir('asc');
                            setSortMenuOpen(false);
                          }}
                          className={cn(
                            'w-full min-h-[40px] sm:min-h-[34px] px-3 flex items-center justify-between text-xs text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3efe6]/70',
                            sortDir === 'asc'
                              ? 'bg-[#1c1b18] text-[#f3efe6] font-medium'
                              : 'text-[#b8b1a6] hover:bg-[#1c1b18] hover:text-[#f3efe6]'
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <ArrowUp className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.ascending}</span>
                          </span>
                          <span className="flex items-center gap-1.5 text-[11px] text-[#9e978c]">
                            <span>{ascHint}</span>
                            {sortDir === 'asc' && (
                              <Check
                                className="h-3.5 w-3.5"
                                style={{ color: accentCss }}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        </button>

                        <button
                          type="button"
                          role="menuitemradio"
                          aria-checked={sortDir === 'desc'}
                          onClick={() => {
                            setSortDir('desc');
                            setSortMenuOpen(false);
                          }}
                          className={cn(
                            'w-full min-h-[40px] sm:min-h-[34px] px-3 flex items-center justify-between text-xs text-left transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3efe6]/70',
                            sortDir === 'desc'
                              ? 'bg-[#1c1b18] text-[#f3efe6] font-medium'
                              : 'text-[#b8b1a6] hover:bg-[#1c1b18] hover:text-[#f3efe6]'
                          )}
                        >
                          <span className="flex items-center gap-2">
                            <ArrowDown className="h-3.5 w-3.5" aria-hidden="true" />
                            <span>{t.descending}</span>
                          </span>
                          <span className="flex items-center gap-1.5 text-[11px] text-[#9e978c]">
                            <span>{descHint}</span>
                            {sortDir === 'desc' && (
                              <Check
                                className="h-3.5 w-3.5"
                                style={{ color: accentCss }}
                                aria-hidden="true"
                              />
                            )}
                          </span>
                        </button>
                      </div>
                    )}
                  </div>
                )}

                <button
                  type="button"
                  aria-pressed={rightPanelOpen}
                  onClick={() => setRightPanelOpen((o) => !o)}
                  aria-label="Toggle side panel"
                  className="hidden sm:flex xl:hidden min-h-[36px] min-w-[36px] items-center justify-center rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                >
                  <PanelRight className="h-4 w-4" aria-hidden="true" />
                </button>
              </div>
            </div>

            {activeView !== 'playlists' && (
              <div className="mt-3 flex flex-col sm:flex-row sm:items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <label htmlFor="library-search" className="sr-only">
                    Search tracks
                  </label>
                  <Search
                    className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 h-4 w-4 text-[#9e978c]"
                    aria-hidden="true"
                  />
                  <input
                    id="library-search"
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    placeholder={t.searchPlaceholder}
                    className="w-full min-h-[44px] sm:min-h-[36px] pl-9 pr-10 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.1)] text-sm text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60 transition-colors"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-1 top-1/2 -translate-y-1/2 min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <X className="h-3.5 w-3.5" aria-hidden="true" />
                    </button>
                  )}
                </div>

                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0 shrink-0" role="group" aria-label="Filter by audio format">
                  {(['ALL', 'FLAC', 'MP3', 'WAV', 'M4A', 'OGG'] as const).map((fmt) => {
                    const active = formatFilter === fmt;
                    return (
                      <button
                        key={fmt}
                        type="button"
                        aria-pressed={active}
                        onClick={() => setFormatFilter(fmt)}
                        className={cn(
                          'min-h-[40px] sm:min-h-[32px] px-2.5 rounded-md text-xs font-mono transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'bg-[#f3efe6] text-[#0e0e0d] font-medium'
                            : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
                        )}
                      >
                        {fmt === 'ALL' ? t.all : fmt}
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </header>

          {playbackError && (
            <div
              role="alert"
              className="relative z-10 shrink-0 px-4 sm:px-6 py-2.5 border-b border-rose-400/25 bg-[#201414] flex flex-wrap items-center justify-between gap-2 text-xs text-rose-100"
            >
              <span className="flex items-center gap-2 min-w-0">
                <AlertCircle className="h-4 w-4 text-rose-300 shrink-0" aria-hidden="true" />
                <span className="truncate">{playbackError}</span>
              </span>
              <div className="flex items-center gap-2 shrink-0">
                {activeQueueTracks.length > 1 && (
                  <button
                    type="button"
                    onClick={() => {
                      setPlaybackError(null);
                      void handleNext();
                    }}
                    className="px-2.5 py-1 rounded-md bg-rose-200/15 hover:bg-rose-200/25 text-rose-100 font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                  >
                    {t.skipNext}
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setPlaybackError(null)}
                  className="px-2 py-1 rounded-md text-rose-200 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-200"
                >
                  {t.dismiss}
                </button>
              </div>
            </div>
          )}

          {showVisualizer && (
            <div className="relative z-10 shrink-0">
              <Visualizer
                isPlaying={isPlaying && !nowPlayingOpen}
                mode={visualizerMode}
                accent={accent}
                language={language}
                onModeChange={setVisualizerMode}
                onClose={() => setShowVisualizer(false)}
              />
            </div>
          )}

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
                  className="flex flex-col sm:flex-row sm:items-center gap-2"
                >
                  <label htmlFor="new-playlist-input" className="sr-only">
                    New playlist name
                  </label>
                  <input
                    id="new-playlist-input"
                    type="text"
                    value={newPlaylistName}
                    onChange={(e) => setNewPlaylistName(e.target.value)}
                    placeholder={t.newPlaylistPlaceholder}
                    maxLength={48}
                    className="flex-1 sm:max-w-xs min-h-[44px] sm:min-h-[36px] px-3 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.12)] text-sm text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60"
                  />
                  <button
                    type="submit"
                    className="flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-4 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                  >
                    <Plus className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.createPlaylist}</span>
                  </button>
                </form>

                {playlists.length === 0 ? (
                  <div className="py-16 text-center">
                    <p className="text-sm text-[#f3efe6] font-medium mb-1">{t.noPlaylistsYet}</p>
                    <p className="text-xs text-[#9e978c]">
                      {t.noPlaylistsDesc}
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
                          className="p-4 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.08)] flex flex-col justify-between gap-4 hover:border-[rgba(243,239,230,0.18)] transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() => setActiveView(`playlist:${pl.id}`)}
                            className="text-left min-w-0 rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                          >
                            <h2 className="text-sm font-semibold text-[#f3efe6] truncate">{pl.name}</h2>
                            <p className="text-xs text-[#9e978c] font-mono tabular-nums mt-1">
                              {pl.trackKeys.length} {t.saved} · {plLoadedTracks.length} {t.loaded}
                            </p>
                          </button>
                          <div className="flex items-center justify-between gap-2 pt-2 border-t border-[rgba(243,239,230,0.06)]">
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
                              className="flex items-center gap-1.5 min-h-[40px] sm:min-h-0 text-xs font-medium text-[#f3efe6] hover:text-white rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                            >
                              <Play className="h-3.5 w-3.5 fill-current" aria-hidden="true" />
                              <span>{t.play}</span>
                            </button>
                            <div className="flex items-center gap-1">
                              <button
                                type="button"
                                onClick={() => exportPlaylist(pl)}
                                className="flex items-center gap-1 min-h-[40px] sm:min-h-0 px-2 py-1 rounded-md text-xs text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                              >
                                <Download className="h-3.5 w-3.5" aria-hidden="true" />
                                <span>.m3u8</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => deletePlaylist(pl.id)}
                                aria-label={`Delete ${pl.name}`}
                                className="min-h-[40px] min-w-[40px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-rose-300 hover:bg-[#1c1b18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                              >
                                <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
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
                <div className="h-14 w-14 rounded-lg border border-[rgba(243,239,230,0.12)] flex items-center justify-center mb-4 bg-[#141412]">
                  <Upload className="h-6 w-6 text-[#b8b1a6]" strokeWidth={1.5} aria-hidden="true" />
                </div>
                <h2 className="font-[family-name:var(--font-display)] text-lg font-semibold text-[#f3efe6] mb-1">
                  {tracks.length === 0 ? t.emptyTitle : t.emptyNoMatch}
                </h2>
                <p className="text-sm text-[#b8b1a6] max-w-md leading-relaxed mb-6">
                  {tracks.length === 0 ? t.emptyDesc : t.emptyNoMatchDesc}
                </p>
                {tracks.length === 0 && (
                  <div className="flex flex-wrap items-center justify-center gap-2.5">
                    <button
                      type="button"
                      onClick={() => void handleImportFolderClick()}
                      className="flex items-center gap-2 min-h-[44px] sm:min-h-[40px] px-4 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0e0d]"
                    >
                      <FolderOpen className="h-4 w-4" aria-hidden="true" />
                      <span>{t.importFolder}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => fileInputRef.current?.click()}
                      className="flex items-center gap-2 min-h-[44px] sm:min-h-[40px] px-4 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.12)] text-[#f3efe6] text-xs font-medium hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <FileAudio className="h-4 w-4" aria-hidden="true" />
                      <span>{t.importFiles}</span>
                    </button>
                  </div>
                )}
              </div>
            ) : (
              <div className="w-full">
                <div className="hidden md:grid grid-cols-[2.25rem_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4.5rem_4.5rem_5.5rem] items-center gap-3 px-3 pb-2 border-b border-[rgba(243,239,230,0.08)] text-xs font-medium text-[#9e978c] select-none">
                  <span className="text-center">#</span>
                  <button
                    type="button"
                    onClick={() => handleSort('title')}
                    className="flex items-center gap-1.5 text-left hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    <span>{t.colTitle}</span>
                    {renderSortIcon('title')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('artist')}
                    className="flex items-center gap-1.5 text-left hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    <span>{t.colArtist}</span>
                    {renderSortIcon('artist')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('album')}
                    className="flex items-center gap-1.5 text-left truncate hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    <span className="truncate">{t.colAlbum}</span>
                    {renderSortIcon('album')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('format')}
                    className="flex items-center gap-1 text-left hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    <span>{t.colFormat}</span>
                    {renderSortIcon('format')}
                  </button>
                  <button
                    type="button"
                    onClick={() => handleSort('duration')}
                    className="flex items-center justify-end gap-1 hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    <span>{t.colTime}</span>
                    {renderSortIcon('duration')}
                  </button>
                  <span className="text-right">{t.colActions}</span>
                </div>

                <div className="divide-y divide-[rgba(243,239,230,0.05)] mt-1">
                  {visibleTracks.map((track, idx) => {
                    const isCurrent = currentTrackId === track.id;
                    const fav = favoriteSet.has(track.key);
                    return (
                      <div
                        key={track.id}
                        className={cn(
                          'group relative grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[2.25rem_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4.5rem_4.5rem_5.5rem] items-center gap-2 md:gap-3 px-2 sm:px-3 py-2 rounded-md border-l-2 transition-colors',
                          isCurrent
                            ? 'bg-[#1a1916]'
                            : 'border-transparent hover:bg-[#141412]'
                        )}
                        style={isCurrent ? { borderLeftColor: accentCss } : undefined}
                      >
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
                          className="hidden md:flex items-center justify-center h-8 w-8 rounded-md font-mono text-xs tabular-nums text-[#9e978c] hover:text-[#f3efe6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                        >
                          {isCurrent && isPlaying ? (
                            <Pause className="h-3.5 w-3.5 fill-current" style={{ color: accentCss }} aria-hidden="true" />
                          ) : isCurrent ? (
                            <Play className="h-3.5 w-3.5 fill-current" style={{ color: accentCss }} aria-hidden="true" />
                          ) : (
                            <>
                              <span className="group-hover:hidden group-focus-within:hidden">{idx + 1}</span>
                              <Play className="hidden group-hover:block group-focus-within:block h-3.5 w-3.5 fill-current text-[#f3efe6]" aria-hidden="true" />
                            </>
                          )}
                        </button>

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
                          className="flex items-center gap-3 min-w-0 min-h-[44px] md:min-h-0 text-left rounded-sm focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                        >
                          <CoverArt src={track.coverUrl} alt={track.title} size="xs" />
                          <div className="min-w-0 flex-1">
                            <p
                              className={cn(
                                'text-sm truncate leading-tight',
                                isCurrent ? 'font-semibold text-[#f3efe6]' : 'font-medium text-[#f3efe6]'
                              )}
                              style={isCurrent ? { color: accentCss } : undefined}
                            >
                              {track.title}
                            </p>
                            <p className="text-xs text-[#b8b1a6] truncate md:hidden mt-0.5">
                              {track.artist} · <span className="font-mono text-[10px] text-[#9e978c]">{track.format}</span>
                              {track.lyrics && track.lyrics.length > 0 && (
                                <span className="text-[#9e978c]"> · LRC</span>
                              )}
                            </p>
                            {track.lyrics && track.lyrics.length > 0 && (
                              <span className="hidden md:inline text-[10px] text-[#9e978c]">
                                {t.syncedLyricsTag}
                              </span>
                            )}
                          </div>
                        </button>

                        <span className="hidden md:block text-sm text-[#b8b1a6] truncate">
                          {track.artist}
                        </span>

                        <span className="hidden md:block text-sm text-[#9e978c] truncate">
                          {track.album}
                        </span>

                        <span className="hidden md:block font-mono text-[11px] text-[#b8b1a6]">
                          {track.format}
                        </span>

                        <span className="hidden md:block font-mono text-xs tabular-nums text-[#b8b1a6] text-right">
                          {formatTime(track.duration)}
                        </span>

                        <div className="flex items-center justify-end">
                          <span className="md:hidden font-mono text-[11px] tabular-nums text-[#9e978c] mr-1">
                            {formatTime(track.duration)}
                          </span>
                          <button
                            type="button"
                            aria-pressed={fav}
                            onClick={() => toggleFavorite(track.key)}
                            aria-label={fav ? 'Remove favorite' : 'Add favorite'}
                            className={cn(
                              'min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1.5 flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                              fav ? 'text-rose-300' : 'text-[#9e978c] hover:text-[#f3efe6]'
                            )}
                          >
                            <Heart className={cn('h-3.5 w-3.5', fav && 'fill-current')} aria-hidden="true" />
                          </button>

                          <div className="relative">
                            <button
                              type="button"
                              aria-expanded={playlistMenuTrackId === track.id}
                              onClick={(e) => {
                                e.stopPropagation();
                                setPlaylistMenuTrackId((prev) => (prev === track.id ? null : track.id));
                              }}
                              aria-label="Add to playlist"
                              className="min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1.5 flex items-center justify-center rounded-md text-[#9e978c] hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                            >
                              <ListPlus className="h-3.5 w-3.5" aria-hidden="true" />
                            </button>

                            {playlistMenuTrackId === track.id && (
                              <div
                                onClick={(e) => e.stopPropagation()}
                                className="absolute right-0 top-10 md:top-8 z-40 w-48 rounded-md bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-1.5 space-y-0.5"
                              >
                                <button
                                  type="button"
                                  onClick={() => {
                                    playNext(track.id);
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                >
                                  {t.playNext}
                                </button>
                                <button
                                  type="button"
                                  onClick={() => {
                                    addToQueue(track.id);
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                >
                                  {t.addToQueue}
                                </button>
                                <div className="my-1 h-px bg-[rgba(243,239,230,0.08)]" />
                                <p className="px-2 py-1 text-[11px] font-medium text-[#9e978c]">
                                  {t.addToPlaylist}
                                </p>
                                {playlists.length === 0 ? (
                                  <button
                                    type="button"
                                    onClick={() => {
                                      createPlaylist('Favorites Mix', [track.key]);
                                      setPlaylistMenuTrackId(null);
                                    }}
                                    className="w-full text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                  >
                                    {t.createFavoritesMix}
                                  </button>
                                ) : (
                                  playlists.map((pl) => {
                                    const inPl = pl.trackKeys.includes(track.key);
                                    return (
                                      <button
                                        key={pl.id}
                                        type="button"
                                        onClick={() => toggleTrackInPlaylist(pl.id, track.key)}
                                        className="w-full flex items-center justify-between gap-2 px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                      >
                                        <span className="truncate">{pl.name}</span>
                                        {inPl && <Check className="h-3.5 w-3.5 text-[#f3efe6] shrink-0" aria-hidden="true" />}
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
                            className="hidden sm:flex min-h-[36px] min-w-[36px] md:min-h-0 md:min-w-0 md:p-1.5 items-center justify-center rounded-md text-[#9e978c] hover:text-rose-300 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                          >
                            <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
                {hasMoreTracks && (
                  <div ref={loadMoreRef} className="pt-4 pb-2 flex justify-center">
                    <button
                      type="button"
                      onClick={() =>
                        setExtraPages((prev) => ({
                          key: listStateKey,
                          count:
                            (prev.key === listStateKey ? prev.count : TRACK_PAGE_SIZE) +
                            TRACK_PAGE_SIZE,
                        }))
                      }
                      className="min-h-[44px] sm:min-h-[36px] px-4 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      {t.showMore(filteredTracks.length - visibleCount)}
                    </button>
                  </div>
                )}
              </div>
            )}
          </div>

          {/* Drag-and-drop overlay (single glass surface allowed by R-10) */}
          {isDragging && (
            <div className="pointer-events-none absolute inset-3 z-40 rounded-lg border-2 border-dashed border-[#f3efe6]/50 bg-[#0e0e0d]/85 backdrop-blur-sm flex flex-col items-center justify-center text-center p-6">
              <Upload className="h-9 w-9 text-[#f3efe6] mb-3" strokeWidth={1.5} aria-hidden="true" />
              <p className="font-[family-name:var(--font-display)] text-lg font-semibold text-[#f3efe6]">
                {t.dropTitle}
              </p>
              <p className="text-xs text-[#b8b1a6] mt-1">
                {t.dropDesc}
              </p>
            </div>
          )}

          {toast && (
            <div
              role="status"
              className="pointer-events-none absolute bottom-4 left-1/2 -translate-x-1/2 z-40 px-4 py-2 rounded-md bg-[#1a1916] border border-[rgba(243,239,230,0.14)] text-xs text-[#f3efe6] shadow-xl whitespace-nowrap max-w-[90%]"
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
          fetchingLyrics={fetchingLyrics}
          onFetchOnlineLyrics={() => void handleFetchOnlineLyrics()}
          eq={eq}
          onEqBandChange={handleEqBandChange}
          onEqPreampChange={handleEqPreampChange}
          onEqPresetChange={handleEqPresetChange}
          onEqBypassToggle={() => setEq((prev) => ({ ...prev, bypass: !prev.bypass }))}
          onEqReset={handleEqReset}
          autoEqBusy={autoEqBusy}
          onAutoEq={handleAutoEq}
          queue={activeQueueTracks}
          onPlayTrack={(id) => {
            playedInShuffleRef.current.clear();
            void playTrackById(id, true);
          }}
          onRemoveFromQueue={(id) => setQueueIds((prev) => prev.filter((qid) => qid !== id))}
          language={language}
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
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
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
        onOpenNowPlaying={() => {
          if (currentTrack) setNowPlayingOpen(true);
        }}
        sleepLabel={sleepLabel}
        sleepMenuOpen={sleepMenuOpen}
        onToggleSleepMenu={() => setSleepMenuOpen((o) => !o)}
        language={language}
      />

      {sleepMenuOpen && (
        <div
          onClick={(e) => e.stopPropagation()}
          role="dialog"
          aria-label={t.sleepTimer}
          className="fixed bottom-[124px] sm:bottom-[92px] right-3 sm:right-6 z-[60] w-48 rounded-md bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-1.5 space-y-0.5"
        >
          <p className="px-2.5 py-1 text-[11px] font-medium text-[#9e978c]">{t.sleepTimer}</p>
          {(
            [
              { label: t.sleepOff, value: 'off' },
              { label: t.sleepMinutes(15), value: 15 },
              { label: t.sleepMinutes(30), value: 30 },
              { label: t.sleepMinutes(45), value: 45 },
              { label: t.sleepMinutes(60), value: 60 },
              { label: t.sleepEndOfTrack, value: 'end-of-track' },
            ] as const
          ).map((opt) => {
            const active =
              (opt.value === 'off' && sleepMode === 'off') ||
              (opt.value === 'end-of-track' && sleepMode === 'end-of-track');
            return (
              <button
                key={String(opt.value)}
                type="button"
                onClick={() => startSleepTimer(opt.value)}
                className={cn(
                  'w-full text-left min-h-[40px] sm:min-h-0 px-2.5 py-2 sm:py-1.5 rounded-sm text-xs transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                  active
                    ? 'bg-[#24231f] text-[#f3efe6] font-medium'
                    : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f]'
                )}
              >
                {opt.label}
              </button>
            );
          })}
        </div>
      )}

      <NowPlayingSheet
        open={nowPlayingOpen}
        onClose={() => setNowPlayingOpen(false)}
        currentTrack={currentTrack}
        isPlaying={isPlaying}
        audioRef={audioRef}
        duration={duration}
        volume={volume}
        muted={muted}
        shuffle={shuffle}
        repeat={repeat}
        isFavorite={Boolean(currentTrack && favoriteSet.has(currentTrack.key))}
        accent={accent}
        sleepLabel={sleepLabel}
        onTogglePlay={() => void togglePlay()}
        onPrev={() => void handlePrev()}
        onNext={() => void handleNext()}
        onSeek={handleSeek}
        onVolumeChange={handleVolumeChange}
        onToggleMute={handleToggleMute}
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
        onOpenPanelTab={(tab) => {
          setNowPlayingOpen(false);
          setRightTab(tab);
          setRightPanelOpen(true);
        }}
        onToggleSleepMenu={() => setSleepMenuOpen((o) => !o)}
        language={language}
      />
    </div>
  );
}
