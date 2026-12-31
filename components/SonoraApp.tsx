'use client';

import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  Menu,
  Search,
  Play,
  Pause,
  Heart,
  LocateFixed,
  ArrowUpDown,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  User,
  Upload,
  FolderOpen,
  FileAudio,
  MoreVertical,
  Info,
  Image as ImageIcon,
  Disc3,
  Globe,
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
import {
  MIGRATED_LOCAL_KEYS,
  clearTrackRecords,
  fromStoredTrack,
  loadLibrarySnapshot,
  removeTrackRecords,
  savePlaylists as savePlaylistsToDb,
  saveSetting,
  saveTracks as saveTracksToDb,
  toStoredTrack,
} from '@/lib/db';
import { IEM_TARGETS } from '@/lib/iem-targets';
import { getCopy } from '@/lib/i18n';
import { parseGraphicEq } from '@/lib/eq-import';
import { searchOnlineCovers, type OnlineCoverCandidate } from '@/lib/cover';
import {
  clearDesktopFolders,
  deleteDesktopTrack,
  downloadAndInstallDesktopUpdate,
  getDesktopPrefs,
  getDesktopSystemVolume,
  isDesktopWithFolders,
  isDesktopWithPrefs,
  isDesktopWithSystemVolume,
  isDesktopWithUpdater,
  onDesktopTrayAction,
  onDesktopUpdateProgress,
  onDesktopVolumeChanged,
  pickDesktopFolder,
  restoreDesktopFolders,
  saveDesktopCover,
  setDesktopPrefs,
  setDesktopSystemVolume,
  type DesktopPrefs,
} from '@/lib/desktop-volume';
import { fetchOnlineLyrics, getCachedLyrics, saveCachedLyrics } from '@/lib/lyrics';
import {
  collectDroppedFiles,
  detectFormat,
  downscaleCoverUrl,
  exportPlaylistToM3U8,
  extractDominantColor,
  fetchFlacCoverOverRange,
  getExtension,
  isSupportedAudioFile,
  makeTrackKey,
  normalizeBaseKey,
  parseFileNameFallback,
  parseFlac,
  parseId3v2,
  parseLrc,
  probeAudioDuration,
  readAudioMetadata,
} from '@/lib/metadata';
import {
  checkNativeAppUpdate,
  clearNativeFolders,
  consumePendingOpenAudio,
  deleteNativeTrack,
  downloadAndInstallNativeUpdate,
  getNativeAppInfo,
  getNativeSystemVolume,
  isNativeAndroid,
  minimizeNativeApp,
  onNativeBackButton,
  onNativeFolderImported,
  onNativeMetadataBatch,
  onNativeOpenAudioTrack,
  onNativePlaybackAction,
  onNativeVolumeChanged,
  onUpdateDownloadComplete,
  onUpdateDownloadProgress,
  pickNativeFolder,
  restoreNativeFolders,
  setNativePlaybackState,
  setNativeSystemVolume,
  type AppUpdateInfo,
  type NativeFolderResult,
  type NativeMetadataUpdate,
  type NativeTrackItem,
} from '@/lib/native-folder';
import type {
  AudioFormat,
  AudioPrefs,
  DominantColor,
  EqPresetId,
  EqState,
  Language,
  NavView,
  Playlist,
  RepeatMode,
  RightTab,
  SavedEqProfile,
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

function revokeTrackUrls(list: Track[]): void {
  for (const t of list) {
    if (t.isBlobUrl) URL.revokeObjectURL(t.url);
    if (t.isCoverBlobUrl && t.coverUrl) URL.revokeObjectURL(t.coverUrl);
  }
}

const IMPORT_CONCURRENCY = 6;
const TRACK_PAGE_SIZE = 40;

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

function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '-';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isValidEqBands(bands: unknown): bands is number[] {
  return (
    Array.isArray(bands) &&
    bands.length === 10 &&
    bands.every((v) => typeof v === 'number' && Number.isFinite(v))
  );
}

function mergeImportedTracks(prev: Track[], incoming: Track[]): Track[] {
  const incomingByKey = new Map(incoming.map((tr) => [tr.key, tr]));
  const replacedKeys = new Set<string>();
  const replaced = prev.map((tr) => {
    if (!tr.url && incomingByKey.has(tr.key)) {
      replacedKeys.add(tr.key);
      const next = incomingByKey.get(tr.key)!;
      const hasIncomingLyrics = Boolean(next.lyrics?.length || next.plainLyrics);
      if (!hasIncomingLyrics && (tr.lyrics?.length || tr.plainLyrics)) {
        return {
          ...next,
          lyrics: tr.lyrics,
          plainLyrics: tr.plainLyrics,
          lyricsFileName: tr.lyricsFileName,
        };
      }
      return next;
    }
    return tr;
  });
  const appended = incoming.filter((tr) => !replacedKeys.has(tr.key));
  return [...replaced, ...appended];
}

export function SonoraApp() {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const folderInputRef = useRef<HTMLInputElement | null>(null);
  const lrcInputRef = useRef<HTMLInputElement | null>(null);
  const backupInputRef = useRef<HTMLInputElement | null>(null);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const tracksRef = useRef<Track[]>([]);
  const filteredTracksRef = useRef<Track[]>([]);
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
  const [savedEqProfiles, setSavedEqProfiles] = useState<SavedEqProfile[]>([]);
  const [activeEqProfileId, setActiveEqProfileId] = useState<string | null>(null);
  const [lyricsOffsets, setLyricsOffsets] = useState<Record<string, number>>({});
  const [folderNames, setFolderNames] = useState<string[]>([]);
  const [audioPrefs, setAudioPrefs] = useState<AudioPrefs>({
    balance: 0,
    mono: false,
    fadeSec: 0,
  });
  const [minImportDuration, setMinImportDuration] = useState<number>(0);
  const [selectedArtist, setSelectedArtist] = useState<string | null>(null);
  const [selectedAlbum, setSelectedAlbum] = useState<string | null>(null);
  const audioPrefsRef = useRef<AudioPrefs>({ balance: 0, mono: false, fadeSec: 0 });
  const minImportDurationRef = useRef<number>(0);
  const fadeGenRef = useRef(0);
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
  const tRef = useRef(t);
  useEffect(() => {
    tRef.current = t;
  }, [t]);
  const [rightPanelOpen, setRightPanelOpen] = useState(false);
  const [nowPlayingPanelOpen, setNowPlayingPanelOpen] = useState(false);
  const [eqDialogOpen, setEqDialogOpen] = useState(false);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [rightTab, setRightTab] = useState<RightTab>('lyrics');
  const [showVisualizer, setShowVisualizer] = useState(false);
  const [mobileSidebarOpen, setMobileSidebarOpen] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const [importing, setImporting] = useState(false);
  const [extractedAccent, setExtractedAccent] = useState<DominantColor>(DEFAULT_ACCENT);
  const [playlistMenuTrackId, setPlaylistMenuTrackId] = useState<string | null>(null);
  const [infoTrack, setInfoTrack] = useState<Track | null>(null);
  const [coverTrack, setCoverTrack] = useState<Track | null>(null);
  const [coverCache, setCoverCache] = useState<Record<string, string>>({});
  const [searchingCover, setSearchingCover] = useState(false);
  const [coverCandidates, setCoverCandidates] = useState<OnlineCoverCandidate[]>([]);
  const [coverSearchError, setCoverSearchError] = useState<string | null>(null);
  const [coverSearchDone, setCoverSearchDone] = useState(false);
  const coverCacheRef = useRef<Record<string, string>>({});
  const coverAbortRef = useRef<AbortController | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<{ track: Track; fromDevice: boolean } | null>(null);
  const [deletingTrack, setDeletingTrack] = useState(false);
  const [newPlaylistName, setNewPlaylistName] = useState('');
  const [toast, setToast] = useState<string | null>(null);
  const [playbackError, setPlaybackError] = useState<string | null>(null);
  const [extraPages, setExtraPages] = useState<{ key: string; count: number }>({
    key: '',
    count: TRACK_PAGE_SIZE,
  });
  const [isAndroidApp, setIsAndroidApp] = useState(false);
  const [isDesktopFolderApp, setIsDesktopFolderApp] = useState(false);
  const [desktopPrefs, setDesktopPrefsState] = useState<DesktopPrefs | null>(null);
  const desktopSysVolRef = useRef(false);
  const [appVersion, setAppVersion] = useState<string | null>(
    process.env.NEXT_PUBLIC_APP_VERSION || null
  );
  const [checkingUpdate, setCheckingUpdate] = useState(false);
  const [availableUpdate, setAvailableUpdate] = useState<AppUpdateInfo | null>(null);
  const [updateProgress, setUpdateProgress] = useState<number | null>(null);
  const [downloadingUpdate, setDownloadingUpdate] = useState(false);
  const [nowPlayingOpen, setNowPlayingOpen] = useState(false);
  const [hiResCover, setHiResCover] = useState<{ trackId: string; url: string } | null>(null);
  const [sleepMode, setSleepMode] = useState<'off' | 'end-of-track' | 'timer'>('off');
  const [sleepEndsAt, setSleepEndsAt] = useState<number | null>(null);
  const [sleepRemainingSec, setSleepRemainingSec] = useState(0);
  const [sleepMenuOpen, setSleepMenuOpen] = useState(false);
  const [fetchingLyrics, setFetchingLyrics] = useState(false);
  const [autoEqBusy, setAutoEqBusy] = useState<EqPresetId | null>(null);
  const loadMoreRef = useRef<HTMLDivElement | null>(null);
  const lyricsAbortRef = useRef<AbortController | null>(null);
  const pendingScrollTrackIdRef = useRef<string | null>(null);
  const highlightTimerRef = useRef<number | null>(null);
  const [scrollRequestTick, setScrollRequestTick] = useState(0);
  const [highlightedTrackId, setHighlightedTrackId] = useState<string | null>(null);

  const dragCounterRef = useRef(0);
  const toastTimerRef = useRef<number | null>(null);
  const hydratedRef = useRef(false);
  const [hydrated, setHydrated] = useState(false);
  const playedInShuffleRef = useRef<Set<string>>(new Set());
  const importGenRef = useRef(0);
  const activeImportsRef = useRef(0);
  const pendingResumeRef = useRef<{ trackKey: string; time: number } | null>(null);
  const pendingSeekRef = useRef<{ trackId: string; time: number } | null>(null);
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

  useEffect(() => {
    coverCacheRef.current = coverCache;
  }, [coverCache]);

  useEffect(() => {
    audioPrefsRef.current = audioPrefs;
    audioEngine.applyAudioOutput({ balance: audioPrefs.balance, mono: audioPrefs.mono });
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.audioPrefs, audioPrefs);
  }, [audioPrefs]);

  useEffect(() => {
    minImportDurationRef.current = minImportDuration;
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.minImportDuration, minImportDuration);
  }, [minImportDuration]);

  const showToast = useCallback((message: string) => {
    setToast(message);
    if (toastTimerRef.current) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(null), 2800);
  }, []);

  // Hydrate persisted state from IndexedDB (migrating from localStorage on first run),
  // then restore any previously-imported tracks as "stale" rows the user can re-import.
  useEffect(() => {
    let cancelled = false;
    queueMicrotask(() => {
      if (cancelled) return;
      void (async () => {
        const snapshot = await loadLibrarySnapshot();
        if (cancelled) return;
        const settings = snapshot?.settings ?? {};
        const readSetting = <T,>(key: string): T | undefined =>
          settings[key] === undefined || settings[key] === null
            ? undefined
            : (settings[key] as T);

        const savedEq = readSetting<EqState>(STORAGE_KEYS.eq);
        if (savedEq && Array.isArray(savedEq.bands) && savedEq.bands.length === 10) {
          setEq(savedEq);
          audioEngine.applyEq(savedEq);
        }
        const savedCustom = readSetting<{ bands: number[]; preamp: number }>(
          STORAGE_KEYS.customEq
        );
        if (savedCustom && Array.isArray(savedCustom.bands) && savedCustom.bands.length === 10) {
          setCustomEq(savedCustom);
        }
        const savedProfiles = readSetting<SavedEqProfile[]>(STORAGE_KEYS.savedEqProfiles);
        if (Array.isArray(savedProfiles)) {
          setSavedEqProfiles(
            savedProfiles.filter(
              (p) =>
                p &&
                typeof p.id === 'string' &&
                typeof p.name === 'string' &&
                Array.isArray(p.bands) &&
                p.bands.length === 10 &&
                typeof p.preamp === 'number'
            )
          );
        }
        const savedOffsets = readSetting<Record<string, number>>(STORAGE_KEYS.lyricsOffsets);
        if (savedOffsets && typeof savedOffsets === 'object' && !Array.isArray(savedOffsets)) {
          const cleanOffsets: Record<string, number> = {};
          for (const [k, v] of Object.entries(savedOffsets)) {
            if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
              cleanOffsets[k] = clamp(v, -15, 15);
            }
          }
          setLyricsOffsets(cleanOffsets);
        }
        const savedFolders = readSetting<string[]>(STORAGE_KEYS.folderNames);
        if (Array.isArray(savedFolders)) {
          setFolderNames(
            savedFolders.filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          );
        }
        const savedCovers = readSetting<Record<string, string>>(STORAGE_KEYS.coverCache);
        const cleanCovers: Record<string, string> = {};
        if (savedCovers && typeof savedCovers === 'object' && !Array.isArray(savedCovers)) {
          for (const [k, v] of Object.entries(savedCovers)) {
            if (typeof v === 'string' && /^https:\/\//i.test(v)) {
              cleanCovers[k] = v;
            }
          }
          setCoverCache(cleanCovers);
          coverCacheRef.current = cleanCovers;
        }
        const savedAudioPrefs = readSetting<Partial<AudioPrefs>>(STORAGE_KEYS.audioPrefs);
        if (savedAudioPrefs && typeof savedAudioPrefs === 'object') {
          const balance =
            typeof savedAudioPrefs.balance === 'number' && Number.isFinite(savedAudioPrefs.balance)
              ? clamp(savedAudioPrefs.balance, -1, 1)
              : 0;
          const mono = Boolean(savedAudioPrefs.mono);
          const fadeSec =
            savedAudioPrefs.fadeSec === 1 || savedAudioPrefs.fadeSec === 2 || savedAudioPrefs.fadeSec === 4
              ? savedAudioPrefs.fadeSec
              : 0;
          const nextPrefs: AudioPrefs = { balance, mono, fadeSec };
          audioPrefsRef.current = nextPrefs;
          setAudioPrefs(nextPrefs);
          audioEngine.applyAudioOutput({ balance, mono });
        }
        const savedMinDur = readSetting<number>(STORAGE_KEYS.minImportDuration);
        if (savedMinDur === 0 || savedMinDur === 15 || savedMinDur === 30) {
          minImportDurationRef.current = savedMinDur;
          setMinImportDuration(savedMinDur);
        }
        if (snapshot && snapshot.favorites.length > 0) setFavoriteKeys(snapshot.favorites);
        if (snapshot && snapshot.recent.length > 0) setRecentKeys(snapshot.recent);
        if (snapshot && snapshot.playlists.length > 0) setPlaylists(snapshot.playlists);
        if (!isNativeAndroid() && !desktopSysVolRef.current) {
          const savedVol = readSetting<number>(STORAGE_KEYS.volume);
          if (typeof savedVol === 'number' && Number.isFinite(savedVol)) {
            setVolume(clamp(savedVol, 0, 1));
          }
        }
        const savedViz = readSetting<VisualizerMode>(STORAGE_KEYS.visualizerMode);
        if (savedViz === 'bars' || savedViz === 'wave') {
          setVisualizerMode(savedViz);
        }
        const savedLang = readSetting<string>(STORAGE_KEYS.language);
        if (savedLang === 'en' || savedLang === 'id') {
          setLanguage(savedLang);
        }
        const savedSort = readSetting<{ field?: unknown; dir?: unknown }>(STORAGE_KEYS.sort);
        if (
          savedSort &&
          typeof savedSort.field === 'string' &&
          VALID_SORT_FIELDS.has(savedSort.field) &&
          (savedSort.dir === 'asc' || savedSort.dir === 'desc')
        ) {
          setSortField(savedSort.field as SortField);
          setSortDir(savedSort.dir);
        }
        const savedLast = readSetting<{ trackKey?: unknown; time?: unknown }>(
          STORAGE_KEYS.lastPlayback
        );
        if (savedLast && typeof savedLast.trackKey === 'string' && typeof savedLast.time === 'number') {
          pendingResumeRef.current = {
            trackKey: savedLast.trackKey,
            time: Math.max(0, savedLast.time),
          };
        }

        // Restore track metadata so counts, favorites, and playlists survive restarts.
        // Media (blob: urls) cannot persist, so these rows need a re-import to play.
        if (snapshot && snapshot.tracks.length > 0) {
          setTracks(
            snapshot.tracks.map((tr) => {
              const restored = fromStoredTrack(tr);
              const cachedCover = cleanCovers[restored.key];
              return cachedCover ? { ...restored, coverUrl: cachedCover } : restored;
            })
          );
          setQueueIds([]);
        }

        if (snapshot) {
          // Migration complete: drop the old localStorage copies so future loads read Dexie.
          try {
            for (const key of MIGRATED_LOCAL_KEYS) window.localStorage.removeItem(key);
          } catch {
            // Private browsing etc.: harmless, localStorage just stays.
          }
        }

        setIsAndroidApp(isNativeAndroid());
        setIsDesktopFolderApp(isDesktopWithFolders());
        if (window.innerWidth < 1280) {
          setRightPanelOpen(false);
        }
        hydratedRef.current = true;
        setHydrated(true);
      })();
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
      coverAbortRef.current?.abort();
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
      void saveSetting(STORAGE_KEYS.eq, eqRef.current);
    }, 300);
  }, [eq]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.customEq, customEq);
  }, [customEq]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.savedEqProfiles, savedEqProfiles);
  }, [savedEqProfiles]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.lyricsOffsets, lyricsOffsets);
  }, [lyricsOffsets]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.folderNames, folderNames);
  }, [folderNames]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.coverCache, coverCache);
  }, [coverCache]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.favorites, favoriteKeys);
  }, [favoriteKeys]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.recent, recentKeys);
  }, [recentKeys]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void savePlaylistsToDb(playlists);
  }, [playlists]);

  useEffect(() => {
    volumeRef.current = volume;
    mutedRef.current = muted;
    if (volume > 0) lastNonZeroVolRef.current = volume;
    if (audioRef.current) {
      // On Android and Windows Electron with system volume sync, OS master volume
      // already controls output loudness; keep HTMLAudioElement at unity gain
      // unless muted so we don't attenuate twice.
      const hwVol = isNativeAndroid() || desktopSysVolRef.current;
      audioRef.current.volume = muted ? 0 : hwVol ? 1 : volume;
    }
    if (!hydratedRef.current || isNativeAndroid() || desktopSysVolRef.current) return;
    void saveSetting(STORAGE_KEYS.volume, volume);
  }, [volume, muted]);

  const handleVolumeChange = useCallback((nextVolume: number) => {
    const clamped = clamp(nextVolume, 0, 1);
    setMuted(clamped === 0);
    setVolume(clamped);
    if (isNativeAndroid()) {
      setNativeSystemVolume(clamped).catch(() => {});
    } else if (desktopSysVolRef.current) {
      void setDesktopSystemVolume(clamped);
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
    } else if (desktopSysVolRef.current) {
      void setDesktopSystemVolume(nextMuted ? 0 : targetVol);
    }
  }, []);

  // Load Electron desktop preferences (volume sync, minimize to tray).
  useEffect(() => {
    if (!isDesktopWithPrefs()) return;
    let cancelled = false;
    void getDesktopPrefs().then((prefs) => {
      if (!cancelled && prefs) setDesktopPrefsState(prefs);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleDesktopPrefsChange = useCallback(async (patch: Partial<DesktopPrefs>) => {
    const updated = await setDesktopPrefs(patch);
    if (updated) setDesktopPrefsState(updated);
  }, []);

  // Sync Windows desktop system master volume back to app (OS -> app only).
  useEffect(() => {
    if (!isDesktopWithSystemVolume()) return;
    if (desktopPrefs && !desktopPrefs.systemVolumeSync) {
      desktopSysVolRef.current = false;
      if (audioRef.current) {
        audioRef.current.volume = mutedRef.current ? 0 : volumeRef.current;
      }
      return;
    }
    let disposed = false;
    const applySysVol = (sysVol: number) => {
      const clamped = clamp(sysVol, 0, 1);
      if (!desktopSysVolRef.current) {
        desktopSysVolRef.current = true;
        if (audioRef.current) {
          audioRef.current.volume = clamped === 0 ? 0 : 1;
        }
      }
      setVolume(clamped);
      setMuted(clamped === 0);
    };
    void getDesktopSystemVolume().then((sysVol) => {
      if (!disposed && sysVol !== null) {
        applySysVol(sysVol);
      }
    });
    const off = onDesktopVolumeChanged((sysVol) => {
      if (!disposed) applySysVol(sysVol);
    });
    return () => {
      disposed = true;
      off();
    };
  }, [desktopPrefs]);

  // Listen to Electron system tray playback controls.
  useEffect(() => {
    return onDesktopTrayAction((action) => {
      if (action === 'toggle') void playbackHandlersRef.current.togglePlay();
      else if (action === 'next') void playbackHandlersRef.current.handleNext();
      else if (action === 'prev') void playbackHandlersRef.current.handlePrev();
    });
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

  // Debounced persist of track metadata (never blob URLs) to IndexedDB.
  const tracksWriteTimerRef = useRef<number | null>(null);
  const tracksWriteTracksRef = useRef<Track[]>([]);
  useEffect(() => {
    tracksWriteTracksRef.current = tracks;
    if (!hydratedRef.current) return;
    if (tracksWriteTimerRef.current !== null) window.clearTimeout(tracksWriteTimerRef.current);
    tracksWriteTimerRef.current = window.setTimeout(() => {
      tracksWriteTimerRef.current = null;
      void saveTracksToDb(tracksWriteTracksRef.current.map(toStoredTrack));
    }, 500);
  }, [tracks]);

  const flushPendingWrites = useCallback(() => {
    if (eqWriteTimerRef.current !== null) {
      window.clearTimeout(eqWriteTimerRef.current);
      eqWriteTimerRef.current = null;
      void saveSetting(STORAGE_KEYS.eq, eqRef.current);
    }
    if (tracksWriteTimerRef.current !== null) {
      window.clearTimeout(tracksWriteTimerRef.current);
      tracksWriteTimerRef.current = null;
      void saveTracksToDb(tracksWriteTracksRef.current.map(toStoredTrack));
    }
  }, []);

  useEffect(() => {
    window.addEventListener('pagehide', flushPendingWrites);
    return () => {
      window.removeEventListener('pagehide', flushPendingWrites);
      flushPendingWrites();
    };
  }, [flushPendingWrites]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.visualizerMode, visualizerMode);
  }, [visualizerMode]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.sort, { field: sortField, dir: sortDir });
  }, [sortField, sortDir]);

  useEffect(() => {
    if (!hydratedRef.current) return;
    void saveSetting(STORAGE_KEYS.language, language);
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

  // Load full-resolution embedded cover only for the single track open in NowPlayingSheet
  // on Electron desktop, then revoke it immediately when closed or switched.
  useEffect(() => {
    if (
      !nowPlayingOpen ||
      !isDesktopFolderApp ||
      !currentTrack ||
      (currentTrack.format !== 'MP3' && currentTrack.format !== 'FLAC') ||
      !currentTrack.url.includes('/__sonora_media/') ||
      Boolean(coverCache[currentTrack.key])
    ) {
      return;
    }
    let cancelled = false;
    let createdUrl: string | null = null;
    const trackId = currentTrack.id;
    const format = currentTrack.format;
    const absUrl = new URL(currentTrack.url, window.location.origin).href;

    fetch(absUrl, { headers: { Range: 'bytes=0-6291455' } })
      .then((res) => (res.ok || res.status === 206 ? res.arrayBuffer() : null))
      .then(async (buf) => {
        if (!buf || cancelled) return null;
        if (format === 'MP3') return parseId3v2(buf).coverUrl ?? null;
        const embedded = parseFlac(buf).coverUrl;
        if (embedded) return embedded;
        return fetchFlacCoverOverRange(absUrl, buf);
      })
      .then((url) => {
        if (!url) return;
        if (cancelled) {
          URL.revokeObjectURL(url);
          return;
        }
        createdUrl = url;
        setHiResCover({ trackId, url });
      })
      .catch(() => {});

    return () => {
      cancelled = true;
      if (createdUrl) {
        URL.revokeObjectURL(createdUrl);
        createdUrl = null;
      }
    };
  }, [coverCache, currentTrack, isDesktopFolderApp, nowPlayingOpen]);

  const nowPlayingTrack = useMemo(
    () =>
      currentTrack && hiResCover?.trackId === currentTrack.id
        ? { ...currentTrack, coverUrl: hiResCover.url }
        : currentTrack,
    [currentTrack, hiResCover]
  );

  useEffect(() => {
    if (typeof document === 'undefined') return;
    document.title = currentTrack
      ? `${currentTrack.title} - ${currentTrack.artist} · Sonora`
      : 'Sonora';
  }, [currentTrack]);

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
      if (deleteTarget) {
        if (!deletingTrack) setDeleteTarget(null);
        return;
      }
      if (coverTrack) {
        coverAbortRef.current?.abort();
        setCoverTrack(null);
        setCoverCandidates([]);
        setCoverSearchError(null);
        setCoverSearchDone(false);
        return;
      }
      if (infoTrack) {
        setInfoTrack(null);
        return;
      }
      if (settingsOpen) {
        setSettingsOpen(false);
        return;
      }
      if (eqDialogOpen && (nowPlayingOpen ? nowPlayingPanelOpen : rightPanelOpen)) {
        setEqDialogOpen(false);
        return;
      }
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
      if (nowPlayingOpen && nowPlayingPanelOpen) {
        setNowPlayingPanelOpen(false);
        setEqDialogOpen(false);
        return;
      }
      if (nowPlayingOpen) {
        setNowPlayingOpen(false);
        setNowPlayingPanelOpen(false);
        setEqDialogOpen(false);
        return;
      }
      if (mobileSidebarOpen) {
        setMobileSidebarOpen(false);
        return;
      }
      if (rightPanelOpen && window.innerWidth < 1280) {
        setRightPanelOpen(false);
        setEqDialogOpen(false);
        return;
      }
      if (searchQuery.trim().length > 0) {
        setSearchQuery('');
        return;
      }
      if (activeView === 'artists' && selectedArtist !== null) {
        setSelectedArtist(null);
        return;
      }
      if (activeView === 'albums' && selectedAlbum !== null) {
        setSelectedAlbum(null);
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
    coverTrack,
    deleteTarget,
    deletingTrack,
    eqDialogOpen,
    infoTrack,
    mobileSidebarOpen,
    nowPlayingOpen,
    nowPlayingPanelOpen,
    playlistMenuTrackId,
    rightPanelOpen,
    searchQuery,
    selectedAlbum,
    selectedArtist,
    settingsOpen,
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
    const el = audioRef.current;
    const t = el?.currentTime ?? 0;
    const dur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : currentTrack.duration;
    const nearEnd = Boolean(el?.ended) || (dur > 0 && t >= dur - 3);
    void saveSetting(STORAGE_KEYS.lastPlayback, {
      trackKey: currentTrack.key,
      time: !nearEnd && Number.isFinite(t) && t > 0 ? Math.floor(t) : 0,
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

  // Restore last played track once a playable matching track is loaded (without auto-playing)
  useEffect(() => {
    const pending = pendingResumeRef.current;
    if (!pending || currentTrackId || tracks.length === 0) return;
    const match = tracks.find((t) => t.key === pending.trackKey && Boolean(t.url));
    if (!match) return;
    pendingResumeRef.current = null;
    pendingSeekRef.current =
      pending.time > 0 ? { trackId: match.id, time: pending.time } : null;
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
      if (!track.url) {
        showToast(t.reimportToPlay);
        return;
      }
      const el = audioRef.current;
      if (!el) return;

      if (nextQueueIds) {
        setQueueIds(nextQueueIds);
        playedInShuffleRef.current.clear();
      }

      setCurrentTrackId(track.id);
      setDuration(track.duration || 0);
      setPlaybackError(null);
      pendingResumeRef.current = null;
      pendingSeekRef.current = null;
      setRecentKeys((prev) => [track.key, ...prev.filter((k) => k !== track.key)].slice(0, 50));

      if (autoPlay) {
        switchingTrackRef.current = true;
      } else {
        switchingTrackRef.current = false;
      }
      const myFade = ++fadeGenRef.current;
      const fadeSec = audioPrefsRef.current.fadeSec;
      const wasPlaying = !el.paused;
      if (autoPlay && fadeSec > 0 && wasPlaying) {
        await audioEngine.fadeTo(0.0001, Math.min(0.65, fadeSec * 0.45));
        if (fadeGenRef.current !== myFade) {
          return;
        }
      }
      if (el.src !== track.url) {
        el.src = track.url;
        el.load();
      } else {
        el.currentTime = 0;
      }
      el.volume = muted ? 0 : isNativeAndroid() || desktopSysVolRef.current ? 1 : volume;

      if (autoPlay) {
        try {
          await ensureAudioReady();
          if (fadeSec > 0) audioEngine.setMasterGain(0.0001);
          else audioEngine.setMasterGain(1);
          await el.play();
          setIsPlaying(true);
          if (fadeSec > 0 && fadeGenRef.current === myFade) {
            void audioEngine.fadeTo(1, Math.min(1.5, fadeSec * 0.6));
          }
        } catch {
          audioEngine.setMasterGain(1);
          setIsPlaying(false);
        } finally {
          if (fadeGenRef.current === myFade) {
            switchingTrackRef.current = false;
          }
        }
      }
    },
    [ensureAudioReady, muted, showToast, t.reimportToPlay, volume]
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
    if (!currentTrack.url) {
      showToast(t.reimportToPlay);
      return;
    }
    const myFade = ++fadeGenRef.current;
    switchingTrackRef.current = false;
    const fadeSec = audioPrefsRef.current.fadeSec;
    if (el.paused) {
      if (!el.src || el.src !== currentTrack.url) {
        el.src = currentTrack.url;
      }
      try {
        if (fadeSec > 0) audioEngine.setMasterGain(0.0001);
        else audioEngine.setMasterGain(1);
        await el.play();
        setIsPlaying(true);
        if (fadeSec > 0 && fadeGenRef.current === myFade) {
          void audioEngine.fadeTo(1, Math.min(0.75, fadeSec * 0.45));
        }
      } catch {
        audioEngine.setMasterGain(1);
        setIsPlaying(false);
      }
    } else {
      if (fadeSec > 0) {
        await audioEngine.fadeTo(0.0001, Math.min(0.45, fadeSec * 0.35));
        if (fadeGenRef.current !== myFade) return;
      }
      el.pause();
      audioEngine.setMasterGain(1);
      setIsPlaying(false);
    }
  }, [activeQueueTracks, currentTrack, ensureAudioReady, playTrack, showToast, t.reimportToPlay]);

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

  const getFallbackQueue = useCallback((): Track[] => {
    const visible = filteredTracksRef.current.filter((t) => Boolean(t.url));
    if (
      visible.length > 0 &&
      (!currentTrackIdRef.current || visible.some((t) => t.id === currentTrackIdRef.current))
    ) {
      return visible;
    }
    return tracksRef.current.filter((t) => Boolean(t.url));
  }, []);

  const handleNext = useCallback(async () => {
    const activeIdx = activeQueueTracks.findIndex((t) => t.id === currentTrackId);
    const usingFallback =
      activeQueueTracks.length === 0 || (!shuffle && activeIdx < 0);
    const list = usingFallback ? getFallbackQueue() : activeQueueTracks;
    if (list.length === 0) return;
    const seededQueue = usingFallback ? list.map((t) => t.id) : undefined;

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
      await playTrack(next, true, seededQueue);
      return;
    }

    const idx = usingFallback ? list.findIndex((t) => t.id === currentTrackId) : activeIdx;
    if (idx < 0) {
      await playTrack(list[0], true, seededQueue);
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
    await playTrack(list[nextIdx], true, seededQueue);
  }, [activeQueueTracks, currentTrackId, getFallbackQueue, playTrack, repeat, shuffle]);

  const handlePrev = useCallback(async () => {
    const el = audioRef.current;
    if (el && el.currentTime > 3) {
      handleSeek(0);
      return;
    }
    const activeIdx = activeQueueTracks.findIndex((t) => t.id === currentTrackId);
    const usingFallback = activeQueueTracks.length === 0 || activeIdx < 0;
    const list = usingFallback ? getFallbackQueue() : activeQueueTracks;
    if (list.length === 0) return;
    const seededQueue = usingFallback ? list.map((t) => t.id) : undefined;
    const idx = usingFallback ? list.findIndex((t) => t.id === currentTrackId) : activeIdx;
    const prevIdx = idx <= 0 ? list.length - 1 : idx - 1;
    await playTrack(list[prevIdx], true, seededQueue);
  }, [activeQueueTracks, currentTrackId, getFallbackQueue, handleSeek, playTrack]);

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
        if (e.defaultPrevented) return;
        if (deleteTarget) {
          if (!deletingTrack) setDeleteTarget(null);
          return;
        }
        if (coverTrack) {
          coverAbortRef.current?.abort();
          setCoverTrack(null);
          setCoverCandidates([]);
          setCoverSearchError(null);
          setCoverSearchDone(false);
          return;
        }
        if (infoTrack) {
          setInfoTrack(null);
          return;
        }
        if (settingsOpen) {
          setSettingsOpen(false);
          return;
        }
        if (eqDialogOpen && (nowPlayingOpen ? nowPlayingPanelOpen : rightPanelOpen)) {
          setEqDialogOpen(false);
          return;
        }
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
        if (nowPlayingOpen && nowPlayingPanelOpen) {
          setNowPlayingPanelOpen(false);
          setEqDialogOpen(false);
          return;
        }
        if (nowPlayingOpen) {
          setNowPlayingOpen(false);
          setNowPlayingPanelOpen(false);
          setEqDialogOpen(false);
          return;
        }
        if (mobileSidebarOpen) {
          setMobileSidebarOpen(false);
          return;
        }
        if (rightPanelOpen && window.innerWidth < 1280) {
          setRightPanelOpen(false);
          setEqDialogOpen(false);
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
      } else if (e.key === '/' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (searchInputRef.current && !nowPlayingOpen && !settingsOpen && !eqDialogOpen) {
          e.preventDefault();
          searchInputRef.current.focus();
          searchInputRef.current.select();
        }
      } else if (e.key.toLowerCase() === 'n' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void handleNext();
      } else if (e.key.toLowerCase() === 'p' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        e.preventDefault();
        void handlePrev();
      } else if (e.key.toLowerCase() === 'f' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (settingsOpen || eqDialogOpen || !currentTrack) return;
        e.preventDefault();
        const key = currentTrack.key;
        setFavoriteKeys((prev) =>
          prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key]
        );
      } else if (e.key.toLowerCase() === 's' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (settingsOpen || eqDialogOpen) return;
        e.preventDefault();
        playedInShuffleRef.current.clear();
        setShuffle((s) => !s);
      } else if (e.key.toLowerCase() === 'r' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (settingsOpen || eqDialogOpen) return;
        e.preventDefault();
        setRepeat((r) => (r === 'off' ? 'all' : r === 'all' ? 'one' : 'off'));
      } else if (e.key.toLowerCase() === 'l' && !e.metaKey && !e.ctrlKey && !e.altKey) {
        if (settingsOpen || eqDialogOpen) return;
        e.preventDefault();
        if (nowPlayingOpen) {
          if (nowPlayingPanelOpen && rightTab === 'lyrics') {
            setNowPlayingPanelOpen(false);
            setEqDialogOpen(false);
          } else {
            setRightTab('lyrics');
            setNowPlayingPanelOpen(true);
          }
        } else if (rightPanelOpen && rightTab === 'lyrics') {
          setRightPanelOpen(false);
          setEqDialogOpen(false);
        } else {
          setRightTab('lyrics');
          setRightPanelOpen(true);
        }
      }
    };

    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [coverTrack, currentTrack, deleteTarget, deletingTrack, eqDialogOpen, handleNext, handlePrev, handleSeek, handleToggleMute, handleVolumeChange, infoTrack, mobileSidebarOpen, nowPlayingOpen, nowPlayingPanelOpen, playlistMenuTrackId, rightPanelOpen, rightTab, settingsOpen, sleepMenuOpen, sortMenuOpen, togglePlay]);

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

        const importedFolders = new Set<string>();
        for (const file of [...audioFiles, ...lrcFiles]) {
          const rel = (file as File & { webkitRelativePath?: string }).webkitRelativePath;
          if (rel) {
            const firstSeg = rel.split(/[\\/]/)[0]?.trim();
            if (firstSeg) importedFolders.add(firstSeg);
          }
        }
        if (importedFolders.size > 0) {
          setFolderNames((prev) => {
            const next = [...prev];
            for (const name of importedFolders) {
              if (!next.includes(name)) next.push(name);
            }
            return next;
          });
        }

        const existingKeys = new Set(tracksRef.current.filter((t) => Boolean(t.url)).map((t) => t.key));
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
                coverUrl: tags.coverUrl ?? coverCacheRef.current[key],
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

          const minDur = minImportDurationRef.current;
          const accepted = built.filter((tr) => {
            if (minDur > 0 && tr.duration > 0 && tr.duration < minDur) {
              if (tr.isBlobUrl) URL.revokeObjectURL(tr.url);
              if (tr.isCoverBlobUrl && tr.coverUrl) URL.revokeObjectURL(tr.coverUrl);
              return false;
            }
            return true;
          });
          newTracks.push(...accepted);
          if (importGenRef.current !== myGen) {
            revokeTrackUrls(newTracks);
            return;
          }
        }

        // Re-check duplicates against latest playable library in case another import finished first
        const latestKeys = new Set(tracksRef.current.filter((t) => Boolean(t.url)).map((t) => t.key));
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
            return mergeImportedTracks(updated, uniqueNewTracks);
          });
        } else if (uniqueNewTracks.length > 0) {
          setTracks((prev) => mergeImportedTracks(prev, uniqueNewTracks));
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
    (
      result: NativeFolderResult,
      silentIfEmpty = false,
      pruneMissing = false
    ): { addedCount: number; removedCount: number; pairedExisting: number; hadError: boolean } => {
      if (result.cancelled) {
        return { addedCount: 0, removedCount: 0, pairedExisting: 0, hadError: false };
      }

      if (result.error && result.tracks.length === 0) {
        if (!silentIfEmpty) showToast(`Could not read selected folder: ${result.error}`);
        return { addedCount: 0, removedCount: 0, pairedExisting: 0, hadError: true };
      }

      const lrcMap = new Map<string, { raw: string; fileName: string }>();
      for (const lf of result.lyrics) {
        if (lf.name && lf.text) {
          lrcMap.set(normalizeBaseKey(lf.name), { raw: lf.text, fileName: lf.name });
        }
      }

      if (Array.isArray(result.folderNames) && result.folderNames.length > 0) {
        const cleanNames = result.folderNames
          .map((n) => (typeof n === 'string' ? n.trim() : ''))
          .filter(Boolean);
        if (cleanNames.length > 0) {
          setFolderNames((prev) => {
            const next = [...prev];
            for (const name of cleanNames) {
              if (!next.includes(name)) next.push(name);
            }
            return next;
          });
        }
      }

      // Only prune tracks absent from saved folders when the scan succeeded without errors
      // and at least one saved folder was accessible (so unmounted storage never wipes the library).
      const canPrune =
        pruneMissing &&
        !result.error &&
        Array.isArray(result.folderNames) &&
        result.folderNames.length > 0;
      const presentKeys = canPrune
        ? new Set(result.tracks.map((item) => makeTrackKey(item.fileName, item.size)))
        : null;
      const removedTracks = presentKeys
        ? tracksRef.current.filter((tr) => !tr.isBlobUrl && !presentKeys.has(tr.key))
        : [];
      const removedIds = new Set(removedTracks.map((tr) => tr.id));

      const existingKeys = new Set(tracksRef.current.filter((tr) => Boolean(tr.url)).map((tr) => tr.key));
      const offlineByKey = new Map(tracksRef.current.filter((tr) => !tr.url).map((tr) => [tr.key, tr]));
      const newTracks: Track[] = [];
      for (const item of result.tracks) {
        const minDur = minImportDurationRef.current;
        if (minDur > 0 && item.duration && item.duration > 0 && item.duration < minDur) continue;
        const key = makeTrackKey(item.fileName, item.size);
        if (existingKeys.has(key)) continue;
        existingKeys.add(key);

        const prevMeta = offlineByKey.get(key);
        const fallback = parseFileNameFallback(item.fileName);
        const matchedLrc = lrcMap.get(normalizeBaseKey(item.fileName));
        const cachedLyr = !matchedLrc ? getCachedLyrics(key) : null;
        const cachedSynced = cachedLyr?.synced ? parseLrc(cachedLyr.synced) : undefined;
        const hasCachedSynced = Boolean(cachedSynced && cachedSynced.length > 0);
        const format = detectFormat(item.fileName);
        const absUrl = new URL(item.url, window.location.origin).href;
        const absCoverUrl = item.coverUrl
          ? new URL(item.coverUrl, window.location.origin).href
          : item.folderCoverUrl && format !== 'MP3' && format !== 'FLAC'
            ? new URL(item.folderCoverUrl, window.location.origin).href
            : undefined;
        const nextBitrate = item.bitrate && item.bitrate > 0 ? item.bitrate : prevMeta?.bitrate;
        const nextSampleRate =
          item.sampleRate && item.sampleRate > 0 ? item.sampleRate : prevMeta?.sampleRate;

        newTracks.push({
          id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
          key,
          fileName: item.fileName,
          title: item.title || prevMeta?.title || fallback.title,
          artist: item.artist || prevMeta?.artist || fallback.artist,
          album: item.album || prevMeta?.album || 'Local Library',
          format,
          duration: item.duration && item.duration > 0 ? item.duration : prevMeta?.duration ?? 0,
          fileSize: item.size,
          ...(nextBitrate && nextBitrate > 0 ? { bitrate: nextBitrate } : {}),
          ...(nextSampleRate && nextSampleRate > 0 ? { sampleRate: nextSampleRate } : {}),
          url: absUrl,
          coverUrl: absCoverUrl ?? coverCacheRef.current[key],
          lyrics: matchedLrc
            ? parseLrc(matchedLrc.raw)
            : hasCachedSynced
              ? cachedSynced
              : undefined,
          plainLyrics: !matchedLrc && !hasCachedSynced ? cachedLyr?.plain : undefined,
          lyricsFileName:
            matchedLrc?.fileName ??
            (hasCachedSynced || cachedLyr?.plain ? 'LRCLIB (cached)' : undefined),
          addedAt: prevMeta?.addedAt ?? Date.now(),
          isBlobUrl: false,
          isCoverBlobUrl: false,
        });
      }

      const keptExisting =
        removedIds.size > 0
          ? tracksRef.current.filter((tr) => !removedIds.has(tr.id))
          : tracksRef.current;
      const pairedExisting =
        lrcMap.size > 0
          ? keptExisting.filter((tr) => lrcMap.has(normalizeBaseKey(tr.fileName))).length
          : 0;
      const pairedNew = newTracks.filter((tr) => Boolean(tr.lyrics)).length;
      const totalPaired = pairedNew + pairedExisting;

      if (removedTracks.length > 0) {
        for (const rt of removedTracks) {
          if (rt.isCoverBlobUrl && rt.coverUrl) URL.revokeObjectURL(rt.coverUrl);
        }
        if (currentTrackIdRef.current && removedIds.has(currentTrackIdRef.current)) {
          const el = audioRef.current;
          if (el) {
            el.pause();
            el.removeAttribute('src');
            el.load();
          }
          setCurrentTrackId(null);
          setNowPlayingPanelOpen(false);
          setNowPlayingOpen(false);
          setIsPlaying(false);
          setDuration(0);
        }
        void removeTrackRecords(removedTracks.map((rt) => rt.key));
      }

      if (lrcMap.size > 0 || newTracks.length > 0 || removedIds.size > 0) {
        setTracks((prev) => {
          const base = removedIds.size > 0 ? prev.filter((tr) => !removedIds.has(tr.id)) : prev;
          const updated =
            lrcMap.size > 0
              ? base.map((tr) => {
                  const match = lrcMap.get(normalizeBaseKey(tr.fileName));
                  if (match) {
                    return {
                      ...tr,
                      lyrics: parseLrc(match.raw),
                      lyricsFileName: match.fileName,
                    };
                  }
                  return tr;
                })
              : base;
          return newTracks.length > 0 ? mergeImportedTracks(updated, newTracks) : updated;
        });
      }

      if (newTracks.length > 0 || removedIds.size > 0) {
        setQueueIds((prev) => {
          const filtered = removedIds.size > 0 ? prev.filter((id) => !removedIds.has(id)) : prev;
          return newTracks.length > 0 ? [...filtered, ...newTracks.map((tr) => tr.id)] : filtered;
        });
      }

      if (newTracks.length > 0) {
        const msg =
          newTracks.length === 1
            ? `Imported "${newTracks[0].title}"`
            : `Imported ${newTracks.length} tracks`;
        const lrcNote = totalPaired > 0 ? ` · ${totalPaired} .lrc paired` : '';
        const rmNote =
          removedTracks.length > 0 ? ` · ${removedTracks.length} removed` : '';
        showToast(msg + lrcNote + rmNote);
      } else if (removedTracks.length > 0) {
        showToast(tRef.current.rescanRemovedToast(removedTracks.length));
      } else if (pairedExisting > 0) {
        showToast(`Paired ${pairedExisting} .lrc file${pairedExisting > 1 ? 's' : ''}`);
      } else if (!silentIfEmpty) {
        if (result.tracks.length === 0 && result.lyrics.length === 0) {
          showToast('No supported audio files found in that folder');
        } else {
          showToast('Tracks are already in your library');
        }
      }

      return {
        addedCount: newTracks.length,
        removedCount: removedTracks.length,
        pairedExisting,
        hadError: false,
      };
    },
    [showToast]
  );

  const hydrateDesktopMetadata = useCallback(async (items: NativeTrackItem[], myGen: number) => {
    const existingByKey = new Map(tracksRef.current.map((tr) => [tr.key, tr]));
    const batchSize = 1;

    for (let i = 0; i < items.length; i += batchSize) {
      if (importGenRef.current !== myGen) return;
      const chunk = items.slice(i, i + batchSize);
      const settled = await Promise.allSettled(
        chunk.map(async (item) => {
          const key = makeTrackKey(item.fileName, item.size);
          const existing = existingByKey.get(key);
          const format = detectFormat(item.fileName);
          const hasCachedCover = Boolean(coverCacheRef.current[key] || item.coverUrl || existing?.coverUrl);
          const needsCover = !hasCachedCover;
          const needsTags =
            (format === 'MP3' || format === 'FLAC') &&
            (needsCover || !existing?.sampleRate || !existing?.bitrate);
          const needsDuration = !existing?.duration || existing.duration <= 0;
          if (!needsTags && !needsDuration) return null;

          const absUrl = new URL(item.url, window.location.origin).href;
          let tags: {
            title?: string;
            artist?: string;
            album?: string;
            coverUrl?: string;
            isCoverBlobUrl?: boolean;
            bitrate?: number;
            sampleRate?: number;
          } = {};

          const tagPromise = needsTags
            ? fetch(absUrl, { headers: { Range: 'bytes=0-6291455' } })
                .then((res) => (res.ok || res.status === 206 ? res.arrayBuffer() : null))
                .then(async (buf) => {
                  if (!buf) return {};
                  const parsed = format === 'MP3' ? parseId3v2(buf) : parseFlac(buf);
                  if (format === 'FLAC' && !parsed.coverUrl && needsCover) {
                    const lateCover = await fetchFlacCoverOverRange(absUrl, buf);
                    if (lateCover) parsed.coverUrl = lateCover;
                  }
                  let isCoverBlobUrl = Boolean(parsed.coverUrl);
                  if (parsed.coverUrl) {
                    const thumbUrl = await downscaleCoverUrl(parsed.coverUrl, 160);
                    parsed.coverUrl = thumbUrl;
                    try {
                      const thumbBlob = await fetch(thumbUrl).then((r) => r.blob());
                      const bytes = new Uint8Array(await thumbBlob.arrayBuffer());
                      const cachedPath = await saveDesktopCover(key, thumbBlob.type, bytes);
                      if (cachedPath) {
                        URL.revokeObjectURL(thumbUrl);
                        parsed.coverUrl = new URL(cachedPath, window.location.origin).href;
                        isCoverBlobUrl = false;
                      }
                    } catch {
                      // Keep in-memory blob URL when disk cache write fails.
                    }
                  } else if (needsCover && item.folderCoverUrl) {
                    parsed.coverUrl = new URL(item.folderCoverUrl, window.location.origin).href;
                    isCoverBlobUrl = false;
                  }
                  return { ...parsed, isCoverBlobUrl };
                })
                .catch(() => ({}))
            : Promise.resolve({});

          const durPromise = needsDuration ? probeAudioDuration(absUrl) : Promise.resolve(0);
          const [parsedTags, probedDur] = await Promise.all([tagPromise, durPromise]);
          tags = parsedTags;
          return { key, format, size: item.size, tags, probedDur };
        })
      );

      if (importGenRef.current !== myGen) {
        for (const s of settled) {
          if (s.status === 'fulfilled' && s.value?.tags.isCoverBlobUrl && s.value?.tags.coverUrl) {
            URL.revokeObjectURL(s.value.tags.coverUrl);
          }
        }
        return;
      }

      const updates = new Map<
        string,
        {
          format: AudioFormat;
          size: number;
          tags: {
            title?: string;
            artist?: string;
            album?: string;
            coverUrl?: string;
            isCoverBlobUrl?: boolean;
            bitrate?: number;
            sampleRate?: number;
          };
          probedDur: number;
        }
      >();
      for (const s of settled) {
        if (s.status === 'fulfilled' && s.value) {
          updates.set(s.value.key, s.value);
        }
      }
      if (updates.size === 0) continue;

      const obsoleteCoverUrls: string[] = [];
      setTracks((prev) => {
        let changed = false;
        const next = prev.map((tr) => {
          const u = updates.get(tr.key);
          if (!u) return tr;
          const nextDuration = tr.duration > 0 ? tr.duration : u.probedDur;
          const nextTitle = u.tags.title || tr.title;
          const nextArtist = u.tags.artist || tr.artist;
          const nextAlbum = u.tags.album || tr.album;
          const nextSampleRate =
            u.tags.sampleRate && u.tags.sampleRate > 0 ? u.tags.sampleRate : tr.sampleRate;
          const estimatedFlacBitrate =
            u.format === 'FLAC' && nextDuration > 0
              ? Math.round((u.size * 8) / (nextDuration * 1000))
              : undefined;
          const nextBitrate =
            (u.tags.bitrate && u.tags.bitrate > 0 ? u.tags.bitrate : undefined) ??
            tr.bitrate ??
            estimatedFlacBitrate;

          let nextCoverUrl = tr.coverUrl;
          let nextIsCoverBlobUrl = tr.isCoverBlobUrl;
          if (u.tags.coverUrl) {
            if (coverCacheRef.current[tr.key] || tr.coverUrl) {
              if (u.tags.isCoverBlobUrl) obsoleteCoverUrls.push(u.tags.coverUrl);
            } else {
              nextCoverUrl = u.tags.coverUrl;
              nextIsCoverBlobUrl = Boolean(u.tags.isCoverBlobUrl);
            }
          }

          if (
            nextTitle === tr.title &&
            nextArtist === tr.artist &&
            nextAlbum === tr.album &&
            nextDuration === tr.duration &&
            nextBitrate === tr.bitrate &&
            nextSampleRate === tr.sampleRate &&
            nextCoverUrl === tr.coverUrl &&
            nextIsCoverBlobUrl === tr.isCoverBlobUrl
          ) {
            return tr;
          }
          changed = true;
          return {
            ...tr,
            title: nextTitle,
            artist: nextArtist,
            album: nextAlbum,
            duration: nextDuration,
            ...(nextBitrate && nextBitrate > 0 ? { bitrate: nextBitrate } : {}),
            ...(nextSampleRate && nextSampleRate > 0 ? { sampleRate: nextSampleRate } : {}),
            coverUrl: nextCoverUrl,
            isCoverBlobUrl: nextIsCoverBlobUrl,
          };
        });
        return changed ? next : prev;
      });
      for (const u of obsoleteCoverUrls) URL.revokeObjectURL(u);
    }
  }, []);

  const handleImportFolderClick = useCallback(async () => {
    const useAndroid = isNativeAndroid();
    const useDesktop = !useAndroid && isDesktopWithFolders();
    if (!useAndroid && !useDesktop) {
      folderInputRef.current?.click();
      return;
    }

    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    setImporting(true);
    try {
      const result = useAndroid ? await pickNativeFolder() : await pickDesktopFolder();
      if (importGenRef.current !== myGen) return;
      ingestNativeFolderResult(result, false);
      if (useDesktop && !result.cancelled && result.tracks.length > 0) {
        void hydrateDesktopMetadata(result.tracks, myGen);
      }
    } catch {
      if (importGenRef.current === myGen) {
        showToast('Could not open or scan the selected folder');
      }
    } finally {
      activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
      if (activeImportsRef.current === 0) setImporting(false);
    }
  }, [hydrateDesktopMetadata, ingestNativeFolderResult, showToast]);

  // Restore persisted folders once after Dexie hydration completes (Android SAF or Electron desktop)
  useEffect(() => {
    if (!hydrated) return;
    const useAndroid = isNativeAndroid();
    const useDesktop = !useAndroid && isDesktopWithFolders();
    if (!useAndroid && !useDesktop) return;

    let cancelled = false;
    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    queueMicrotask(() => {
      if (!cancelled) setImporting(true);
    });
    const restoreCall = useAndroid ? restoreNativeFolders() : restoreDesktopFolders();
    restoreCall
      .then((result) => {
        if (!cancelled && importGenRef.current === myGen) {
          ingestNativeFolderResult(result, true, true);
          if (useDesktop && !result.cancelled && result.tracks.length > 0) {
            void hydrateDesktopMetadata(result.tracks, myGen);
          }
        }
      })
      .catch(() => {
        // Ignore restore failures if permissions were revoked or folders moved.
      })
      .finally(() => {
        activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
        if (!cancelled && activeImportsRef.current === 0) setImporting(false);
      });
    return () => {
      cancelled = true;
    };
  }, [hydrated, hydrateDesktopMetadata, ingestNativeFolderResult]);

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
          const nextCoverUrl =
            coverCacheRef.current[t.key] ??
            (u.coverUrl ? new URL(u.coverUrl, window.location.origin).href : t.coverUrl);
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

  // Handle audio files launched via Android "Open with" (ACTION_VIEW)
  const openNativeTrackItem = useCallback(
    (item: NativeTrackItem) => {
      const key = makeTrackKey(item.fileName, item.size);
      const absUrl = new URL(item.url, window.location.origin).href;
      const absCoverUrl = item.coverUrl
        ? new URL(item.coverUrl, window.location.origin).href
        : undefined;
      const existing = tracksRef.current.find((tr) => tr.key === key);
      if (existing && existing.url) {
        const refreshed: Track = {
          ...existing,
          url: absUrl,
          coverUrl: coverCacheRef.current[key] ?? absCoverUrl ?? existing.coverUrl,
        };
        setTracks((prev) => prev.map((tr) => (tr.id === existing.id ? refreshed : tr)));
        setQueueIds((prev) => (prev.includes(existing.id) ? prev : [existing.id, ...prev]));
        void playTrack(refreshed, true);
        return;
      }

      const fallback = parseFileNameFallback(item.fileName);
      const cachedLyr = getCachedLyrics(key);
      const cachedSynced = cachedLyr?.synced ? parseLrc(cachedLyr.synced) : undefined;
      const hasCachedSynced = Boolean(cachedSynced && cachedSynced.length > 0);
      const nextTrack: Track = {
        id: `trk_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`,
        key,
        fileName: item.fileName,
        title: item.title || existing?.title || fallback.title,
        artist: item.artist || existing?.artist || fallback.artist,
        album: item.album || existing?.album || 'Local Library',
        format: detectFormat(item.fileName),
        duration: item.duration ?? existing?.duration ?? 0,
        fileSize: item.size,
        ...(item.bitrate && item.bitrate > 0 ? { bitrate: item.bitrate } : {}),
        ...(item.sampleRate && item.sampleRate > 0 ? { sampleRate: item.sampleRate } : {}),
        url: absUrl,
        coverUrl: coverCacheRef.current[key] ?? absCoverUrl ?? existing?.coverUrl,
        lyrics:
          existing?.lyrics ??
          (hasCachedSynced ? cachedSynced : undefined),
        plainLyrics:
          existing?.plainLyrics ??
          (!hasCachedSynced ? cachedLyr?.plain : undefined),
        lyricsFileName:
          existing?.lyricsFileName ??
          (hasCachedSynced || cachedLyr?.plain ? 'LRCLIB (cached)' : undefined),
        addedAt: existing?.addedAt ?? Date.now(),
        isBlobUrl: false,
        isCoverBlobUrl: false,
      };

      setTracks((prev) => mergeImportedTracks(prev, [nextTrack]));
      setQueueIds((prev) => (prev.includes(nextTrack.id) ? prev : [nextTrack.id, ...prev]));
      void playTrack(nextTrack, true);
    },
    [playTrack]
  );

  useEffect(() => {
    if (!hydrated || !isNativeAndroid()) return;
    let cleanup: (() => void) | null = null;
    let cancelled = false;
    void onNativeOpenAudioTrack((item) => {
      if (!cancelled) openNativeTrackItem(item);
    }).then((fn) => {
      if (cancelled) fn();
      else cleanup = fn;
    });
    void consumePendingOpenAudio()
      .then((res) => {
        if (!cancelled && res.found && res.track) {
          openNativeTrackItem(res.track);
        }
      })
      .catch(() => {});
    return () => {
      cancelled = true;
      cleanup?.();
    };
  }, [hydrated, openNativeTrackItem]);

  const handleRescanFolders = useCallback(async () => {
    const useAndroid = isNativeAndroid();
    const useDesktop = !useAndroid && isDesktopWithFolders();
    if (!useAndroid && !useDesktop) return;
    const myGen = importGenRef.current;
    activeImportsRef.current += 1;
    setImporting(true);
    try {
      const result = useAndroid ? await restoreNativeFolders() : await restoreDesktopFolders();
      if (importGenRef.current !== myGen) return;
      const stats = ingestNativeFolderResult(result, true, true);
      if (stats.hadError) {
        showToast(`Could not read selected folder: ${result.error}`);
      } else if (stats.addedCount === 0 && stats.removedCount === 0 && stats.pairedExisting === 0) {
        showToast(tRef.current.libraryUpToDate);
      } else if (useDesktop && !result.cancelled && result.tracks.length > 0 && stats.addedCount > 0) {
        void hydrateDesktopMetadata(result.tracks, myGen);
      }
    } catch {
      if (importGenRef.current === myGen) {
        showToast('Could not rescan saved folders');
      }
    } finally {
      activeImportsRef.current = Math.max(0, activeImportsRef.current - 1);
      if (activeImportsRef.current === 0) setImporting(false);
    }
  }, [hydrateDesktopMetadata, ingestNativeFolderResult, showToast]);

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
        const isDesktop =
          typeof window !== 'undefined' &&
          (window.location.protocol === 'app:' || /electron/i.test(navigator.userAgent));
        const exe = json.assets?.find((a) => a.name?.toLowerCase().endsWith('.exe'));
        const apk = json.assets?.find((a) => a.name?.toLowerCase().endsWith('.apk'));
        const chosenAsset = isDesktop ? (exe ?? apk) : apk;
        const releaseUrl = json.html_url || 'https://github.com/Tsalendah/Sonora/releases/latest';
        const match =
          json.tag_name?.match(/v?([0-9]+(?:\.[0-9]+)+)/) ||
          chosenAsset?.name?.match(/sonora-v([0-9]+(?:\.[0-9]+)*)/i) ||
          json.name?.match(/v?([0-9]+(?:\.[0-9]+)+)/);
        const latestVersion = match?.[1] || '';
        const currentVersion = appVersion ?? process.env.NEXT_PUBLIC_APP_VERSION ?? '';
        const hasUpdate =
          latestVersion !== '' &&
          currentVersion !== '' &&
          compareVersionStrings(latestVersion, currentVersion) > 0;
        if (!currentVersion && latestVersion) {
          showToast(
            language === 'id'
              ? `Versi terbaru tersedia: v${latestVersion}`
              : `Latest release: v${latestVersion}`
          );
          return;
        }
        info = {
          currentVersion: currentVersion || 'unknown',
          latestVersion: latestVersion || 'latest',
          hasUpdate,
          apkName: chosenAsset?.name,
          downloadUrl: chosenAsset?.browser_download_url || releaseUrl,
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
  }, [appVersion, language, showToast]);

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
    } else if (isDesktopWithUpdater()) {
      const fileName = availableUpdate.apkName || 'sonora-update-setup-x64.exe';
      setDownloadingUpdate(true);
      setUpdateProgress(0);
      void downloadAndInstallDesktopUpdate(targetUrl, fileName)
        .then((result) => {
          if (result.installPrompted === false) {
            showToast(
              language === 'id'
                ? 'Selesai diunduh. Jalankan installer untuk memperbarui.'
                : 'Downloaded. Run the installer to update.'
            );
          } else {
            showToast(
              language === 'id'
                ? 'Update diunduh. Membuka installer...'
                : 'Update downloaded. Opening installer...'
            );
          }
        })
        .catch(() => {
          showToast(
            language === 'id' ? 'Gagal mengunduh pembaruan' : 'Could not download update'
          );
        })
        .finally(() => {
          setDownloadingUpdate(false);
          setUpdateProgress(null);
        });
    } else {
      window.open(targetUrl, '_blank', 'noopener,noreferrer');
    }
  }, [availableUpdate, downloadingUpdate, language, showToast]);

  useEffect(() => {
    if (isNativeAndroid()) {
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
    }
    if (isDesktopWithUpdater()) {
      return onDesktopUpdateProgress((data) => {
        setUpdateProgress(Math.max(0, Math.min(100, Math.round(data.progress))));
      });
    }
    return undefined;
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
    setActiveEqProfileId(null);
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
    setActiveEqProfileId(null);
    setCustomEq({ bands: [...eqRef.current.bands], preamp: val });
    setEq((prev) => ({
      ...prev,
      preset: 'custom',
      preamp: val,
      bypass: false,
    }));
  };

  const handleEqPresetChange = (presetId: EqPresetId) => {
    setActiveEqProfileId(null);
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
    const startTrackId = currentTrackIdRef.current;
    setAutoEqBusy(presetId);
    try {
      const result = await audioEngine.analyzeSpectrum(2200);
      if (currentTrackIdRef.current !== startTrackId) {
        return;
      }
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
      setActiveEqProfileId(null);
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
    setActiveEqProfileId(null);
    setEq({
      preset: 'flat',
      bands: [0, 0, 0, 0, 0, 0, 0, 0, 0, 0],
      preamp: 0,
      bypass: false,
    });
  };

  const handleSaveEqProfile = (name: string) => {
    const trimmed = name.trim().slice(0, 36);
    if (!trimmed) return;
    const bands = eqRef.current.bands.map((v) => clamp(Math.round(v * 10) / 10, -12, 12));
    const preamp = clamp(Math.round(eqRef.current.preamp * 10) / 10, -12, 12);
    const existing = savedEqProfiles.find(
      (p) => p.name.toLowerCase() === trimmed.toLowerCase()
    );
    if (existing) {
      setSavedEqProfiles((prev) =>
        prev.map((p) => (p.id === existing.id ? { ...p, name: trimmed, bands, preamp } : p))
      );
      setActiveEqProfileId(existing.id);
    } else {
      const next: SavedEqProfile = {
        id: `eqp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        name: trimmed,
        bands,
        preamp,
        createdAt: Date.now(),
      };
      setSavedEqProfiles((prev) => [...prev, next]);
      setActiveEqProfileId(next.id);
    }
    showToast(t.profileSavedToast(trimmed));
  };

  const handleApplyEqProfile = (profile: SavedEqProfile) => {
    setCustomEq({ bands: [...profile.bands], preamp: profile.preamp });
    setEq({
      preset: 'custom',
      bands: [...profile.bands],
      preamp: profile.preamp,
      bypass: false,
    });
    setActiveEqProfileId(profile.id);
  };

  const handleDeleteEqProfile = (id: string) => {
    const target = savedEqProfiles.find((p) => p.id === id);
    if (!target) return;
    setSavedEqProfiles((prev) => prev.filter((p) => p.id !== id));
    if (activeEqProfileId === id) setActiveEqProfileId(null);
    showToast(t.profileDeletedToast(target.name));
  };

  const handleImportGraphicEq = (raw: string, name?: string): boolean => {
    const parsed = parseGraphicEq(raw);
    if (!parsed) {
      showToast(t.eqImportInvalidToast);
      return false;
    }
    setCustomEq({ bands: [...parsed.bands], preamp: parsed.preamp });
    setEq({
      preset: 'custom',
      bands: [...parsed.bands],
      preamp: parsed.preamp,
      bypass: false,
    });
    if (name && name.trim()) {
      const trimmed = name.trim().slice(0, 36);
      const existing = savedEqProfiles.find(
        (p) => p.name.toLowerCase() === trimmed.toLowerCase()
      );
      if (existing) {
        setSavedEqProfiles((prev) =>
          prev.map((p) =>
            p.id === existing.id
              ? { ...p, name: trimmed, bands: [...parsed.bands], preamp: parsed.preamp }
              : p
          )
        );
        setActiveEqProfileId(existing.id);
      } else {
        const next: SavedEqProfile = {
          id: `eqp_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          name: trimmed,
          bands: [...parsed.bands],
          preamp: parsed.preamp,
          createdAt: Date.now(),
        };
        setSavedEqProfiles((prev) => [...prev, next]);
        setActiveEqProfileId(next.id);
      }
      showToast(t.profileSavedToast(trimmed));
    } else {
      setActiveEqProfileId(null);
      showToast(t.eqImportedToast);
    }
    return true;
  };

  const handleLyricOffsetChange = (nextRaw: number) => {
    const key = currentTrack?.key;
    if (!key) return;
    const rounded = Math.round(clamp(nextRaw, -15, 15) * 10) / 10;
    setLyricsOffsets((prev) => {
      if (rounded === 0) {
        if (!(key in prev)) return prev;
        const copy = { ...prev };
        delete copy[key];
        return copy;
      }
      return { ...prev, [key]: rounded };
    });
  };

  const closeCoverModal = () => {
    coverAbortRef.current?.abort();
    setCoverTrack(null);
    setSearchingCover(false);
    setCoverCandidates([]);
    setCoverSearchError(null);
    setCoverSearchDone(false);
  };

  const handleSearchOnlineCover = async (track: Track) => {
    coverAbortRef.current?.abort();
    const controller = new AbortController();
    coverAbortRef.current = controller;
    setSearchingCover(true);
    setCoverSearchError(null);
    setCoverSearchDone(false);
    setCoverCandidates([]);
    try {
      const results = await searchOnlineCovers(track, controller.signal);
      if (coverAbortRef.current !== controller) return;
      setCoverCandidates(results);
      setCoverSearchDone(true);
    } catch (err) {
      if (err instanceof DOMException && err.name === 'AbortError') return;
      if (coverAbortRef.current !== controller) return;
      setCoverSearchError(t.coverSearchFailed);
    } finally {
      if (coverAbortRef.current === controller) {
        setSearchingCover(false);
      }
    }
  };

  const handleApplyOnlineCover = (track: Track, candidate: OnlineCoverCandidate) => {
    if (track.isCoverBlobUrl && track.coverUrl) {
      URL.revokeObjectURL(track.coverUrl);
    }
    const nextCache = { ...coverCacheRef.current, [track.key]: candidate.coverUrl };
    coverCacheRef.current = nextCache;
    setCoverCache(nextCache);
    setTracks((prev) =>
      prev.map((tr) =>
        tr.key === track.key
          ? { ...tr, coverUrl: candidate.coverUrl, isCoverBlobUrl: false }
          : tr
      )
    );
    setCoverTrack((prev) =>
      prev && prev.key === track.key
        ? { ...prev, coverUrl: candidate.coverUrl, isCoverBlobUrl: false }
        : prev
    );
    setCoverCandidates([]);
    setCoverSearchDone(false);
    setCoverSearchError(null);
    showToast(t.coverAppliedToast);
  };

  const handleExportBackup = () => {
    const payload = {
      app: 'sonora',
      version: 1,
      exportedAt: new Date().toISOString(),
      playlists,
      favorites: favoriteKeys,
      recent: recentKeys,
      eq,
      customEq,
      savedEqProfiles,
      lyricsOffsets,
      folderNames,
      coverCache,
      audioPrefs,
      minImportDuration,
      language,
      sort: { field: sortField, dir: sortDir },
    };
    const blob = new Blob([JSON.stringify(payload, null, 2)], {
      type: 'application/json',
    });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    const dateStamp = new Date().toISOString().slice(0, 10);
    a.href = url;
    a.download = `sonora-backup-${dateStamp}.json`;
    document.body.appendChild(a);
    a.click();
    a.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    showToast(t.backupExportedToast);
  };

  const handleImportBackup = async (file: File) => {
    try {
      const text = await file.text();
      const parsed = JSON.parse(text) as Record<string, unknown>;
      if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
        showToast(t.backupInvalidToast);
        return;
      }

      let restoredPlaylists = 0;
      if (Array.isArray(parsed.playlists)) {
        const valid = (parsed.playlists as unknown[]).filter(
          (p): p is Playlist =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as Playlist).id === 'string' &&
            typeof (p as Playlist).name === 'string' &&
            Array.isArray((p as Playlist).trackKeys) &&
            (p as Playlist).trackKeys.every((k) => typeof k === 'string')
        );
        restoredPlaylists = valid.length;
        if (valid.length > 0) {
          setPlaylists((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const p of valid) byId.set(p.id, p);
            return Array.from(byId.values());
          });
        }
      }

      let restoredFavorites = 0;
      if (Array.isArray(parsed.favorites)) {
        const validFavs = (parsed.favorites as unknown[]).filter(
          (k): k is string => typeof k === 'string'
        );
        restoredFavorites = validFavs.length;
        if (validFavs.length > 0) {
          setFavoriteKeys((prev) => Array.from(new Set([...prev, ...validFavs])));
        }
      }

      if (Array.isArray(parsed.recent)) {
        const validRecent = (parsed.recent as unknown[]).filter(
          (k): k is string => typeof k === 'string'
        );
        if (validRecent.length > 0) {
          setRecentKeys((prev) => Array.from(new Set([...validRecent, ...prev])).slice(0, 50));
        }
      }

      let restoredProfiles = 0;
      if (Array.isArray(parsed.savedEqProfiles)) {
        const validProfiles = (parsed.savedEqProfiles as unknown[]).filter(
          (p): p is SavedEqProfile =>
            Boolean(p) &&
            typeof p === 'object' &&
            typeof (p as SavedEqProfile).id === 'string' &&
            typeof (p as SavedEqProfile).name === 'string' &&
            isValidEqBands((p as SavedEqProfile).bands) &&
            typeof (p as SavedEqProfile).preamp === 'number' &&
            Number.isFinite((p as SavedEqProfile).preamp)
        );
        restoredProfiles = validProfiles.length;
        if (validProfiles.length > 0) {
          setSavedEqProfiles((prev) => {
            const byId = new Map(prev.map((p) => [p.id, p]));
            for (const p of validProfiles) byId.set(p.id, p);
            return Array.from(byId.values());
          });
        }
      }

      if (parsed.lyricsOffsets && typeof parsed.lyricsOffsets === 'object' && !Array.isArray(parsed.lyricsOffsets)) {
        const validOffsets: Record<string, number> = {};
        for (const [k, v] of Object.entries(parsed.lyricsOffsets as Record<string, unknown>)) {
          if (typeof v === 'number' && Number.isFinite(v) && v !== 0) {
            validOffsets[k] = clamp(v, -15, 15);
          }
        }
        if (Object.keys(validOffsets).length > 0) {
          setLyricsOffsets((prev) => ({ ...prev, ...validOffsets }));
        }
      }

      if (
        parsed.eq &&
        typeof parsed.eq === 'object' &&
        isValidEqBands((parsed.eq as EqState).bands) &&
        typeof (parsed.eq as EqState).preamp === 'number' &&
        Number.isFinite((parsed.eq as EqState).preamp)
      ) {
        const nextEq = parsed.eq as EqState;
        setEq(nextEq);
        audioEngine.applyEq(nextEq);
      }

      if (
        parsed.customEq &&
        typeof parsed.customEq === 'object' &&
        isValidEqBands((parsed.customEq as { bands?: unknown }).bands) &&
        typeof (parsed.customEq as { preamp?: unknown }).preamp === 'number' &&
        Number.isFinite((parsed.customEq as { preamp?: unknown }).preamp)
      ) {
        setCustomEq(parsed.customEq as { bands: number[]; preamp: number });
      }

      if (parsed.coverCache && typeof parsed.coverCache === 'object' && !Array.isArray(parsed.coverCache)) {
        const validCovers: Record<string, string> = {};
        for (const [k, v] of Object.entries(parsed.coverCache as Record<string, unknown>)) {
          if (typeof v === 'string' && /^https:\/\//i.test(v)) {
            validCovers[k] = v;
          }
        }
        if (Object.keys(validCovers).length > 0) {
          const merged = { ...coverCacheRef.current, ...validCovers };
          coverCacheRef.current = merged;
          setCoverCache(merged);
          setTracks((prev) =>
            prev.map((tr) =>
              !tr.coverUrl && merged[tr.key] ? { ...tr, coverUrl: merged[tr.key] } : tr
            )
          );
        }
      }

      if (Array.isArray(parsed.folderNames)) {
        const validFolders = (parsed.folderNames as unknown[])
          .filter((n): n is string => typeof n === 'string' && n.trim().length > 0)
          .map((n) => n.trim());
        if (validFolders.length > 0) {
          setFolderNames((prev) => Array.from(new Set([...prev, ...validFolders])));
        }
      }

      if (parsed.audioPrefs && typeof parsed.audioPrefs === 'object') {
        const ap = parsed.audioPrefs as Partial<AudioPrefs>;
        const balance =
          typeof ap.balance === 'number' && Number.isFinite(ap.balance)
            ? clamp(ap.balance, -1, 1)
            : audioPrefs.balance;
        const mono = typeof ap.mono === 'boolean' ? ap.mono : audioPrefs.mono;
        const fadeSec = ap.fadeSec === 0 || ap.fadeSec === 1 || ap.fadeSec === 2 || ap.fadeSec === 4
          ? ap.fadeSec
          : audioPrefs.fadeSec;
        const nextPrefs: AudioPrefs = { balance, mono, fadeSec };
        audioPrefsRef.current = nextPrefs;
        setAudioPrefs(nextPrefs);
        audioEngine.applyAudioOutput({ balance, mono });
      }

      if (parsed.minImportDuration === 0 || parsed.minImportDuration === 15 || parsed.minImportDuration === 30) {
        minImportDurationRef.current = parsed.minImportDuration;
        setMinImportDuration(parsed.minImportDuration);
      }

      if (parsed.language === 'en' || parsed.language === 'id') {
        setLanguage(parsed.language);
      }

      if (parsed.sort && typeof parsed.sort === 'object') {
        const s = parsed.sort as { field?: unknown; dir?: unknown };
        if (
          typeof s.field === 'string' &&
          VALID_SORT_FIELDS.has(s.field) &&
          (s.dir === 'asc' || s.dir === 'desc')
        ) {
          setSortField(s.field as SortField);
          setSortDir(s.dir);
        }
      }

      showToast(t.backupRestoredToast(restoredPlaylists, restoredFavorites, restoredProfiles));
    } catch {
      showToast(t.backupInvalidToast);
    }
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
        audioRef.current.volume = muted ? 0 : isNativeAndroid() || desktopSysVolRef.current ? 1 : volume;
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
      sleepBaseVolRef.current = isNativeAndroid() || desktopSysVolRef.current ? 1 : volume;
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
    const target = tracksRef.current.find((t) => t.id === trackId);
    if (!target) return;
    if (target.isBlobUrl) URL.revokeObjectURL(target.url);
    if (target.isCoverBlobUrl && target.coverUrl) URL.revokeObjectURL(target.coverUrl);

    if (currentTrackIdRef.current === trackId) {
      const el = audioRef.current;
      if (el) {
        el.pause();
        el.removeAttribute('src');
        el.load();
      }
      setCurrentTrackId(null);
      setNowPlayingPanelOpen(false);
      setNowPlayingOpen(false);
      setIsPlaying(false);
      setDuration(0);
    }
    setTracks((prev) => prev.filter((t) => t.id !== trackId));
    setQueueIds((prev) => prev.filter((id) => id !== trackId));
    void removeTrackRecords([target.key]);
  };

  const confirmDelete = async () => {
    if (!deleteTarget || deletingTrack) return;
    const { track, fromDevice } = deleteTarget;
    setDeletingTrack(true);
    try {
      if (fromDevice && isNativeAndroid()) {
        let nativeUrl = track.url;
        try {
          nativeUrl = new URL(track.url, window.location.origin).pathname;
        } catch {
          // keep raw url
        }
        const res = await deleteNativeTrack(nativeUrl);
        if (!res.ok) {
          const errText = res.error ?? '';
          showToast(
            /PERMISSION_DENIED|permission/i.test(errText)
              ? t.deletePermissionToast
              : t.deleteFailedToast
          );
          return;
        }
        removeTrack(track.id);
        showToast(t.deletedDeviceToast(track.title));
      } else if (fromDevice && isDesktopWithFolders()) {
        const res = await deleteDesktopTrack(track.url);
        if (!res.ok) {
          showToast(t.deleteFailedToast);
          return;
        }
        removeTrack(track.id);
        showToast(t.deletedDeviceToast(track.title));
      } else {
        removeTrack(track.id);
        showToast(t.deletedToast(track.title));
      }
      setDeleteTarget(null);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err ?? '');
      showToast(
        /PERMISSION_DENIED|permission/i.test(msg)
          ? t.deletePermissionToast
          : t.deleteFailedToast
      );
    } finally {
      setDeletingTrack(false);
    }
  };

  const clearLibrary = () => {
    importGenRef.current += 1;
    activeImportsRef.current = 0;
    setImporting(false);
    const el = audioRef.current;
    if (el) {
      el.pause();
      el.removeAttribute('src');
      el.load();
    }
    revokeTrackUrls(tracks);
    if (tracksWriteTimerRef.current !== null) {
      window.clearTimeout(tracksWriteTimerRef.current);
      tracksWriteTimerRef.current = null;
    }
    tracksWriteTracksRef.current = [];
    void clearTrackRecords();
    setTracks([]);
    setQueueIds([]);
    setFolderNames([]);
    setCurrentTrackId(null);
    setNowPlayingPanelOpen(false);
    setNowPlayingOpen(false);
    setEqDialogOpen(false);
    setIsPlaying(false);
    setDuration(0);
    setPlaybackError(null);
    pendingResumeRef.current = null;
    pendingSeekRef.current = null;
    void saveSetting(STORAGE_KEYS.lastPlayback, null);
    if (isNativeAndroid()) void clearNativeFolders();
    if (isDesktopWithFolders()) void clearDesktopFolders();
    showToast('Library cleared and object URLs released');
  };

  // Filtering and sorting

  const tracksByKey = useMemo(() => new Map(tracks.map((t) => [t.key, t])), [tracks]);

  const activePlaylist = useMemo(() => {
    if (!activeView.startsWith('playlist:')) return null;
    const id = activeView.slice('playlist:'.length);
    return playlists.find((p) => p.id === id) ?? null;
  }, [activeView, playlists]);

  const handleMoveQueueTrack = (trackId: string, direction: 'up' | 'down') => {
    setQueueIds((prev) => {
      if (!currentTrackId) {
        const idx = prev.indexOf(trackId);
        if (idx < 0) return prev;
        const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
        if (swapIdx < 0 || swapIdx >= prev.length) return prev;
        const next = [...prev];
        [next[idx], next[swapIdx]] = [next[swapIdx], next[idx]];
        return next;
      }
      const trackIdSet = new Set(tracksRef.current.map((t) => t.id));
      const loadedIds = prev.filter((id) => trackIdSet.has(id));
      const hiddenIds = prev.filter((id) => !trackIdSet.has(id));
      const curIdx = loadedIds.indexOf(currentTrackId);
      if (curIdx < 0) return prev;

      const after = loadedIds.slice(curIdx + 1);
      const before = loadedIds.slice(0, curIdx);
      const upNextIds = repeat === 'all' ? [...after, ...before] : after;
      const idx = upNextIds.indexOf(trackId);
      if (idx < 0) return prev;
      const swapIdx = direction === 'up' ? idx - 1 : idx + 1;
      if (swapIdx < 0 || swapIdx >= upNextIds.length) return prev;
      [upNextIds[idx], upNextIds[swapIdx]] = [upNextIds[swapIdx], upNextIds[idx]];

      return repeat === 'all'
        ? [currentTrackId, ...upNextIds, ...hiddenIds]
        : [...before, currentTrackId, ...upNextIds, ...hiddenIds];
    });
  };

  const handleClearQueue = () => {
    setQueueIds((prev) => (currentTrackId && prev.includes(currentTrackId) ? [currentTrackId] : []));
    showToast(t.queueClearedToast);
  };

  const filteredTracks = useMemo(() => {
    let list = tracks;

    if (activeView === 'favorites') {
      const favSet = new Set(favoriteKeys);
      list = list.filter((t) => favSet.has(t.key));
    } else if (activeView === 'recent') {
      const byKey = new Map(list.map((t) => [t.key, t]));
      list = recentKeys.map((k) => byKey.get(k)).filter((t): t is Track => Boolean(t));
    } else if (activeView === 'artists' && selectedArtist !== null) {
      list = list.filter((t) => (t.artist || 'Unknown Artist') === selectedArtist);
    } else if (activeView === 'albums' && selectedAlbum !== null) {
      list = list.filter((t) => (t.album || 'Local Library') === selectedAlbum);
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
      const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      const wordRe = new RegExp(`(?:^|[^\\p{L}\\p{N}])${escaped}(?:$|[^\\p{L}\\p{N}])`, 'u');
      const score = (tr: Track): number => {
        const title = tr.title.toLowerCase();
        if (title === q) return 0;
        if (title.startsWith(q)) return 1;
        if (wordRe.test(title)) return 2;
        if (title.includes(q)) return 3;
        const artist = tr.artist.toLowerCase();
        if (artist === q || artist.startsWith(q) || wordRe.test(artist)) return 4;
        return 5;
      };
      const scoreMap = new Map(list.map((tr) => [tr.id, score(tr)]));
      return [...list].sort((a, b) => {
        const diff = (scoreMap.get(a.id) ?? 5) - (scoreMap.get(b.id) ?? 5);
        if (diff !== 0) return diff;
        if (activeView === 'recent') return 0;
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
  }, [tracks, activeView, favoriteKeys, recentKeys, selectedArtist, selectedAlbum, activePlaylist, formatFilter, searchQuery, sortField, sortDir]);

  useEffect(() => {
    filteredTracksRef.current = filteredTracks;
  }, [filteredTracks]);

  const availableFormats = useMemo(() => {
    const present = new Set<AudioFormat>(tracks.map((tr) => tr.format));
    return (['FLAC', 'MP3', 'WAV', 'M4A', 'OGG'] as const).filter((fmt) => present.has(fmt));
  }, [tracks]);

  const artistGroups = useMemo(() => {
    const map = new Map<string, { name: string; count: number; coverUrl?: string }>();
    for (const tr of tracks) {
      const name = tr.artist || 'Unknown Artist';
      const existing = map.get(name);
      if (existing) {
        existing.count += 1;
        if (!existing.coverUrl && tr.coverUrl) existing.coverUrl = tr.coverUrl;
      } else {
        map.set(name, { name, count: 1, coverUrl: tr.coverUrl });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [tracks]);

  const albumGroups = useMemo(() => {
    const map = new Map<string, { name: string; artist: string; count: number; coverUrl?: string }>();
    for (const tr of tracks) {
      const name = tr.album || 'Local Library';
      const existing = map.get(name);
      if (existing) {
        existing.count += 1;
        if (!existing.coverUrl && tr.coverUrl) existing.coverUrl = tr.coverUrl;
      } else {
        map.set(name, { name, artist: tr.artist || 'Unknown Artist', count: 1, coverUrl: tr.coverUrl });
      }
    }
    return Array.from(map.values()).sort((a, b) =>
      a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' })
    );
  }, [tracks]);

  const filteredArtistGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return artistGroups;
    return artistGroups.filter((g) => g.name.toLowerCase().includes(q));
  }, [artistGroups, searchQuery]);

  const filteredAlbumGroups = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return albumGroups;
    return albumGroups.filter(
      (g) => g.name.toLowerCase().includes(q) || g.artist.toLowerCase().includes(q)
    );
  }, [albumGroups, searchQuery]);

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

  const activeFolderLabel = useMemo(() => {
    if (folderNames.length === 0) return null;
    if (folderNames.length === 1) return folderNames[0];
    if (folderNames.length === 2) return `${folderNames[0]}, ${folderNames[1]}`;
    return `${folderNames[0]} +${folderNames.length - 1}`;
  }, [folderNames]);

  const viewTitle = activePlaylist
    ? activePlaylist.name
    : activeView === 'artists'
      ? (selectedArtist ?? t.artists)
      : activeView === 'albums'
        ? (selectedAlbum ?? t.albums)
        : activeView === 'favorites'
          ? t.favorites
          : activeView === 'recent'
            ? t.recent
            : activeView === 'playlists'
              ? t.playlists
              : (activeFolderLabel ?? t.allTracks);

  const currentLyricOffset = currentTrack ? (lyricsOffsets[currentTrack.key] ?? 0) : 0;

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

  useEffect(() => {
    return () => {
      if (highlightTimerRef.current !== null) {
        window.clearTimeout(highlightTimerRef.current);
      }
    };
  }, []);

  const handleLocateCurrentTrack = useCallback(() => {
    if (!currentTrackId) return;
    const target = tracks.find((tr) => tr.id === currentTrackId);
    if (!target) return;

    const q = searchQuery.trim().toLowerCase();
    const matchesSearch =
      !q ||
      target.title.toLowerCase().includes(q) ||
      target.artist.toLowerCase().includes(q) ||
      target.album.toLowerCase().includes(q) ||
      target.format.toLowerCase().includes(q) ||
      target.fileName.toLowerCase().includes(q);

    if (activeView !== 'all') {
      setActiveView('all');
      setSelectedArtist(null);
      setSelectedAlbum(null);
    }
    if (formatFilter !== 'ALL' && target.format !== formatFilter) {
      setFormatFilter('ALL');
    }
    if (!matchesSearch) {
      setSearchQuery('');
    }
    pendingScrollTrackIdRef.current = currentTrackId;
    setScrollRequestTick((n) => n + 1);
  }, [activeView, currentTrackId, formatFilter, searchQuery, tracks]);

  useEffect(() => {
    const targetId = pendingScrollTrackIdRef.current;
    if (!targetId || activeView !== 'all') return;
    const idx = filteredTracks.findIndex((tr) => tr.id === targetId);
    if (idx === -1) {
      if (formatFilter === 'ALL' && !searchQuery.trim()) {
        pendingScrollTrackIdRef.current = null;
      }
      return;
    }
    if (idx >= visibleCount) {
      const needed = Math.ceil((idx + 1) / TRACK_PAGE_SIZE) * TRACK_PAGE_SIZE;
      setExtraPages({ key: listStateKey, count: needed });
      return;
    }
    const el = document.getElementById(`sonora-track-${targetId}`);
    if (!el) return;
    pendingScrollTrackIdRef.current = null;
    el.scrollIntoView({ behavior: 'smooth', block: 'center' });
    setHighlightedTrackId(targetId);
    if (highlightTimerRef.current !== null) {
      window.clearTimeout(highlightTimerRef.current);
    }
    highlightTimerRef.current = window.setTimeout(() => {
      setHighlightedTrackId((curr) => (curr === targetId ? null : curr));
      highlightTimerRef.current = null;
    }, 1600);
  }, [activeView, filteredTracks, formatFilter, listStateKey, scrollRequestTick, searchQuery, visibleCount]);

  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;

  return (
    <div className="no-touch-callout h-[100dvh] w-full flex flex-col bg-[#0e0e0d] text-[#f3efe6] overflow-hidden">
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
              const targetSeek = pendingSeekRef.current;
              pendingSeekRef.current = null;
              if (targetSeek.trackId === currentTrackId) {
                el.currentTime = clamp(targetSeek.time, 0, Math.max(0, d - 1));
              }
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
        onError={(e) => {
          if (!e.currentTarget.getAttribute('src') || !currentTrack) return;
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
      <input
        ref={backupInputRef}
        type="file"
        accept=".json,application/json"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = '';
          if (file) void handleImportBackup(file);
        }}
      />

      {/* Main 3-area workspace */}
      <div className="flex-1 min-h-0 flex overflow-hidden">
        <Sidebar
          activeView={activeView}
          onSelectView={(view) => {
            setActiveView(view);
            if (view !== 'artists') setSelectedArtist(null);
            if (view !== 'albums') setSelectedAlbum(null);
          }}
          totalTracks={tracks.length}
          artistCount={artistGroups.length}
          albumCount={albumGroups.length}
          favoriteCount={favoriteLoadedCount}
          recentCount={recentLoadedCount}
          playlists={playlists}
          libraryLabel={activeFolderLabel}
          minImportDuration={minImportDuration}
          onMinImportDurationChange={setMinImportDuration}
          onImportFiles={() => fileInputRef.current?.click()}
          onImportFolder={() => void handleImportFolderClick()}
          onRescanFolders={
            isAndroidApp || isDesktopFolderApp ? () => void handleRescanFolders() : undefined
          }
          importing={importing}
          onCreatePlaylist={createPlaylist}
          onDeletePlaylist={deletePlaylist}
          onExportPlaylist={exportPlaylist}
          onExportBackup={handleExportBackup}
          onImportBackup={() => backupInputRef.current?.click()}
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
          desktopPrefs={desktopPrefs}
          onDesktopPrefsChange={(patch) => void handleDesktopPrefsChange(patch)}
          settingsOpen={settingsOpen}
          onSettingsOpenChange={setSettingsOpen}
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
                  <h1
                    title={activeView === 'all' && folderNames.length > 0 ? folderNames.join(', ') : undefined}
                    className="font-[family-name:var(--font-display)] text-lg sm:text-2xl font-semibold tracking-tight text-[#f3efe6] truncate leading-tight"
                  >
                    {viewTitle}
                  </h1>
                  <p className="text-xs text-[#b8b1a6] flex items-center gap-1.5 mt-0.5 truncate">
                    <span className="font-mono tabular-nums">
                      {activeView === 'playlists'
                        ? t.playlistsCount(playlists.length)
                        : activeView === 'artists' && selectedArtist === null
                          ? t.artistsCount(artistGroups.length)
                          : activeView === 'albums' && selectedAlbum === null
                            ? t.albumsCount(albumGroups.length)
                            : t.tracksCount(filteredTracks.length)}
                    </span>
                    {activeView !== 'playlists' &&
                      !(activeView === 'artists' && selectedArtist === null) &&
                      !(activeView === 'albums' && selectedAlbum === null) &&
                      totalDuration > 0 && (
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

                {currentTrack && (
                  <button
                    type="button"
                    onClick={handleLocateCurrentTrack}
                    aria-label={t.locateCurrentTrack}
                    title={t.locateCurrentTrack}
                    className="sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <LocateFixed className="h-4 w-4" aria-hidden="true" />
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

                {activeView !== 'playlists' &&
                  activeView !== 'recent' &&
                  (activeView === 'artists' && selectedArtist === null
                    ? artistGroups.length > 0
                    : activeView === 'albums' && selectedAlbum === null
                      ? albumGroups.length > 0
                      : filteredTracks.length > 0) && (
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
                  onClick={() => {
                    if (rightPanelOpen) setEqDialogOpen(false);
                    setRightPanelOpen(!rightPanelOpen);
                  }}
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
                    ref={searchInputRef}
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

                {!(activeView === 'artists' && selectedArtist === null) &&
                  !(activeView === 'albums' && selectedAlbum === null) &&
                  (availableFormats.length > 1 || formatFilter !== 'ALL') && (
                <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0 shrink-0" role="group" aria-label="Filter by audio format">
                  {(['ALL', ...availableFormats] as const).map((fmt) => {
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
                )}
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
            {((activeView === 'artists' && selectedArtist !== null) ||
              (activeView === 'albums' && selectedAlbum !== null)) && (
              <button
                type="button"
                onClick={() => {
                  if (activeView === 'artists') setSelectedArtist(null);
                  else setSelectedAlbum(null);
                }}
                className="inline-flex items-center gap-1.5 mb-3 min-h-[36px] px-2.5 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.08)] text-xs text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                <ArrowLeft className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{activeView === 'artists' ? t.backToArtists : t.backToAlbums}</span>
              </button>
            )}
            {activeView === 'artists' && selectedArtist === null ? (
              filteredArtistGroups.length === 0 ? (
                <div className="py-16 text-center">
                  <User className="h-8 w-8 text-[#9e978c] mx-auto mb-3" strokeWidth={1.5} aria-hidden="true" />
                  <p className="text-sm text-[#9e978c]">
                    {artistGroups.length === 0 ? t.noArtistsYet : t.emptyNoMatch}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {filteredArtistGroups.map((group) => (
                    <button
                      key={group.name}
                      type="button"
                      onClick={() => setSelectedArtist(group.name)}
                      className="group text-left p-3 rounded-lg bg-[#141412] border border-[rgba(243,239,230,0.06)] hover:border-[rgba(243,239,230,0.18)] hover:bg-[#1a1916] transition-colors space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <CoverArt src={group.coverUrl} alt={group.name} size="lg" className="w-full h-auto aspect-square" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#f3efe6] truncate">{group.name}</p>
                        <p className="text-[11px] text-[#9e978c] font-mono tabular-nums">
                          {t.tracksCount(group.count)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : activeView === 'albums' && selectedAlbum === null ? (
              filteredAlbumGroups.length === 0 ? (
                <div className="py-16 text-center">
                  <Disc3 className="h-8 w-8 text-[#9e978c] mx-auto mb-3" strokeWidth={1.5} aria-hidden="true" />
                  <p className="text-sm text-[#9e978c]">
                    {albumGroups.length === 0 ? t.noAlbumsYet : t.emptyNoMatch}
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5 gap-3">
                  {filteredAlbumGroups.map((group) => (
                    <button
                      key={group.name}
                      type="button"
                      onClick={() => setSelectedAlbum(group.name)}
                      className="group text-left p-3 rounded-lg bg-[#141412] border border-[rgba(243,239,230,0.06)] hover:border-[rgba(243,239,230,0.18)] hover:bg-[#1a1916] transition-colors space-y-2.5 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <CoverArt src={group.coverUrl} alt={group.name} size="lg" className="w-full h-auto aspect-square" />
                      <div className="min-w-0">
                        <p className="text-xs font-medium text-[#f3efe6] truncate">{group.name}</p>
                        <p className="text-[11px] text-[#9e978c] truncate">{group.artist}</p>
                        <p className="text-[10px] text-[#756f66] font-mono tabular-nums mt-0.5">
                          {t.tracksCount(group.count)}
                        </p>
                      </div>
                    </button>
                  ))}
                </div>
              )
            ) : activeView === 'playlists' ? (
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
                    const isHighlighted = highlightedTrackId === track.id;
                    const fav = favoriteSet.has(track.key);
                    return (
                      <div
                        key={track.id}
                        id={`sonora-track-${track.id}`}
                        onContextMenu={(e) => e.preventDefault()}
                        className={cn(
                          'group relative grid grid-cols-[minmax(0,1fr)_auto] md:grid-cols-[2.25rem_minmax(0,2fr)_minmax(0,1.2fr)_minmax(0,1.2fr)_4.5rem_4.5rem_5.5rem] items-center gap-2 md:gap-3 px-2 sm:px-3 py-2 rounded-md border-l-2 transition-colors',
                          isCurrent || isHighlighted
                            ? 'bg-[#1a1916]'
                            : 'border-transparent hover:bg-[#141412]'
                        )}
                        style={
                          isHighlighted
                            ? {
                                borderLeftColor: accentCss,
                                boxShadow: `inset 0 0 0 1px rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.55)`,
                              }
                            : isCurrent
                              ? { borderLeftColor: accentCss }
                              : undefined
                        }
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

                        <span className="hidden md:block font-mono text-[11px] text-[#9e978c]">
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
                              'min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1.5 flex items-center justify-center rounded-md transition-[opacity,color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                              fav
                                ? 'text-rose-300'
                                : 'text-[#9e978c] hover:text-[#f3efe6] md:opacity-0 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
                            )}
                          >
                            <Heart className={cn('h-3.5 w-3.5', fav && 'fill-current')} aria-hidden="true" />
                          </button>

                          <div className="relative">
                            <button
                              type="button"
                              aria-expanded={playlistMenuTrackId === track.id}
                              aria-haspopup="menu"
                              onClick={(e) => {
                                e.stopPropagation();
                                setPlaylistMenuTrackId((prev) => (prev === track.id ? null : track.id));
                              }}
                              aria-label={t.moreActions}
                              className={cn(
                                'min-h-[44px] min-w-[44px] md:min-h-0 md:min-w-0 md:p-1.5 flex items-center justify-center rounded-md text-[#9e978c] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-[opacity,color,background-color] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                                playlistMenuTrackId === track.id
                                  ? 'md:opacity-100'
                                  : 'md:opacity-40 md:group-hover:opacity-100 md:group-focus-within:opacity-100'
                              )}
                            >
                              <MoreVertical className="h-4 w-4 md:h-3.5 md:w-3.5" aria-hidden="true" />
                            </button>

                            {playlistMenuTrackId === track.id && (
                              <div
                                role="menu"
                                onClick={(e) => e.stopPropagation()}
                                className={cn(
                                  'absolute right-0 z-40 w-52 max-h-[70vh] overflow-y-auto rounded-md bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-1.5 space-y-0.5',
                                  visibleTracks.length > 4 && idx >= visibleTracks.length - 3
                                    ? 'bottom-10 md:bottom-8'
                                    : 'top-10 md:top-8'
                                )}
                              >
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setInfoTrack(track);
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full flex items-center gap-2 text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                >
                                  <Info className="h-3.5 w-3.5 text-[#9e978c] shrink-0" aria-hidden="true" />
                                  <span>{t.trackInfo}</span>
                                </button>
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    coverAbortRef.current?.abort();
                                    setCoverCandidates([]);
                                    setCoverSearchError(null);
                                    setCoverSearchDone(false);
                                    setCoverTrack(track);
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full flex items-center gap-2 text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                >
                                  <ImageIcon className="h-3.5 w-3.5 text-[#9e978c] shrink-0" aria-hidden="true" />
                                  <span>{t.trackCover}</span>
                                </button>
                                <div className="my-1 h-px bg-[rgba(243,239,230,0.08)]" />
                                <button
                                  type="button"
                                  role="menuitem"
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
                                  role="menuitem"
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
                                    role="menuitem"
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
                                        role="menuitem"
                                        onClick={() => toggleTrackInPlaylist(pl.id, track.key)}
                                        className="w-full flex items-center justify-between gap-2 px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                      >
                                        <span className="truncate">{pl.name}</span>
                                        {inPl && <Check className="h-3.5 w-3.5 text-[#f3efe6] shrink-0" aria-hidden="true" />}
                                      </button>
                                    );
                                  })
                                )}
                                <div className="my-1 h-px bg-[rgba(243,239,230,0.08)]" />
                                {activePlaylist && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      toggleTrackInPlaylist(activePlaylist.id, track.key);
                                      setPlaylistMenuTrackId(null);
                                    }}
                                    className="w-full flex items-center gap-2 text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-[#f3efe6] hover:bg-[#24231f] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 text-[#9e978c] shrink-0" aria-hidden="true" />
                                    <span>{t.removeFromPlaylist}</span>
                                  </button>
                                )}
                                <button
                                  type="button"
                                  role="menuitem"
                                  onClick={() => {
                                    setDeleteTarget({ track, fromDevice: false });
                                    setPlaylistMenuTrackId(null);
                                  }}
                                  className="w-full flex items-center gap-2 text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-rose-300 hover:bg-rose-500/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300/70"
                                >
                                  <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                  <span>{t.deleteFromLibrary}</span>
                                </button>
                                {((isAndroidApp && track.url.includes('/__sonora_media__/')) ||
                                  (isDesktopFolderApp && track.url.includes('/__sonora_media/'))) && (
                                  <button
                                    type="button"
                                    role="menuitem"
                                    onClick={() => {
                                      setDeleteTarget({ track, fromDevice: true });
                                      setPlaylistMenuTrackId(null);
                                    }}
                                    className="w-full flex items-center gap-2 text-left px-2 py-2 md:py-1.5 rounded-sm text-xs text-rose-400 hover:bg-rose-500/15 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-400/70"
                                  >
                                    <Trash2 className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                                    <span>{t.deleteFromDevice}</span>
                                  </button>
                                )}
                              </div>
                            )}
                          </div>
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
              className="pointer-events-none fixed bottom-24 right-4 sm:right-6 z-[80] px-3.5 py-2 rounded-md bg-[#1a1916] border border-[rgba(243,239,230,0.14)] text-xs text-[#f3efe6] shadow-xl whitespace-nowrap max-w-[calc(100%-2rem)]"
            >
              <span className="truncate block">{toast}</span>
            </div>
          )}
        </main>

        {/* Right Collapsible Panel (Lyrics / Equalizer / Queue) */}
        <RightPanel
          open={nowPlayingOpen ? nowPlayingPanelOpen : rightPanelOpen}
          forceOverlay={nowPlayingOpen}
          onClose={() => {
            setEqDialogOpen(false);
            if (nowPlayingOpen) setNowPlayingPanelOpen(false);
            else setRightPanelOpen(false);
          }}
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
          lyricOffset={currentLyricOffset}
          onLyricOffsetChange={handleLyricOffsetChange}
          eq={eq}
          savedEqProfiles={savedEqProfiles}
          activeEqProfileId={activeEqProfileId}
          onSaveEqProfile={handleSaveEqProfile}
          onApplyEqProfile={handleApplyEqProfile}
          onDeleteEqProfile={handleDeleteEqProfile}
          onImportGraphicEq={handleImportGraphicEq}
          onEqBandChange={handleEqBandChange}
          onEqPreampChange={handleEqPreampChange}
          onEqPresetChange={handleEqPresetChange}
          onEqBypassToggle={() => setEq((prev) => ({ ...prev, bypass: !prev.bypass }))}
          onEqReset={handleEqReset}
          autoEqBusy={autoEqBusy}
          onAutoEq={handleAutoEq}
          audioPrefs={audioPrefs}
          onAudioPrefsChange={(patch) => setAudioPrefs((prev) => ({ ...prev, ...patch }))}
          queue={activeQueueTracks}
          repeat={repeat}
          onPlayTrack={(id) => {
            playedInShuffleRef.current.clear();
            void playTrackById(id, true);
          }}
          onRemoveFromQueue={(id) => setQueueIds((prev) => prev.filter((qid) => qid !== id))}
          onMoveQueueTrack={handleMoveQueueTrack}
          onClearQueue={handleClearQueue}
          eqDialogOpen={(nowPlayingOpen ? nowPlayingPanelOpen : rightPanelOpen) && eqDialogOpen}
          onEqDialogOpenChange={setEqDialogOpen}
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
        onLocateCurrentTrack={handleLocateCurrentTrack}
        onToggleVisualizer={() => setShowVisualizer((v) => !v)}
        onToggleRightPanel={() => {
          if (rightPanelOpen) setEqDialogOpen(false);
          setRightPanelOpen(!rightPanelOpen);
        }}
        onOpenNowPlaying={() => {
          if (currentTrack) {
            setEqDialogOpen(false);
            setNowPlayingPanelOpen(false);
            setNowPlayingOpen(true);
          }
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

      {infoTrack && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-4"
          onClick={() => setInfoTrack(null)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="track-info-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-5 space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-3 min-w-0">
                <CoverArt src={infoTrack.coverUrl} alt={infoTrack.title} size="md" />
                <div className="min-w-0">
                  <h2 id="track-info-title" className="text-sm font-semibold text-[#f3efe6] truncate">
                    {infoTrack.title}
                  </h2>
                  <p className="text-xs text-[#b8b1a6] truncate">{infoTrack.artist}</p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setInfoTrack(null)}
                aria-label={t.close}
                className="min-h-[36px] min-w-[36px] -mr-1.5 -mt-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <dl className="divide-y divide-[rgba(243,239,230,0.06)] text-xs">
              {[
                { label: t.colAlbum, value: infoTrack.album },
                { label: t.colFormat, value: infoTrack.format },
                { label: t.colTime, value: formatTime(infoTrack.duration) },
                {
                  label: t.infoBitrate,
                  value: infoTrack.bitrate ? `${infoTrack.bitrate} kbps` : '-',
                },
                {
                  label: t.infoSampleRate,
                  value: infoTrack.sampleRate ? `${(infoTrack.sampleRate / 1000).toFixed(1)} kHz` : '-',
                },
                { label: t.infoFileSize, value: formatFileSize(infoTrack.fileSize) },
                { label: t.infoFileName, value: infoTrack.fileName },
                {
                  label: t.infoLyrics,
                  value: infoTrack.lyrics?.length
                    ? `${t.lyricsSyncedLabel} (${infoTrack.lyrics.length})`
                    : infoTrack.plainLyrics
                      ? t.lyricsPlainLabel
                      : t.lyricsNoneLabel,
                },
                {
                  label: t.infoMediaStatus,
                  value: infoTrack.url ? t.mediaReady : t.mediaNeedsReimport,
                },
              ].map((row) => (
                <div key={row.label} className="flex items-start justify-between gap-4 py-2">
                  <dt className="text-[#9e978c] shrink-0">{row.label}</dt>
                  <dd className="text-[#f3efe6] text-right font-mono text-[11px] break-all min-w-0">
                    {row.value}
                  </dd>
                </div>
              ))}
            </dl>

            <div className="flex justify-end">
              <button
                type="button"
                onClick={() => setInfoTrack(null)}
                className="min-h-[40px] sm:min-h-[34px] px-4 rounded-md border border-[rgba(243,239,230,0.14)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {coverTrack && (
        <div
          className="fixed inset-0 z-[70] bg-black/75 flex items-center justify-center p-4"
          onClick={closeCoverModal}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-labelledby="track-cover-title"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm max-h-[88vh] overflow-y-auto rounded-xl bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between gap-2">
              <div className="min-w-0">
                <h2 id="track-cover-title" className="text-sm font-semibold text-[#f3efe6] truncate">
                  {coverTrack.title}
                </h2>
                <p className="text-xs text-[#b8b1a6] truncate">{coverTrack.artist}</p>
              </div>
              <button
                type="button"
                onClick={closeCoverModal}
                aria-label={t.close}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                <X className="h-4 w-4" aria-hidden="true" />
              </button>
            </div>

            <div
              className={cn(
                'w-full rounded-lg overflow-hidden bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] flex flex-col items-center justify-center gap-2',
                coverCandidates.length > 0 ? 'h-48' : 'aspect-square'
              )}
            >
              {coverTrack.coverUrl ? (
                // Local blob/native/remote cover URLs cannot use Next.js image optimization.
                // eslint-disable-next-line @next/next/no-img-element
                <img
                  src={coverTrack.coverUrl}
                  alt={coverTrack.title}
                  referrerPolicy="no-referrer"
                  className="h-full w-full object-contain"
                />
              ) : (
                <>
                  <Disc3 className="h-12 w-12 text-[#9e978c]" strokeWidth={1.25} aria-hidden="true" />
                  <p className="text-xs text-[#9e978c]">{t.noCoverArt}</p>
                </>
              )}
            </div>

            {coverSearchError && (
              <p className="text-xs text-rose-300">{coverSearchError}</p>
            )}

            {coverSearchDone && coverCandidates.length === 0 && !coverSearchError && (
              <p className="text-xs text-[#9e978c]">{t.noCoverFound}</p>
            )}

            {coverCandidates.length > 0 && (
              <div className="space-y-1.5">
                <p className="text-[11px] font-medium text-[#9e978c]">{t.selectCoverHint}</p>
                <div className="grid grid-cols-3 gap-2">
                  {coverCandidates.map((cand) => (
                    <button
                      key={`${cand.id}-${cand.coverUrl}`}
                      type="button"
                      onClick={() => handleApplyOnlineCover(coverTrack, cand)}
                      title={`${cand.trackName} - ${cand.artistName}`}
                      className="group text-left space-y-1 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                    >
                      <div className="aspect-square w-full overflow-hidden rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.1)] group-hover:border-[#f3efe6] transition-colors">
                        {/* Remote cover search thumbnails cannot use Next.js image optimization. */}
                        {/* eslint-disable-next-line @next/next/no-img-element */}
                        <img
                          src={cand.thumbUrl}
                          alt={cand.collectionName || cand.trackName}
                          referrerPolicy="no-referrer"
                          className="h-full w-full object-cover"
                        />
                      </div>
                      <p className="text-[10px] text-[#b8b1a6] truncate group-hover:text-[#f3efe6]">
                        {cand.collectionName || cand.trackName}
                      </p>
                    </button>
                  ))}
                </div>
              </div>
            )}

            <div className="flex flex-wrap items-center justify-end gap-2 pt-0.5">
              <button
                type="button"
                disabled={searchingCover}
                onClick={() => void handleSearchOnlineCover(coverTrack)}
                className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.14)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                <span>{searchingCover ? t.searchingCover : t.searchCoverOnline}</span>
              </button>
              {coverTrack.coverUrl && (
                <a
                  href={coverTrack.coverUrl}
                  download={`${coverTrack.title.replace(/[\\/:*?"<>|]/g, '_')}.jpg`}
                  target={coverTrack.isCoverBlobUrl ? undefined : '_blank'}
                  rel={coverTrack.isCoverBlobUrl ? undefined : 'noopener noreferrer'}
                  className="inline-flex items-center gap-1.5 min-h-[40px] sm:min-h-[34px] px-3 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                >
                  <Download className="h-3.5 w-3.5" aria-hidden="true" />
                  <span>{t.downloadCover}</span>
                </a>
              )}
              <button
                type="button"
                onClick={closeCoverModal}
                className="min-h-[40px] sm:min-h-[34px] px-3 rounded-md border border-[rgba(243,239,230,0.14)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                {t.close}
              </button>
            </div>
          </div>
        </div>
      )}

      {deleteTarget && (
        <div
          className="fixed inset-0 z-[70] bg-black/65 flex items-center justify-center p-4"
          onClick={() => {
            if (!deletingTrack) setDeleteTarget(null);
          }}
        >
          <div
            role="alertdialog"
            aria-modal="true"
            aria-labelledby="delete-dialog-title"
            aria-describedby="delete-dialog-desc"
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-xl bg-[#1a1916] border border-[rgba(243,239,230,0.14)] shadow-2xl p-5 space-y-4"
          >
            <div className="space-y-1.5">
              <h2
                id="delete-dialog-title"
                className="text-sm font-semibold text-[#f3efe6]"
              >
                {deleteTarget.fromDevice
                  ? isDesktopFolderApp
                    ? t.deleteConfirmDesktopTitle
                    : t.deleteConfirmPermanent
                  : t.deleteConfirmTitle}
              </h2>
              <p
                id="delete-dialog-desc"
                className="text-xs text-[#b8b1a6] leading-relaxed"
              >
                {deleteTarget.fromDevice
                  ? `"${deleteTarget.track.title}". ${
                      isDesktopFolderApp
                        ? t.deleteConfirmDesktopHint
                        : t.deleteConfirmHint
                    }`
                  : t.deleteConfirmDesc(deleteTarget.track.title)}
              </p>
            </div>
            <div className="flex items-center justify-end gap-2">
              <button
                type="button"
                disabled={deletingTrack}
                onClick={() => setDeleteTarget(null)}
                className="min-h-[40px] sm:min-h-[34px] px-3.5 rounded-md border border-[rgba(243,239,230,0.14)] bg-transparent text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
              >
                {t.cancel}
              </button>
              <button
                type="button"
                disabled={deletingTrack}
                onClick={() => void confirmDelete()}
                className="min-h-[40px] sm:min-h-[34px] px-3.5 rounded-md bg-rose-600 hover:bg-rose-500 text-xs font-medium text-white disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-rose-300"
              >
                {t.delete}
              </button>
            </div>
          </div>
        </div>
      )}

      <NowPlayingSheet
        open={nowPlayingOpen}
        onClose={() => {
          setEqDialogOpen(false);
          setNowPlayingPanelOpen(false);
          setNowPlayingOpen(false);
        }}
        currentTrack={nowPlayingTrack}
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
        lyricOffset={currentLyricOffset}
        fetchingLyrics={fetchingLyrics}
        onFetchOnlineLyrics={() => void handleFetchOnlineLyrics()}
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
          setRightTab(tab);
          setNowPlayingPanelOpen(true);
        }}
        onToggleSleepMenu={() => setSleepMenuOpen((o) => !o)}
        language={language}
      />
    </div>
  );
}
