'use client';

import { useCallback, useEffect, useRef, useState, type RefObject } from 'react';
import { useAudioTime } from './use-audio-time';

interface ScrubState {
  trackId: string;
  time: number;
}

/**
 * Shared seek-scrub logic for the seek sliders in PlayerBar and NowPlayingSheet.
 *
 * During a drag we only record the target time; the actual seek fires once on
 * pointer release (guarded against double-fire from pointerup +
 * lostpointercapture/blur). The scrub position stays displayed until the audio
 * element confirms the seek via the `seeked` event, so the thumb never snaps
 * back to the stale position mid-seek.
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
  const pendingSeekRef = useRef<{ trackId: string; time: number } | null>(null);

  // Drop any pending confirmation when the track changes; the stale scrub
  // display is ignored via the trackId check in displayedTime.
  useEffect(() => {
    pendingSeekRef.current = null;
  }, [currentTrackId]);

  // Hold the scrub position until the audio element confirms the seek.
  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    const onSeeked = () => {
      const pending = pendingSeekRef.current;
      if (!pending) return;
      pendingSeekRef.current = null;
    };
    el.addEventListener('seeked', onSeeked);
    return () => el.removeEventListener('seeked', onSeeked);
  }, [audioRef, currentTrackId]);

  const displayedTime =
    currentTrackId && scrubState && scrubState.trackId === currentTrackId
      ? scrubState.time
      : rawTime;

  const startScrub = () => {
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
    if (target !== null && currentTrackId) {
      pendingSeekRef.current = { trackId: currentTrackId, time: target };
      onSeek(target);
    } else {
      setScrubState(null);
    }
  };

  return { rawTime, displayedTime, startScrub, updateScrub, commitScrub };
}
