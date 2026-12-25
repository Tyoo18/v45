import type {
  EngineConfig,
  EnginePreset,
  ResolvedDspParams,
} from "../types/engine";

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const DISPLACEMENT_LIMITS = {
  "twin-cam": { min: 88, max: 120, defaultCi: 103 },
  m8: { min: 107, max: 135, defaultCi: 114 },
} as const;

export const DEFAULT_CONFIG: EngineConfig = {
  generation: "twin-cam",
  topology: "true-dual",
  muffler: "deep-bass",
  stage: 0,
  displacementCi: 103,
  idleRpm: 960,
  camOverlap: 0.18,
};

export const ENGINE_PRESETS: EnginePreset[] = [
  {
    id: "tc-103-stock",
    name: "Twin Cam 103 Stock",
    note: "True dual, bass bulat, tik-tik valvetrain khas 2-katup",
    config: {
      generation: "twin-cam",
      topology: "true-dual",
      muffler: "deep-bass",
      stage: 0,
      displacementCi: 103,
      idleRpm: 960,
      camOverlap: 0.18,
    },
  },
  {
    id: "tc-103-stage2-blar",
    name: "Twin Cam 103 Stage 2",
    note: "True dual blaring, cam overlap terasa pincang di idle",
    config: {
      generation: "twin-cam",
      topology: "true-dual",
      muffler: "blaring",
      stage: 2,
      displacementCi: 103,
      idleRpm: 920,
      camOverlap: 0.62,
    },
  },
  {
    id: "m8-114-stock",
    name: "M8 114 Stock",
    note: "2-into-1 halus, pembakaran padat, mekanis minim",
    config: {
      generation: "m8",
      topology: "two-into-one",
      muffler: "deep-bass",
      stage: 0,
      displacementCi: 114,
      idleRpm: 880,
      camOverlap: 0.08,
    },
  },
  {
    id: "m8-114-stage2-lope",
    name: "M8 114 Stage 2 Lope",
    note: "2-into-1 blaring, cam agresif bikin idle lebih pincang dari TC stock",
    config: {
      generation: "m8",
      topology: "two-into-one",
      muffler: "blaring",
      stage: 2,
      displacementCi: 114,
      idleRpm: 860,
      camOverlap: 0.78,
    },
  },
  {
    id: "m8-131-stage4",
    name: "M8 131 Stage 4",
    note: "Bore up besar, kompresi tinggi, punchy & decel pop aktif",
    config: {
      generation: "m8",
      topology: "two-into-one",
      muffler: "blaring",
      stage: 4,
      displacementCi: 131,
      idleRpm: 950,
      camOverlap: 0.88,
    },
  },
];

export function stageDefaultCamOverlap(stage: EngineConfig["stage"]): number {
  switch (stage) {
    case 0:
      return 0.12;
    case 1:
      return 0.2;
    case 2:
      return 0.68;
    case 3:
      return 0.78;
    case 4:
      return 0.9;
  }
}

