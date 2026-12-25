import { useRef, useState } from "react";

interface ThrottleGripProps {
  value: number;
  onChange: (value: number) => void;
}

const GRIP_HEIGHT_PX = 64;

function clamp01(v: number): number {
  return Math.min(1, Math.max(0, v));
}

export function ThrottleGrip({ value, onChange }: ThrottleGripProps) {
  const trackRef = useRef<HTMLDivElement | null>(null);
  const draggingRef = useRef(false);
  const [springReturn, setSpringReturn] = useState(true);
  const [isDragging, setIsDragging] = useState(false);

  const updateFromClientY = (clientY: number) => {
    const track = trackRef.current;
    if (!track) return;
    const rect = track.getBoundingClientRect();
    const usable = Math.max(1, rect.height - GRIP_HEIGHT_PX);
    const offset = clientY - rect.top - GRIP_HEIGHT_PX * 0.5;
    const next = 1 - clamp01(offset / usable);
    onChange(next);
  };

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.preventDefault();
    draggingRef.current = true;
    setIsDragging(true);
    e.currentTarget.setPointerCapture(e.pointerId);
    updateFromClientY(e.clientY);
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    updateFromClientY(e.clientY);
  };

  const releaseDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!draggingRef.current) return;
    draggingRef.current = false;
    setIsDragging(false);
    if (e.currentTarget.hasPointerCapture(e.pointerId)) {
      e.currentTarget.releasePointerCapture(e.pointerId);
    }
    if (springReturn) {
      onChange(0);
    }
  };

  const pct = Math.round(clamp01(value) * 100);
  const topPct = `calc((100% - ${GRIP_HEIGHT_PX}px) * ${1 - clamp01(value)})`;

  return (
    <section className="panel throttle-panel">
      <div className="panel-header">
        <h2 className="panel-title">Throttle Grip</h2>
        <button
          type="button"
          className={`btn-rect ${springReturn ? "" : "is-active"}`}
          style={{ padding: "3px 7px", fontSize: 10 }}
          onClick={() => setSpringReturn((prev) => !prev)}
        >
          {springReturn ? "Spring" : "Hold"}
        </button>
      </div>

      <div className="throttle-body">
        <div className="throttle-scale" aria-hidden="true">
          <span>100</span>
          <span>75</span>
          <span>50</span>
          <span>25</span>
          <span>0</span>
        </div>

        <div
          ref={trackRef}
          className="throttle-track"
          role="slider"
          aria-label="Throttle"
          aria-valuemin={0}
          aria-valuemax={100}
          aria-valuenow={pct}
          tabIndex={-1}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={releaseDrag}
          onPointerCancel={releaseDrag}
          onLostPointerCapture={() => {
            if (!draggingRef.current) return;
            draggingRef.current = false;
            setIsDragging(false);
            if (springReturn) onChange(0);
          }}
        >
          <div className="throttle-fill" style={{ height: `${pct}%` }} />
          <div
            className={`throttle-grip ${isDragging || pct > 0 ? "is-engaged" : ""}`}
            style={{ top: topPct }}
          >
            <div className="grip-collar" />
            <div className="grip-index" />
            <div className="grip-collar is-bottom" />
          </div>
        </div>
      </div>

      <div className="throttle-footer">
        <span className="panel-meta">W / Space</span>
        <span className="throttle-pct">{pct}%</span>
      </div>
    </section>
  );
}
