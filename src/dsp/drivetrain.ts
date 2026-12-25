import type { EngineConfig } from "../types/engine";

export type Gear = 0 | 1 | 2 | 3 | 4 | 5 | 6;

export const GEAR_RATIOS: readonly number[] = [
  0, 3.34, 2.31, 1.72, 1.39, 1.19, 1.0,
];

const PRIMARY_RATIO = 1.353;
const FINAL_RATIO = 2.063;
const WHEEL_RADIUS_M = 0.32;
const BIKE_MASS_KG = 380;
const ROLLING_RESIST_N = 105;
const AERO_DRAG_COEFF = 0.42;
const MAX_CLUTCH_TORQUE_NM = 285;
const MAX_WHEEL_BRAKE_N = 1950;
const RPM_TO_RAD_S = (Math.PI * 2) / 60;
const RAD_S_TO_RPM = 60 / (Math.PI * 2);

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export function getOverallRatio(gear: Gear): number {
  if (gear === 0) return 0;
  return GEAR_RATIOS[gear] * PRIMARY_RATIO * FINAL_RATIO;
}

export function computeClutchLock(clutchPull: number): number {
  const engage = 1 - clamp(clutchPull, 0, 1);
  const bite = clamp((engage - 0.12) / 0.88, 0, 1);
  return bite * bite * (3 - 2 * bite);
}

export function speedMsToKmh(speedMs: number): number {
  return Math.max(0, speedMs * 3.6);
}

function torqueCurveFactor(rpm: number): number {
  if (rpm < 1000) return 0.62;
  if (rpm < 2800) {
    return 0.62 + ((rpm - 1000) / 1800) * 0.38;
  }
  if (rpm < 4200) {
    return 1.0 - ((rpm - 2800) / 1400) * 0.12;
  }
  return clamp(0.88 - ((rpm - 4200) / 2000) * 0.32, 0.52, 0.88);
}

export function computeEngineTorqueNm(
  rpm: number,
  throttle: number,
  idleRpm: number,
  config: EngineConfig,
  isRevLimiting: boolean,
  isStalled: boolean,
): number {
  if (isStalled) {
    return -26 * clamp(rpm / 500, 0, 1);
  }

  const ci = clamp(config.displacementCi, 80, 145);
  const ciRatio = ci / 107;
  const basePeak = config.generation === "m8" ? 142 : 128;
  const peakTorque = basePeak * ciRatio * (1 + config.stage * 0.085);

  const driveTorque = isRevLimiting
    ? 0
    : throttle * peakTorque * torqueCurveFactor(rpm);

  const brakeNorm = clamp((rpm - idleRpm) / 3800, 0, 1);
  const engineBrake = (14 + 46 * brakeNorm) * (1 - throttle) * (ci / 110);

  let idleTorque = 0;
  if (!isRevLimiting && throttle < 0.08 && rpm < idleRpm) {
    const idleErr = idleRpm - rpm;
    idleTorque = clamp(idleErr * 0.24, 0, 72) * (1 - throttle / 0.08);
  }

  return driveTorque + idleTorque - engineBrake;
}

export interface DrivetrainStepInput {
  rpm: number;
  speedMs: number;
  gear: Gear;
  clutchPull: number;
  throttle: number;
  brake: number;
  throttleRate: number;
  idleRpm: number;
  config: EngineConfig;
  isRevLimiting: boolean;
  isStalled: boolean;
  dt: number;
}

export interface DrivetrainStepOutput {
  rpm: number;
  speedMs: number;
  load: number;
  clutchLock: number;
}

export function stepDrivetrain(
  input: DrivetrainStepInput,
): DrivetrainStepOutput {
  const {
    gear,
    clutchPull,
    throttle,
    brake,
    throttleRate,
    idleRpm,
    config,
    isRevLimiting,
    isStalled,
  } = input;

  const subSteps = 4;
  const subDt = clamp(input.dt, 0.001, 0.05) / subSteps;
  const ci = clamp(config.displacementCi, 80, 145);
  const engineInertia = 0.28 + (ci / 135) * 0.07;
  const overall = getOverallRatio(gear);
  const clutchLock = gear === 0 ? 0 : computeClutchLock(clutchPull);

  let omegaEngine = Math.max(0, input.rpm * RPM_TO_RAD_S);
  let speedMs = Math.max(0, input.speedMs);

  for (let i = 0; i < subSteps; i++) {
    const rpmNow = omegaEngine * RAD_S_TO_RPM;
    const engineTorque = computeEngineTorqueNm(
      rpmNow,
      throttle,
      idleRpm,
      config,
      isRevLimiting,
      isStalled,
    );

    omegaEngine = Math.max(
      0,
      omegaEngine + (engineTorque / engineInertia) * subDt,
    );

    const rollResist = speedMs > 0.05 ? ROLLING_RESIST_N : 0;
    const aeroDrag = AERO_DRAG_COEFF * speedMs * speedMs;
    const brakeForce = speedMs > 0.05 ? brake * MAX_WHEEL_BRAKE_N : 0;
    const totalDragN = rollResist + aeroDrag + brakeForce;
    speedMs = Math.max(0, speedMs - (totalDragN / BIKE_MASS_KG) * subDt);

    if (overall > 0 && clutchLock > 0.001) {
      const wheelInertiaAtCrank =
        (BIKE_MASS_KG * WHEEL_RADIUS_M * WHEEL_RADIUS_M) / (overall * overall);
      const omegaWheelAtCrank = (speedMs / WHEEL_RADIUS_M) * overall;
      const deltaOmega = omegaEngine - omegaWheelAtCrank;
      const reducedInertia =
        (engineInertia * wheelInertiaAtCrank) /
        (engineInertia + wheelInertiaAtCrank);

      const maxImpulse = MAX_CLUTCH_TORQUE_NM * clutchLock * subDt;
      const impulse = clamp(
        deltaOmega * reducedInertia,
        -maxImpulse,
        maxImpulse,
      );

      omegaEngine = Math.max(0, omegaEngine - impulse / engineInertia);
      const omegaWheelNext = omegaWheelAtCrank + impulse / wheelInertiaAtCrank;
      speedMs = Math.max(0, (omegaWheelNext / overall) * WHEEL_RADIUS_M);
    }
  }

  const finalRpm = omegaEngine * RAD_S_TO_RPM;
  const freeLoad = clamp(
    throttle * 0.56 + Math.max(0, throttleRate) * 0.44,
    0,
    1,
  );

  let load = freeLoad;
  if (overall > 0 && clutchLock > 0.02) {
    const lugFactor = clamp((2450 - finalRpm) / 1450, 0, 1);
    const gearWeight = clamp((gear - 1) / 5, 0, 1);
    const inGearLoad = clamp(
      throttle * (0.7 + 0.24 * gearWeight + 0.24 * lugFactor) +
        Math.max(0, throttleRate) * 0.24,
      0,
      1,
    );
    load = freeLoad * (1 - clutchLock) + inGearLoad * clutchLock;
  }

  return {
    rpm: finalRpm,
    speedMs,
    load: isStalled ? 0 : load,
    clutchLock,
  };
}
