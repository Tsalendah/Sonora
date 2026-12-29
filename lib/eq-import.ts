import { EQ_FREQUENCIES, clamp } from './constants';

export interface ParsedGraphicEq {
  bands: number[];
  preamp: number;
}

/**
 * Parses AutoEq / Wavelet / squig.link GraphicEQ text into Sonora's 10-band EQ.
 * Supports:
 *   GraphicEQ: 20 -2.0; 25 -1.8; ...; 20000 0.5
 * Optional preceding or inline "Preamp: -3.5 dB" line is respected.
 */
export function parseGraphicEq(raw: string): ParsedGraphicEq | null {
  if (!raw || typeof raw !== 'string') return null;

  const preampMatch = raw.match(/preamp\s*:\s*([+-]?\d+(?:\.\d+)?)\s*db?/i);
  const explicitPreamp = preampMatch ? parseFloat(preampMatch[1]) : null;

  const eqMatch = raw.match(/graphiceq\s*:\s*([^\r\n]+)/i);
  const body = eqMatch ? eqMatch[1] : raw;

  const points: Array<{ freq: number; gain: number }> = [];
  for (const part of body.split(';')) {
    const tokens = part.trim().split(/\s+/);
    if (tokens.length < 2) continue;
    const freq = parseFloat(tokens[0]);
    const gain = parseFloat(tokens[1]);
    if (!Number.isFinite(freq) || freq <= 0 || !Number.isFinite(gain)) continue;
    points.push({ freq, gain });
  }

  if (points.length < 2) return null;
  points.sort((a, b) => a.freq - b.freq);

  const bands = EQ_FREQUENCIES.map((targetFreq) => {
    if (targetFreq <= points[0].freq) {
      return Math.round(clamp(points[0].gain, -12, 12) * 10) / 10;
    }
    const last = points[points.length - 1];
    if (targetFreq >= last.freq) {
      return Math.round(clamp(last.gain, -12, 12) * 10) / 10;
    }
    const logTarget = Math.log10(targetFreq);
    for (let i = 1; i < points.length; i++) {
      const lo = points[i - 1];
      const hi = points[i];
      if (targetFreq <= hi.freq) {
        const logLo = Math.log10(lo.freq);
        const logHi = Math.log10(hi.freq);
        const t = logHi === logLo ? 0 : (logTarget - logLo) / (logHi - logLo);
        const val = lo.gain + (hi.gain - lo.gain) * t;
        return Math.round(clamp(val, -12, 12) * 10) / 10;
      }
    }
    return 0;
  });

  const maxBoost = Math.max(0, ...bands);
  const preamp =
    explicitPreamp !== null && Number.isFinite(explicitPreamp)
      ? Math.round(clamp(explicitPreamp, -12, 12) * 10) / 10
      : Math.round(clamp(-maxBoost, -12, 0) * 10) / 10;

  return { bands, preamp };
}
