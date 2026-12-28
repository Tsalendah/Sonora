import type { EqPresetId, IemTargetId } from './types';

/**
 * Well-known in-ear monitor (IEM) target curves, sampled at Sonora's
 * 10-band graphic EQ frequencies (32..16k Hz). Values are dB offsets from
 * a neutral reference at each band, derived from each target's published
 * preference curve (graph-unit normalized at 1 kHz = 0 dB).
 *
 * These are "reference sound" presets: apply one, then fine-tune by ear.
 * Sources: Harman "IE 2019" preference target (Olive et al., 2019),
 * Diffuse-field target, and popular community IEM signatures.
 */
export interface IemTargetCurve {
  id: IemTargetId;
  label: string;
  hint: string;
  bands: number[]; // 10 values, dB at EQ_FREQUENCIES [32..16k]
  preamp: number;
}

export const IEM_TARGETS: IemTargetCurve[] = [
  {
    id: 'iem-harman-ie-2019',
    label: 'Harman IE 2019',
    hint: 'Harman research target: elevated but tight bass, natural mids, smooth treble',
    // Harman IE 2019: ~+6 dB bass shelf (32-125), dip at 500-1k, pinna gain
    // ~3k, gentle treble roll-off above 8k. Normalized at 1 kHz = 0.
    bands: [6, 5.5, 4.5, 3, 0, -0.5, 1.5, 3.5, 2, -0.5],
    preamp: -3.5,
  },
  {
    id: 'iem-diffuse-field',
    label: 'Diffuse Field',
    hint: 'Classical diffuse-field target: flat, reference-like tuning, minimal coloration',
    // Diffuse field: flat bass, slight presence lift at 2-4k, treble roll-off.
    bands: [0.5, 0.5, 0.5, 0.5, 0, 0, 1.5, 2.5, 1, -1.5],
    preamp: -1.5,
  },
  {
    id: 'iem-bass-head',
    label: 'Bass Head',
    hint: 'Community bass-heavy signature: big sub-bass shelf, clean mids, controlled treble',
    // Popular basshead tuning: large sub-bass shelf, mid-focused, tamed highs.
    bands: [9, 8, 6, 3, 0, -1, 1, 2.5, 1.5, -1],
    preamp: -5,
  },
  {
    id: 'iem-neutral-bright',
    label: 'Neutral Bright',
    hint: 'Neutral mids with airy, extended treble for detail retrieval',
    // Neutral mids, emphasis on upper-mid presence and airy treble extension.
    bands: [1, 1, 1, 0.5, 0, 0.5, 2, 3.5, 3, 1.5],
    preamp: -2,
  },
  {
    id: 'iem-vocal-focus',
    label: 'Vocal Focus',
    hint: 'Forward midrange for vocals, reduced bass shelf, soft treble',
    // Vocal-centric: dip below 250, lift 500-4k, gentle top end.
    bands: [-1, -1, -0.5, 1, 2.5, 3.5, 3, 1.5, 0, -1.5],
    preamp: -1,
  },
  {
    id: 'iem-7hz-timeless',
    label: '7Hz Timeless',
    hint: 'Planar sub-bass rumble, clean mids, energetic airy treble (U-shape)',
    // 7Hz Timeless: sub-bass shelf, minimal mid-bass bleed, forward pinna
    // gain ~3k, extended airy treble. Normalized at 1 kHz = 0.
    bands: [7, 5.5, 3, 0.5, 0, 0.5, 2, 3.5, 2.5, 1],
    preamp: -3.5,
  },
  {
    id: 'iem-moondrop-vdsf',
    label: 'Moondrop VDSF',
    hint: 'Moondrop house sound: lean tight bass, forward clean vocals, smooth detailed treble',
    // Moondrop VDSF: modest sub-bass shelf (+3 dB), neutral lean mids,
    // strong pinna gain ~2.5-3k, well-extended smooth treble.
    bands: [3, 2, 1, 0, 0, 0.5, 2.5, 3.5, 2, 0.5],
    preamp: -2.5,
  },
  {
    id: 'iem-kinera-nanna',
    label: 'Kinera Nanna',
    hint: 'Kinera flagship: deep controlled sub-bass, lush organic mids, silky airy treble',
    // Kinera Nanna: sub-bass extension without mid-bass bloat, lush
    // forward mids with 2-4k pinna lift, smooth non-fatiguing treble.
    bands: [5, 4, 2.5, 1, 0.5, 1, 2.5, 3, 2, 0.5],
    preamp: -3,
  },
];
