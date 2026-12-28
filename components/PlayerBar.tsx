'use client';

import { useRef, useState, type RefObject } from 'react';
import {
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
  AudioWaveform,
  PanelRight,
  Moon,
} from 'lucide-react';
import { useAudioTime } from '@/hooks/use-audio-time';
import { formatTime } from '@/lib/constants';
import { getCopy } from '@/lib/i18n';
import type { DominantColor, Language, RepeatMode, Track } from '@/lib/types';
import { CoverArt } from './CoverArt';
import { cn } from '@/lib/utils';

interface PlayerBarProps {
  currentTrack: Track | null;
  isPlaying: boolean;
  audioRef: RefObject<HTMLAudioElement | null>;
  duration: number;
  volume: number;
  muted: boolean;
  shuffle: boolean;
  repeat: RepeatMode;
  isFavorite: boolean;
  showVisualizer: boolean;
  rightPanelOpen: boolean;
  accent: DominantColor;
  onTogglePlay: () => void;
  onPrev: () => void;
  onNext: () => void;
  onSeek: (time: number) => void;
  onVolumeChange: (vol: number) => void;
  onToggleMute: () => void;
  onToggleShuffle: () => void;
  onCycleRepeat: () => void;
  onToggleFavorite: () => void;
  onToggleVisualizer: () => void;
  onToggleRightPanel: () => void;
  onOpenNowPlaying: () => void;
  sleepLabel: string | null;
  onToggleSleepMenu: () => void;
  sleepMenuOpen: boolean;
  language: Language;
}

