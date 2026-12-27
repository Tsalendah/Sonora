'use client';

import { useEffect, useMemo, useRef, type RefObject } from 'react';
import {
  FileText,
  SlidersHorizontal,
  ListEnd,
  Upload,
  RotateCcw,
  Power,
  X,
  Trash2,
} from 'lucide-react';
import { useAudioTime } from '@/hooks/use-audio-time';
import { EQ_LABELS, EQ_PRESETS, formatDb, formatTime } from '@/lib/constants';
import type { DominantColor, EqPresetId, EqState, RightTab, Track } from '@/lib/types';
import { CoverArt } from './CoverArt';
import { cn } from '@/lib/utils';

interface RightPanelProps {
  open: boolean;
  onClose: () => void;
  tab: RightTab;
  onTabChange: (tab: RightTab) => void;
  currentTrack: Track | null;
  audioRef: RefObject<HTMLAudioElement | null>;
  isPlaying: boolean;
  accent: DominantColor;
  onSeek: (time: number) => void;
  onLoadLrcClick: () => void;
  eq: EqState;
  onEqBandChange: (index: number, db: number) => void;
  onEqPreampChange: (db: number) => void;
  onEqPresetChange: (preset: EqPresetId) => void;
  onEqBypassToggle: () => void;
  onEqReset: () => void;
  queue: Track[];
  onPlayTrack: (trackId: string) => void;
  onRemoveFromQueue: (trackId: string) => void;
}

