import { EQ_FREQUENCIES, dbToGain } from './constants';
import type { EqState } from './types';

/**
 * Singleton Web Audio API graph bound to a single HTMLAudioElement:
 * HTMLAudioElement -> MediaElementAudioSourceNode -> Preamp GainNode -> 10 BiquadFilterNodes -> AnalyserNode -> destination
 */
export class SonoraAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private preampNode: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private analyser: AnalyserNode | null = null;
  private boundElement: HTMLAudioElement | null = null;
  private lastEq: EqState | null = null;

  init(audioEl: HTMLAudioElement): void {
    if (this.boundElement === audioEl && this.ctx) return;
    if (typeof window === 'undefined') return;

    const AudioCtx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      if (this.ctx) {
        void this.ctx.close().catch(() => {});
        this.ctx = null;
      }
      let ctx: AudioContext;
      try {
        ctx = new AudioCtx({ latencyHint: 'playback' });
      } catch {
        ctx = new AudioCtx();
      }
      const source = ctx.createMediaElementSource(audioEl);
      const preampNode = ctx.createGain();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.82;
      analyser.minDecibels = -90;
      analyser.maxDecibels = -10;

      const filters = EQ_FREQUENCIES.map((freq, idx) => {
        const filter = ctx.createBiquadFilter();
        if (idx === 0) {
          filter.type = 'lowshelf';
        } else if (idx === EQ_FREQUENCIES.length - 1) {
          filter.type = 'highshelf';
        } else {
          filter.type = 'peaking';
          filter.Q.value = 1.4;
        }
        filter.frequency.value = freq;
        filter.gain.value = 0;
        return filter;
      });

      // Chain: source -> preamp -> f0 -> f1 -> ... -> f9 -> analyser -> destination
      source.connect(preampNode);
      let current: AudioNode = preampNode;
      for (const f of filters) {
        current.connect(f);
        current = f;
      }
      current.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.source = source;
      this.preampNode = preampNode;
      this.filters = filters;
      this.analyser = analyser;
      this.boundElement = audioEl;

      if (this.lastEq) {
        this.applyEq(this.lastEq);
      }
    } catch {
      // Ignore if MediaElementSource was already attached to this element in strict mode remount
    }
  }

  async resume(): Promise<void> {
    if (this.ctx && this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        // Autoplay policy may still block until explicit gesture
      }
    }
  }

  applyEq(eq: EqState): void {
    const prev = this.lastEq;
    if (
      prev &&
      prev.bypass === eq.bypass &&
      prev.preamp === eq.preamp &&
      prev.bands.length === eq.bands.length &&
      prev.bands.every((v, i) => v === eq.bands[i])
    ) {
      return;
    }
    this.lastEq = eq;
    if (!this.ctx || !this.preampNode || this.filters.length === 0) return;

    const now = this.ctx.currentTime;
    const ramp = 0.035;

    if (eq.bypass) {
      this.preampNode.gain.setTargetAtTime(1, now, ramp);
      this.filters.forEach((f) => f.gain.setTargetAtTime(0, now, ramp));
      return;
    }

    this.preampNode.gain.setTargetAtTime(dbToGain(eq.preamp), now, ramp);
    this.filters.forEach((f, i) => {
      const gainDb = eq.bands[i] ?? 0;
      f.gain.setTargetAtTime(gainDb, now, ramp);
    });
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  getAudioContext(): AudioContext | null {
    return this.ctx;
  }

  /**
   * AutoEQ "Poweramp-style": analyze the currently playing track's spectrum
   * via the AnalyserNode and derive a 10-band correction curve.
   * - energyDb: average spectrum level (dB) per EQ band over the sample window
   * - energy: normalized 0..1 loudness per EQ band (relative to the loudest band)
   */
  async analyzeSpectrum(
    durationMs: number = 2500
  ): Promise<{ energyDb: number[]; energy: number[] } | null> {
    if (!this.analyser || !this.ctx) return null;
    if (this.ctx.state === 'suspended') {
      try {
        await this.ctx.resume();
      } catch {
        return null;
      }
    }
    const analyser = this.analyser;
    const fft = new Float32Array(analyser.frequencyBinCount);
    const sampleRate = this.ctx.sampleRate;
    const bins = EQ_FREQUENCIES.map((freq) => {
      const halfHz = freq === 16000 ? freq * 1.35 : freq * 1.414;
      return Math.min(
        analyser.frequencyBinCount - 1,
        Math.max(1, Math.round((halfHz / (sampleRate / 2)) * analyser.frequencyBinCount))
      );
    });

    const sums = new Array<number>(EQ_FREQUENCIES.length).fill(0);
    const counts = new Array<number>(EQ_FREQUENCIES.length).fill(0);
    let lo = 0;
    const frameInterval = 1000 / 30;
    let last = -Infinity;

    return new Promise((resolve) => {
      const step = (now: number) => {
        if (now - last >= frameInterval) {
          last = now;
          analyser.getFloatFrequencyData(fft);
          for (let b = 0; b < bins.length; b++) {
            const from = lo;
            const to = bins[b];
            let peak = -Infinity;
            for (let i = from; i <= to; i++) {
              const v = fft[i];
              if (v > peak) peak = v;
            }
            if (Number.isFinite(peak)) {
              sums[b] += peak;
              counts[b] += 1;
            }
            lo = bins[b] + 1;
          }
        }
        if (now - start < durationMs) {
          requestAnimationFrame(step);
        } else {
          const energyDb = sums.map((s, i) => (counts[i] > 0 ? s / counts[i] : -90));
          const maxDb = Math.max(...energyDb);
          const floor = -55; // below this the band is treated as silence
          const energy = energyDb.map((db) =>
            maxDb <= floor ? 0 : Math.pow(10, (db - maxDb) / 20)
          );
          resolve({ energyDb, energy });
        }
      };
      const start = performance.now();
      last = start;
      requestAnimationFrame(step);
    });
  }
}

export const audioEngine = new SonoraAudioEngine();
