'use client';

import { useEffect, useRef } from 'react';
import { BarChart3, Activity, X } from 'lucide-react';
import { audioEngine } from '@/lib/audio-engine';
import { getCopy } from '@/lib/i18n';
import type { DominantColor, Language, VisualizerMode } from '@/lib/types';

interface VisualizerProps {
  isPlaying: boolean;
  mode: VisualizerMode;
  accent: DominantColor;
  language: Language;
  onModeChange: (mode: VisualizerMode) => void;
  onClose: () => void;
}

export function Visualizer({ isPlaying, mode, accent, language, onModeChange, onClose }: VisualizerProps) {
  const t = getCopy(language);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const peaksRef = useRef<number[]>([]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    const prefersReduced =
      typeof window !== 'undefined' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches;

    let rafId = 0;
    let freqData: Uint8Array<ArrayBuffer> | null = null;
    let timeData: Uint8Array<ArrayBuffer> | null = null;

    const resize = () => {
      const rect = canvas.getBoundingClientRect();
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = Math.max(1, Math.floor(rect.width * dpr));
      const h = Math.max(1, Math.floor(rect.height * dpr));
      if (canvas.width !== w || canvas.height !== h) {
        canvas.width = w;
        canvas.height = h;
      }
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(canvas);

    const draw = () => {
      if (document.hidden) return;
      const width = canvas.clientWidth;
      const height = canvas.clientHeight;
      ctx.clearRect(0, 0, width, height);

      const analyser = audioEngine.getAnalyser();
      const { r, g, b } = accent;

      // Subtle center baseline
      ctx.strokeStyle = 'rgba(243, 239, 230, 0.12)';
      ctx.lineWidth = 1;

      if (mode === 'bars') {
        const barCount = Math.max(28, Math.min(72, Math.floor(width / 10)));
        const gap = 3;
        const barWidth = Math.max(2, (width - gap * (barCount - 1)) / barCount);

        if (peaksRef.current.length !== barCount) {
          peaksRef.current = new Array(barCount).fill(0);
        }

        if (analyser) {
          if (!freqData || freqData.length !== analyser.frequencyBinCount) {
            freqData = new Uint8Array(analyser.frequencyBinCount);
          }
          if (isPlaying) {
            analyser.getByteFrequencyData(freqData);
          }
        }
        const data = analyser ? freqData : null;

        const grad = ctx.createLinearGradient(0, height, 0, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.28)`);
        grad.addColorStop(0.65, `rgba(${r}, ${g}, ${b}, 0.88)`);
        grad.addColorStop(1, 'rgba(243, 239, 230, 0.92)');

        const nyquistBins = data ? Math.floor(data.length * 0.58) : barCount;

        for (let i = 0; i < barCount; i++) {
          let level = 0;
          if (data && isPlaying && !prefersReduced) {
            // Logarithmic distribution across musical spectrum
            const startRatio = Math.pow(i / barCount, 1.85);
            const endRatio = Math.pow((i + 1) / barCount, 1.85);
            const start = Math.floor(startRatio * nyquistBins);
            const end = Math.max(start + 1, Math.floor(endRatio * nyquistBins));
            let sum = 0;
            for (let j = start; j < end && j < data.length; j++) sum += data[j];
            level = sum / (Math.max(1, end - start) * 255);
          } else {
            // Subtle idle decay
            peaksRef.current[i] = Math.max(0, peaksRef.current[i] * 0.9);
            level = peaksRef.current[i] * 0.35;
          }

          if (isPlaying && !prefersReduced) {
            peaksRef.current[i] = Math.max(level, peaksRef.current[i] - 0.015);
          }

          const barH = Math.max(2, level * (height - 14));
          const x = i * (barWidth + gap);
          const y = height - barH - 4;

          ctx.fillStyle = grad;
          ctx.beginPath();
          ctx.roundRect(x, y, barWidth, barH, [2, 2, 0, 0]);
          ctx.fill();

          // Soft peak cap
          const peakH = Math.max(2, peaksRef.current[i] * (height - 14));
          if (peakH > 4) {
            ctx.fillStyle = 'rgba(243, 239, 230, 0.72)';
            ctx.fillRect(x, Math.max(2, height - peakH - 7), barWidth, 1.5);
          }
        }
      } else {
        // Clear stale bar peaks when paused in wave mode
        if (!isPlaying) {
          peaksRef.current.fill(0);
        }

        // Smooth Waveform Mode
        ctx.beginPath();
        ctx.moveTo(0, height / 2);
        ctx.lineTo(width, height / 2);
        ctx.stroke();

        if (analyser) {
          if (!timeData || timeData.length !== analyser.fftSize) {
            timeData = new Uint8Array(analyser.fftSize);
          }
          if (isPlaying && !prefersReduced) {
            analyser.getByteTimeDomainData(timeData);
          }
        }
        const data = analyser ? timeData : null;

        const grad = ctx.createLinearGradient(0, 0, width, 0);
        grad.addColorStop(0, `rgba(${r}, ${g}, ${b}, 0.25)`);
        grad.addColorStop(0.5, `rgba(${r}, ${g}, ${b}, 0.95)`);
        grad.addColorStop(1, `rgba(${r}, ${g}, ${b}, 0.25)`);

        ctx.beginPath();
        ctx.lineWidth = 2;
        ctx.strokeStyle = grad;
        ctx.lineJoin = 'round';
        ctx.lineCap = 'round';

        const samples = data ? 180 : 64;
        const step = data ? Math.floor(data.length / samples) : 1;

        for (let i = 0; i <= samples; i++) {
          const x = (i / samples) * width;
          let y = height / 2;
          if (data && isPlaying && !prefersReduced) {
            const idx = Math.min(data.length - 1, i * step);
            const v = (data[idx] - 128) / 128;
            y = height / 2 + v * (height * 0.42);
          }
          if (i === 0) ctx.moveTo(x, y);
          else ctx.lineTo(x, y);
        }
        ctx.stroke();
      }

      if (isPlaying && !prefersReduced) {
        rafId = window.requestAnimationFrame(draw);
      } else if (mode === 'bars' && peaksRef.current.some((v) => v > 0.01)) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    const onVisibilityChange = () => {
      window.cancelAnimationFrame(rafId);
      if (!document.hidden) {
        rafId = window.requestAnimationFrame(draw);
      }
    };

    document.addEventListener('visibilitychange', onVisibilityChange);
    rafId = window.requestAnimationFrame(draw);

    return () => {
      document.removeEventListener('visibilitychange', onVisibilityChange);
      window.cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [isPlaying, mode, accent]);

  return (
    <div className="relative px-4 sm:px-6 pt-3 pb-2 border-b border-[rgba(243,239,230,0.08)] bg-[#11110f]">
      <div className="flex items-center justify-between gap-3 mb-2">
        <span className="text-xs font-medium text-[#b8b1a6]">{t.audioSpectrum}</span>
        <div className="flex items-center gap-2">
          <div className="flex items-center gap-0.5 p-0.5 rounded-md bg-[#181714] border border-[rgba(243,239,230,0.08)]">
            <button
              type="button"
              aria-pressed={mode === 'bars'}
              onClick={() => onModeChange('bars')}
              className={`flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2.5 py-1 text-xs rounded-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 ${
                mode === 'bars'
                  ? 'bg-[#24231f] text-[#f3efe6] font-medium'
                  : 'text-[#b8b1a6] hover:text-[#f3efe6]'
              }`}
            >
              <BarChart3 className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.bars}</span>
            </button>
            <button
              type="button"
              aria-pressed={mode === 'wave'}
              onClick={() => onModeChange('wave')}
              className={`flex items-center gap-1.5 min-h-[44px] sm:min-h-0 px-2.5 py-1 text-xs rounded-sm transition-colors whitespace-nowrap shrink-0 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70 ${
                mode === 'wave'
                  ? 'bg-[#24231f] text-[#f3efe6] font-medium'
                  : 'text-[#b8b1a6] hover:text-[#f3efe6]'
              }`}
            >
              <Activity className="h-3.5 w-3.5" aria-hidden="true" />
              <span>{t.wave}</span>
            </button>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Hide visualizer"
            className="min-h-[44px] min-w-[44px] sm:min-h-0 sm:min-w-0 sm:p-1.5 flex items-center justify-center rounded-md text-[#b8b1a6] hover:text-[#f3efe6] hover:bg-[#1c1b18] transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#f3efe6]/70"
          >
            <X className="h-3.5 w-3.5" aria-hidden="true" />
          </button>
        </div>
      </div>
      <canvas ref={canvasRef} className="w-full h-20 sm:h-24 block" role="img" aria-label="Real-time audio spectrum visualizer" />
    </div>
  );
}
