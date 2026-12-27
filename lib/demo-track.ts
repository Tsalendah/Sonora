import { parseLrc } from './metadata';
import type { Track } from './types';

const DEMO_LRC = `[00:00.00]Sonora — Warm Analog Test Signal
[00:03.20]Midnight refraction over matte slate glass
[00:06.80]Low sub-bass blooming softly below eighty hertz
[00:10.40]Switch the equalizer to feel every harmonic bend
[00:14.20]Deep Warm Bass rounds the edges into velvet
[00:18.00]Vocal Boost opens the center with quiet clarity
[00:21.60]Watch the frequency bars breathe in real time
[00:25.20]Drag your own FLAC, MP3, or WAV files anytime
[00:28.80]End of loop — ready for your local library`;

function encodeWavPcm16(left: Float32Array, right: Float32Array, sampleRate: number): Blob {
  const numFrames = left.length;
  const numChannels = 2;
  const bytesPerSample = 2;
  const dataSize = numFrames * numChannels * bytesPerSample;
  const buffer = new ArrayBuffer(44 + dataSize);
  const view = new DataView(buffer);

  const writeStr = (offset: number, s: string) => {
    for (let i = 0; i < s.length; i++) view.setUint8(offset + i, s.charCodeAt(i));
  };

  writeStr(0, 'RIFF');
  view.setUint32(4, 36 + dataSize, true);
  writeStr(8, 'WAVE');
  writeStr(12, 'fmt ');
  view.setUint32(16, 16, true);
  view.setUint16(20, 1, true); // PCM
  view.setUint16(22, numChannels, true);
  view.setUint32(24, sampleRate, true);
  view.setUint32(28, sampleRate * numChannels * bytesPerSample, true);
  view.setUint16(32, numChannels * bytesPerSample, true);
  view.setUint16(34, 16, true);
  writeStr(36, 'data');
  view.setUint32(40, dataSize, true);

  let offset = 44;
  for (let i = 0; i < numFrames; i++) {
    const l = Math.max(-1, Math.min(1, left[i]));
    const r = Math.max(-1, Math.min(1, right[i]));
    view.setInt16(offset, l < 0 ? l * 0x8000 : l * 0x7fff, true);
    view.setInt16(offset + 2, r < 0 ? r * 0x8000 : r * 0x7fff, true);
    offset += 4;
  }

  return new Blob([buffer], { type: 'audio/wav' });
}

/**
 * Generates a real 32-second stereo WAV loop (Am9 -> Fmaj7 -> Cmaj9 -> G6)
 * so the demo track feeds through the exact same HTML5 Audio + Web Audio EQ + Analyser pipeline.
 */
