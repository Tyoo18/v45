import type { EngineConfig } from "../types/engine";

export type StartBehavior = "NORMAL" | "HEAVY" | "STUBBORN";

export interface StartSequenceProfile {
  label: StartBehavior;
  durationSec: number;
  baseCrankRpm: number;
  chugFreqHz: number;
  surgePeakRpm: number;
  flareThrottle: number;
  blastStrength: number;
}

function clamp(v: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, v));
}

function randRange(min: number, max: number): number {
  return min + Math.random() * (max - min);
}

export function rollStartSequence(config: EngineConfig): StartSequenceProfile {
  const isTwinCam = config.generation === "twin-cam";
  const ciRatio = clamp((config.displacementCi - 88) / 47, 0, 1);
  const compPenalty =
    (config.stage >= 2 ? 0.08 : 0) +
    (config.stage >= 3 ? 0.07 : 0) +
    ciRatio * 0.08;

  const normalChance = clamp((isTwinCam ? 0.44 : 0.7) - compPenalty, 0.2, 0.76);
  const heavyChance = clamp(
    (isTwinCam ? 0.36 : 0.23) + compPenalty * 0.45,
    0.18,
    0.46,
  );
  const roll = Math.random();

  const idle = clamp(config.idleRpm, 750, 1250);

  if (roll < normalChance) {
    return {
      label: "NORMAL",
      durationSec: isTwinCam ? randRange(0.78, 1.12) : randRange(0.62, 0.92),
      baseCrankRpm: isTwinCam ? 196 : 216,
      chugFreqHz: isTwinCam ? 4.4 : 5.0,
      surgePeakRpm: idle + (isTwinCam ? 860 : 760) + config.stage * 55,
      flareThrottle: clamp(0.84 + config.stage * 0.025, 0.84, 0.95),
      blastStrength: 1.1 + config.stage * 0.06,
    };
  }

  if (roll < normalChance + heavyChance) {
    return {
      label: "HEAVY",
      durationSec: isTwinCam ? randRange(1.45, 2.05) : randRange(1.15, 1.6),
      baseCrankRpm: isTwinCam ? 162 : 182,
      chugFreqHz: isTwinCam ? 3.7 : 4.2,
      surgePeakRpm: idle + (isTwinCam ? 980 : 880) + config.stage * 60,
      flareThrottle: clamp(0.88 + config.stage * 0.025, 0.88, 0.97),
      blastStrength: 1.24 + config.stage * 0.06,
    };
  }

  return {
    label: "STUBBORN",
    durationSec: isTwinCam ? randRange(2.15, 2.9) : randRange(1.7, 2.3),
    baseCrankRpm: isTwinCam ? 145 : 166,
    chugFreqHz: isTwinCam ? 3.2 : 3.8,
    surgePeakRpm: idle + (isTwinCam ? 1080 : 960) + config.stage * 65,
    flareThrottle: clamp(0.92 + config.stage * 0.02, 0.92, 0.98),
    blastStrength: 1.35 + config.stage * 0.05,
  };
}

export function evaluateCrankRpm(
  profile: StartSequenceProfile,
  elapsedSec: number,
): number {
  const t = Math.max(0, elapsedSec);
  const progress = clamp(t / Math.max(0.2, profile.durationSec), 0, 1);

  const rampIn = clamp(t / 0.16, 0.35, 1);
  const wave = Math.sin(t * Math.PI * 2 * profile.chugFreqHz);
  const asymmetricDip = Math.sign(wave) * Math.pow(Math.abs(wave), 0.72);
  let rpm = profile.baseCrankRpm * rampIn + asymmetricDip * 56;

  if (profile.label === "STUBBORN" && progress > 0.58 && progress < 0.74) {
    const coughWave = Math.sin(((progress - 0.58) / 0.16) * Math.PI);
    rpm += coughWave * 235;
  }

  if (progress > 0.88) {
    const lift = (progress - 0.88) / 0.12;
    rpm += lift * lift * 165;
  }

  return Math.max(92, rpm);
}
