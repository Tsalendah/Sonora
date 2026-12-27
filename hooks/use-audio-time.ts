'use client';

import { useEffect, useState, type RefObject } from 'react';

const TIME_EVENTS = ['timeupdate', 'seeked', 'emptied', 'ended', 'loadedmetadata'] as const;

export function useAudioTime(
  audioRef: RefObject<HTMLAudioElement | null>,
  enabled = true
): number {
  const [time, setTime] = useState(0);

  useEffect(() => {
    if (!enabled) return;
    const el = audioRef.current;
    if (!el) return;

    let cancelled = false;
    const sync = () => {
      if (!cancelled) setTime(Number.isFinite(el.currentTime) ? el.currentTime : 0);
    };

    queueMicrotask(sync);
    for (const evt of TIME_EVENTS) el.addEventListener(evt, sync);
    return () => {
      cancelled = true;
      for (const evt of TIME_EVENTS) el.removeEventListener(evt, sync);
    };
  }, [audioRef, enabled]);

  return time;
}