export function PlayerBar({
  currentTrack,
  isPlaying,
  audioRef,
  duration,
  volume,
  muted,
  shuffle,
  repeat,
  isFavorite,
  showVisualizer,
  rightPanelOpen,
  accent,
  onTogglePlay,
  onPrev,
  onNext,
  onSeek,
  onVolumeChange,
  onToggleMute,
  onToggleShuffle,
  onCycleRepeat,
  onToggleFavorite,
  onToggleVisualizer,
  onToggleRightPanel,
  onOpenNowPlaying,
  sleepLabel,
  onToggleSleepMenu,
  sleepMenuOpen,
  language,
}: PlayerBarProps) {
  const t = getCopy(language);
  const rawTime = useAudioTime(audioRef, Boolean(currentTrack));
  const [scrubState, setScrubState] = useState<{ trackId: string; time: number } | null>(null);
  const isScrubbingRef = useRef(false);
  const scrubValueRef = useRef<number | null>(null);

  const currentTime = currentTrack ? rawTime : 0;
  const displayedTime =
    currentTrack && scrubState && scrubState.trackId === currentTrack.id
      ? scrubState.time
      : currentTime;
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration ?? 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (displayedTime / effectiveDuration) * 100)) : 0;

  const commitScrub = () => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    const target = scrubValueRef.current;
    scrubValueRef.current = null;
    setScrubState(null);
    if (target !== null) onSeek(target);
  };
  const effectiveVolume = muted ? 0 : volume;
  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;

  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  return (
    <footer className="relative z-30 shrink-0 border-t border-[rgba(243,239,230,0.1)] bg-[#141412]">
      {/* Mobile scrub bar with generous 44px touch target over a 4px visual track */}
      <div className="sm:hidden relative h-1 w-full bg-[#262521]">
        <div
          className="absolute inset-y-0 left-0"
          style={{ width: `${progressPct}%`, backgroundColor: accentCss }}
        />
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.1}
          value={Math.min(displayedTime, effectiveDuration || 1)}
          onPointerDown={(e) => {
            isScrubbingRef.current = true;
            scrubValueRef.current = null;
            try {
              e.currentTarget.setPointerCapture(e.pointerId);
            } catch {
              /* no-op: some browsers do not support pointer capture */
            }
          }}
          onChange={(e) => {
            if (!currentTrack) return;
            const val = parseFloat(e.target.value);
            if (isScrubbingRef.current) {
              scrubValueRef.current = val;
              setScrubState({ trackId: currentTrack.id, time: val });
            } else {
              onSeek(val);
            }
          }}
          onPointerUp={commitScrub}
          onPointerCancel={commitScrub}
          onLostPointerCapture={commitScrub}
          onBlur={commitScrub}
          disabled={!currentTrack}
          aria-label="Seek track position"
          className="absolute -inset-y-5 inset-x-0 w-full opacity-0 cursor-pointer disabled:cursor-not-allowed touch-none"
        />
      </div>

      <div className="h-[72px] sm:h-[84px] px-3 sm:px-5 grid grid-cols-[minmax(0,1fr)_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] items-center gap-2 sm:gap-4">
        <div className="flex items-center gap-2 min-w-0">
          <button
            type="button"
            disabled={!currentTrack}
            onClick={onOpenNowPlaying}
            aria-label={currentTrack ? `Open now playing for ${currentTrack.title}` : 'No track playing'}
            className="flex items-center gap-3 min-w-0 flex-1 text-left rounded-md disabled:cursor-default focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <CoverArt src={currentTrack?.coverUrl} alt={currentTrack?.title ?? 'No track'} size="md" />
            <div className="min-w-0 flex-1">
              <p className="text-sm font-medium text-[#f3efe6] truncate leading-tight">
                {currentTrack ? currentTrack.title : t.nothingPlaying}
              </p>
              <p className="text-xs text-[#b8b1a6] truncate mt-0.5 flex items-center gap-1.5">
                <span className="truncate">
                  {currentTrack ? currentTrack.artist : t.importLocalAudio}
                </span>
                {currentTrack && (
                  <>
                    <span aria-hidden="true" className="text-[#9e978c] hidden sm:inline">·</span>
                    <span className="font-mono text-[10px] text-[#9e978c] hidden sm:inline shrink-0">
                      {currentTrack.format}
                    </span>
                  </>
                )}
              </p>
            </div>
          </button>
          {currentTrack && (
            <button
              type="button"
              aria-pressed={isFavorite}
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={cn(
                'hidden sm:flex p-2 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                isFavorite
                  ? 'text-rose-300 hover:bg-[#1c1b18]'
                  : 'text-[#9e978c] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
              )}
            >
              <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} aria-hidden="true" />
            </button>
          )}
        </div>

        <div className="flex flex-col items-center gap-1.5 min-w-0">
          <div className="flex items-center gap-0.5 sm:gap-2">
            <button
              type="button"
              aria-pressed={shuffle}
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              className={cn(
                'hidden sm:flex p-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 hover:bg-[#1c1b18]',
                shuffle ? 'text-[#f3efe6]' : 'text-[#9e978c] hover:text-[#f3efe6]'
              )}
              style={shuffle ? { color: accentCss } : undefined}
            >
              <Shuffle className="h-4 w-4" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-2 flex items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#1c1b18] disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
            >
              <SkipBack className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:h-10 sm:w-10 rounded-full bg-[#f3efe6] text-[#0e0e0d] flex items-center justify-center hover:bg-white active:scale-95 disabled:opacity-35 transition-all focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6] focus-visible:ring-offset-2 focus-visible:ring-offset-[#141412]"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" aria-hidden="true" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-2 flex items-center justify-center rounded-md text-[#f3efe6] hover:bg-[#1c1b18] disabled:opacity-35 transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
            >
              <SkipForward className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" aria-hidden="true" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeat}`}
              className={cn(
                'hidden sm:flex p-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 hover:bg-[#1c1b18]',
                repeat !== 'off' ? 'text-[#f3efe6]' : 'text-[#9e978c] hover:text-[#f3efe6]'
              )}
              style={repeat !== 'off' ? { color: accentCss } : undefined}
            >
              {repeat === 'one' ? (
                <Repeat1 className="h-4 w-4" aria-hidden="true" />
              ) : (
                <Repeat className="h-4 w-4" aria-hidden="true" />
              )}
            </button>

            <button
              type="button"
              aria-pressed={rightPanelOpen}
              onClick={onToggleRightPanel}
              aria-label="Toggle lyrics, equalizer, and queue"
              className={cn(
                'sm:hidden min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                rightPanelOpen
                  ? 'text-[#f3efe6] bg-[#22211d]'
                  : 'text-[#b8b1a6] hover:text-[#f3efe6]'
              )}
            >
              <PanelRight className="h-4 w-4" aria-hidden="true" />
            </button>
          </div>

          <div className="hidden sm:flex items-center gap-2.5 w-full max-w-[520px]">
            <span className="font-mono text-[11px] tabular-nums text-[#b8b1a6] w-9 text-right shrink-0">
              {formatTime(displayedTime)}
            </span>
            <div className="relative flex-1 flex items-center h-4">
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
                  isScrubbingRef.current = true;
                  scrubValueRef.current = null;
                  try {
                    e.currentTarget.setPointerCapture(e.pointerId);
                  } catch {
                    /* no-op: some browsers do not support pointer capture */
                  }
                }}
                onChange={(e) => {
                  if (!currentTrack) return;
                  const val = parseFloat(e.target.value);
                  if (isScrubbingRef.current) {
                    scrubValueRef.current = val;
                    setScrubState({ trackId: currentTrack.id, time: val });
                  } else {
                    onSeek(val);
                  }
                }}
                onPointerUp={commitScrub}
                onPointerCancel={commitScrub}
                onLostPointerCapture={commitScrub}
                onBlur={commitScrub}
                disabled={!currentTrack}
                aria-label="Seek track position"
                className="sonora-range relative z-10 w-full touch-none"
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-[#b8b1a6] w-9 shrink-0">
              {formatTime(effectiveDuration)}
            </span>
          </div>
        </div>

        <div className="hidden sm:flex items-center justify-end gap-1 min-w-0">
          <button
            type="button"
            aria-pressed={Boolean(sleepLabel)}
            aria-expanded={sleepMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSleepMenu();
            }}
            aria-label={sleepLabel ? `Sleep timer: ${sleepLabel}` : 'Sleep timer'}
            title="Sleep timer"
            className={cn(
              'flex items-center gap-1 px-2 py-2 rounded-md transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              sleepLabel
                ? 'bg-[#22211d] text-[#f3efe6]'
                : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
            )}
            style={sleepLabel ? { color: accentCss } : undefined}
          >
            <Moon className="h-4 w-4" aria-hidden="true" />
            {sleepLabel && (
              <span className="font-mono text-[10px] tabular-nums">{sleepLabel}</span>
            )}
          </button>

          <button
            type="button"
            aria-pressed={showVisualizer}
            onClick={onToggleVisualizer}
            aria-label={showVisualizer ? 'Hide visualizer' : 'Show visualizer'}
            title="Toggle visualizer"
            className={cn(
              'p-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              showVisualizer
                ? 'bg-[#22211d] text-[#f3efe6]'
                : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
            )}
            style={showVisualizer ? { color: accentCss } : undefined}
          >
            <AudioWaveform className="h-4 w-4" aria-hidden="true" />
          </button>

          <button
            type="button"
            aria-pressed={rightPanelOpen}
            onClick={onToggleRightPanel}
            aria-label={rightPanelOpen ? 'Collapse side panel' : 'Open side panel'}
            title="Lyrics, Equalizer, and Queue"
            className={cn(
              'p-2 rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              rightPanelOpen
                ? 'bg-[#22211d] text-[#f3efe6]'
                : 'text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18]'
            )}
          >
            <PanelRight className="h-4 w-4" aria-hidden="true" />
          </button>

          <div className="flex items-center gap-1.5 ml-1">
            <button
              type="button"
              aria-pressed={muted}
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-2 rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
            >
              <VolumeIcon className="h-4 w-4" aria-hidden="true" />
            </button>
            <div className="relative w-20 lg:w-24 flex items-center h-4">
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
          </div>
        </div>
      </div>

      {/* Mobile utility strip with 44px touch targets and zero horizontal overflow */}
      <div className="sm:hidden flex items-center justify-between gap-1 px-2 border-t border-[rgba(243,239,230,0.06)]">
        <span className="font-mono text-[10px] tabular-nums text-[#b8b1a6] pl-1 shrink-0">
          {formatTime(currentTime)}/{formatTime(effectiveDuration)}
        </span>
        <div className="flex items-center">
          {currentTrack && (
            <button
              type="button"
              aria-pressed={isFavorite}
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={cn(
                'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
                isFavorite ? 'text-rose-300' : 'text-[#9e978c]'
              )}
            >
              <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} aria-hidden="true" />
            </button>
          )}
          <button
            type="button"
            aria-pressed={shuffle}
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              shuffle ? 'text-[#f3efe6]' : 'text-[#9e978c]'
            )}
            style={shuffle ? { color: accentCss } : undefined}
          >
            <Shuffle className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              repeat !== 'off' ? 'text-[#f3efe6]' : 'text-[#9e978c]'
            )}
            style={repeat !== 'off' ? { color: accentCss } : undefined}
          >
            {repeat === 'one' ? (
              <Repeat1 className="h-4 w-4" aria-hidden="true" />
            ) : (
              <Repeat className="h-4 w-4" aria-hidden="true" />
            )}
          </button>
          <button
            type="button"
            aria-pressed={Boolean(sleepLabel)}
            aria-expanded={sleepMenuOpen}
            onClick={(e) => {
              e.stopPropagation();
              onToggleSleepMenu();
            }}
            aria-label={sleepLabel ? `Sleep timer: ${sleepLabel}` : 'Sleep timer'}
            className={cn(
              'min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70',
              sleepLabel ? 'text-[#f3efe6]' : 'text-[#9e978c]'
            )}
            style={sleepLabel ? { color: accentCss } : undefined}
          >
            <Moon className="h-4 w-4" aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-pressed={muted}
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-md text-[#b8b1a6] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <VolumeIcon className="h-4 w-4" aria-hidden="true" />
          </button>
        </div>
      </div>
    </footer>
  );
}
