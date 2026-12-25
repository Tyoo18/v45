import { useEffect, useRef, useState } from "react";
import { HarleyEngineHost } from "./audio/engineHost";
import { AudioScopeCanvas } from "./components/AudioScopeCanvas";
import { ControlPanel } from "./components/ControlPanel";
import { DrivetrainDeck } from "./components/DrivetrainDeck";
import { EngineSimCanvas } from "./components/EngineSimCanvas";
import { ThrottleGrip } from "./components/ThrottleGrip";
import {
  DEFAULT_CONFIG,
  DISPLACEMENT_LIMITS,
  ENGINE_PRESETS,
  stageDefaultCamOverlap,
} from "./dsp/harleySpec";
import type {
  EngineConfig,
  EngineGeneration,
  TuningStage,
} from "./types/engine";

const TACH_ARC_LENGTH = 94;

export default function App() {
  const hostRef = useRef<HarleyEngineHost | null>(null);
  const rpmValueRef = useRef<HTMLSpanElement | null>(null);
  const speedValueRef = useRef<HTMLSpanElement | null>(null);
  const gearValueRef = useRef<HTMLSpanElement | null>(null);
  const gearHeaderRef = useRef<HTMLSpanElement | null>(null);
  const loadValueRef = useRef<HTMLSpanElement | null>(null);
  const loadFillRef = useRef<HTMLDivElement | null>(null);
  const clutchFillRef = useRef<HTMLDivElement | null>(null);
  const tachArcRef = useRef<SVGPathElement | null>(null);
  const statusChipRef = useRef<HTMLSpanElement | null>(null);
  const igniteBtnRef = useRef<HTMLButtonElement | null>(null);
  const noticeRef = useRef<HTMLSpanElement | null>(null);

  const [config, setConfig] = useState<EngineConfig>(DEFAULT_CONFIG);
  const [activePresetId, setActivePresetId] = useState<string | null>(
    ENGINE_PRESETS[0].id,
  );
  const [throttle, setThrottle] = useState(0);
  const [clutchLever, setClutchLever] = useState(0);
  const [gain, setGain] = useState(0.72);
  const [lockRpm, setLockRpm] = useState(false);
  const [manualRpmValue, setManualRpmValue] = useState(960);
  const [qsEnabled, setQsEnabled] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  useEffect(() => {
    const host = new HarleyEngineHost(DEFAULT_CONFIG);
    host.bindThrottleKeys(window);
    hostRef.current = host;

    let rafId = 0;
    const renderTelemetry = () => {
      const snap = host.getSnapshot();
      const gearLabel = snap.gear === 0 ? "N" : `${snap.gear}`;
      const maxRpm = snap.config.generation === "twin-cam" ? 5900 : 6100;
      const rpmNorm = Math.min(1, Math.max(0, snap.rpm / maxRpm));

      if (rpmValueRef.current) {
        rpmValueRef.current.textContent = `${Math.round(snap.rpm)}`;
      }
      if (speedValueRef.current) {
        speedValueRef.current.textContent = `${Math.round(snap.speedKmh)}`;
      }
      if (gearValueRef.current) {
        gearValueRef.current.textContent = gearLabel;
      }
      if (gearHeaderRef.current) {
        gearHeaderRef.current.textContent =
          gearLabel === "N" ? "NEUTRAL" : `GEAR ${gearLabel}`;
      }
      if (loadValueRef.current) {
        loadValueRef.current.textContent = `${Math.round(snap.load * 100)}`;
      }
      if (loadFillRef.current) {
        loadFillRef.current.style.transform = `scaleX(${snap.load.toFixed(3)})`;
      }
      if (clutchFillRef.current) {
        clutchFillRef.current.style.transform = `scaleX(${snap.clutchPull.toFixed(3)})`;
      }
      if (tachArcRef.current) {
        tachArcRef.current.style.strokeDashoffset = `${TACH_ARC_LENGTH * (1 - rpmNorm)}`;
      }
      if (statusChipRef.current) {
        const label = snap.isStalled
          ? "STALL"
          : snap.isCranking
            ? "CRANK"
            : snap.isRevLimiting
              ? "CUT"
              : snap.isRunning
                ? "RUN"
                : "OFF";
        statusChipRef.current.textContent = label;
        statusChipRef.current.classList.toggle(
          "is-lit",
          snap.isStalled || snap.isRevLimiting || snap.isCranking,
        );
      }
      if (noticeRef.current) {
        noticeRef.current.textContent =
          snap.shiftNotice ?? (snap.qsEnabled ? "QS READY" : "N-1 CLUTCH");
      }
      if (igniteBtnRef.current) {
        igniteBtnRef.current.textContent = snap.isRunning
          ? "Stop"
          : snap.isStalled
            ? "Restart"
            : "Ignite";
        igniteBtnRef.current.classList.toggle("is-running", snap.isRunning);
      }

      rafId = requestAnimationFrame(renderTelemetry);
    };

    rafId = requestAnimationFrame(renderTelemetry);

    return () => {
      cancelAnimationFrame(rafId);
      host.dispose();
      hostRef.current = null;
    };
  }, []);

  const applyConfig = (next: EngineConfig, presetId: string | null = null) => {
    setConfig(next);
    setActivePresetId(presetId);
    hostRef.current?.updateConfig(next);
  };

  const handleToggleEngine = async (e: React.MouseEvent<HTMLButtonElement>) => {
    e.currentTarget.blur();
    const host = hostRef.current;
    if (!host) return;

    setErrorMsg(null);
    if (host.getSnapshot().isRunning) {
      host.stop();
      return;
    }

    try {
      await host.start();
      host.setGain(gain);
      host.setThrottle(throttle);
      host.setClutchPull(clutchLever);
      host.setManualRpm(lockRpm ? manualRpmValue : null);
      host.setQuickshifter(qsEnabled);
    } catch (err) {
      const msg =
        err instanceof Error ? err.message : "Gagal menjalankan audio engine.";
      setErrorMsg(msg);
    }
  };

  const handleGenerationChange = (generation: EngineGeneration) => {
    const limits = DISPLACEMENT_LIMITS[generation];
    applyConfig({
      ...config,
      generation,
      displacementCi: limits.defaultCi,
    });
  };

  const handleStageChange = (stage: TuningStage) => {
    applyConfig({
      ...config,
      stage,
      camOverlap: stageDefaultCamOverlap(stage),
    });
  };

  const handleThrottleChange = (value: number) => {
    setThrottle(value);
    hostRef.current?.setThrottle(value);
  };

  const handleClutchLeverChange = (value: number) => {
    setClutchLever(value);
    hostRef.current?.setClutchPull(value);
  };

  const handleGainChange = (value: number) => {
    setGain(value);
    hostRef.current?.setGain(value);
  };

  const handleLockRpmToggle = (checked: boolean) => {
    setLockRpm(checked);
    hostRef.current?.setManualRpm(checked ? manualRpmValue : null);
  };

  const handleManualRpmChange = (value: number) => {
    setManualRpmValue(value);
    if (lockRpm) {
      hostRef.current?.setManualRpm(value);
    }
  };

  const handleToggleQs = () => {
    setQsEnabled((prev) => {
      const next = !prev;
      hostRef.current?.setQuickshifter(next);
      return next;
    });
  };

  const activePresetNote =
    ENGINE_PRESETS.find((preset) => preset.id === activePresetId)?.note ?? null;

  return (
    <div className="app-shell">
      <header className="panel topbar">
        <div className="brand-group">
          <span className="brand-mark">V45</span>
          <span className="brand-sub">Twin Cam / M8 Synth</span>
        </div>

        <nav className="preset-strip" aria-label="Engine Presets">
          {ENGINE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              className={`btn-rect ${activePresetId === preset.id ? "is-active" : ""}`}
              onClick={() => applyConfig(preset.config, preset.id)}
            >
              {preset.name}
            </button>
          ))}
        </nav>

        <div className="top-actions">
          <label className="gain-control">
            <span>VOL</span>
            <input
              className="range-flat"
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={gain}
              onChange={(e) => handleGainChange(Number(e.target.value))}
            />
          </label>
          <button
            ref={igniteBtnRef}
            type="button"
            className="btn-rect btn-ignite"
            onClick={handleToggleEngine}
          >
            Ignite
          </button>
        </div>
      </header>

      <main className="workspace">
        <ControlPanel
          config={config}
          activePresetNote={activePresetNote}
          lockRpm={lockRpm}
          manualRpmValue={manualRpmValue}
          onConfigChange={(next) => applyConfig(next)}
          onGenerationChange={handleGenerationChange}
          onStageChange={handleStageChange}
          onLockRpmToggle={handleLockRpmToggle}
          onManualRpmChange={handleManualRpmChange}
        />

        <div className="center-column">
          <section className="panel telemetry-strip">
            <div className="tele-cell">
              <div className="tele-main">
                <span className="tele-label">RPM</span>
                <span ref={statusChipRef} className="status-chip">
                  OFF
                </span>
              </div>
              <div className="tele-main">
                <span ref={rpmValueRef} className="tele-value">
                  0
                </span>
                <svg
                  width="54"
                  height="32"
                  viewBox="0 0 64 38"
                  aria-hidden="true"
                >
                  <path
                    d="M 6 34 A 26 26 0 0 1 58 34"
                    fill="none"
                    stroke="#242424"
                    strokeWidth="3"
                  />
                  <path
                    ref={tachArcRef}
                    d="M 6 34 A 26 26 0 0 1 58 34"
                    fill="none"
                    stroke="#efefef"
                    strokeWidth="3"
                    strokeDasharray={TACH_ARC_LENGTH}
                    strokeDashoffset={TACH_ARC_LENGTH}
                  />
                </svg>
              </div>
            </div>

            <div className="tele-cell">
              <span className="tele-label">Speed</span>
              <div className="tele-main">
                <span ref={speedValueRef} className="tele-value">
                  0
                </span>
                <span className="tele-unit">KM/H</span>
              </div>
            </div>

            <div className="tele-cell">
              <span className="tele-label">Gear</span>
              <span ref={gearValueRef} className="tele-value">
                N
              </span>
            </div>

            <div className="tele-cell">
              <span className="tele-label">Engine Load</span>
              <div className="tele-main">
                <span ref={loadValueRef} className="tele-value">
                  0
                </span>
                <span className="tele-unit">%</span>
              </div>
              <div className="tele-bar-track">
                <div
                  ref={loadFillRef}
                  className="tele-bar-fill"
                  style={{ transform: "scaleX(0)" }}
                />
              </div>
            </div>
          </section>

          <EngineSimCanvas hostRef={hostRef} config={config} />
          <AudioScopeCanvas hostRef={hostRef} />
          {errorMsg && (
            <p className="error-banner" role="alert">
              {errorMsg}
            </p>
          )}
        </div>

        <div className="right-column">
          <ThrottleGrip value={throttle} onChange={handleThrottleChange} />
          <DrivetrainDeck
            hostRef={hostRef}
            activeGearRef={gearHeaderRef}
            clutchFillRef={clutchFillRef}
            noticeRef={noticeRef}
            clutchLever={clutchLever}
            qsEnabled={qsEnabled}
            onClutchLeverChange={handleClutchLeverChange}
            onToggleQs={handleToggleQs}
          />
        </div>
      </main>
    </div>
  );
}