export function resolveDspParams(config: EngineConfig): ResolvedDspParams {
  const isTwinCam = config.generation === "twin-cam";
  const isBlaring = config.muffler === "blaring";
  const isDual = config.topology === "true-dual";

  const ci = clamp(config.displacementCi, 80, 145);
  const ciRatio = ci / 107;
  const stage = config.stage;
  const overlap = clamp(config.camOverlap, 0, 1);

  const stageCompression = stage >= 3 ? (stage === 4 ? 1 : 0.65) : 0;
  const stageOpenPipe = stage >= 1 ? 1 : 0;

  const basePitch = isTwinCam ? 62 : 58;
  const pulsePitchHz = clamp(basePitch / Math.pow(ciRatio, 0.55), 42, 76);
  const pulseDecayMs = clamp(
    (isTwinCam ? 38 : 42) * Math.pow(ciRatio, 0.35),
    28,
    58,
  );
  const pulseAttackMs = clamp(
    (isTwinCam ? 1.6 : 2.0) - stageCompression * 0.65,
    0.75,
    2.6,
  );

  const punchDropHz = clamp(
    (isBlaring ? 96 : 78) + stageCompression * 22 + (ciRatio - 1) * 28,
    65,
    140,
  );
  const punchDropMs = clamp(
    (isBlaring ? 14 : 19) * Math.pow(ciRatio, 0.25),
    11,
    26,
  );

  const subThumpHz = clamp(
    (isTwinCam ? 48 : 44) / Math.pow(ciRatio, 0.45),
    36,
    54,
  );
  const subThumpGain = clamp(
    (isBlaring ? 0.86 : 1.12) + (ciRatio - 1) * 0.48 + stageCompression * 0.14,
    0.75,
    1.5,
  );
  const subThumpDecayMs = clamp(
    (isBlaring ? 48 : 64) * Math.pow(ciRatio, 0.3),
    38,
    80,
  );

  const bodyResHz = clamp(
    (isDual ? 94 : 106) / Math.pow(ciRatio, 0.35),
    74,
    126,
  );
  const bodyResGain = clamp(
    (isBlaring ? 0.62 : 0.78) + (isDual ? 0.08 : 0.14) + stage * 0.05,
    0.55,
    1.18,
  );

  const pressureBloomGain = clamp(
    (isBlaring ? 0.56 : 0.42) + stage * 0.07,
    0.34,
    0.88,
  );

  const jitterBase = isTwinCam ? 0.042 : 0.012;
  const jitterAmount = clamp(jitterBase + overlap * 0.032, 0.01, 0.085);

  const valvetrainGain = isTwinCam
    ? 0.08 + stageCompression * 0.025
    : 0.018 + stageCompression * 0.02;
  const valvetrainFreqHz = isTwinCam ? 3600 : 4100;

  const camLopeDepth = clamp(overlap * (stage >= 2 ? 1.0 : 0.65), 0, 1);
  const camLopeCeilingRpm = 1420 + overlap * 320;

  const intakeGain = 0.06 + stageOpenPipe * 0.09 + stageCompression * 0.04;

  const driveBase =
    (isBlaring ? 2.1 : 1.35) + stage * 0.22 + stageCompression * 0.3;
  const driveThrottle =
    (isBlaring ? 3.2 : 1.4) + stage * 0.35 + stageCompression * 0.45;
  const asymmetry =
    (isBlaring ? 0.42 : 0.14) +
    stageCompression * 0.18 +
    (isDual ? 0.05 : 0.12);

  const lpfIdleHz = isBlaring ? 1150 + stage * 140 : 460 + stage * 65;
  const lpfLoadHz = isBlaring ? 3600 + stage * 240 : 1250 + stage * 160;

  const barkFreqHz = isDual ? 1550 : 1780;
  const barkGain = (isBlaring ? 0.62 : 0.18) + stage * 0.06;

  const bassBoost = clamp(
    (isBlaring ? 1.08 : 1.32) + (ciRatio - 1) * 0.55,
    0.95,
    1.75,
  );

  const headerDelayFrontMs = 4.6;
  const headerDelayRearMs = 6.9;
  const collectorDelayMs = isDual ? 0 : 8.4;
  const pipeFeedback = isBlaring ? 0.38 : 0.24;

  const decelPopRate = stage === 0 ? 0.08 : clamp(0.28 + stage * 0.16, 0, 0.92);
  const decelPopGain = stage === 0 ? 0.18 : isBlaring ? 0.68 : 0.36;

  return {
    firingAngles: [0, 315],
    topology: config.topology,
    pulsePitchHz,
    pulseDecayMs,
    pulseAttackMs,
    pulseHarmonic2: isTwinCam ? 0.38 : 0.28,
    punchDropHz,
    punchDropMs,
    subThumpHz,
    subThumpGain,
    subThumpDecayMs,
    bodyResHz,
    bodyResGain,
    pressureBloomGain,
    jitterAmount,
    valvetrainGain,
    valvetrainFreqHz,
    camLopeDepth,
    camLopeCeilingRpm,
    intakeGain,
    driveBase,
    driveThrottle,
    asymmetry,
    lpfIdleHz,
    lpfLoadHz,
    barkFreqHz,
    barkGain,
    bassBoost,
    headerDelayFrontMs,
    headerDelayRearMs,
    collectorDelayMs,
    pipeFeedback,
    dualPan: isDual ? 0.3 : 0,
    decelPopRate,
    decelPopGain,
  };
}
