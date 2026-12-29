'use client';

import { useEffect, useRef, useState, type RefObject } from 'react';
import { useAudioTime } from './use-audio-time';

interface ScrubState {
  trackId: string;
  time: number;
}

const SEEK_FALLBACK_MS = 800;

/**
 * Shared seek-scrub logic for PlayerBar and NowPlayingSheet.
 *
 * During a drag we only record the target time; the actual seek fires once on
 * pointer release (guarded against double-fire from pointerup +
 * lostpointercapture/blur). The scrub position stays displayed until the audio
 * element confirms the seek via `seeked` (or a short fallback timeout if
 * `seeked` never fires), so the thumb never snaps back to the stale position.
 */
export function useScrubSeek(
  audioRef: RefObject<HTMLAudioElement | null>,
  currentTrackId: string | null,
  enabled: boolean,
  onSeek: (time: number) => void,
) {
  const rawTime = useAudioTime(audioRef, enabled);
  const [scrubState, setScrubState] = useState<ScrubState | null>(null);
  const isScrubbingRef = useRef(false);
  const scrubValueRef = useRef<number | null>(null);
  const pendingTrackIdRef = useRef<string | null>(null);
  const fallbackTimerRef = useRef<number | null>(null);

  const clearFallbackTimer = () => {
    if (fallbackTimerRef.current !== null) {
      window.clearTimeout(fallbackTimerRef.current);
      fallbackTimerRef.current = null;
    }
  };

  // Clear pending confirmation on track change or unmount.
  // Stale scrub display is ignored via the trackId check in displayedTime.
  useEffect(() => {
    pendingTrackIdRef.current = null;
    isScrubbingRef.current = false;
    scrubValueRef.current = null;
    return clearFallbackTimer;
  }, [currentTrackId]);

  // Release the held scrub position once the audio element confirms the seek.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onSeeked = () => {
      const pendingTrackId = pendingTrackIdRef.current;
      if (!pendingTrackId) return;
      pendingTrackIdRef.current = null;
      clearFallbackTimer();
      if (pendingTrackId === currentTrackId) {
        setScrubState(null);
      }
    };
    el.addEventListener('seeked', onSeeked);
    return () => el.removeEventListener('seeked', onSeeked);
  }, [audioRef, currentTrackId]);

  const displayedTime =
    currentTrackId && scrubState && scrubState.trackId === currentTrackId
      ? scrubState.time
      : rawTime;

  const startScrub = () => {
    clearFallbackTimer();
    pendingTrackIdRef.current = null;
    isScrubbingRef.current = true;
    scrubValueRef.current = null;
  };

  const updateScrub = (val: number) => {
    if (!currentTrackId) return;
    if (isScrubbingRef.current) {
      scrubValueRef.current = val;
      setScrubState({ trackId: currentTrackId, time: val });
    } else {
      onSeek(val);
    }
  };

  const commitScrub = () => {
    if (!isScrubbingRef.current) return;
    isScrubbingRef.current = false;
    const target = scrubValueRef.current;
    scrubValueRef.current = null;
    if (target === null || !currentTrackId) {
      setScrubState(null);
      return;
    }

    const el = audioRef.current;
    const maxDur = el && Number.isFinite(el.duration) && el.duration > 0 ? el.duration : null;
    const clampedTarget = maxDur !== null ? Math.min(maxDur, Math.max(0, target)) : null;

    if (el && clampedTarget !== null && Math.abs(el.currentTime - clampedTarget) < 0.05) {
      pendingTrackIdRef.current = null;
      clearFallbackTimer();
      onSeek(target);
      setScrubState(null);
      return;
    }

    pendingTrackIdRef.current = currentTrackId;
    clearFallbackTimer();
    fallbackTimerRef.current = window.setTimeout(() => {
      fallbackTimerRef.current = null;
      if (pendingTrackIdRef.current === currentTrackId) {
        pendingTrackIdRef.current = null;
        setScrubState(null);
      }
    }, SEEK_FALLBACK_MS);
    onSeek(target);
  };

  return { rawTime, displayedTime, startScrub, updateScrub, commitScrub };
}
