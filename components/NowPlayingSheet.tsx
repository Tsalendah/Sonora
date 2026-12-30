'use client';

import { useEffect, useMemo, useRef, useState, type PointerEvent as ReactPointerEvent, type RefObject } from 'react';
import {
  ChevronDown,
  Play,
  Pause,
  SkipBack,
  SkipForward,
  Shuffle,
  Repeat,
  Repeat1,
  Heart,
  Volume2,
  Volume1,
  VolumeX,
  FileText,
  SlidersHorizontal,
  ListEnd,
  Moon,
  X,
} from 'lucide-react';
import { useScrubSeek } from '@/hooks/use-scrub-seek';
import { formatTime } from '@/lib/constants';
import { getCopy } from '@/lib/i18n';
import type { DominantColor, Language, RepeatMode, RightTab, Track } from '@/lib/types';
import { CoverArt } from './CoverArt';
import { cn } from '@/lib/utils';

interface NowPlayingSheetProps {
  open: boolean;
  onClose: () => void;
  currentTrack: Track | null;
  isPlaying: boolean;
  audioRef: RefObject<HTMLAudioElement | null>;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  isFavorite: boolean;
  accent: DominantColor;
  sleepLabel: string | null;
  lyricOffset?: number;
  fetchingLyrics?: boolean;
  onFetchOnlineLyrics?: () => void;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onOpenPanelTab: (tab: RightTab) => void;
  onToggleSleepMenu: () => void;
  language: Language;
}

