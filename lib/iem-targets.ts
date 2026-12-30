import type { IemTargetId } from './types';

/**
 * Approximate 10-band tuning style presets (32 Hz..16 kHz) inspired by
 * common reference targets and popular IEM sound signatures.
 *
 * These are hand-tuned voicing curves for listening by ear, NOT measured
 * coupler frequency responses or real AutoEq delta corrections
 * (Target FR - IEM FR). For accurate per-IEM AutoEq, import a GraphicEQ:
 * profile from autoeq.app or squig.link.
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
    hint: 'Inspired by Harman IE 2019 (approx.): elevated sub-bass, clean mids, smooth upper-mids',
    bands: [6, 5.5, 4.5, 3, 0, -0.5, 1.5, 3.5, 2, -0.5],
    preamp: -3.5,
  },
  {
    id: 'iem-diffuse-field',
    label: 'Diffuse Field',
    hint: 'Diffuse-field style (approx.): lean flat bass, slight upper-mid presence, soft top end',
    bands: [0.5, 0.5, 0.5, 0.5, 0, 0, 1.5, 2.5, 1, -1.5],
    preamp: -1.5,
  },
  {
    id: 'iem-bass-head',
    label: 'Bass Head',
    hint: 'Bass-heavy style: strong sub-bass shelf, clean mids, controlled treble',
    bands: [9, 8, 6, 3, 0, -1, 1, 2.5, 1.5, -1],
    preamp: -5,
  },
  {
    id: 'iem-neutral-bright',
    label: 'Neutral Bright',
    hint: 'Neutral mids with airy, lifted treble for extra sparkle',
    bands: [1, 1, 1, 0.5, 0, 0.5, 2, 3.5, 3, 1.5],
    preamp: -2,
  },
  {
    id: 'iem-vocal-focus',
    label: 'Vocal Focus',
    hint: 'Forward midrange for vocals, reduced bass shelf, soft treble',
    bands: [-1, -1, -0.5, 1, 2.5, 3.5, 3, 1.5, 0, -1.5],
    preamp: -1,
  },
  {
    id: 'iem-7hz-timeless',
    label: '7Hz Timeless',
    hint: 'U-shaped voicing (approx.): planar sub-bass lift, clean mids, airy treble',
    bands: [7, 5.5, 3, 0.5, 0, 0.5, 2, 3.5, 2.5, 1],
    preamp: -3.5,
  },
  {
    id: 'iem-moondrop-vdsf',
    label: 'Moondrop VDSF',
    hint: 'VDSF-inspired voicing (approx.): lean tight bass, forward vocals, smooth treble',
    bands: [3, 2, 1, 0, 0, 0.5, 2.5, 3.5, 2, 0.5],
    preamp: -2.5,
  },
  {
    id: 'iem-kinera-nanna',
    label: 'Kinera Nanna',
    hint: 'Warm-balanced voicing (approx.): controlled sub-bass, lush mids, smooth airy treble',
    bands: [5, 4, 2.5, 1, 0.5, 1, 2.5, 3, 2, 0.5],
    preamp: -3,
  },
  {
    id: 'iem-7hz-chronos',
    label: '7Hz Chronos',
    hint: 'Balanced reference-style voicing (approx.): tight sub-bass, natural mids, smooth treble',
    bands: [4, 3, 2, 0.5, 0, 0.5, 2, 3, 2, 0.5],
    preamp: -2.5,
  },
  {
    id: 'iem-7hz-zero-2',
    label: '7Hz Zero 2',
    hint: 'Dynamic driver voicing (approx.): warm U-shape, punchy bass, lively treble',
    bands: [6, 5, 3, 0.5, -1, -0.5, 2, 3.5, 2.5, 1],
    preamp: -3,
  },
  {
    id: 'iem-7hz-zero-3',
    label: '7Hz Zero 3',
    hint: 'Sub-bass leaning voicing (approx.): cleaner lower mids, neutral center, smoother highs',
    bands: [6.5, 5, 2.5, 0.5, 0, 0.5, 2, 3, 2, 0.5],
    preamp: -3,
  },
  {
    id: 'iem-kinera-wyvern-black',
    label: 'Celest Wyvern Black',
    hint: 'Warm U-shaped voicing (approx.): deeper bass shelf, smooth mids, gentle treble roll-off',
    bands: [6.5, 5, 3, 1, 0, 0.5, 1.5, 2.5, 1.5, 0],
    preamp: -3,
  },
  {
    id: 'iem-kinera-wyvern-white',
    label: 'Celest Wyvern White',
    hint: 'Balanced voicing (approx.): tighter bass, forward vocals, brighter treble',
    bands: [4, 3, 1.5, 0.5, 0, 1, 2.5, 3.5, 2, 1],
    preamp: -2.5,
  },
  {
    id: 'iem-kinera-wyvern-black-cat',
    label: 'Celest Wyvern Black Cat',
    hint: 'Punchy voicing (approx.): lively bass slam, clear vocal presence, energetic highs',
    bands: [6, 4.5, 2.5, 1, 0, 1, 2.5, 3, 2, 1],
    preamp: -3,
  },
];