export function createDemoTrack(): Track {
  const sampleRate = 22050;
  const duration = 32; // 4 chords x 8s
  const totalSamples = sampleRate * duration;
  const left = new Float32Array(totalSamples);
  const right = new Float32Array(totalSamples);

  // Chord progression frequencies (Hz)
  const chords: Array<{ bass: number; pad: number[]; arp: number[] }> = [
    { bass: 55.0, pad: [220.0, 261.63, 329.63, 392.0, 493.88], arp: [440.0, 523.25, 659.25, 783.99] }, // Am9
    { bass: 43.65, pad: [174.61, 220.0, 261.63, 329.63], arp: [349.23, 440.0, 523.25, 659.25] }, // Fmaj7
    { bass: 65.41, pad: [196.0, 246.94, 293.66, 329.63], arp: [392.0, 493.88, 587.33, 659.25] }, // Cmaj9
    { bass: 49.0, pad: [196.0, 246.94, 293.66, 329.63], arp: [392.0, 493.88, 587.33, 739.99] }, // G6
  ];

  const chordDur = 8;
  const beatDur = 0.5; // 120 BPM
  const tau = Math.PI * 2;

  for (let i = 0; i < totalSamples; i++) {
    const t = i / sampleRate;
    const chordIdx = Math.min(chords.length - 1, Math.floor(t / chordDur));
    const chord = chords[chordIdx];
    const ct = t - chordIdx * chordDur;

    // Smooth chord envelope
    const attack = Math.min(1, ct / 0.55);
    const release = Math.min(1, (chordDur - ct) / 0.55);
    const padEnv = Math.sin(attack * (Math.PI / 2)) * Math.sin(release * (Math.PI / 2));

    // Master fade in/out for seamless loop
    const masterFade = Math.min(1, t / 0.25) * Math.min(1, (duration - t) / 0.6);

    // Warm sub bass with gentle octave harmonic
    const bassBeat = t % (beatDur * 4);
    const bassEnv = 0.65 + 0.35 * Math.exp(-bassBeat * 2.5);
    const bass =
      (Math.sin(tau * chord.bass * t) * 0.72 + Math.sin(tau * chord.bass * 2 * t) * 0.16) *
      bassEnv *
      0.34;

    // Soft kick pulse on beats 0, 2
    const kickPhase = t % (beatDur * 2);
    let kick = 0;
    if (kickPhase < 0.28) {
      const pitch = 46 + 92 * Math.exp(-kickPhase * 28);
      kick = Math.sin(tau * pitch * kickPhase) * Math.exp(-kickPhase * 12) * 0.32;
    }

    // Lush slightly detuned stereo pad
    let padL = 0;
    let padR = 0;
    for (let n = 0; n < chord.pad.length; n++) {
      const f = chord.pad[n];
      const detune = (n % 2 === 0 ? 1 : -1) * 0.0022;
      padL += Math.sin(tau * f * (1 - detune) * t + n) * 0.19;
      padR += Math.sin(tau * f * (1 + detune) * t + n * 1.3) * 0.19;
      // Add subtle second harmonic warmth
      padL += Math.sin(tau * f * 2 * (1 + detune) * t) * 0.032;
      padR += Math.sin(tau * f * 2 * (1 - detune) * t) * 0.032;
    }
    const lfo = 0.85 + 0.15 * Math.sin(tau * 0.18 * t);
    padL *= padEnv * lfo * 0.42;
    padR *= padEnv * lfo * 0.42;

    // Delicate Rhodes/bell arpeggio with stereo ping-pong
    const stepIdx = Math.floor(t / beatDur);
    const stepT = t - stepIdx * beatDur;
    const noteFreq = chord.arp[stepIdx % chord.arp.length] * (stepIdx % 8 >= 4 ? 1 : 0.5);
    const arpEnv = Math.exp(-stepT * 5.2) * Math.min(1, stepT / 0.008);
    const bell =
      (Math.sin(tau * noteFreq * t) * 0.8 + Math.sin(tau * noteFreq * 2 * t) * 0.2) *
      arpEnv *
      0.16;
    const pan = 0.5 + 0.35 * Math.sin(stepIdx * 1.1);

    // Soft hi-hat texture on off-beats
    const hatPhase = (t + beatDur * 0.5) % beatDur;
    let hat = 0;
    if (hatPhase < 0.045) {
      const noise = Math.sin(i * 12.9898) * 43758.5453;
      const white = (noise - Math.floor(noise)) * 2 - 1;
      hat = white * Math.exp(-hatPhase * 90) * 0.045;
    }

    const sampleL = (bass + kick + padL + bell * (1 - pan) * 1.6 + hat * 0.9) * masterFade;
    const sampleR = (bass + kick + padR + bell * pan * 1.6 + hat * 1.1) * masterFade;

    // Gentle soft-clip limiter
    left[i] = Math.tanh(sampleL * 0.95);
    right[i] = Math.tanh(sampleR * 0.95);
  }

  const wavBlob = encodeWavPcm16(left, right, sampleRate);
  const url = URL.createObjectURL(wavBlob);

  return {
    id: 'demo-track-sonora',
    key: 'demo::sonora-glass-horizon.wav',
    fileName: 'Sonora Ensemble - Glass Horizon.wav',
    title: 'Glass Horizon (Demo)',
    artist: 'Sonora Ensemble',
    album: 'Reference Test Loop',
    format: 'WAV',
    duration,
    fileSize: wavBlob.size,
    url,
    coverUrl: '/demo-cover.jpg',
    lyrics: parseLrc(DEMO_LRC),
    lyricsFileName: 'Sonora Ensemble - Glass Horizon.lrc',
    addedAt: Date.now(),
    isDemo: true,
    isBlobUrl: true,
    isCoverBlobUrl: false,
  };
}