export function RightPanel({
  open,
  onClose,
  tab,
  onTabChange,
  currentTrack,
  audioRef,
  isPlaying,
  accent,
  onSeek,
  onLoadLrcClick,
  eq,
  onEqBandChange,
  onEqPreampChange,
  onEqPresetChange,
  onEqBypassToggle,
  onEqReset,
  queue,
  onPlayTrack,
  onRemoveFromQueue,
}: RightPanelProps) {
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);
  const currentTime = useAudioTime(
    audioRef,
    open && tab === 'lyrics' && Boolean(currentTrack?.lyrics?.length)
  );
  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;
  const upNext = useMemo(
    () => (currentTrack ? queue.filter((t) => t.id !== currentTrack.id) : queue),
    [queue, currentTrack]
  );

  const activeLyricIndex = useMemo(() => {
    const lyrics = currentTrack?.lyrics;
    if (!lyrics || lyrics.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (currentTime + 0.08 >= lyrics[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTrack?.lyrics, currentTime]);

  useEffect(() => {
    if (tab !== 'lyrics' || !open) return;
    if (activeLyricRef.current) {
      activeLyricRef.current.scrollIntoView({
        block: 'center',
        behavior: 'smooth',
      });
    }
  }, [activeLyricIndex, tab, open]);

  // SVG EQ curve points
  const eqCurvePath = useMemo(() => {
    const w = 300;
    const h = 64;
    const padX = 10;
    const step = (w - padX * 2) / (eq.bands.length - 1);
    const pts = eq.bands.map((db, i) => {
      const effective = eq.bypass ? 0 : db;
      const x = padX + i * step;
      const y = h / 2 - (effective / 12) * (h / 2 - 8);
      return { x, y };
    });
    let d = `M ${pts[0].x} ${pts[0].y}`;
    for (let i = 1; i < pts.length; i++) {
      const prev = pts[i - 1];
      const curr = pts[i];
      const cx = (prev.x + curr.x) / 2;
      d += ` C ${cx} ${prev.y}, ${cx} ${curr.y}, ${curr.x} ${curr.y}`;
    }
    return d;
  }, [eq.bands, eq.bypass]);

  const tabs: Array<{ id: RightTab; label: string; icon: typeof FileText }> = [
    { id: 'lyrics', label: 'Lyrics', icon: FileText },
    { id: 'equalizer', label: 'Equalizer', icon: SlidersHorizontal },
    { id: 'queue', label: 'Queue', icon: ListEnd },
  ];

  if (!open) return null;

  const panelBody = (
    <div className="flex h-full flex-col bg-zinc-950/92 backdrop-blur-xl border-l border-white/[0.06]">
      {/* Tab header */}
      <div className="flex items-center justify-between gap-2 px-3 py-3 border-b border-white/[0.06]">
        <div className="flex items-center gap-0.5 p-0.5 rounded-lg bg-zinc-900/90 border border-white/[0.06] flex-1 min-w-0">
          {tabs.map(({ id, label, icon: Icon }) => {
            const active = tab === id;
            return (
              <button
                key={id}
                type="button"
                onClick={() => onTabChange(id)}
                className={cn(
                  'flex-1 flex items-center justify-center gap-1.5 h-8 px-2 rounded-md text-xs font-medium transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                  active
                    ? 'bg-zinc-800 text-zinc-50 shadow-sm'
                    : 'text-zinc-400 hover:text-zinc-200'
                )}
              >
                <Icon className="h-3.5 w-3.5 shrink-0" />
                <span>{label}</span>
              </button>
            );
          })}
        </div>
        <button
          type="button"
          onClick={onClose}
          aria-label="Collapse right panel"
          className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Tab content */}
      <div className="flex-1 min-h-0 overflow-y-auto">
        {tab === 'lyrics' && (
          <div className="flex flex-col h-full">
            <div className="flex items-center justify-between gap-2 px-4 py-3 border-b border-white/[0.05]">
              <div className="min-w-0">
                <p className="text-xs font-medium text-zinc-200 truncate">
                  {currentTrack ? currentTrack.title : 'No Track Selected'}
                </p>
                <p className="text-[11px] text-zinc-500 truncate">
                  {currentTrack?.lyricsFileName ?? (currentTrack ? currentTrack.artist : 'Load .lrc synced lyrics')}
                </p>
              </div>
              <button
                type="button"
                disabled={!currentTrack}
                onClick={onLoadLrcClick}
                className="flex items-center gap-1.5 h-8 px-3 rounded-lg bg-zinc-900 border border-white/[0.08] text-xs font-medium text-zinc-200 hover:bg-zinc-800 disabled:opacity-40 disabled:cursor-not-allowed transition-colors whitespace-nowrap shrink-0"
              >
                <Upload className="h-3.5 w-3.5" />
                <span>Load .LRC</span>
              </button>
            </div>

            {currentTrack?.lyrics && currentTrack.lyrics.length > 0 ? (
              <div className="flex-1 overflow-y-auto px-4 py-12 space-y-2">
                {currentTrack.lyrics.map((line, i) => {
                  const active = i === activeLyricIndex;
                  const past = activeLyricIndex >= 0 && i < activeLyricIndex;
                  return (
                    <button
                      key={`${line.time}-${i}`}
                      ref={active ? activeLyricRef : null}
                      type="button"
                      onClick={() => onSeek(line.time)}
                      className={cn(
                        'w-full text-left px-2.5 py-2 rounded-lg transition-all duration-200 flex items-baseline gap-3 group hover:bg-white/[0.04]',
                        active
                          ? 'text-zinc-50 scale-[1.01] origin-left'
                          : past
                            ? 'text-zinc-500 hover:text-zinc-300'
                            : 'text-zinc-400 hover:text-zinc-200'
                      )}
                      style={
                        active
                          ? {
                              backgroundColor: `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.12)`,
                            }
                          : undefined
                      }
                    >
                      <span className="font-mono text-[10px] tabular-nums text-zinc-600 group-hover:text-zinc-400 shrink-0 w-9">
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
            ) : (
              <div className="flex-1 flex flex-col items-center justify-center px-6 text-center">
                <FileText className="h-8 w-8 text-zinc-700 mb-3" strokeWidth={1.5} />
                <p className="text-sm font-medium text-zinc-300 mb-1">No synced lyrics</p>
                <p className="text-xs text-zinc-500 max-w-[220px] leading-relaxed">
                  Import a folder containing matching .lrc files or click Load .LRC above to attach lyrics manually.
                </p>
              </div>
            )}
          </div>
        )}

        {tab === 'equalizer' && (
          <div className="p-4 space-y-5">
            {/* Presets & power row */}
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-medium text-zinc-300">10-Band Parametric EQ</span>
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={onEqReset}
                    title="Reset to Flat"
                    className="flex items-center gap-1 h-7 px-2.5 rounded-md bg-zinc-900 border border-white/[0.06] text-[11px] text-zinc-300 hover:bg-zinc-800 transition-colors"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>Reset</span>
                  </button>
                  <button
                    type="button"
                    onClick={onEqBypassToggle}
                    className={cn(
                      'flex items-center gap-1 h-7 px-2.5 rounded-md border text-[11px] font-medium transition-colors',
                      eq.bypass
                        ? 'bg-zinc-900 border-white/[0.06] text-zinc-500 hover:text-zinc-300'
                        : 'bg-white/[0.08] border-white/[0.12] text-zinc-100'
                    )}
                  >
                    <Power className="h-3 w-3" />
                    <span>{eq.bypass ? 'Bypassed' : 'Active'}</span>
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap gap-1.5">
                {EQ_PRESETS.map((preset) => {
                  const active = eq.preset === preset.id;
                  return (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => onEqPresetChange(preset.id)}
                      className={cn(
                        'px-2.5 py-1.5 rounded-md text-xs transition-colors whitespace-nowrap shrink-0 border',
                        active
                          ? 'text-zinc-950 bg-zinc-100 border-zinc-100 font-medium'
                          : 'bg-zinc-900/80 border-white/[0.06] text-zinc-400 hover:text-zinc-100 hover:border-white/[0.14]'
                      )}
                    >
                      {preset.label}
                    </button>
                  );
                })}
              </div>
            </div>

            {/* Frequency response curve */}
            <div className="rounded-lg bg-zinc-900/60 border border-white/[0.06] px-2 py-2.5">
              <svg viewBox="0 0 300 64" className="w-full h-14 overflow-visible" aria-hidden="true">
                <line x1="10" y1="32" x2="290" y2="32" stroke="rgba(255,255,255,0.08)" strokeDasharray="3 3" />
                <path
                  d={eqCurvePath}
                  fill="none"
                  stroke={eq.bypass ? 'rgba(113,113,122,0.7)' : accentCss}
                  strokeWidth="2"
                  strokeLinecap="round"
                />
              </svg>
            </div>

            {/* Preamp slider */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-xs">
                <span className="text-zinc-400">Preamp</span>
                <span className="font-mono tabular-nums text-zinc-200">{formatDb(eq.preamp)} dB</span>
              </div>
              <div className="relative flex items-center h-5">
                <div className="absolute inset-x-0 h-1 rounded-full bg-zinc-800" />
                <div
                  className="absolute h-1 rounded-full"
                  style={{
                    backgroundColor: eq.bypass ? '#52525b' : accentCss,
                    left: eq.preamp >= 0 ? '50%' : `${((eq.preamp + 12) / 24) * 100}%`,
                    width: `${(Math.abs(eq.preamp) / 24) * 100}%`,
                  }}
                />
                <input
                  type="range"
                  min={-12}
                  max={12}
                  step={0.5}
                  value={eq.preamp}
                  onChange={(e) => onEqPreampChange(parseFloat(e.target.value))}
                  aria-label="Preamp gain in decibels"
                  className="sonora-range relative z-10 w-full"
                />
              </div>
            </div>

            {/* 10 vertical sliders */}
            <div className={cn('space-y-2', eq.bypass && 'opacity-50')}>
              <div className="flex items-center justify-between text-[11px] font-mono tabular-nums text-zinc-500">
                <span>+12 dB</span>
                <span>0 dB</span>
                <span>-12 dB</span>
              </div>
              <div className="grid grid-cols-10 gap-1 pt-1">
                {eq.bands.map((val, idx) => {
                  const pct = ((val + 12) / 24) * 100;
                  return (
                    <div key={EQ_LABELS[idx]} className="flex flex-col items-center gap-2">
                      <span className="font-mono text-[9px] tabular-nums text-zinc-400 h-3 leading-3">
                        {val === 0
                          ? '0'
                          : `${val > 0 ? '+' : ''}${Number.isInteger(val) ? val : val.toFixed(1)}`}
                      </span>
                      <div className="relative h-36 w-6 flex items-center justify-center">
                        <div className="w-1 h-full rounded-full bg-zinc-800 relative overflow-hidden">
                          <div
                            className="absolute inset-x-0 rounded-full transition-all duration-75"
                            style={{
                              backgroundColor: eq.bypass ? '#52525b' : accentCss,
                              bottom: val >= 0 ? '50%' : `${pct}%`,
                              height: `${(Math.abs(val) / 24) * 100}%`,
                            }}
                          />
                        </div>
                        <div
                          className="pointer-events-none absolute left-1/2 -translate-x-1/2 w-3.5 h-3.5 rounded-full bg-zinc-100 shadow-md border border-zinc-900"
                          style={{ bottom: `calc(${pct}% - 7px)` }}
                        />
                        <input
                          type="range"
                          min={-12}
                          max={12}
                          step={0.5}
                          value={val}
                          onChange={(e) => onEqBandChange(idx, parseFloat(e.target.value))}
                          aria-label={`${EQ_LABELS[idx]} Hz band`}
                          className="absolute opacity-0 cursor-pointer w-36 h-6 -rotate-90"
                        />
                      </div>
                      <span className="font-mono text-[10px] text-zinc-500">{EQ_LABELS[idx]}</span>
                    </div>
                  );
                })}
              </div>
              <p className="text-[11px] text-zinc-500 pt-1">
                Adjusting any band saves automatically to Custom preset in your browser.
              </p>
            </div>
          </div>
        )}

        {tab === 'queue' && (
          <div className="p-3 space-y-4">
            {currentTrack && (
              <div className="space-y-1.5">
                <p className="px-2 text-xs font-medium text-zinc-500">Now Playing</p>
                <div className="flex items-center gap-3 px-2 py-2 rounded-lg bg-white/[0.05]">
                  <CoverArt src={currentTrack.coverUrl} alt={currentTrack.title} size="sm" />
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-medium text-zinc-50 truncate">{currentTrack.title}</p>
                    <p className="text-xs text-zinc-400 truncate">
                      {currentTrack.artist} · {isPlaying ? 'Playing' : 'Paused'}
                    </p>
                  </div>
                  <span className="font-mono text-xs tabular-nums text-zinc-400 shrink-0">
                    {formatTime(currentTrack.duration)}
                  </span>
                </div>
              </div>
            )}

            <div className="space-y-1">
              <div className="flex items-center justify-between px-2">
                <p className="text-xs font-medium text-zinc-500">Up Next</p>
                <span className="font-mono text-[11px] tabular-nums text-zinc-500">
                  {upNext.length}
                </span>
              </div>
              {upNext.length === 0 ? (
                <div className="px-2 py-8 text-center">
                  <p className="text-xs text-zinc-500">
                    {currentTrack
                      ? 'No other tracks queued.'
                      : 'Queue is empty. Import or play a track to build your listening queue.'}
                  </p>
                </div>
              ) : (
                upNext.map((track) => (
                  <div
                    key={track.id}
                    className="group flex items-center gap-2.5 px-2 py-1.5 rounded-lg transition-colors hover:bg-white/[0.04]"
                  >
                    <button
                      type="button"
                      onClick={() => onPlayTrack(track.id)}
                      className="flex items-center gap-2.5 flex-1 min-w-0 text-left"
                    >
                      <CoverArt src={track.coverUrl} alt={track.title} size="xs" />
                      <div className="min-w-0 flex-1">
                        <p className="text-xs truncate text-zinc-200">{track.title}</p>
                        <p className="text-[11px] text-zinc-500 truncate">{track.artist}</p>
                      </div>
                    </button>
                    <span className="font-mono text-[11px] tabular-nums text-zinc-500 shrink-0 group-hover:hidden">
                      {formatTime(track.duration)}
                    </span>
                    <button
                      type="button"
                      onClick={() => onRemoveFromQueue(track.id)}
                      aria-label={`Remove ${track.title} from queue`}
                      className="hidden group-hover:flex p-1.5 rounded-md text-zinc-400 hover:text-rose-400 hover:bg-white/[0.08]"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                    </button>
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
      {/* Desktop collapsible panel */}
      <aside className="hidden xl:block w-80 2xl:w-[344px] shrink-0 h-full">{panelBody}</aside>

      {/* Mobile/Tablet overlay drawer */}
      <div className="fixed inset-0 z-50 xl:hidden flex justify-end">
        <div
          className="fixed inset-0 bg-black/65 backdrop-blur-sm"
          onClick={onClose}
          aria-hidden="true"
        />
        <aside className="relative w-full max-w-[360px] h-full shadow-2xl">{panelBody}</aside>
      </div>
    </>
  );
}
