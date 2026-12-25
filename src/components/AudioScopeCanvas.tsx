import { useEffect, useRef, useState } from "react";
import type { HarleyEngineHost } from "../audio/engineHost";

interface AudioScopeCanvasProps {
  hostRef: React.RefObject<HarleyEngineHost | null>;
}

type ScopeMode = "both" | "fft" | "wave";

const BAR_COUNT = 48;
const MIN_FREQ = 32;
const MAX_FREQ = 6000;

export function AudioScopeCanvas({ hostRef }: AudioScopeCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [mode, setMode] = useState<ScopeMode>("both");
  const modeRef = useRef<ScopeMode>("both");
  modeRef.current = mode;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 320;
    let height = 120;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(200, rect.width);
      height = Math.max(80, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let freqBuf: Uint8Array<ArrayBuffer> | null = null;
    let timeBuf: Uint8Array<ArrayBuffer> | null = null;
    let rafId = 0;

    const render = () => {
      const analyser = hostRef.current?.getAnalyser() ?? null;
      const drawMode = modeRef.current;

      ctx.clearRect(0, 0, width, height);

      // Subtle reference horizontal lines
      ctx.strokeStyle = "#161616";
      ctx.lineWidth = 1;
      for (const frac of [0.25, 0.5, 0.75]) {
        const y = Math.round(height * frac) + 0.5;
        ctx.beginPath();
        ctx.moveTo(0, y);
        ctx.lineTo(width, y);
        ctx.stroke();
      }

      if (analyser) {
        if (!freqBuf || freqBuf.length !== analyser.frequencyBinCount) {
          freqBuf = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
        }
        if (!timeBuf || timeBuf.length !== analyser.fftSize) {
          timeBuf = new Uint8Array(new ArrayBuffer(analyser.fftSize));
        }

        if (drawMode === "fft" || drawMode === "both") {
          analyser.getByteFrequencyData(freqBuf);
          const sr = analyser.context.sampleRate;
          const binHz = sr / analyser.fftSize;
          const padBottom = 16;
          const plotH = height - padBottom - 8;
          const gap = 2;
          const barW = Math.max(
            2,
            (width - 20 - gap * (BAR_COUNT - 1)) / BAR_COUNT,
          );

          for (let i = 0; i < BAR_COUNT; i++) {
            const t = i / (BAR_COUNT - 1);
            const hz = MIN_FREQ * Math.pow(MAX_FREQ / MIN_FREQ, t);
            const binPos = Math.min(
              freqBuf.length - 2,
              Math.max(0, hz / binHz),
            );
            const i0 = Math.floor(binPos);
            const frac = binPos - i0;
            const raw = freqBuf[i0] * (1 - frac) + freqBuf[i0 + 1] * frac;
            const norm = raw / 255;
            const h = Math.max(2, Math.pow(norm, 1.15) * plotH);
            const x = 10 + i * (barW + gap);
            const y = height - padBottom - h;

            ctx.fillStyle =
              drawMode === "both"
                ? `rgba(220, 220, 220, ${0.28 + norm * 0.52})`
                : `rgba(239, 239, 239, ${0.42 + norm * 0.58})`;
            ctx.fillRect(x, y, barW, h);
          }
        }

        if (drawMode === "wave" || drawMode === "both") {
          analyser.getByteTimeDomainData(timeBuf);
          const midY = (height - 14) * 0.5;
          const ampY = (height - 28) * 0.48;
          ctx.strokeStyle = "#f0f0f0";
          ctx.lineWidth = drawMode === "both" ? 1.15 : 1.4;
          ctx.beginPath();
          const step = Math.max(
            1,
            Math.floor(timeBuf.length / Math.max(120, width)),
          );
          let started = false;
          for (let i = 0; i < timeBuf.length; i += step) {
            const x = (i / (timeBuf.length - 1)) * width;
            const v = (timeBuf[i] - 128) / 128;
            const y = midY + v * ampY;
            if (!started) {
              ctx.moveTo(x, y);
              started = true;
            } else {
              ctx.lineTo(x, y);
            }
          }
          ctx.stroke();
        }
      } else {
        ctx.strokeStyle = "#2a2a2a";
        ctx.lineWidth = 1;
        const y = Math.round((height - 14) * 0.5) + 0.5;
        ctx.beginPath();
        ctx.moveTo(10, y);
        ctx.lineTo(width - 10, y);
        ctx.stroke();
      }

      // Frequency markers
      ctx.font = '9px "IBM Plex Mono", ui-monospace, monospace';
      ctx.fillStyle = "#525252";
      ctx.textBaseline = "bottom";
      for (const hz of [40, 80, 160, 400, 1000, 2500, 5000]) {
        const t = Math.log(hz / MIN_FREQ) / Math.log(MAX_FREQ / MIN_FREQ);
        const x = 10 + t * (width - 20);
        const label = hz >= 1000 ? `${hz / 1000}k` : `${hz}`;
        ctx.textAlign = t < 0.08 ? "left" : t > 0.92 ? "right" : "center";
        ctx.fillText(label, x, height - 3);
      }

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [hostRef]);

  return (
    <section className="panel canvas-panel">
      <div className="panel-header">
        <h2 className="panel-title">Acoustic Output</h2>
        <div className="inline-tabs">
          {(["both", "fft", "wave"] as ScopeMode[]).map((item) => (
            <button
              key={item}
              type="button"
              className={`btn-rect ${mode === item ? "is-active" : ""}`}
              onClick={() => setMode(item)}
            >
              {item}
            </button>
          ))}
        </div>
      </div>
      <div ref={wrapRef} className="canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
    </section>
  );
}
