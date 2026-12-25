export type EngineGeneration = "twin-cam" | "m8";

export type ExhaustTopology = "true-dual" | "two-into-one";

export type MufflerProfile = "deep-bass" | "blaring";

export type TuningStage = 0 | 1 | 2 | 3 | 4;

export interface EngineConfig {
  generation: EngineGeneration;
  topology: ExhaustTopology;
  muffler: MufflerProfile;
  stage: TuningStage;
  displacementCi: number;
  idleRpm: number;
  camOverlap: number;
}

export interface EnginePreset {
  id: string;
  name: string;
  note: string;
  config: EngineConfig;
}

export interface ResolvedDspParams {
  firingAngles: [number, number];
  topology: ExhaustTopology;
  pulsePitchHz: number;
  pulseDecayMs: number;
  pulseAttackMs: number;
  pulseHarmonic2: number;
  jitterAmount: number;
  valvetrainGain: number;
  valvetrainFreqHz: number;
  camLopeDepth: number;
  camLopeCeilingRpm: number;
  intakeGain: number;
  driveBase: number;
  driveThrottle: number;
  asymmetry: number;
  lpfIdleHz: number;
  lpfLoadHz: number;
  barkFreqHz: number;
  barkGain: number;
  bassBoost: number;
  headerDelayFrontMs: number;
  headerDelayRearMs: number;
  collectorDelayMs: number;
  pipeFeedback: number;
  dualPan: number;
  decelPopRate: number;
  decelPopGain: number;
  punchDropHz: number;
  punchDropMs: number;
  subThumpHz: number;
  subThumpGain: number;
  subThumpDecayMs: number;
  bodyResHz: number;
  bodyResGain: number;
  pressureBloomGain: number;
}