export function NowPlayingSheet({
  open,
  onClose,
  currentTrack,
  isPlaying,
  audioRef,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  isFavorite,
  accent,
  sleepLabel,
  lyricOffset = 0,
  fetchingLyrics = false,
  onFetchOnlineLyrics,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onOpenPanelTab,
  onToggleSleepMenu,
  language,
}: NowPlayingSheetProps) {
  const t = getCopy(language);
  const { rawTime, displayedTime, startScrub, updateScrub, commitScrub } = useScrubSeek(
    audioRef,
    currentTrack?.id ?? null,
    open && Boolean(currentTrack),
    onSeek,
  );
  const [showLyrics, setShowLyrics] = useState(false);
  const [dragOffsetX, setDragOffsetX] = useState(0);
  const swipeStartRef = useRef<{ x: number; y: number; id: number } | null>(null);
  const activeLyricRef = useRef<HTMLButtonElement | null>(null);

  const activeLyricIndex = useMemo(() => {
    const lyrics = currentTrack?.lyrics;
    if (!lyrics || lyrics.length === 0) return -1;
    let idx = -1;
    for (let i = 0; i < lyrics.length; i++) {
      if (rawTime + lyricOffset + 0.08 >= lyrics[i].time) {
        idx = i;
      } else {
        break;
      }
    }
    return idx;
  }, [currentTrack?.lyrics, rawTime, lyricOffset]);

  useEffect(() => {
    if (!open || !showLyrics) return;
    activeLyricRef.current?.scrollIntoView({ block: 'center', behavior: 'smooth' });
  }, [activeLyricIndex, open, showLyrics]);

  if (!open || !currentTrack) return null;

  const effectiveDuration = duration > 0 ? duration : currentTrack.duration ?? 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (displayedTime / effectiveDuration) * 100)) : 0;

  const effectiveVolume = muted ? 0 : volume;
  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;
  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  const isHiRes =
    currentTrack.format === 'FLAC' ||
    currentTrack.format === 'WAV' ||
    Boolean(currentTrack.sampleRate && currentTrack.sampleRate > 48000);

  const techLine = [
    currentTrack.format,
    currentTrack.sampleRate && currentTrack.sampleRate > 0
      ? `${(currentTrack.sampleRate / 1000).toFixed(currentTrack.sampleRate % 1000 === 0 ? 0 : 1)} kHz`
      : null,
    currentTrack.bitrate && currentTrack.bitrate > 0 ? `${currentTrack.bitrate} kbps` : null,
  ]
    .filter(Boolean)
    .join(' · ');

  const handleCoverPointerDown = (e: ReactPointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    swipeStartRef.current = { x: e.clientX, y: e.clientY, id: e.pointerId };
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {}
  };

  const handleCoverPointerMove = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    if (Math.abs(dx) > Math.abs(dy)) {
      setDragOffsetX(Math.max(-96, Math.min(96, dx * 0.65)));
    }
  };

  const finishCoverSwipe = (e: ReactPointerEvent<HTMLDivElement>) => {
    const start = swipeStartRef.current;
    if (!start || start.id !== e.pointerId) return;
    const dx = e.clientX - start.x;
    const dy = e.clientY - start.y;
    swipeStartRef.current = null;
    setDragOffsetX(0);
    if (Math.abs(dx) >= 56 && Math.abs(dx) > Math.abs(dy) * 1.4) {
      if (dx < 0) onNext();
      else onPrev();
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 flex flex-col bg-[#0e0e0d] text-[#f3efe6] overflow-y-auto"
      role="dialog"
      aria-modal="true"
      aria-label="Now playing"
    >
      {/* Top bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 sm:px-6 py-3 border-b border-[rgba(243,239,230,0.08)] bg-[#141412]">
        <button
          type="button"
          onClick={onClose}
          aria-label="Close now playing"
          className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
        >
          <ChevronDown className="h-5 w-5" aria-hidden="true" />
        </button>

        <div className="text-center min-w-0">
          <p className="text-xs font-medium text-[#f3efe6] leading-tight">{t.nowPlaying}</p>
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            aria-pressed={showLyrics}
            onClick={() => setShowLyrics((v) => !v)}
            aria-label={showLyrics ? 'Show cover art' : 'Show lyrics'}
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              showLyrics
                ? 'bg-[#22211d] text-[#f3efe6]'
                : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
            )}
          >
            <FileText className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenPanelTab('equalizer')}
            aria-label={t.equalizer}
            title={t.equalizer}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <SlidersHorizontal className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={() => onOpenPanelTab('queue')}
            aria-label={t.queue}
            title={t.queue}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <ListEnd className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Main body */}
      <div className="flex-1 flex flex-col lg:grid lg:grid-cols-[minmax(0,1fr)_minmax(0,1fr)] items-center justify-center px-6 lg:px-10 py-6 sm:py-10 gap-6 lg:gap-14 max-w-md lg:max-w-5xl w-full mx-auto">
        {/* Artwork (stays visible on desktop even while lyrics are open) */}
        <div
          onPointerDown={handleCoverPointerDown}
          onPointerMove={handleCoverPointerMove}
          onPointerUp={finishCoverSwipe}
          onPointerCancel={finishCoverSwipe}
          className={cn(
            'w-full max-w-[260px] sm:max-w-[300px] lg:max-w-[400px] aspect-square mx-auto touch-pan-y select-none cursor-grab active:cursor-grabbing',
            showLyrics && 'hidden lg:block'
          )}
        >
          <div
            className="w-full h-full"
            style={{
              transform: `translateX(${dragOffsetX}px)`,
              opacity: dragOffsetX === 0 ? 1 : Math.max(0.65, 1 - Math.abs(dragOffsetX) / 220),
              transition: dragOffsetX === 0 ? 'transform 180ms ease-out, opacity 180ms ease-out' : 'none',
            }}
          >
            <CoverArt
              src={currentTrack.coverUrl}
              alt={currentTrack.title}
              size="lg"
              className="w-full h-full rounded-lg lg:rounded-xl border-[rgba(243,239,230,0.12)] lg:shadow-2xl pointer-events-none"
            />
          </div>
        </div>

        {/* Right column on desktop: optional lyrics + track details + controls */}
        <div className="w-full flex flex-col gap-6 lg:gap-5">
          {showLyrics && (
            <div className="allow-select w-full h-[260px] sm:h-[300px] lg:h-[260px] rounded-lg bg-[#141412] border border-[rgba(243,239,230,0.08)] flex flex-col overflow-hidden">
              <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-2 border-b border-[rgba(243,239,230,0.06)] bg-[#11110f]">
                <span className="font-mono text-[11px] text-[#9e978c] truncate">
                  {currentTrack.lyrics && currentTrack.lyrics.length > 0
                    ? t.syncedLyricsTag
                    : currentTrack.plainLyrics
                      ? t.plainLyricsLabel
                      : t.lyrics}
                </span>
                <button
                  type="button"
                  onClick={() => setShowLyrics(false)}
                  aria-label={t.close}
                  className="min-h-[36px] min-w-[36px] sm:min-h-[28px] sm:min-w-[28px] -mr-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
                >
                  <X className="h-4 w-4 sm:h-3.5 sm:w-3.5" aria-hidden="true" />
                </button>
              </div>
              <div className="flex-1 min-h-0 overflow-y-auto px-4 py-4">
              {currentTrack.lyrics && currentTrack.lyrics.length > 0 ? (
                <div className="space-y-1.5">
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
                          'w-full text-left px-2.5 py-1.5 rounded-md border-l-2 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                          active
                            ? 'text-[#f3efe6] font-semibold'
                            : past
                              ? 'border-transparent text-[#9e978c] hover:text-[#f3efe6]'
                              : 'border-transparent text-[#b8b1a6] hover:text-[#f3efe6]'
                        )}
                        style={
                          active
                            ? {
                                borderLeftColor: accentCss,
                                backgroundColor: `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.14)`,
                              }
                            : undefined
                        }
                      >
                        <span className="text-sm leading-relaxed">{line.text}</span>
                      </button>
                    );
                  })}
                </div>
              ) : currentTrack.plainLyrics ? (
                <p className="whitespace-pre-line text-sm text-[#e3ddd2] leading-7">
                  {currentTrack.plainLyrics}
                </p>
              ) : (
                <div className="h-full flex flex-col items-center justify-center text-center gap-3">
                  <p className="text-xs text-[#9e978c]">{t.noLyricsLoaded}</p>
                  <button
                    type="button"
                    disabled={fetchingLyrics}
                    onClick={() => {
                      if (onFetchOnlineLyrics) {
                        onFetchOnlineLyrics();
                      } else {
                        setShowLyrics(false);
                        onOpenPanelTab('lyrics');
                      }
                    }}
                    className="min-h-[36px] px-3.5 rounded-md bg-[#f3efe6] text-[#0e0e0d] text-xs font-medium hover:bg-white disabled:opacity-50 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]"
                  >
                    {fetchingLyrics ? t.searching : t.searchOnline}
                  </button>
                </div>
              )}
              </div>
            </div>
          )}

        {/* Metadata + favorite */}
        <div className="w-full flex items-center justify-between gap-3">
          <div className="min-w-0 flex-1">
            <h2 className="font-[family-name:var(--font-display)] text-xl lg:text-3xl font-semibold text-[#f3efe6] truncate leading-snug tracking-tight">
              {currentTrack.title}
            </h2>
            <p className="text-sm lg:text-base text-[#b8b1a6] truncate mt-0.5">{currentTrack.artist}</p>
            <p className="text-xs text-[#9e978c] truncate mt-0.5">{currentTrack.album}</p>
            {techLine && (
              <span
                className={cn(
                  'inline-flex items-center mt-1.5 px-2 py-0.5 rounded-sm border font-mono text-[10px] tracking-wide uppercase tabular-nums',
                  isHiRes
                    ? 'bg-[#1a1916] border-[rgba(243,239,230,0.22)] text-[#f3efe6]'
                    : 'bg-[#141412] border-[rgba(243,239,230,0.1)] text-[#9e978c]'
                )}
                style={isHiRes ? { borderColor: `rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.55)` } : undefined}
              >
                {techLine}
              </span>
            )}
          </div>
          <button
            type="button"
            aria-pressed={isFavorite}
            onClick={onToggleFavorite}
            aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              isFavorite ? 'text-rose-300 bg-[#1c1b18]' : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
            )}
          >
            <Heart className={cn('h-5 w-5', isFavorite && 'fill-current')} aria-hidden="true" />
          </button>
        </div>

        {/* Seekbar */}
        <div className="w-full space-y-2">
          <div className="relative flex items-center h-6">
            <div className="absolute inset-x-0 h-1 rounded-full bg-[#262521]" />
            <div
              className="absolute left-0 h-1 rounded-full"
              style={{ width: `${progressPct}%`, backgroundColor: accentCss }}
            />
            <input
              type="range"
              min={0}
              max={effectiveDuration || 1}
              step={0.1}
              value={Math.min(displayedTime, effectiveDuration || 1)}
              onPointerDown={(e) => {
                try {
                  e.currentTarget.setPointerCapture(e.pointerId);
                } catch {}
                startScrub();
              }}
              onChange={(e) => {
                updateScrub(parseFloat(e.target.value));
              }}
              onPointerUp={commitScrub}
              onPointerCancel={commitScrub}
              onLostPointerCapture={commitScrub}
              onBlur={commitScrub}
              aria-label="Seek track position"
              className="sonora-range relative z-10 w-full touch-none"
            />
          </div>
          <div className="flex items-center justify-between font-mono text-xs tabular-nums text-[#b8b1a6]">
            <span>{formatTime(displayedTime)}</span>
            <span>{formatTime(effectiveDuration)}</span>
          </div>
        </div>

        {/* Transport controls */}
        <div className="w-full flex items-center justify-between gap-2">
          <button
            type="button"
            aria-pressed={shuffle}
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              shuffle ? 'text-[#f3efe6]' : 'text-[#9e978c] hover:text-[#f3efe6]'
            )}
            style={shuffle ? { color: accentCss } : undefined}
          >
            <Shuffle className="h-5 w-5" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onPrev}
            aria-label="Previous track"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <SkipBack className="h-6 w-6 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onTogglePlay}
            aria-label={isPlaying ? 'Pause' : 'Play'}
            className="h-14 w-14 rounded-full bg-[#f3efe6] text-[#0e0e0d] flex items-center justify-center hover:bg-white active:scale-95 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#0e0e0d]"
          >
            {isPlaying ? (
              <Pause className="h-6 w-6 fill-current" aria-hidden="true" />
            ) : (
              <Play className="h-6 w-6 fill-current ml-0.5" aria-hidden="true" />
            )}
          </button>

          <button
            type="button"
            onClick={onNext}
            aria-label="Next track"
            className="min-h-[48px] min-w-[48px] flex items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <SkipForward className="h-6 w-6 fill-current" aria-hidden="true" />
          </button>

          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              repeat !== 'off' ? 'text-[#f3efe6]' : 'text-[#9e978c] hover:text-[#f3efe6]'
            )}
            style={repeat !== 'off' ? { color: accentCss } : undefined}
          >
            {repeat === 'one' ? (
              <Repeat1 className="h-5 w-5" aria-hidden="true" />
            ) : (
              <Repeat className="h-5 w-5" aria-hidden="true" />
            )}
          </button>
        </div>

        {/* Volume and sleep timer */}
        <div className="w-full flex items-center gap-3 pt-2 border-t border-[rgba(243,239,230,0.08)]">
          <button
            type="button"
            aria-pressed={muted}
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <VolumeIcon className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="relative flex-1 flex items-center h-6">
            <div className="absolute inset-x-0 h-1 rounded-full bg-[#262521]" />
            <div
              className="absolute left-0 h-1 rounded-full bg-[#f3efe6]"
              style={{ width: `${effectiveVolume * 100}%` }}
            />
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={effectiveVolume}
              onChange={(e) => onVolumeChange(parseFloat(e.target.value))}
              aria-label="Volume"
              className="sonora-range relative z-10 w-full"
            />
          </div>

          <button
            type="button"
            aria-pressed={Boolean(sleepLabel)}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSleepMenu();
            }}
            aria-label={sleepLabel ? `Sleep timer active: ${sleepLabel}` : 'Sleep timer'}
            className={cn(
              'min-h-[44px] px-3 flex items-center gap-1.5 rounded-md border text-xs transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              sleepLabel
                ? 'bg-[#1c1b18] border-[rgba(243,239,230,0.18)] text-[#f3efe6]'
                : 'bg-[#141412] border-[rgba(243,239,230,0.08)] text-[#b8b1a6] hover:text-[#f3efe6]'
            )}
            style={sleepLabel ? { color: accentCss } : undefined}
          >
            <Moon className="h-3.5 w-3.5" aria-hidden="true" />
            <span className="font-mono tabular-nums">{sleepLabel ?? t.timer}</span>
          </button>
        </div>
        </div>
      </div>
    </div>
  );
}
