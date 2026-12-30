'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import {
  FileText,
  SlidersHorizontal,
  ListEnd,
  Upload,
  Globe,
  RotateCcw,
  Power,
  X,
  Trash2,
  WandSparkles,
  ChevronRight,
  ChevronUp,
  ChevronDown,
  Plus,
} from 'lucide-react';
import { useAudioTime } from '@/hooks/use-audio-time';
import { EQ_LABELS, EQ_PRESETS, formatDb, formatTime } from '@/lib/constants';
import { getCopy } from '@/lib/i18n';
import type { AudioPrefs, DominantColor, EqPresetId, EqState, Language, RepeatMode, RightTab, SavedEqProfile, Track } from '@/lib/types';
import { IEM_TARGETS } from '@/lib/iem-targets';
import { CoverArt } from './CoverArt';
import { cn } from '@/lib/utils';

interface RightPanelProps {
  open: boolean;
  forceOverlay?: boolean;
  onClose: () => void;
  tab: RightTab;
  onTabChange: (tab: RightTab) => void;
  currentTrack: Track | null;
  audioRef: RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  accent: DominantColor;
  onSeek: (time: number) => void;
  onLoadLrcClick: () => void;
  fetchingLyrics: boolean;
  onFetchOnlineLyrics: () => void;
  lyricOffset: number;
  onLyricOffsetChange: (offset: number) => void;
  eq: EqState;
  savedEqProfiles: SavedEqProfile[];
  activeEqProfileId: string | null;
  onSaveEqProfile: (name: string) => void;
  onApplyEqProfile: (profile: SavedEqProfile) => void;
  onDeleteEqProfile: (id: string) => void;
  onImportGraphicEq: (raw: string, name?: string) => boolean;
  onEqBandChange: (index: number, db: number) => void;
  onEqPreampChange: (db: number) => void;
  onEqPresetChange: (preset: EqPresetId) => void;
  onEqBypassToggle: () => void;
  onEqReset: () => void;
  autoEqBusy: EqPresetId | null;
  onAutoEq: (presetId: 'auto-bass' | 'auto-treble' | 'auto-loudness') => void;
  audioPrefs: AudioPrefs;
  onAudioPrefsChange: (patch: Partial<AudioPrefs>) => void;
  queue: Track[];
  repeat?: RepeatMode;
  onPlayTrack: (trackId: string) => void;
  onRemoveFromQueue: (trackId: string) => void;
  onMoveQueueTrack: (trackId: string, direction: 'up' | 'down') => void;
  onClearQueue: () => void;
  eqDialogOpen: boolean;
  onEqDialogOpenChange: (open: boolean) => void;
  language: Language;
}

