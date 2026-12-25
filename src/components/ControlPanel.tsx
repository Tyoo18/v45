import { DISPLACEMENT_LIMITS } from "../dsp/harleySpec";
import type {
  EngineConfig,
  EngineGeneration,
  ExhaustTopology,
  MufflerProfile,
  TuningStage,
} from "../types/engine";

interface ControlPanelProps {
  config: EngineConfig;
  activePresetNote: string | null;
  lockRpm: boolean;
  manualRpmValue: number;
  onConfigChange: (next: EngineConfig) => void;
  onGenerationChange: (gen: EngineGeneration) => void;
  onStageChange: (stage: TuningStage) => void;
  onLockRpmToggle: (checked: boolean) => void;
  onManualRpmChange: (rpm: number) => void;
}

const STAGES: TuningStage[] = [0, 1, 2, 3, 4];

export function ControlPanel({
  config,
  activePresetNote,
  lockRpm,
  manualRpmValue,
  onConfigChange,
  onGenerationChange,
  onStageChange,
  onLockRpmToggle,
  onManualRpmChange,
}: ControlPanelProps) {
  const ciLimits = DISPLACEMENT_LIMITS[config.generation];

  return (
    <aside className="panel control-panel">
      <div className="panel-header">
        <h2 className="panel-title">Engine Spec</h2>
        <span className="panel-meta">45° V-TWIN</span>
      </div>

      <div className="control-scroll">
        <div className="control-group">
          <span className="control-label">Generation</span>
          <div className="seg-row">
            <button
              type="button"
              className={`btn-rect ${config.generation === "twin-cam" ? "is-active" : ""}`}
              onClick={() => onGenerationChange("twin-cam")}
            >
              Twin Cam
            </button>
            <button
              type="button"
              className={`btn-rect ${config.generation === "m8" ? "is-active" : ""}`}
              onClick={() => onGenerationChange("m8")}
            >
              M8
            </button>
          </div>
        </div>

        <div className="control-group">
          <span className="control-label">Exhaust Routing</span>
          <div className="seg-row">
            <button
              type="button"
              className={`btn-rect ${config.topology === "true-dual" ? "is-active" : ""}`}
              onClick={() =>
                onConfigChange({
                  ...config,
                  topology: "true-dual" as ExhaustTopology,
                })
              }
            >
              True Dual
            </button>
            <button
              type="button"
              className={`btn-rect ${config.topology === "two-into-one" ? "is-active" : ""}`}
              onClick={() =>
                onConfigChange({
                  ...config,
                  topology: "two-into-one" as ExhaustTopology,
                })
              }
            >
              2-into-1
            </button>
          </div>
        </div>

        <div className="control-group">
          <span className="control-label">Muffler Profile</span>
          <div className="seg-row">
            <button
              type="button"
              className={`btn-rect ${config.muffler === "deep-bass" ? "is-active" : ""}`}
              onClick={() =>
                onConfigChange({
                  ...config,
                  muffler: "deep-bass" as MufflerProfile,
                })
              }
            >
              Deep Bass
            </button>
            <button
              type="button"
              className={`btn-rect ${config.muffler === "blaring" ? "is-active" : ""}`}
              onClick={() =>
                onConfigChange({
                  ...config,
                  muffler: "blaring" as MufflerProfile,
                })
              }
            >
              Blaring
            </button>
          </div>
        </div>

        <div className="control-group">
          <span className="control-label">Tuning Stage</span>
          <div className="seg-row">
            {STAGES.map((stage) => (
              <button
                key={stage}
                type="button"
                className={`btn-rect ${config.stage === stage ? "is-active" : ""}`}
                onClick={() => onStageChange(stage)}
              >
                {stage === 0 ? "S0" : `S${stage}`}
              </button>
            ))}
          </div>
        </div>

        <hr className="divider-line" />

        <div className="control-group">
          <div className="control-label-row">
            <span className="control-label">Displacement</span>
            <span className="control-readout">{config.displacementCi} ci</span>
          </div>
          <input
            className="range-flat"
            type="range"
            min={ciLimits.min}
            max={ciLimits.max}
            step={1}
            value={config.displacementCi}
            onChange={(e) =>
              onConfigChange({
                ...config,
                displacementCi: Number(e.target.value),
              })
            }
          />
        </div>

        <div className="control-group">
          <div className="control-label-row">
            <span className="control-label">Idle RPM</span>
            <span className="control-readout">{config.idleRpm} rpm</span>
          </div>
          <input
            className="range-flat"
            type="range"
            min={750}
            max={1250}
            step={10}
            value={config.idleRpm}
            onChange={(e) =>
              onConfigChange({ ...config, idleRpm: Number(e.target.value) })
            }
          />
        </div>

        <div className="control-group">
          <div className="control-label-row">
            <span className="control-label">Cam Overlap</span>
            <span className="control-readout">
              {Math.round(config.camOverlap * 100)}%
            </span>
          </div>
          <input
            className="range-flat"
            type="range"
            min={0}
            max={1}
            step={0.01}
            value={config.camOverlap}
            onChange={(e) =>
              onConfigChange({ ...config, camOverlap: Number(e.target.value) })
            }
          />
        </div>

        <hr className="divider-line" />

        <div className="control-group">
          <label className="check-row">
            <span>Lock Dyno RPM</span>
            <input
              type="checkbox"
              checked={lockRpm}
              onChange={(e) => onLockRpmToggle(e.target.checked)}
            />
          </label>
          {lockRpm && (
            <>
              <div className="control-label-row">
                <span className="control-label">Target RPM</span>
                <span className="control-readout">{manualRpmValue}</span>
              </div>
              <input
                className="range-flat"
                type="range"
                min={700}
                max={5600}
                step={20}
                value={manualRpmValue}
                onChange={(e) => onManualRpmChange(Number(e.target.value))}
              />
            </>
          )}
        </div>

        {activePresetNote && (
          <>
            <hr className="divider-line" />
            <p className="preset-note">{activePresetNote}</p>
          </>
        )}
      </div>
    </aside>
  );
}
