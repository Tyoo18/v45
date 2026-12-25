import { useEffect, useRef, useState } from "react";
import { HarleyEngineHost } from "./audio/engineHost";
import type { Gear } from "./dsp/drivetrain";
import {
  DEFAULT_CONFIG,
  DISPLACEMENT_LIMITS,
  ENGINE_PRESETS,
  stageDefaultCamOverlap,
} from "./dsp/harleySpec";
import type {
  EngineConfig,
  EngineGeneration,
  ExhaustTopology,
  MufflerProfile,
  TuningStage,
} from "./types/engine";

const GEARS: Gear[] = [0, 1, 2, 3, 4, 5, 6];

export default function App() {
  const hostRef = useRef<HarleyEngineHost | null>(null);
  const rpmTextRef = useRef<HTMLSpanElement | null>(null);
  const gearTextRef = useRef<HTMLSpanElement | null>(null);
  const speedTextRef = useRef<HTMLSpanElement | null>(null);
  const loadTextRef = useRef<HTMLSpanElement | null>(null);
  const throttleTextRef = useRef<HTMLSpanElement | null>(null);
  const clutchTextRef = useRef<HTMLSpanElement | null>(null);
  const statusTextRef = useRef<HTMLSpanElement | null>(null);
  const startBtnRef = useRef<HTMLButtonElement | null>(null);

  const [config, setConfig] = useState<EngineConfig>(DEFAULT_CONFIG);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);

  const [throttle, setThrottle] = useState(0);
  const [clutchPull, setClutchPull] = useState(0);
  const [gain, setGain] = useState(0.72);
  const [lockRpm, setLockRpm] = useState(false);
  const [manualRpmValue, setManualRpmValue] = useState(960);

  useEffect(() => {
    const host = new HarleyEngineHost(DEFAULT_CONFIG);
    host.bindThrottleKeys(window);
    hostRef.current = host;

    let rafId = 0;
    const renderTelemetry = () => {
      const snap = host.getSnapshot();
      if (rpmTextRef.current) {
        rpmTextRef.current.textContent = `${Math.round(snap.rpm)}`;
      }
      if (gearTextRef.current) {
        gearTextRef.current.textContent =
          snap.gear === 0 ? "N" : `${snap.gear}`;
      }
      if (speedTextRef.current) {
        speedTextRef.current.textContent = `${Math.round(snap.speedKmh)} km/h`;
      }
      if (loadTextRef.current) {
        loadTextRef.current.textContent = `${Math.round(snap.load * 100)}%`;
      }
      if (throttleTextRef.current) {
        throttleTextRef.current.textContent = `${Math.round(snap.throttle * 100)}%`;
      }
      if (clutchTextRef.current) {
        clutchTextRef.current.textContent = `${Math.round(snap.clutchPull * 100)}%`;
      }
      if (statusTextRef.current) {
        statusTextRef.current.textContent = snap.isStalled
          ? "STALL"
          : snap.isRevLimiting
            ? "CUT"
            : snap.isRunning
              ? "RUN"
              : "OFF";
      }
      if (startBtnRef.current) {
        startBtnRef.current.textContent = snap.isRunning
          ? "Stop Engine"
          : snap.isStalled
            ? "Restart Engine"
            : "Start Engine";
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

  const applyConfig = (next: EngineConfig) => {
    setConfig(next);
    hostRef.current?.updateConfig(next);
  };

  const handleToggleEngine = async () => {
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
      host.setClutchPull(clutchPull);
      host.setManualRpm(lockRpm ? manualRpmValue : null);
    } catch (err) {
      const message =
        err instanceof Error ? err.message : "Gagal menjalankan audio engine.";
      setErrorMsg(message);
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

  const handleClutchChange = (value: number) => {
    setClutchPull(value);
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

  const ciLimits = DISPLACEMENT_LIMITS[config.generation];

  return (
    <main
      style={{
        maxWidth: 680,
        margin: "24px auto",
        fontFamily: "system-ui, sans-serif",
        padding: "0 16px",
      }}
    >
      <h1>V45 - Smoke Test + Drivetrain</h1>

      <section style={{ marginBottom: 16 }}>
        <button ref={startBtnRef} type="button" onClick={handleToggleEngine}>
          Start Engine
        </button>
        <span style={{ marginLeft: 12 }}>
          Status: <strong ref={statusTextRef}>OFF</strong> | RPM:{" "}
          <strong ref={rpmTextRef}>0</strong> | Gear:{" "}
          <strong ref={gearTextRef}>N</strong> | Speed:{" "}
          <strong ref={speedTextRef}>0 km/h</strong>
        </span>
        <div>
          Load: <strong ref={loadTextRef}>0%</strong> | Throttle:{" "}
          <strong ref={throttleTextRef}>0%</strong> | Clutch Pull:{" "}
          <strong ref={clutchTextRef}>0%</strong>
        </div>
        <p>
          Space / W: Gas | Shift / C: Kopling | S: Rem | E / Up: Gigi + | Q /
          Down: Gigi - | N: Netral
        </p>
        {errorMsg && <p role="alert">Error: {errorMsg}</p>}
      </section>

      <section style={{ marginBottom: 16, display: "grid", gap: 8 }}>
        <h2>Kopling & Transmisi</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
          <button type="button" onClick={() => hostRef.current?.shiftGear(-1)}>
            Gigi -
          </button>
          {GEARS.map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => hostRef.current?.setGear(g)}
            >
              {g === 0 ? "N" : g}
            </button>
          ))}
          <button type="button" onClick={() => hostRef.current?.shiftGear(1)}>
            Gigi +
          </button>
        </div>

        <div
          style={{
            display: "flex",
            flexWrap: "wrap",
            gap: 8,
            alignItems: "center",
          }}
        >
          <button
            type="button"
            onPointerDown={() => hostRef.current?.setClutchPull(1)}
            onPointerUp={() => hostRef.current?.setClutchPull(clutchPull)}
            onPointerLeave={() => hostRef.current?.setClutchPull(clutchPull)}
            onPointerCancel={() => hostRef.current?.setClutchPull(clutchPull)}
          >
            Tahan Kopling
          </button>
          <button
            type="button"
            onPointerDown={() => hostRef.current?.setBrake(1)}
            onPointerUp={() => hostRef.current?.setBrake(0)}
            onPointerLeave={() => hostRef.current?.setBrake(0)}
            onPointerCancel={() => hostRef.current?.setBrake(0)}
          >
            Tahan Rem
          </button>
          <label>
            Kopling Lever: {Math.round(clutchPull * 100)}%{" "}
            <input
              type="range"
              min={0}
              max={1}
              step={0.01}
              value={clutchPull}
              onChange={(e) => handleClutchChange(Number(e.target.value))}
            />
          </label>
        </div>
      </section>

      <section style={{ marginBottom: 16 }}>
        <h2>Preset</h2>
        <div style={{ display: "flex", flexWrap: "wrap", gap: 8 }}>
          {ENGINE_PRESETS.map((preset) => (
            <button
              key={preset.id}
              type="button"
              onClick={() => applyConfig(preset.config)}
            >
              {preset.name}
            </button>
          ))}
        </div>
      </section>

      <section style={{ display: "grid", gap: 10 }}>
        <h2>Parameter</h2>

        <label>
          Generation:{" "}
          <select
            value={config.generation}
            onChange={(e) =>
              handleGenerationChange(e.target.value as EngineGeneration)
            }
          >
            <option value="twin-cam">Twin Cam</option>
            <option value="m8">Milwaukee-Eight (M8)</option>
          </select>
        </label>

        <label>
          Exhaust:{" "}
          <select
            value={config.topology}
            onChange={(e) =>
              applyConfig({
                ...config,
                topology: e.target.value as ExhaustTopology,
              })
            }
          >
            <option value="true-dual">True Dual</option>
            <option value="two-into-one">2-into-1</option>
          </select>
        </label>

        <label>
          Muffler:{" "}
          <select
            value={config.muffler}
            onChange={(e) =>
              applyConfig({
                ...config,
                muffler: e.target.value as MufflerProfile,
              })
            }
          >
            <option value="deep-bass">Deep Bass</option>
            <option value="blaring">Blaring</option>
          </select>
        </label>

        <label>
          Stage:{" "}
          <select
            value={config.stage}
            onChange={(e) =>
              handleStageChange(Number(e.target.value) as TuningStage)
            }
          >
            <option value={0}>Stage 0 (Stock)</option>
            <option value={1}>Stage 1</option>
            <option value={2}>Stage 2 (Cam)</option>
            <option value={3}>Stage 3 (Bore Up)</option>
            <option value={4}>Stage 4 (Max)</option>
          </select>
        </label>

        <label>
          Displacement: {config.displacementCi} ci{" "}
          <input
            type="range"
            min={ciLimits.min}
            max={ciLimits.max}
            step={1}
            value={config.displacementCi}
            onChange={(e) =>
              applyConfig({
                ...config,
                displacementCi: Number(e.target.value),
              })
            }
          />
        </label>

        <label>
          Idle RPM: {config.idleRpm}{" "}
          <input
            type="range"
            min={750}
            max={1250}
            step={10}
            value={config.idleRpm}
            onChange={(e) =>
              applyConfig({ ...config, idleRpm: Number(e.target.value) })
            }
          />
        </label>

        <label>
          Cam Overlap: {Math.round(config.camOverlap * 100)}%{" "}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={config.camOverlap}
            onChange={(e) =>
              applyConfig({ ...config, camOverlap: Number(e.target.value) })
            }
          />
        </label>

        <label>
          Throttle: {Math.round(throttle * 100)}%{" "}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={throttle}
            onChange={(e) => handleThrottleChange(Number(e.target.value))}
          />
        </label>

        <label>
          Gain: {Math.round(gain * 100)}%{" "}
          <input
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={gain}
            onChange={(e) => handleGainChange(Number(e.target.value))}
          />
        </label>

        <label>
          <input
            type="checkbox"
            checked={lockRpm}
            onChange={(e) => handleLockRpmToggle(e.target.checked)}
          />{" "}
          Lock RPM manual ({manualRpmValue})
        </label>

        {lockRpm && (
          <input
            type="range"
            min={700}
            max={5600}
            step={20}
            value={manualRpmValue}
            onChange={(e) => handleManualRpmChange(Number(e.target.value))}
          />
        )}
      </section>
    </main>
  );
}