export function RightPanel({
  open,
  forceOverlay = false,
  onClose,
  tab,
  onTabChange,
  currentTrack,
  audioRef,
  isPlaying,
  accent,
  onSeek,
  onLoadLrcClick,
  fetchingLyrics,
  onFetchOnlineLyrics,
  lyricOffset,
  onLyricOffsetChange,
  eq,
  savedEqProfiles,
  activeEqProfileId,
  onSaveEqProfile,
  onApplyEqProfile,
  onDeleteEqProfile,
  onImportGraphicEq,
  onEqBandChange,
  onEqPreampChange,
  onEqPresetChange,
  onEqBypassToggle,
  onEqReset,
  autoEqBusy,
  onAutoEq,
  audioPrefs,
  onAudioPrefsChange,
  queue,
  repeat = 'off',
  onPlayTrack,
  onRemoveFromQueue,
  onMoveQueueTrack,
  onClearQueue,
  eqDialogOpen,
  onEqDialogOpenChange,
  language,
}: RightPanelProps) {
  const [savingProfile, setSavingProfile] = useState(false);
  const [profileName, setProfileName] = useState('');
  const [importingEq, setImportingEq] = useState(false);
  const [importEqText, setImportEqText] = useState('');
  const [importEqName, setImportEqName] = useState('');
  const eqDialogOpenerRef = useRef<HTMLButtonElement | null>(null);
  const eqDialogPanelRef = useRef<HTMLDivElement | null>(null);
  const t = getCopy(language);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const currentTime = useAudioTime(
    audioRef,
    open && tab === 'lyrics' && Boolean(currentTrack?.lyrics?.length)
  );
  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;
  const upNext = useMemo(() => {
    if (!currentTrack) return queue;
    const currentIdx = queue.findIndex((t) => t.id === currentTrack.id);
    if (currentIdx < 0) return queue.filter((t) => t.id !== currentTrack.id);
    const after = queue.slice(currentIdx + 1);
    return repeat === 'all' ? [...after, ...queue.slice(0, currentIdx)] : after;
  }, [queue, currentTrack, repeat]);

  // Animated display values: ease toward eq.bands (and 0 when bypassed on the curve)
  // so preset switches, reset, and drags glide instead of snapping.
  const [displayBands, setDisplayBands] = useState<number[]>(eq.bands);
  const [curveBands, setCurveBands] = useState<number[]>(() =>
    eq.bypass ? eq.bands.map(() => 0) : eq.bands
  );
  const [activeDragBand, setActiveDragBand] = useState<number | null>(null);
  const [activeSliderBand, setActiveSliderBand] = useState<number | null>(null);
  const displayBandsRef = useRef<number[]>(eq.bands);
  const curveBandsRef = useRef<number[]>(eq.bypass ? eq.bands.map(() => 0) : eq.bands);
  const lastDragPointRef = useRef<{ idx: number; db: number } | null>(null);

  useEffect(() => {
    const targetBands = eq.bands;
    const targetCurve = eq.bypass ? eq.bands.map(() => 0) : eq.bands;
    const reduceMotion =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let raf = 0;
    if (reduceMotion) {
      raf = requestAnimationFrame(() => {
        displayBandsRef.current = targetBands;
        curveBandsRef.current = targetCurve;
        setDisplayBands(targetBands);
        setCurveBands(targetCurve);
      });
      return () => cancelAnimationFrame(raf);
    }

    let lastTime = performance.now();
    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;
      const alpha = 1 - Math.exp(-dt * 9);

      let settled = true;
      let changed = false;
      const nextDisplay = displayBandsRef.current.map((v, i) => {
        const target = targetBands[i] ?? 0;
        const diff = target - v;
        if (Math.abs(diff) <= 0.02) return target;
        changed = true;
        settled = false;
        return v + diff * alpha;
      });
      const nextCurve = curveBandsRef.current.map((v, i) => {
        const target = targetCurve[i] ?? 0;
        const diff = target - v;
        if (Math.abs(diff) <= 0.02) return target;
        changed = true;
        settled = false;
        return v + diff * alpha;
      });

      if (changed) {
        displayBandsRef.current = nextDisplay;
        curveBandsRef.current = nextCurve;
        setDisplayBands(nextDisplay);
        setCurveBands(nextCurve);
      }

      if (!settled) {
        raf = requestAnimationFrame(tick);
      }
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [eq.bands, eq.bypass]);

  const { eqCurvePath, eqAreaPath } = useMemo(() => {
    const w = 300;
    const h = 64;
    const padX = 10;
    const count = curveBands.length;
    if (count === 0) return { eqCurvePath: '', eqAreaPath: '' };
    const step = (w - padX * 2) / (count - 1);
    const pts = curveBands.map((db, i) => ({
      x: padX + i * step,
      y: h / 2 - (db / 12) * (h / 2 - 8),
    }));
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const midX = (prev.x + cur.x) / 2;
      d += ` C ${midX} ${prev.y}, ${midX} ${cur.y}, ${cur.x} ${cur.y}`;
    }
    const area = `${d} L ${pts[pts.length - 1].x} ${h / 2} L ${pts[0].x} ${h / 2} Z`;
    return { eqCurvePath: d, eqAreaPath: area };
  }, [curveBands]);

  // Compact preview of the active IEM target (or flat when no target selected).
  const { targetPreviewPath, targetPreviewAreaPath } = useMemo(() => {
    const w = 100;
    const h = 64;
    const padX = 6;
    const count = 10;
    const iem = IEM_TARGETS.find((p) => p.id === eq.preset);
    const bands = eq.bypass || !iem ? new Array(count).fill(0) : iem.bands;
    const step = (w - padX * 2) / (count - 1);
    const pts = bands.map((db, i) => ({
      x: padX + i * step,
      y: h / 2 - (db / 12) * (h / 2 - 8),
    }));
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const cur = pts[i];
      const midX = (prev.x + cur.x) / 2;
      d += ` C ${midX} ${prev.y}, ${midX} ${cur.y}, ${cur.x} ${cur.y}`;
    }
    const area = `${d} L ${pts[pts.length - 1].x} ${h / 2} L ${pts[0].x} ${h / 2} Z`;
    return { targetPreviewPath: d, targetPreviewAreaPath: area };
  }, [eq.preset, eq.bypass]);

  const applyEqPointer = (e: ReactPointerEvent<SVGSVGElement>) => {
    const rect = e.currentTarget.getBoundingClientRect();
    if (rect.width === 0 || rect.height === 0) return;
    const w = 300;
    const h = 64;
    const padX = 10;
    const count = eq.bands.length;
    const step = (w - padX * 2) / (count - 1);
    const relX = ((e.clientX - rect.left) / rect.width) * w;
    const idx = Math.min(count - 1, Math.max(0, Math.round((relX - padX) / step)));
    const relY = ((e.clientY - rect.top) / rect.height) * h;
    const rawDb = ((h / 2 - relY) / (h / 2 - 8)) * 12;
    const db = Math.max(-12, Math.min(12, rawDb));

    setActiveDragBand(idx);
    const prev = lastDragPointRef.current;
    if (prev && Math.abs(idx - prev.idx) > 1) {
      const dir = idx > prev.idx ? 1 : -1;
      const span = Math.abs(idx - prev.idx);
      for (let s = 1; s <= span; s++) {
        const bIdx = prev.idx + dir * s;
        const interp = prev.db + ((db - prev.db) * s) / span;
        const snapped = Math.round(interp * 10) / 10;
        onEqBandChange(bIdx, snapped);
      }
    } else {
      onEqBandChange(idx, db);
    }
    lastDragPointRef.current = { idx, db };
  };

  const handleEqCurvePointerDown = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (eq.bypass) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    lastDragPointRef.current = null;
    applyEqPointer(e);
  };

  const handleEqCurvePointerMove = (e: ReactPointerEvent<SVGSVGElement>) => {
    if (lastDragPointRef.current !== null) applyEqPointer(e);
  };

  const handleEqCurvePointerEnd = (e: ReactPointerEvent<SVGSVGElement>) => {
    lastDragPointRef.current = null;
    setActiveDragBand(null);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
  };

  // Modal focus management: move focus in, trap Tab, close on Escape,
  // and return focus to the opener on close (UX accessibility rule).
  useEffect(() => {
    if (!eqDialogOpen) return;
    const opener = document.activeElement as HTMLElement | null;
    const openerFallback = eqDialogOpenerRef.current;
    const panel = eqDialogPanelRef.current;
    const focusables = () =>
      Array.from(
        panel?.querySelectorAll<HTMLElement>(
          'button:not(:disabled), input:not(:disabled), [tabindex="0"]'
        ) ?? []
    );
    focusables()[0]?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onEqDialogOpenChange(false);
        return;
      }
      if (e.key === 'Tab' && panel) {
        const items = focusables();
        if (items.length === 0) {
          e.preventDefault();
          return;
        }
        const first = items[0];
        const last = items[items.length - 1];
        if (e.shiftKey && document.activeElement === first) {
          e.preventDefault();
          last.focus();
        } else if (!e.shiftKey && document.activeElement === last) {
          e.preventDefault();
          first.focus();
        }
      }
    };
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('keydown', onKey);
      (opener ?? openerFallback)?.focus();
    };
  }, [eqDialogOpen, onEqDialogOpenChange]);

  const presetLabel = useMemo(() => {
    const iem = IEM_TARGETS.find((p) => p.id === eq.preset);
    if (iem) return iem.label;
    const preset = EQ_PRESETS.find((p) => p.id === eq.preset);
    if (preset) return preset.label;
    return eq.preset === 'custom' ? 'Custom' : 'Flat';
  }, [eq.preset]);

  const autoEqCard = (
    <div className="rounded-lg bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] p-2.5 space-y-1.5">
      <div className="flex items-center gap-1.5 px-0.5">
        <WandSparkles className="h-3.5 w-3.5" style={{ color: accentCss }} aria-hidden="true" />
        <span className="text-[11px] font-medium text-[#f3efe6]">AutoEQ</span>
        <span className="text-[10px] text-[#9e978c]">
          {language === 'id' ? 'analisis lagu aktif' : 'analyze current track'}
        </span>
        <span className="ml-auto" aria-hidden="true" />
      </div>
      <div className="flex gap-1.5">
        {([
          { id: 'auto-bass', label: language === 'id' ? 'Bass' : 'Bass' },
          { id: 'auto-treble', label: language === 'id' ? 'Treble' : 'Treble' },
          { id: 'auto-loudness', label: language === 'id' ? 'Loudness' : 'Loudness' },
        ] as const).map(({ id, label }) => {
          const busy = autoEqBusy === id;
          const active = eq.preset === id;
          return (
            <button
              key={id}
              type="button"
              disabled={autoEqBusy !== null || !currentTrack}
              aria-pressed={active}
              aria-busy={busy}
              onClick={() => onAutoEq(id)}
              className={cn(
                'flex-1 min-h-[44px] sm:min-h-[34px] px-2 py-1.5 rounded-md text-xs font-medium transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 disabled:opacity-45',
                active
                  ? 'text-[#0e0e0d] bg-[#f3efe6] border-[#f3efe6]'
                  : 'bg-[#1c1b18] border-[rgba(243,239,230,0.1)] text-[#f3efe6] hover:bg-[#24231f]'
              )}
            >
              {busy ? (language === 'id' ? 'Menganalisis...' : 'Analyzing...') : label}
            </button>
          );
        })}
      </div>

      {/* Approximate tuning style presets: vertical list */}
      <div className="pt-1 border-t border-[rgba(243,239,230,0.06)] space-y-1">
        <div className="flex items-center gap-1.5 px-0.5">
          <span className="text-[10px] font-mono uppercase tracking-wider text-[#9e978c]">
            {language === 'id' ? 'Gaya Tuning' : 'Tuning Styles'}
          </span>
          <span className="text-[10px] text-[#756f66]">
            {language === 'id' ? 'preset karakter (perkiraan)' : 'approximate voicing presets'}
          </span>
        </div>
        <div className="flex items-stretch gap-2">
          <div
            className="flex flex-col gap-0.5 min-w-0 w-[55%] overflow-y-auto pr-0.5"
            style={{ maxHeight: '172px' }}
            role="listbox"
            aria-label={language === 'id' ? 'Gaya Tuning' : 'Tuning Styles'}
          >
            {IEM_TARGETS.map((target) => {
              const active = eq.preset === target.id;
              return (
                <button
                  key={target.id}
                  type="button"
                  role="option"
                  aria-selected={active}
                  title={target.hint}
                  onClick={() => onEqPresetChange(target.id)}
                  className={cn(
                    'min-h-[32px] shrink-0 px-2.5 py-1 rounded-md text-[10px] text-left transition-colors border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                    active
                      ? 'text-[#0e0e0d] bg-[#f3efe6] border-[#f3efe6] font-medium'
                      : 'bg-[#1a1916] border-[rgba(243,239,230,0.08)] text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] hover:border-[rgba(243,239,230,0.18)]'
                  )}
                >
                  {target.label}
                </button>
              );
            })}
          </div>
          <div className="flex-1 min-w-0 rounded-md bg-[#181714] border border-[rgba(243,239,230,0.06)] px-1.5 py-1.5 flex items-center">
            <svg
              viewBox="0 0 300 64"
              className="w-full h-16"
              role="img"
              aria-label={language === 'id' ? 'Kurva EQ aktif' : 'Active EQ curve'}
            >
              <line x1="6" y1="32" x2="294" y2="32" stroke="rgba(243,239,230,0.14)" strokeDasharray="2 2" />
              <path
                d={eqAreaPath}
                fill={`rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.14)`}
              />
              <path
                d={eqCurvePath}
                fill="none"
                stroke={eq.bypass ? 'rgba(158,151,140,0.6)' : accentCss}
                strokeWidth="2"
                strokeLinecap="round"
              />
            </svg>
          </div>
        </div>
        <p className="px-0.5 text-[10px] leading-relaxed text-[#756f66]">
          {language === 'id'
            ? 'Perkiraan 10-band, bukan pengukuran asli. Untuk koreksi AutoEq akurat, impor GraphicEQ: dari autoeq.app atau squig.link.'
            : 'Approximate 10-band voicing, not measured FR. For real AutoEq, import GraphicEQ: from autoeq.app or squig.link.'}
        </p>
      </div>
    </div>
  );

  const eqDialog = eqDialogOpen ? (
    <div
      className="fixed inset-0 z-[60] flex items-center justify-center p-4"
    >
      <div
        className="absolute inset-0 bg-black/70"
        onClick={() => onEqDialogOpenChange(false)}
        aria-hidden="true"
      />
      <div
        ref={eqDialogPanelRef}
        className="relative w-full max-w-sm max-h-[80vh] overflow-y-auto rounded-xl bg-[#141412] border border-[rgba(243,239,230,0.12)] shadow-2xl p-4 space-y-3">
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <SlidersHorizontal className="h-4 w-4 shrink-0" style={{ color: accentCss }} aria-hidden="true" />
            <h3 className="text-sm font-semibold text-[#f3efe6] truncate">{t.equalizer}</h3>
          </div>
          <button
            type="button"
            onClick={() => onEqDialogOpenChange(false)}
            aria-label="Close equalizer presets"
            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <X className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
        {autoEqCard}
      </div>
    </div>
  ) : null;

  const activeLyricIndex = useMemo(() => {
    const lyrics = currentTrack?.lyrics;
    if (!lyrics || lyrics.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTime + lyricOffset + 0.08 >= lyrics[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTrack?.lyrics, currentTime, lyricOffset]);

  useEffect(() => {
    if (tab !== 'lyrics' || !open) return;
    if (activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        block: 'center',
        behavior: 'smooth',
      });
    }
  }, [activeLyricIndex, tab, open]);

  const tabs: Array<{ id: RightTab; label: string; icon: typeof FileText }> = [
    { id: 'lyrics', label: t.lyrics, icon: FileText },
    { id: 'equalizer', label: t.equalizer, icon: SlidersHorizontal },
    { id: 'queue', label: t.queue, icon: ListEnd },
  ];

  if (!open) return null;

  const panelBody = (
    <div className="flex h-full flex-col bg-[#141412] border-l border-[rgba(243,239,230,0.08)]">
      <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-[rgba(243,239,230,0.08)]">
        <div
          role="tablist"
          aria-label="Side panel sections"
          className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] flex-1 min-w-0"
        >
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => onTabChange(id)}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1.5 min-h-[44px] sm:min-h-[34px] px-2 rounded-sm text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                  active
                    ? 'bg-[#22211d] text-[#f3efe6]'
                    : 'text-[#b8b1a6] hover:text-[#f3efe6]'
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" aria-hidden="true" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse right panel"
          className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-2 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
        >
          <X className="h-4 w-4" aria-hidden="true" />
        </button>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto" role="tabpanel" aria-label={tab}>
        {tab === 'lyrics' && (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-[rgba(243,239,230,0.06)]">
              <div className="min-w-0">
                <p className="text-xs font-medium text-[#f3efe6] truncate">
                  {currentTrack ? currentTrack.title : t.noTrackSelected}
                </p>
                <p className="text-[11px] text-[#9e978c] truncate">
                  {currentTrack?.lyricsFileName ??
                    (currentTrack ? currentTrack.artist : t.loadOrSearchHint)}
                </p>
              </div>
              {(Boolean(currentTrack?.lyrics?.length) || Boolean(currentTrack?.plainLyrics)) && (
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    disabled={!currentTrack || fetchingLyrics}
                    onClick={onFetchOnlineLyrics}
                    aria-label="Search lyrics online"
                    className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[32px] px-2.5 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{fetchingLyrics ? t.searching : t.online}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={onLoadLrcClick}
                    className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[32px] px-2.5 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-40 transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>.LRC</span>
                  </button>
                </div>
              )}
            </div>

            {currentTrack?.lyrics && currentTrack.lyrics.length > 0 ? (
              <>
                <div className="flex items-center justify-between gap-2 px-4 py-1.5 border-b border-[rgba(243,239,230,0.06)] bg-[#10100f]">
                  <span className="text-[11px] font-mono text-[#9e978c]">{t.lyricOffset}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => onLyricOffsetChange(lyricOffset - 0.5)}
                      aria-label="Delay lyrics by 0.5 seconds"
                      className="min-h-[32px] sm:min-h-[26px] px-2 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.08)] font-mono text-[11px] tabular-nums text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      -0.5s
                    </button>
                    <button
                      type="button"
                      onClick={() => onLyricOffsetChange(0)}
                      title={t.resetOffset}
                      aria-label={t.resetOffset}
                      className={cn(
                        'min-h-[32px] sm:min-h-[26px] min-w-[52px] px-2 rounded-md font-mono text-[11px] tabular-nums transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                        lyricOffset === 0
                          ? 'text-[#9e978c] hover:text-[#f3efe6]'
                          : 'bg-[#22211d] border border-[rgba(243,239,230,0.14)] text-[#f3efe6]'
                      )}
                    >
                      {lyricOffset > 0 ? `+${lyricOffset.toFixed(1)}s` : `${lyricOffset.toFixed(1)}s`}
                    </button>
                    <button
                      type="button"
                      onClick={() => onLyricOffsetChange(lyricOffset + 0.5)}
                      aria-label="Advance lyrics by 0.5 seconds"
                      className="min-h-[32px] sm:min-h-[26px] px-2 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.08)] font-mono text-[11px] tabular-nums text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      +0.5s
                    </button>
                  </div>
                </div>
                <div className="allow-select flex-1 overflow-y-auto px-4 py-10 space-y-1.5">
                  {currentTrack.lyrics.map((line, i) => {
                    const active = i === activeLyricIndex;
                    const past = activeLyricIndex >= 0 && i < activeLyricIndex;
                    return (
                      <button
                        key={`${line.time}-${i}`}
                        ref={active ? activeLyricRef : null}
                        type="button"
                        onClick={() => onSeek(Math.max(0, line.time - lyricOffset))}
                        className={cn(
                          'w-full text-left px-2.5 py-2 rounded-md border-l-2 transition-colors flex items-baseline gap-3 group hover:bg-[#1c1b18] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'text-[#f3efe6] bg-[#1d1c19]'
                            : past
                              ? 'border-transparent text-[#9e978c] hover:text-[#f3efe6]'
                              : 'border-transparent text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                        style={active ? { borderLeftColor: accentCss } : undefined}
                      >
                        <span className="font-mono text-[10px] tabular-nums text-[#9e978c] shrink-0 w-9">
                          {formatTime(line.time)}
                        </span>
                        <span
                          className={cn(
                            'text-sm leading-relaxed',
                            active ? 'font-semibold' : 'font-normal'
                          )}
                        >
                          {line.text}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </>
            ) : currentTrack?.plainLyrics ? (
              <div className="allow-select flex-1 overflow-y-auto px-4 py-6">
                <p className="text-[11px] font-mono text-[#9e978c] mb-4">
                  {t.plainLyricsLabel}
                </p>
                <p className="whitespace-pre-line text-sm text-[#e3ddd2] leading-7">
                  {currentTrack.plainLyrics}
                </p>
              </div>
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
                <FileText className="h-8 w-8 text-[#9e978c] mb-3" strokeWidth={1.5} aria-hidden="true" />
                <p className="text-sm font-medium text-[#f3efe6] mb-1">{t.noLyricsLoaded}</p>
                <p className="text-xs text-[#9e978c] max-w-[230px] leading-relaxed">
                  {t.noLyricsDesc}
                </p>
                <div className="mt-5 flex flex-wrap items-center justify-center gap-2">
                  <button
                    type="button"
                    disabled={!currentTrack || fetchingLyrics}
                    onClick={onFetchOnlineLyrics}
                    className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                  >
                    <Globe className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{fetchingLyrics ? t.searching : t.searchOnline}</span>
                  </button>
                  <button
                    type="button"
                    disabled={!currentTrack}
                    onClick={onLoadLrcClick}
                    className="flex items-center gap-1.5 min-h-[44px] sm:min-h-[36px] px-3.5 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.12)] text-xs font-medium text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-40 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <Upload className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.loadLrc}</span>
                  </button>
                </div>
              </div>
            )}
          </div>
        )}

        {tab === 'equalizer' && (
          <div className="p-4 space-y-4">
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="flex items-center gap-2">
                    <h2 className="text-sm font-semibold text-[#f3efe6] leading-tight">
                      {t.equalizer}
                    </h2>
                    <span
                      className={cn(
                        'inline-flex items-center gap-1 text-[10px] font-mono uppercase tracking-wider px-1.5 py-0.5 rounded-sm border',
                        eq.bypass
                          ? 'bg-[#0e0e0d] border-[rgba(243,239,230,0.08)] text-[#9e978c]'
                          : 'bg-[#1c1b18] border-[rgba(243,239,230,0.14)] text-[#f3efe6]'
                      )}
                    >
                      <span
                        className="h-1.5 w-1.5 rounded-full"
                        style={{ backgroundColor: eq.bypass ? '#756f66' : accentCss }}
                      />
                      {eq.bypass ? t.bypassed : t.active}
                    </span>
                  </div>
                  <p className="text-[11px] text-[#9e978c] mt-0.5">{t.tenBandEq} · 2 x 5</p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={onEqReset}
                    title="Reset to Flat"
                    aria-label="Reset equalizer to flat"
                    className="flex items-center gap-1 min-h-[44px] sm:min-h-[34px] px-2.5 rounded-md bg-[#1c1b18] border border-[rgba(243,239,230,0.1)] text-[11px] text-[#f3efe6] hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    <span>{t.reset}</span>
                  </button>
                  <button
                    type="button"
                    aria-pressed={!eq.bypass}
                    onClick={onEqBypassToggle}
                    aria-label={eq.bypass ? 'Enable equalizer' : 'Bypass equalizer'}
                    className={cn(
                      'flex items-center justify-center min-h-[44px] min-w-[44px] sm:min-h-[34px] sm:min-w-[34px] rounded-md border transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                      eq.bypass
                        ? 'bg-[#0e0e0d] border-[rgba(243,239,230,0.08)] text-[#9e978c] hover:text-[#f3efe6]'
                        : 'bg-[#22211d] border-[rgba(243,239,230,0.18)] text-[#f3efe6]'
                    )}
                  >
                    <Power className="h-3.5 w-3.5" aria-hidden="true" />
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {EQ_PRESETS.filter((p) => !p.id.startsWith('auto-')).map((preset) => {
                  const active = eq.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      aria-pressed={active}
                      onClick={() => onEqPresetChange(preset.id)}
                      className={cn(
                        'min-h-[44px] sm:min-h-[34px] px-3 py-1.5 rounded-full text-xs transition-colors whitespace-nowrap shrink-0 border focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                        active
                          ? 'text-[#0e0e0d] bg-[#f3efe6] border-[#f3efe6] font-medium'
                          : 'bg-[#1a1916] border-[rgba(243,239,230,0.08)] text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] hover:border-[rgba(243,239,230,0.18)]'
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>

              {/* Saved custom EQ profiles */}
              <div className="space-y-1.5 pt-0.5">
                <div className="flex items-center justify-between gap-2 px-0.5">
                  <span className="text-[11px] font-medium text-[#9e978c]">{t.eqProfiles}</span>
                  <div className="flex items-center gap-1">
                    <button
                      type="button"
                      onClick={() => {
                        setImportingEq((v) => !v);
                        setSavingProfile(false);
                      }}
                      className="inline-flex items-center gap-1 min-h-[30px] sm:min-h-[24px] px-2 rounded-md text-[11px] text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <Upload className="h-3 w-3" aria-hidden="true" />
                      <span>{t.importEq}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSavingProfile((v) => !v);
                        setImportingEq(false);
                        setProfileName('');
                      }}
                      className="inline-flex items-center gap-1 min-h-[30px] sm:min-h-[24px] px-2 rounded-md text-[11px] text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <Plus className="h-3 w-3" aria-hidden="true" />
                      <span>{t.saveProfile}</span>
                    </button>
                  </div>
                </div>

                {importingEq && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      if (onImportGraphicEq(importEqText, importEqName.trim() || undefined)) {
                        setImportEqText('');
                        setImportEqName('');
                        setImportingEq(false);
                      }
                    }}
                    className="space-y-1.5"
                  >
                    <textarea
                      autoFocus
                      rows={3}
                      value={importEqText}
                      onChange={(e) => setImportEqText(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setImportingEq(false);
                        }
                      }}
                      placeholder={t.eqImportPlaceholder}
                      className="w-full p-2 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.16)] font-mono text-[10px] text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60 resize-y"
                    />
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        value={importEqName}
                        onChange={(e) => setImportEqName(e.target.value)}
                        onKeyDown={(e) => {
                          if (e.key === 'Escape') {
                            e.stopPropagation();
                            setImportingEq(false);
                          }
                        }}
                        placeholder={t.profileNamePlaceholder}
                        maxLength={36}
                        className="flex-1 min-w-0 h-8 px-2.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.16)] text-xs text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60"
                      />
                      <button
                        type="submit"
                        disabled={!importEqText.trim()}
                        className="min-h-[32px] px-3 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white disabled:opacity-45 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                      >
                        {t.applyEq}
                      </button>
                    </div>
                  </form>
                )}

                {savingProfile && (
                  <form
                    onSubmit={(e) => {
                      e.preventDefault();
                      const trimmed = profileName.trim();
                      if (!trimmed) return;
                      onSaveEqProfile(trimmed);
                      setProfileName('');
                      setSavingProfile(false);
                    }}
                    className="flex items-center gap-1.5"
                  >
                    <input
                      autoFocus
                      type="text"
                      value={profileName}
                      onChange={(e) => setProfileName(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Escape') {
                          e.stopPropagation();
                          setSavingProfile(false);
                          setProfileName('');
                        }
                      }}
                      placeholder={t.profileNamePlaceholder}
                      maxLength={36}
                      className="flex-1 min-w-0 h-9 sm:h-8 px-2.5 rounded-md bg-[#0e0e0d] border border-[rgba(243,239,230,0.16)] text-xs text-[#f3efe6] placeholder:text-[#9e978c] focus:outline-none focus:ring-2 focus:ring-[#f3efe6]/60"
                    />
                    <button
                      type="submit"
                      disabled={!profileName.trim()}
                      className="min-h-[36px] sm:min-h-[32px] px-3 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white disabled:opacity-45 transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                    >
                      {t.saveProfile}
                    </button>
                  </form>
                )}

                {savedEqProfiles.length > 0 && (
                  <div className="flex flex-wrap gap-1.5">
                    {savedEqProfiles.map((profile) => {
                      const active = activeEqProfileId === profile.id && eq.preset === 'custom';
                      return (
                        <div
                          key={profile.id}
                          className={cn(
                            'inline-flex items-center rounded-full border text-xs transition-colors overflow-hidden',
                            active
                              ? 'bg-[#f3efe6] text-[#0e0e0d] border-[#f3efe6] font-medium'
                              : 'bg-[#1a1916] border-[rgba(243,239,230,0.1)] text-[#b8b1a6]'
                          )}
                        >
                          <button
                            type="button"
                            onClick={() => onApplyEqProfile(profile)}
                            className="min-h-[34px] sm:min-h-[28px] pl-3 pr-1.5 truncate max-w-[160px] hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3efe6]/70"
                            style={active ? { color: '#0e0e0d' } : undefined}
                          >
                            {profile.name}
                          </button>
                          <button
                            type="button"
                            onClick={() => onDeleteEqProfile(profile.id)}
                            aria-label={`Delete EQ profile ${profile.name}`}
                            className={cn(
                              'min-h-[34px] sm:min-h-[28px] px-1.5 flex items-center justify-center transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-[#f3efe6]/70',
                              active
                                ? 'text-[#0e0e0d]/70 hover:text-[#0e0e0d]'
                                : 'text-[#9e978c] hover:text-rose-300'
                            )}
                          >
                            <X className="h-3 w-3" aria-hidden="true" />
                          </button>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* Equalizer presets: opens the AutoEQ / IEM targets dialog */}
              <button
                type="button"
                onClick={() => onEqDialogOpenChange(true)}
                ref={eqDialogOpenerRef}
                aria-haspopup="dialog"
                aria-expanded={eqDialogOpen}
                className={cn(
                  'w-full flex items-center gap-2 min-h-[44px] sm:min-h-[40px] px-3 rounded-lg border transition-colors text-left focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                  eq.bypass
                    ? 'bg-[#0e0e0d] border-[rgba(243,239,230,0.08)] text-[#9e978c]'
                    : 'bg-[#1a1916] border-[rgba(243,239,230,0.12)] text-[#f3efe6] hover:bg-[#24231f] hover:border-[rgba(243,239,230,0.2)]'
                )}
              >
                <WandSparkles
                  className="h-4 w-4 shrink-0"
                  style={{ color: eq.bypass ? '#756f66' : accentCss }}
                  aria-hidden="true"
                />
                <span className="text-xs font-medium flex-1 min-w-0 truncate">AutoEQ</span>
                <span className="text-[10px] font-mono text-[#9e978c] truncate max-w-[40%]">
                  {presetLabel}
                </span>
                <ChevronRight className="h-3.5 w-3.5 shrink-0 text-[#756f66]" aria-hidden="true" />
              </button>
            </div>

            <div className="rounded-lg bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] px-2 py-2.5">
              <svg
                viewBox="0 0 300 64"
                className={cn(
                  'w-full h-16 overflow-visible touch-none select-none',
                  eq.bypass ? 'cursor-default' : 'cursor-pointer'
                )}
                role="img"
                aria-label="Equalizer frequency response curve (drag to adjust bands)"
                onPointerDown={handleEqCurvePointerDown}
                onPointerMove={handleEqCurvePointerMove}
                onPointerUp={handleEqCurvePointerEnd}
                onPointerCancel={handleEqCurvePointerEnd}
              >
                <line x1="10" y1="32" x2="290" y2="32" stroke="rgba(243,239,230,0.14)" strokeDasharray="3 3" />
                <path
                  d={eqAreaPath}
                  fill={eq.bypass ? 'rgba(158,151,140,0.08)' : `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.16)`}
                />
                <path
                  d={eqCurvePath}
                  fill="none"
                  stroke={eq.bypass ? 'rgba(158,151,140,0.6)' : accentCss}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
                {curveBands.map((db, idx) => {
                  const x = 10 + idx * ((300 - 20) / Math.max(1, eq.bands.length - 1));
                  const y = 32 - (db / 12) * 24;
                  const isActive = activeDragBand === idx || activeSliderBand === idx;
                  return (
                    <g key={EQ_LABELS[idx]}>
                      {isActive && (
                        <circle
                          cx={x}
                          cy={y}
                          r={8}
                          fill={`rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.25)`}
                        />
                      )}
                      <circle
                        cx={x}
                        cy={y}
                        r={isActive ? 4.5 : 3.2}
                        fill={eq.bypass ? '#9e978c' : '#f3efe6'}
                        stroke="#0e0e0d"
                        strokeWidth="1"
                      />
                    </g>
                  );
                })}
              </svg>
            </div>

            <div className="rounded-lg bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] px-3 py-2.5 space-y-1">
              <div className="flex items-center justify-between text-xs">
                <label htmlFor="eq-preamp" className="text-[#b8b1a6] font-medium">
                  {t.preamp}
                </label>
                <span className="font-mono tabular-nums text-[#f3efe6]">{formatDb(eq.preamp)} dB</span>
              </div>
              <div className="relative flex items-center min-h-[44px] sm:min-h-[32px]">
                <div className="absolute inset-x-0 h-1 rounded-full bg-[#262521]" />
                <div className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-3 bg-[rgba(243,239,230,0.18)]" aria-hidden="true" />
                <div
                  className="absolute h-1 rounded-full"
                  style={{
                    backgroundColor: eq.bypass ? '#756f66' : accentCss,
                    left: eq.preamp >= 0 ? '50%' : `${((eq.preamp + 12) / 24) * 100}%`,
                    width: `${(Math.abs(eq.preamp) / 24) * 100}%`,
                  }}
                />
                <input
                  id="eq-preamp"
                  type="range"
                  min={-12}
                  max={12}
                  step={0.1}
                  value={eq.preamp}
                  onChange={(e) => onEqPreampChange(parseFloat(e.target.value))}
                  aria-label="Preamp gain"
                  className="sonora-range relative z-10 w-full min-h-[44px] sm:min-h-[32px]"
                />
              </div>
            </div>

            <div className={cn('space-y-2', eq.bypass && 'opacity-55')}>
              <div className="rounded-lg bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] px-2 pt-7 pb-3">
                <div className="relative">
                  <div className="flex items-stretch gap-1.5">
                    <div className="flex flex-col justify-between h-40 py-0.5 pr-1 text-right font-mono text-[9px] tabular-nums text-[#9e978c] shrink-0 select-none">
                      <span>+12</span>
                      <span>0</span>
                      <span>-12</span>
                    </div>
                    <div className="relative flex-1 min-w-0">
                      <div className="pointer-events-none absolute inset-x-0 top-0 h-40" aria-hidden="true">
                        {[0, 12.5, 25, 37.5, 50, 62.5, 75, 87.5, 100].map((pos) => (
                          <div
                            key={pos}
                            className={cn(
                              'absolute inset-x-0 h-px',
                              pos === 50
                                ? 'bg-[rgba(243,239,230,0.18)]'
                                : pos === 25 || pos === 75
                                  ? 'bg-[rgba(243,239,230,0.1)]'
                                  : 'bg-[rgba(243,239,230,0.05)]'
                            )}
                            style={{ top: `${pos}%` }}
                          />
                        ))}
                      </div>
                      <div className="relative z-10 grid grid-cols-5 gap-x-1 gap-y-4">
                        {eq.bands.map((val, idx) => {
                          const dbVal = displayBands[idx] ?? val;
                          const pct = ((dbVal + 12) / 24) * 100;
                          const isBubbleVisible = activeSliderBand === idx || activeDragBand === idx;
                          const readout =
                            val === 0
                              ? '0'
                              : `${val > 0 ? '+' : ''}${Number.isInteger(val) ? val : val.toFixed(1)}`;
                          return (
                            <div key={EQ_LABELS[idx]} className="relative flex flex-col items-center gap-1.5">
                              {isBubbleVisible && (
                                <span
                                  role="status"
                                  className="pointer-events-none absolute -top-6 left-1/2 -translate-x-1/2 z-20 px-1.5 py-0.5 rounded bg-[#24231f] border border-[rgba(243,239,230,0.18)] font-mono text-[9px] tabular-nums text-[#f3efe6] whitespace-nowrap shadow-md"
                                >
                                  {readout}
                                </span>
                              )}
                              <div className="relative h-40 w-full flex items-center justify-center">
                                <div className="w-1.5 h-full rounded-full bg-[#262521] relative overflow-hidden">
                                  <div
                                    className="absolute inset-x-0 rounded-full"
                                    style={{
                                      backgroundColor: eq.bypass ? '#756f66' : accentCss,
                                      bottom: dbVal >= 0 ? '50%' : `${pct}%`,
                                      height: `${(Math.abs(dbVal) / 24) * 100}%`,
                                    }}
                                  />
                                </div>
                                <input
                                  type="range"
                                  min={-12}
                                  max={12}
                                  step={0.1}
                                  value={val}
                                  onChange={(e) => onEqBandChange(idx, parseFloat(e.target.value))}
                                  onPointerDown={() => setActiveSliderBand(idx)}
                                  onPointerUp={() => setActiveSliderBand(null)}
                                  onPointerCancel={() => setActiveSliderBand(null)}
                                  onBlur={() => setActiveSliderBand(null)}
                                  aria-label={`${EQ_LABELS[idx]} Hz band`}
                                  className="peer absolute z-10 opacity-0 cursor-pointer touch-none w-40 h-6 -rotate-90"
                                />
                                <div
                                  className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-40 h-6 -rotate-90 opacity-0"
                                  aria-hidden="true"
                                />
                                <div
                                  className={cn(
                                    'pointer-events-none absolute left-1/2 -translate-x-1/2 w-5 h-3.5 rounded-full bg-[#1c1b18] border flex items-center justify-center shadow-sm transition-colors peer-focus-visible:ring-2 peer-focus-visible:ring-[#f3efe6] peer-focus-visible:ring-offset-1 peer-focus-visible:ring-offset-[#0e0e0d]',
                                    isBubbleVisible
                                      ? 'border-[#f3efe6] bg-[#24231f]'
                                      : 'border-[rgba(243,239,230,0.28)]'
                                  )}
                                  style={{ bottom: `calc(${pct}% - 7px)` }}
                                >
                                  <span
                                    className="block w-2.5 h-px rounded-full"
                                    style={{ backgroundColor: eq.bypass ? '#9e978c' : accentCss }}
                                  />
                                </div>
                              </div>
                              <span className="font-mono text-[9px] tabular-nums text-[#9e978c] leading-none">
                                {EQ_LABELS[idx]}
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  </div>
                </div>
              </div>
              <p className="text-[11px] text-[#9e978c] pt-0.5">
                {t.eqAutoSaveHint}
              </p>
            </div>

            <div className="rounded-lg bg-[#0e0e0d] border border-[rgba(243,239,230,0.08)] p-3 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-[#f3efe6]">{t.audioOutput}</span>
                <div
                  role="group"
                  aria-label="Channel mode"
                  className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#141412] border border-[rgba(243,239,230,0.1)]"
                >
                  {([
                    { mono: false, label: t.stereo },
                    { mono: true, label: t.mono },
                  ] as const).map((opt) => {
                    const active = audioPrefs.mono === opt.mono;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onAudioPrefsChange({ mono: opt.mono })}
                        className={cn(
                          'min-h-[30px] sm:min-h-[24px] px-2.5 rounded-sm text-[11px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'bg-[#f3efe6] text-[#0e0e0d] font-medium'
                            : 'text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex items-center justify-between text-xs">
                  <button
                    type="button"
                    onClick={() => onAudioPrefsChange({ balance: 0 })}
                    className="text-[#b8b1a6] hover:text-[#f3efe6] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 rounded-sm"
                  >
                    {t.balance}
                  </button>
                  <span className="font-mono text-[11px] tabular-nums text-[#f3efe6]">
                    {Math.abs(audioPrefs.balance) < 0.01
                      ? t.center
                      : audioPrefs.balance < 0
                        ? `L ${Math.round(Math.abs(audioPrefs.balance) * 100)}%`
                        : `R ${Math.round(audioPrefs.balance * 100)}%`}
                  </span>
                </div>
                <div className="relative flex items-center min-h-[36px] sm:min-h-[28px]">
                  <div className="absolute inset-x-0 h-1 rounded-full bg-[#262521]" />
                  <div
                    className="absolute left-1/2 top-1/2 -translate-x-1/2 -translate-y-1/2 w-px h-3 bg-[rgba(243,239,230,0.18)]"
                    aria-hidden="true"
                  />
                  <div
                    className="absolute h-1 rounded-full"
                    style={{
                      backgroundColor: accentCss,
                      left: audioPrefs.balance >= 0 ? '50%' : `${((audioPrefs.balance + 1) / 2) * 100}%`,
                      width: `${(Math.abs(audioPrefs.balance) / 2) * 100}%`,
                    }}
                  />
                  <input
                    type="range"
                    min={-1}
                    max={1}
                    step={0.05}
                    value={audioPrefs.balance}
                    onChange={(e) => onAudioPrefsChange({ balance: parseFloat(e.target.value) })}
                    aria-label="Stereo balance left right"
                    className="sonora-range relative z-10 w-full min-h-[36px] sm:min-h-[28px]"
                  />
                </div>
              </div>

              <div className="flex items-center justify-between gap-2 pt-1 border-t border-[rgba(243,239,230,0.06)]">
                <span className="text-[11px] text-[#b8b1a6]">{t.fadeTransition}</span>
                <div className="flex items-center gap-1">
                  {([0, 1, 2, 4] as const).map((sec) => {
                    const active = audioPrefs.fadeSec === sec;
                    return (
                      <button
                        key={sec}
                        type="button"
                        aria-pressed={active}
                        onClick={() => onAudioPrefsChange({ fadeSec: sec })}
                        className={cn(
                          'min-h-[30px] sm:min-h-[24px] px-2 rounded-md border font-mono text-[10px] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'bg-[#f3efe6] text-[#0e0e0d] border-[#f3efe6] font-medium'
                            : 'bg-[#1a1916] border-[rgba(243,239,230,0.08)] text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                      >
                        {sec === 0 ? t.fadeOff : `${sec}s`}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          </div>
        )}

        {tab === 'queue' && (
          <div className="p-3 space-y-4">
            {currentTrack && (
              <div className="space-y-1.5">
                <p className="px-2 text-xs font-medium text-[#9e978c]">{t.nowPlaying}</p>
                <div
                  className="flex items-center gap-3 px-2 py-2 rounded-md bg-[#1a1916] border-l-2"
                  style={{ borderLeftColor: accentCss }}
                >
                  <CoverArt src={currentTrack.coverUrl} alt={currentTrack.title} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-[#f3efe6] truncate">{currentTrack.title}</p>
                    <p className="text-xs text-[#b8b1a6] truncate">
                      {currentTrack.artist} · {isPlaying ? t.playing : t.paused}
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-[#b8b1a6] shrink-0">
                    {formatTime(currentTrack.duration)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between px-2 gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <p className="text-xs font-medium text-[#9e978c]">{t.upNext}</p>
                  {upNext.length > 0 && (
                    <span className="font-mono text-[11px] tabular-nums text-[#9e978c]">
                      {upNext.length}
                    </span>
                  )}
                </div>
                {upNext.length > 0 && (
                  <button
                    type="button"
                    onClick={onClearQueue}
                    className="min-h-[30px] sm:min-h-[24px] px-2 rounded-md text-[11px] text-[#9e978c] hover:text-rose-300 hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                  >
                    {t.clearQueue}
                  </button>
                )}
              </div>
              {upNext.length === 0 ? (
                <div className="px-2 py-8 text-center">
                  <p className="text-xs text-[#9e978c]">
                    {currentTrack ? t.noOtherQueued : t.queueEmpty}
                  </p>
                </div>
              ) : (
                upNext.map((track, idx) => (
                  <div
                    key={track.id}
                    className="group flex items-center gap-1 px-2 py-1.5 rounded-md transition-colors hover:bg-[#1a1916]"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track.id)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left min-h-[44px] xl:min-h-0 rounded-md focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                    >
                      <CoverArt src={track.coverUrl} alt={track.title} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs truncate text-[#f3efe6]">{track.title}</p>
                        <p className="text-[11px] text-[#9e978c] truncate">{track.artist}</p>
                      </div>
                    </button>
                    <span className="hidden xl:inline font-mono text-[11px] tabular-nums text-[#9e978c] shrink-0 group-hover:hidden group-focus-within:hidden">
                      {formatTime(track.duration)}
                    </span>
                    <div className="flex items-center shrink-0 xl:hidden xl:group-hover:flex xl:group-focus-within:flex">
                      <button
                        type="button"
                        disabled={idx === 0}
                        onClick={() => onMoveQueueTrack(track.id, 'up')}
                        aria-label={`${t.moveUp} ${track.title}`}
                        className="min-h-[36px] min-w-[30px] xl:min-h-0 xl:min-w-0 xl:p-1 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                      >
                        <ChevronUp className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        disabled={idx === upNext.length - 1}
                        onClick={() => onMoveQueueTrack(track.id, 'down')}
                        aria-label={`${t.moveDown} ${track.title}`}
                        className="min-h-[36px] min-w-[30px] xl:min-h-0 xl:min-w-0 xl:p-1 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#24231f] disabled:opacity-30 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                      >
                        <ChevronDown className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                      <button
                        type="button"
                        onClick={() => onRemoveFromQueue(track.id)}
                        aria-label={`Remove ${track.title} from queue`}
                        className="min-h-[36px] min-w-[32px] xl:min-h-0 xl:min-w-0 xl:p-1 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-rose-300 hover:bg-[#24231f] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                      >
                        <Trash2 className="h-3.5 w-3.5" aria-hidden="true" />
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );

  return (
    <>
      {eqDialog}
      {!forceOverlay && (
        <aside className="hidden xl:block w-80 2xl:w-[344px] shrink-0 h-full">{panelBody}</aside>
      )}

      <div
        className={cn(
          'fixed inset-0 flex justify-end',
          forceOverlay ? 'z-[55]' : 'z-50 xl:hidden'
        )}
        role="dialog"
        aria-modal="true"
        aria-label="Lyrics, equalizer, and queue"
      >
        <div
          className="fixed inset-0 bg-black/70"
          onClick={onClose}
          aria-hidden="true"
        />
        <aside className="relative w-full max-w-[360px] h-full shadow-2xl">{panelBody}</aside>
      </div>
    </>
  );
}
