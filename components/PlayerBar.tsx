'use client';

import type { RefObject } from 'react';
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
} from 'lucide-react';
import { useAudioTime } from '@/hooks/use-audio-time';
import { formatTime } from '@/lib/constants';
import type { DominantColor, RepeatMode, Track } from '@/lib/types';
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
}: PlayerBarProps) {
  const rawTime = useAudioTime(audioRef, Boolean(currentTrack));
  const currentTime = currentTrack ? rawTime : 0;
  const effectiveDuration = duration > 0 ? duration : currentTrack?.duration ?? 0;
  const progressPct =
    effectiveDuration > 0 ? Math.min(100, Math.max(0, (currentTime / effectiveDuration) * 100)) : 0;
  const effectiveVolume = muted ? 0 : volume;
  const accentCss = `rgb(${accent.r}, ${accent.g}, ${accent.b})`;

  const VolumeIcon = effectiveVolume === 0 ? VolumeX : effectiveVolume < 0.5 ? Volume1 : Volume2;

  return (
    <footer
      className="relative z-30 shrink-0 border-t border-white/[0.08] bg-zinc-950/90 backdrop-blur-2xl"
      style={{
        backgroundImage: `linear-gradient(90deg, rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.14) 0%, rgba(9, 9, 11, 0) 42%, rgba(${accent.r}, ${accent.g}, ${accent.b}, 0.06) 100%)`,
      }}
    >
      {/* Mobile slim progress scrub bar pinned at top edge */}
      <div className="sm:hidden relative h-1 w-full bg-zinc-800/80">
        <div
          className="absolute inset-y-0 left-0"
          style={{ width: `${progressPct}%`, backgroundColor: accentCss }}
        />
        <input
          type="range"
          min={0}
          max={effectiveDuration || 1}
          step={0.1}
          value={Math.min(currentTime, effectiveDuration || 1)}
          onChange={(e) => onSeek(parseFloat(e.target.value))}
          disabled={!currentTrack}
          aria-label="Seek track position"
          className="absolute -inset-y-2 inset-x-0 w-full opacity-0 cursor-pointer"
        />
      </div>

      <div className="h-[72px] sm:h-[84px] px-3 sm:px-5 grid grid-cols-[1fr_auto] sm:grid-cols-[minmax(0,1fr)_minmax(0,1.6fr)_minmax(0,1fr)] items-center gap-3 sm:gap-4">
        {/* Left: Cover art + track metadata */}
        <div className="flex items-center gap-3 min-w-0">
          <CoverArt src={currentTrack?.coverUrl} alt={currentTrack?.title ?? 'No track'} size="md" />
          <div className="min-w-0 flex-1">
            <p className="text-sm font-medium text-zinc-50 truncate leading-tight">
              {currentTrack ? currentTrack.title : 'Nothing playing'}
            </p>
            <p className="text-xs text-zinc-400 truncate mt-0.5 flex items-center gap-1.5">
              <span className="truncate">{currentTrack ? currentTrack.artist : 'Import local audio or load demo'}</span>
              {currentTrack && (
                <>
                  <span aria-hidden="true" className="text-zinc-600 hidden sm:inline">·</span>
                  <span className="font-mono text-[10px] text-zinc-500 hidden sm:inline shrink-0">
                    {currentTrack.format}
                  </span>
                </>
              )}
            </p>
          </div>
          {currentTrack && (
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={cn(
                'hidden sm:flex p-2 rounded-lg transition-colors shrink-0 focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                isFavorite ? 'text-rose-400 hover:bg-white/[0.06]' : 'text-zinc-500 hover:text-zinc-200 hover:bg-white/[0.06]'
              )}
            >
              <Heart className={cn('h-4 w-4', isFavorite && 'fill-current')} />
            </button>
          )}
        </div>

        {/* Center: Transport controls + desktop seekbar */}
        <div className="flex flex-col items-center gap-1.5 min-w-0">
          <div className="flex items-center gap-1 sm:gap-2.5">
            <button
              type="button"
              onClick={onToggleShuffle}
              aria-label="Toggle shuffle"
              className={cn(
                'hidden sm:flex p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                shuffle ? 'text-zinc-50' : 'text-zinc-500 hover:text-zinc-200'
              )}
              style={shuffle ? { color: accentCss } : undefined}
            >
              <Shuffle className="h-4 w-4" />
            </button>

            <button
              type="button"
              onClick={onPrev}
              disabled={!currentTrack}
              aria-label="Previous track"
              className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-35 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
            >
              <SkipBack className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" />
            </button>

            <button
              type="button"
              onClick={onTogglePlay}
              disabled={!currentTrack}
              aria-label={isPlaying ? 'Pause' : 'Play'}
              className="h-10 w-10 sm:h-10 sm:w-10 rounded-full bg-zinc-50 text-zinc-950 flex items-center justify-center hover:bg-white active:scale-95 disabled:opacity-35 disabled:cursor-not-allowed transition-all shadow-lg focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-zinc-400"
            >
              {isPlaying ? (
                <Pause className="h-4 w-4 fill-current" />
              ) : (
                <Play className="h-4 w-4 fill-current ml-0.5" />
              )}
            </button>

            <button
              type="button"
              onClick={onNext}
              disabled={!currentTrack}
              aria-label="Next track"
              className="p-2 rounded-lg text-zinc-300 hover:text-white hover:bg-white/[0.06] disabled:opacity-35 disabled:cursor-not-allowed transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
            >
              <SkipForward className="h-4 w-4 sm:h-[18px] sm:w-[18px] fill-current" />
            </button>

            <button
              type="button"
              onClick={onCycleRepeat}
              aria-label={`Repeat mode: ${repeat}`}
              className={cn(
                'hidden sm:flex p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
                repeat !== 'off' ? 'text-zinc-50' : 'text-zinc-500 hover:text-zinc-200'
              )}
              style={repeat !== 'off' ? { color: accentCss } : undefined}
            >
              {repeat === 'one' ? <Repeat1 className="h-4 w-4" /> : <Repeat className="h-4 w-4" />}
            </button>

            {/* Mobile right panel quick access */}
            <button
              type="button"
              onClick={onToggleRightPanel}
              aria-label="Toggle lyrics, equalizer, and queue"
              className={cn(
                'sm:hidden p-2 rounded-lg transition-colors',
                rightPanelOpen ? 'text-zinc-50 bg-white/[0.08]' : 'text-zinc-400 hover:text-zinc-100'
              )}
            >
              <PanelRight className="h-4 w-4" />
            </button>
          </div>

          {/* Desktop interactive seekbar */}
          <div className="hidden sm:flex items-center gap-2.5 w-full max-w-[520px]">
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 w-9 text-right shrink-0">
              {formatTime(currentTime)}
            </span>
            <div className="relative flex-1 flex items-center h-4">
              <div className="absolute inset-x-0 h-1 rounded-full bg-zinc-800" />
              <div
                className="absolute left-0 h-1 rounded-full"
                style={{ width: `${progressPct}%`, backgroundColor: accentCss }}
              />
              <input
                type="range"
                min={0}
                max={effectiveDuration || 1}
                step={0.1}
                value={Math.min(currentTime, effectiveDuration || 1)}
                onChange={(e) => onSeek(parseFloat(e.target.value))}
                disabled={!currentTrack}
                aria-label="Seek track position"
                className="sonora-range relative z-10 w-full disabled:cursor-not-allowed"
              />
            </div>
            <span className="font-mono text-[11px] tabular-nums text-zinc-400 w-9 shrink-0">
              {formatTime(effectiveDuration)}
            </span>
          </div>
        </div>

        {/* Right: Visualizer, Panel toggle & Volume */}
        <div className="hidden sm:flex items-center justify-end gap-1.5 min-w-0">
          <button
            type="button"
            onClick={onToggleVisualizer}
            aria-label={showVisualizer ? 'Hide visualizer' : 'Show visualizer'}
            title="Toggle visualizer"
            className={cn(
              'p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
              showVisualizer
                ? 'bg-white/[0.08] text-zinc-50'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
            )}
            style={showVisualizer ? { color: accentCss } : undefined}
          >
            <AudioWaveform className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onToggleRightPanel}
            aria-label={rightPanelOpen ? 'Collapse side panel' : 'Open side panel'}
            title="Lyrics, Equalizer & Queue"
            className={cn(
              'p-2 rounded-lg transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400',
              rightPanelOpen
                ? 'bg-white/[0.08] text-zinc-50'
                : 'text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06]'
            )}
          >
            <PanelRight className="h-4 w-4" />
          </button>

          <div className="flex items-center gap-1.5 ml-1">
            <button
              type="button"
              onClick={onToggleMute}
              aria-label={muted ? 'Unmute' : 'Mute'}
              className="p-2 rounded-lg text-zinc-400 hover:text-zinc-100 hover:bg-white/[0.06] transition-colors focus-visible:outline-none focus-visible:ring-1 focus-visible:ring-zinc-400"
            >
              <VolumeIcon className="h-4 w-4" />
            </button>
            <div className="relative w-20 lg:w-24 flex items-center h-4">
              <div className="absolute inset-x-0 h-1 rounded-full bg-zinc-800" />
              <div
                className="absolute left-0 h-1 rounded-full bg-zinc-200"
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

      {/* Mobile compact utility strip */}
      <div className="sm:hidden flex items-center justify-between gap-2 px-3 py-1.5 border-t border-white/[0.05]">
        <span className="font-mono text-[10px] tabular-nums text-zinc-400 shrink-0">
          {formatTime(currentTime)} / {formatTime(effectiveDuration)}
        </span>
        <div className="flex items-center gap-0.5">
          {currentTrack && (
            <button
              type="button"
              onClick={onToggleFavorite}
              aria-label={isFavorite ? 'Remove from favorites' : 'Add to favorites'}
              className={cn(
                'p-1.5 rounded-md transition-colors',
                isFavorite ? 'text-rose-400' : 'text-zinc-500 hover:text-zinc-200'
              )}
            >
              <Heart className={cn('h-3.5 w-3.5', isFavorite && 'fill-current')} />
            </button>
          )}
          <button
            type="button"
            onClick={onToggleShuffle}
            aria-label="Toggle shuffle"
            className={cn('p-1.5 rounded-md transition-colors', shuffle ? 'text-zinc-50' : 'text-zinc-500')}
            style={shuffle ? { color: accentCss } : undefined}
          >
            <Shuffle className="h-3.5 w-3.5" />
          </button>
          <button
            type="button"
            onClick={onCycleRepeat}
            aria-label={`Repeat mode: ${repeat}`}
            className={cn('p-1.5 rounded-md transition-colors', repeat !== 'off' ? 'text-zinc-50' : 'text-zinc-500')}
            style={repeat !== 'off' ? { color: accentCss } : undefined}
          >
            {repeat === 'one' ? <Repeat1 className="h-3.5 w-3.5" /> : <Repeat className="h-3.5 w-3.5" />}
          </button>
          <button
            type="button"
            onClick={onToggleMute}
            aria-label={muted ? 'Unmute' : 'Mute'}
            className="p-1.5 rounded-md text-zinc-400"
          >
            <VolumeIcon className="h-3.5 w-3.5" />
          </button>
          <div className="relative w-14 flex items-center h-4">
            <div className="absolute inset-x-0 h-1 rounded-full bg-zinc-800" />
            <div
              className="absolute left-0 h-1 rounded-full bg-zinc-200"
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
    </footer>
  );
}
