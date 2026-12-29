import { EQ_FREQUENCIES, dbToGain } from './constants';
import type { EqState } from './types';

/**
 * Singleton Web Audio API graph bound to a single HTMLAudioElement:
 * HTMLAudioElement -> MediaElementAudioSourceNode -> Preamp -> 10 EQ filters -> Mono downmix -> StereoPanner -> Analyser -> Master Gain -> destination
 */
export class SonoraAudioEngine {
  private ctx: AudioContext | null = null;
  private source: MediaElementAudioSourceNode | null = null;
  private preampNode: GainNode | null = null;
  private filters: BiquadFilterNode[] = [];
  private monoNode: GainNode | null = null;
  private balanceNode: StereoPannerNode | null = null;
  private analyser: AnalyserNode | null = null;
  private masterGain: GainNode | null = null;
  private boundElement: HTMLAudioElement | null = null;
  private lastEq: EqState | null = null;
  private lastOutput: { balance: number; mono: boolean } = { balance: 0, mono: false };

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

      // Chain: source -> preamp -> f0..f9 -> monoNode -> balanceNode -> analyser -> masterGain -> destination
      const monoNode = ctx.createGain();
      monoNode.channelInterpretation = 'speakers';
      const balanceNode =
        typeof ctx.createStereoPanner === 'function' ? ctx.createStereoPanner() : null;
      const masterGain = ctx.createGain();
      masterGain.gain.value = 1;

      source.connect(preampNode);
      let current: AudioNode = preampNode;
      for (const f of filters) {
        current.connect(f);
        current = f;
      }
      current.connect(monoNode);
      if (balanceNode) {
        monoNode.connect(balanceNode);
        balanceNode.connect(analyser);
      } else {
        monoNode.connect(analyser);
      }
      analyser.connect(masterGain);
      masterGain.connect(ctx.destination);

      this.ctx = ctx;
      this.source = source;
      this.preampNode = preampNode;
      this.filters = filters;
      this.monoNode = monoNode;
      this.balanceNode = balanceNode;
      this.analyser = analyser;
      this.masterGain = masterGain;
      this.boundElement = audioEl;

      if (this.lastEq) {
        this.applyEq(this.lastEq);
      }
      this.applyAudioOutput(this.lastOutput);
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

  applyAudioOutput(opts: { balance: number; mono: boolean }): void {
    const balance = Math.min(1, Math.max(-1, Number.isFinite(opts.balance) ? opts.balance : 0));
    const mono = Boolean(opts.mono);
    this.lastOutput = { balance, mono };
    if (!this.ctx) return;

    if (this.monoNode) {
      if (mono) {
        this.monoNode.channelCountMode = 'explicit';
        this.monoNode.channelCount = 1;
      } else {
        this.monoNode.channelCountMode = 'max';
        this.monoNode.channelCount = 2;
      }
    }
    if (this.balanceNode) {
      this.balanceNode.pan.setTargetAtTime(balance, this.ctx.currentTime, 0.025);
    }
  }

  setMasterGain(gain: number): void {
    if (!this.ctx || !this.masterGain) return;
    const clamped = Math.min(1, Math.max(0.0001, gain));
    const now = this.ctx.currentTime;
    this.masterGain.gain.cancelScheduledValues(now);
    this.masterGain.gain.setValueAtTime(clamped, now);
  }

  fadeTo(targetGain: number, durationSec: number): Promise<void> {
    if (!this.ctx || !this.masterGain || durationSec <= 0) {
      this.setMasterGain(targetGain);
      return Promise.resolve();
    }
    const clamped = Math.min(1, Math.max(0.0001, targetGain));
    const now = this.ctx.currentTime;
    const param = this.masterGain.gain;
    const current = Math.max(0.0001, param.value);
    param.cancelScheduledValues(now);
    param.setValueAtTime(current, now);
    param.exponentialRampToValueAtTime(clamped, now + durationSec);
    return new Promise((resolve) => {
      window.setTimeout(resolve, Math.round(durationSec * 1000));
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
    const frameInterval = 1000 / 30;
    let last = -Infinity;

    return new Promise((resolve) => {
      const step = (now: number) => {
        if (now - last >= frameInterval) {
          last = now;
          analyser.getFloatFrequencyData(fft);
          let lo = 0;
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
