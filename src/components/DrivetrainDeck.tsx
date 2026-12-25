import type { HarleyEngineHost } from "../audio/engineHost";
import type { Gear } from "../dsp/drivetrain";

interface DrivetrainDeckProps {
  hostRef: React.RefObject<HarleyEngineHost | null>;
  activeGearRef: React.RefObject<HTMLSpanElement | null>;
  clutchFillRef: React.RefObject<HTMLDivElement | null>;
  noticeRef: React.RefObject<HTMLSpanElement | null>;
  clutchLever: number;
  qsEnabled: boolean;
  onClutchLeverChange: (val: number) => void;
  onToggleQs: () => void;
}

const GEARS: Gear[] = [0, 1, 2, 3, 4, 5, 6];

export function DrivetrainDeck({
  hostRef,
  activeGearRef,
  clutchFillRef,
  noticeRef,
  clutchLever,
  qsEnabled,
  onClutchLeverChange,
  onToggleQs,
}: DrivetrainDeckProps) {
  return (
    <section className="panel control-stack" style={{ gap: 12 }}>
      <div className="panel-header" style={{ marginBottom: 0 }}>
        <h2 className="panel-title">Drivetrain</h2>
        <span className="panel-meta" ref={activeGearRef}>
          NEUTRAL
        </span>
      </div>

      <div className="gear-grid">
        {GEARS.map((g) => (
          <button
            key={g}
            type="button"
            className="btn-rect"
            onClick={() => hostRef.current?.setGear(g)}
          >
            {g === 0 ? "N" : g}
          </button>
        ))}
      </div>

      <div className="qs-row">
        <button
          type="button"
          className={`btn-rect ${qsEnabled ? "is-active" : ""}`}
          onClick={onToggleQs}
        >
          QS {qsEnabled ? "ON" : "OFF"}
        </button>
        <span ref={noticeRef} className="shift-notice">
          N-1 CLUTCH
        </span>
      </div>

      <div className="hold-row">
        <button
          type="button"
          className="btn-rect"
          onPointerDown={() => hostRef.current?.setPointerClutch(true)}
          onPointerUp={() => hostRef.current?.setPointerClutch(false)}
          onPointerLeave={() => hostRef.current?.setPointerClutch(false)}
          onPointerCancel={() => hostRef.current?.setPointerClutch(false)}
        >
          Clutch
        </button>
        <button
          type="button"
          className="btn-rect"
          onPointerDown={() => hostRef.current?.setPointerBrake(true)}
          onPointerUp={() => hostRef.current?.setPointerBrake(false)}
          onPointerLeave={() => hostRef.current?.setPointerBrake(false)}
          onPointerCancel={() => hostRef.current?.setPointerBrake(false)}
        >
          Brake
        </button>
      </div>

      <div className="control-group">
        <div className="control-label-row">
          <span className="control-label">Clutch Lever</span>
          <span className="control-readout">
            {Math.round(clutchLever * 100)}%
          </span>
        </div>
        <input
          className="range-flat"
          type="range"
          min={0}
          max={1}
          step={0.01}
          value={clutchLever}
          onChange={(e) => onClutchLeverChange(Number(e.target.value))}
        />
        <div className="tele-bar-track">
          <div
            ref={clutchFillRef}
            className="tele-bar-fill"
            style={{ transform: "scaleX(0)" }}
          />
        </div>
      </div>

      <div className="keymap-list">
        <span>Shift/C: Clutch</span>
        <span>S: Brake</span>
        <span>E/Up: Gear +</span>
        <span>Q/Down: Gear -</span>
        <span>N: Neutral</span>
        <span>W/Space: Gas</span>
      </div>
    </section>
  );
}
