const DEFAULT_PARAMS = {
  firingAngles: [0, 315],
  topology: "true-dual",
  pulsePitchHz: 60,
  pulseDecayMs: 38,
  pulseAttackMs: 1.7,
  pulseHarmonic2: 0.36,
  punchDropHz: 82,
  punchDropMs: 18,
  subThumpHz: 46,
  subThumpGain: 1.08,
  subThumpDecayMs: 60,
  bodyResHz: 96,
  bodyResGain: 0.78,
  pressureBloomGain: 0.46,
  jitterAmount: 0.04,
  valvetrainGain: 0.08,
  valvetrainFreqHz: 3600,
  camLopeDepth: 0.18,
  camLopeCeilingRpm: 1500,
  intakeGain: 0.06,
  driveBase: 1.4,
  driveThrottle: 1.6,
  asymmetry: 0.15,
  lpfIdleHz: 480,
  lpfLoadHz: 1300,
  barkFreqHz: 1550,
  barkGain: 0.2,
  bassBoost: 1.3,
  headerDelayFrontMs: 4.6,
  headerDelayRearMs: 6.9,
  collectorDelayMs: 8.4,
  pipeFeedback: 0.25,
  dualPan: 0.3,
  decelPopRate: 0.1,
  decelPopGain: 0.2,
};

function clamp(v, min, max) {
  return v < min ? min : v > max ? max : v;
}

function createDelayLine(maxMs, sr) {
  const size = Math.max(64, Math.ceil((maxMs / 1000) * sr) + 4);
  return {
    buf: new Float32Array(size),
    idx: 0,
    size,
    lpState: 0,
  };
}

function processDelay(line, input, delaySamples, feedback) {
  const clampedDelay = clamp(delaySamples, 1, line.size - 2);
  let rIdx = line.idx - clampedDelay;
  if (rIdx < 0) rIdx += line.size;
  const i0 = Math.floor(rIdx);
  const i1 = (i0 + 1) % line.size;
  const frac = rIdx - i0;
  const delayed = line.buf[i0] * (1 - frac) + line.buf[i1] * frac;

  line.lpState += 0.35 * (delayed - line.lpState);
  line.buf[line.idx] = input + line.lpState * feedback;
  line.idx = (line.idx + 1) % line.size;

  return input + delayed * 0.55;
}

function createSvf() {
  return { ic1: 0, ic2: 0 };
}

function processSvf(svf, x, fc, q, sr) {
  const safeFc = clamp(fc, 30, sr * 0.42);
  const g = Math.tan((Math.PI * safeFc) / sr);
  const k = 1 / Math.max(0.5, q);
  const a1 = 1 / (1 + g * (g + k));
  const a2 = g * a1;
  const a3 = g * a2;
  const v3 = x - svf.ic2;
  const v1 = a1 * svf.ic1 + a2 * v3;
  const v2 = svf.ic2 + a2 * svf.ic1 + a3 * v3;
  svf.ic1 = 2 * v1 - svf.ic1;
  svf.ic2 = 2 * v2 - svf.ic2;
  return { lp: v2, bp: v1 };
}

function createPulseSlot() {
  return {
    active: false,
    age: 0,
    phase: 0,
    subPhase: 0,
    freq: 60,
    subFreq: 46,
    amp: 0,
    noiseAmp: 0,
    dropHz: 82,
    dropSec: 0.018,
  };
}

function shapeExhaust(x, drive, asym) {
  const bias = asym * drive * 0.2;
  return Math.tanh(x * drive + bias) - Math.tanh(bias);
}

function softLimit(x) {
  const ax = Math.abs(x);
  if (ax <= 0.72) return x;
  const sign = x < 0 ? -1 : 1;
  return sign * (0.72 + Math.tanh((ax - 0.72) * 1.65) * 0.28);
}

class V45Processor extends AudioWorkletProcessor {
  static get parameterDescriptors() {
    return [
      {
        name: "rpm",
        defaultValue: 960,
        minValue: 0,
        maxValue: 6500,
        automationRate: "k-rate",
      },
      {
        name: "throttle",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "load",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "gain",
        defaultValue: 0.72,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "cranking",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
      {
        name: "shiftCut",
        defaultValue: 0,
        minValue: 0,
        maxValue: 1,
        automationRate: "k-rate",
      },
    ];
  }

  constructor() {
    super();
    this.params = { ...DEFAULT_PARAMS };
    this.sr = sampleRate;
    this.rng = 0x5f3759df;

    this.crankDeg = 0;
    this.smoothRpm = 960;
    this.smoothThrottle = 0;
    this.smoothLoad = 0;
    this.slowThrottle = 0;
    this.blipBloom = 0;
    this.smoothGain = 0.72;
    this.lastBlockRpm = 960;
    this.rpmVelocity = 0;

    this.rpmOffset = 0;
    this.pendingSurge = [false, false];
    this.slots = [
      [createPulseSlot(), createPulseSlot(), createPulseSlot()],
      [createPulseSlot(), createPulseSlot(), createPulseSlot()],
    ];
    this.slotCursor = [0, 0];

    this.valveEnv = 0;
    this.valveSvf = createSvf();
    this.intakeSvf = createSvf();
    this.popAge = 1;
    this.popAmp = 0;
    this.popCooldown = 0;

    this.delayFront = createDelayLine(30, this.sr);
    this.delayRear = createDelayLine(30, this.sr);
    this.delayCollector = createDelayLine(30, this.sr);

    this.lpfFront = createSvf();
    this.lpfRear = createSvf();
    this.barkFront = createSvf();
    this.barkRear = createSvf();
    this.bodyFront = createSvf();
    this.bodyRear = createSvf();
    this.bassFront = createSvf();
    this.bassRear = createSvf();
    this.subFront = createSvf();
    this.subRear = createSvf();

    this.dcPrevX = [0, 0];
    this.dcPrevY = [0, 0];

    this.telSamples = 0;
    this.telInterval = Math.max(256, Math.round(this.sr / 60));
    this.pendingFireF = 0;
    this.pendingFireR = 0;

    this.starterPhase = 0;
    this.starterSvf = createSvf();
    this.prevShiftCut = 0;
    this.prevCranking = 0;
    this.solenoidAge = 1;
    this.solenoidSvf = createSvf();

    this.chugSlots = [
      {
        active: false,
        age: 0,
        phase: 0,
        freq: 72,
        noiseFreq: 680,
        amp: 0,
        dur: 0.14,
        cylIdx: 0,
      },
      {
        active: false,
        age: 0,
        phase: 0,
        freq: 72,
        noiseFreq: 680,
        amp: 0,
        dur: 0.14,
        cylIdx: 0,
      },
    ];
    this.chugCursor = 0;
    this.chugSvfF = createSvf();
    this.chugSvfR = createSvf();
    this.chugLpF = createSvf();
    this.chugLpR = createSvf();

    this.igniteAge = 1;
    this.igniteStrength = 1;
    this.igniteSubPhase = 0;
    this.igniteSvf = createSvf();
    this.igniteSubSvf = createSvf();

    this.port.onmessage = (event) => {
      const msg = event.data;
      if (!msg) return;
      if (msg.type === "config" && msg.params) {
        this.params = { ...this.params, ...msg.params };
      } else if (msg.type === "ignite") {
        this.igniteAge = 0;
        this.igniteStrength = clamp(
          typeof msg.strength === "number" ? msg.strength : 1,
          0.7,
          1.5,
        );
        this.igniteSubPhase = 0;
        this.blipBloom = 1;
        this.pendingFireF = Math.max(this.pendingFireF, 1.45);
        this.pendingFireR = Math.max(this.pendingFireR, 1.25);
        this.fireCylinder(
          0,
          Math.max(540, this.smoothRpm),
          0.96,
          1,
          1.65 * this.igniteStrength,
        );
      }
    };
  }

  nextRand() {
    let x = this.rng;
    x ^= x << 13;
    x ^= x >>> 17;
    x ^= x << 5;
    this.rng = x;
    return (x >>> 0) / 4294967296;
  }

  nextNoise() {
    return this.nextRand() * 2 - 1;
  }

  triggerAirChug(cylIdx, rpmNow) {
    const p = this.params;
    const cursor = this.chugCursor;
    const slot = this.chugSlots[cursor];
    this.chugCursor = cursor ^ 1;

    const rpmScale = clamp(rpmNow / 200, 0.65, 1.55);
    slot.active = true;
    slot.age = 0;
    slot.phase = 0;
    slot.freq = clamp(p.pulsePitchHz * 1.18 + this.nextNoise() * 4, 48, 88);
    slot.noiseFreq = clamp(
      (p.lpfIdleHz > 800 ? 780 : 590) + this.nextNoise() * 65,
      420,
      920,
    );
    slot.amp =
      clamp(0.88 + this.nextRand() * 0.28, 0.72, 1.26) *
      (cylIdx === 0 ? 1 : 0.94);
    slot.dur = clamp(0.165 / Math.pow(rpmScale, 0.55), 0.095, 0.22);
    slot.cylIdx = cylIdx;
  }

  sampleAirChugs(dt) {
    let front = 0;
    let rear = 0;
    for (let i = 0; i < 2; i++) {
      const slot = this.chugSlots[i];
      if (!slot.active) continue;

      const t = slot.age;
      if (t >= slot.dur) {
        slot.active = false;
        continue;
      }

      const u = t / slot.dur;
      const swellEnv =
        Math.sin(Math.min(1, u / 0.28) * Math.PI * 0.5) *
        Math.exp(-Math.max(0, t - slot.dur * 0.16) / (slot.dur * 0.34));
      const toneEnv =
        (1 - Math.exp(-t / 0.011)) * Math.exp(-t / (slot.dur * 0.28));

      const instFreq = slot.freq * (1.28 - 0.56 * u);
      slot.phase += Math.PI * 2 * instFreq * dt;
      const thoom = Math.sin(slot.phase) * toneEnv * 0.86;

      const sweepFc = clamp(
        slot.noiseFreq * Math.exp(-u * 1.65) + 125,
        130,
        1100,
      );
      const svf = slot.cylIdx === 0 ? this.chugSvfF : this.chugSvfR;
      const lp = slot.cylIdx === 0 ? this.chugLpF : this.chugLpR;
      const rawAir = this.nextNoise() * swellEnv;
      const whoosh = processSvf(svf, rawAir, sweepFc, 1.35, this.sr).bp * 1.7;
      const puffLow = processSvf(lp, rawAir, 210, 0.85, this.sr).lp * 1.15;

      const sig = (thoom + whoosh + puffLow) * slot.amp;
      if (slot.cylIdx === 0) front += sig;
      else rear += sig;

      slot.age += dt;
    }
    return { front, rear };
  }

  fireCylinder(cylIdx, rpmNow, loadNow, bloomNow, ampScale = 1) {
    const p = this.params;
    const lugVar = rpmNow < 2200 && loadNow > 0.5 ? 0.035 * loadNow : 0;
    const jitter = this.nextNoise() * (p.jitterAmount + lugVar);
    const rpmNorm = clamp((rpmNow - 800) / 5200, 0, 1);

    let lopeFade = 0;
    if (p.camLopeDepth > 0 && rpmNow < p.camLopeCeilingRpm) {
      const span = Math.max(220, p.camLopeCeilingRpm - 720);
      const t = clamp((p.camLopeCeilingRpm - rpmNow) / span, 0, 1);
      lopeFade = t * t * p.camLopeDepth;
    }

    let lopeAmp = 1;
    if (lopeFade > 0.01) {
      if (this.pendingSurge[cylIdx]) {
        lopeAmp = 1 + 0.36 * lopeFade;
        this.rpmOffset += 48 * lopeFade;
        this.pendingSurge[cylIdx] = false;
      } else if (this.nextRand() < 0.48 * lopeFade + 0.12) {
        lopeAmp = clamp(1 - (0.56 + this.nextRand() * 0.22) * lopeFade, 0.2, 1);
        this.rpmOffset -= 55 * lopeFade;
        this.pendingSurge[cylIdx] = true;
      }
    }

    const cursor = this.slotCursor[cylIdx];
    const slot = this.slots[cylIdx][cursor];
    this.slotCursor[cylIdx] = (cursor + 1) % 3;

    const pressureAmp = 1 + loadNow * 0.38 + bloomNow * 0.22;

    slot.active = true;
    slot.age = 0;
    slot.phase = 0;
    slot.subPhase = 0;
    slot.freq = clamp(
      p.pulsePitchHz * (1 + rpmNorm * 0.32) * (1 + jitter * 0.38),
      36,
      140,
    );
    slot.subFreq = clamp(
      p.subThumpHz * (1 + rpmNorm * 0.16) * (1 + jitter * 0.2),
      32,
      72,
    );
    slot.dropHz = p.punchDropHz * (0.72 + loadNow * 0.56 + bloomNow * 0.34);
    slot.dropSec = Math.max(0.008, p.punchDropMs / 1000);
    slot.amp =
      clamp(lopeAmp * pressureAmp * (1 + jitter), 0.15, 1.85) * ampScale;
    slot.noiseAmp = slot.amp * (0.45 + loadNow * 0.58);

    this.valveEnv = Math.min(
      1.4,
      this.valveEnv + (0.72 + rpmNorm * 0.38) * Math.max(0.3, ampScale),
    );

    if (cylIdx === 0) {
      this.pendingFireF = Math.max(this.pendingFireF, clamp(slot.amp, 0, 1.5));
    } else {
      this.pendingFireR = Math.max(this.pendingFireR, clamp(slot.amp, 0, 1.5));
    }
  }

  sampleCylinder(cylIdx, rpmNow, dt) {
    const p = this.params;
    const rpmNorm = clamp((rpmNow - 800) / 5200, 0, 1);
    const attackSec = p.pulseAttackMs / 1000;
    const decaySec = p.pulseDecayMs / 1000 / (1 + rpmNorm * 0.9);
    const subDecaySec = p.subThumpDecayMs / 1000 / (1 + rpmNorm * 1.55);
    const maxLife = Math.max(decaySec, subDecaySec) * 5.5;
    const slotList = this.slots[cylIdx];

    let exhaust = 0;
    let sub = 0;

    for (let i = 0; i < 3; i++) {
      const slot = slotList[i];
      if (!slot.active) continue;

      const t = slot.age;
      if (t > maxLife) {
        slot.active = false;
        continue;
      }

      const dropFactor = Math.exp(-t / slot.dropSec);
      const env = (1 - Math.exp(-t / attackSec)) * Math.exp(-t / decaySec);
      const subEnv =
        (1 - Math.exp(-t / (attackSec * 1.15))) * Math.exp(-t / subDecaySec);

      const body =
        Math.sin(slot.phase) +
        p.pulseHarmonic2 * Math.sin(slot.phase * 2) +
        0.14 * Math.sin(slot.phase * 3);
      const transient =
        Math.exp(-t / 0.0052) * this.nextNoise() * slot.noiseAmp;

      exhaust += (body * env * 0.8 + transient * 0.52) * slot.amp;
      sub += Math.sin(slot.subPhase) * subEnv * slot.amp;

      const instFreq = slot.freq + slot.dropHz * dropFactor;
      const instSubFreq = slot.subFreq + slot.dropHz * 0.52 * dropFactor;
      slot.phase += Math.PI * 2 * instFreq * dt;
      slot.subPhase += Math.PI * 2 * instSubFreq * dt;
      slot.age += dt;
    }

    return { exhaust, sub };
  }

  dcBlock(x, ch) {
    const y = x - this.dcPrevX[ch] + 0.9985 * this.dcPrevY[ch];
    this.dcPrevX[ch] = x;
    this.dcPrevY[ch] = y;
    return y;
  }

  process(inputs, outputs, parameters) {
    const output = outputs[0];
    if (!output || output.length === 0) return true;

    const outL = output[0];
    const outR = output.length > 1 ? output[1] : null;
    const frames = outL.length;
    const dt = 1 / this.sr;
    const p = this.params;

    const targetRpm = parameters.rpm[0];
    const targetThrottle = parameters.throttle[0];
    const targetLoad = parameters.load[0];
    const targetGain = parameters.gain[0];
    const targetCranking = parameters.cranking[0];
    const targetShiftCut = parameters.shiftCut[0];

    const rpmSmoothCoeff = 1 - Math.exp(-dt / 0.03);
    const throttleSmoothCoeff = 1 - Math.exp(-dt / 0.025);
    const loadSmoothCoeff = 1 - Math.exp(-dt / 0.03);
    const slowThrottleCoeff = 1 - Math.exp(-dt / 0.22);
    const bloomDecay = Math.exp(-dt / 0.19);
    const gainSmoothCoeff = 1 - Math.exp(-dt / 0.02);
    const rpmOffsetDecay = Math.exp(-dt / 0.14);
    const valveDecay = Math.exp(-dt / 0.0018);

    const blockSec = frames * dt;
    this.rpmVelocity =
      (this.smoothRpm - this.lastBlockRpm) / Math.max(blockSec, 1e-4);
    this.lastBlockRpm = this.smoothRpm;

    const frontDelaySamples = (p.headerDelayFrontMs / 1000) * this.sr;
    const rearDelaySamples = (p.headerDelayRearMs / 1000) * this.sr;
    const collectorDelaySamples = (p.collectorDelayMs / 1000) * this.sr;

    for (let i = 0; i < frames; i++) {
      this.smoothRpm += (targetRpm - this.smoothRpm) * rpmSmoothCoeff;
      this.smoothThrottle +=
        (targetThrottle - this.smoothThrottle) * throttleSmoothCoeff;
      this.smoothLoad += (targetLoad - this.smoothLoad) * loadSmoothCoeff;
      this.smoothGain += (targetGain - this.smoothGain) * gainSmoothCoeff;
      this.rpmOffset *= rpmOffsetDecay;

      const throttleJump = targetThrottle - this.slowThrottle;
      this.slowThrottle += throttleJump * slowThrottleCoeff;
      if (throttleJump > 0.08) {
        this.blipBloom = Math.min(
          1,
          Math.max(this.blipBloom, throttleJump * 1.45),
        );
      }
      this.blipBloom *= bloomDecay;

      const shiftCutActive = targetShiftCut >= 0.5;
      if (shiftCutActive && this.prevShiftCut < 0.5 && this.smoothRpm > 1400) {
        this.popAge = 0;
        this.popAmp =
          (0.45 + this.nextRand() * 0.35) * Math.max(0.45, p.decelPopGain);
      }
      this.prevShiftCut = targetShiftCut;

      if (targetCranking >= 0.5 && this.prevCranking < 0.5) {
        this.solenoidAge = 0;
      }
      this.prevCranking = targetCranking;

      if (this.smoothRpm < 60 && targetCranking < 0.5) {
        outL[i] = 0;
        if (outR) outR[i] = 0;
        continue;
      }

      const effectiveRpm = clamp(this.smoothRpm + this.rpmOffset, 280, 6800);
      const rpmNorm = clamp((effectiveRpm - 800) / 5200, 0, 1);
      const throttle = this.smoothThrottle;
      const effectiveLoad = clamp(
        this.smoothLoad + this.blipBloom * 0.45,
        0,
        1,
      );

      const degStep = (effectiveRpm / 60) * 360 * dt;
      const prevDeg = this.crankDeg;
      const nextDeg = prevDeg + degStep;
      const wrapped = nextDeg >= 720;

      for (let c = 0; c < 2; c++) {
        const fireDeg = p.firingAngles[c];
        const hit = wrapped
          ? fireDeg >= prevDeg || fireDeg < nextDeg - 720
          : fireDeg >= prevDeg && fireDeg < nextDeg;
        if (hit) {
          const isCrank = targetCranking >= 0.5;
          if (isCrank) {
            this.triggerAirChug(c, effectiveRpm);
            if (effectiveRpm > 310) {
              this.fireCylinder(c, effectiveRpm, 0.45, 0.2, 0.58);
            }
          } else {
            const ampScale = shiftCutActive ? 0.06 : 1;
            this.fireCylinder(
              c,
              effectiveRpm,
              effectiveLoad,
              this.blipBloom,
              ampScale,
            );
          }
        }
      }

      this.crankDeg = wrapped ? nextDeg - 720 : nextDeg;

      const cylF = this.sampleCylinder(0, effectiveRpm, dt);
      const cylR = this.sampleCylinder(1, effectiveRpm, dt);

      if (shiftCutActive) {
        cylF.exhaust *= 0.14;
        cylF.sub *= 0.12;
        cylR.exhaust *= 0.14;
        cylR.sub *= 0.12;
      }

      const air = this.sampleAirChugs(dt);

      let igniteExhaust = 0;
      let igniteSub = 0;
      if (this.igniteAge < 0.24) {
        const t = this.igniteAge;
        const blastEnv = Math.exp(-t / 0.052);
        const subEnv = (1 - Math.exp(-t / 0.0022)) * Math.exp(-t / 0.095);
        const instSub = 36 + 132 * Math.exp(-t / 0.024);
        this.igniteSubPhase += Math.PI * 2 * instSub * dt;
        igniteSub =
          Math.sin(this.igniteSubPhase) * subEnv * 1.45 * this.igniteStrength;

        const blastFc = clamp(2400 * Math.exp(-t / 0.048) + 240, 220, 2800);
        const rawBlast =
          this.nextNoise() * blastEnv * 1.35 * this.igniteStrength;
        const barkBlast =
          processSvf(this.igniteSvf, rawBlast, blastFc, 1.15, this.sr).bp * 1.5;
        const chestBlast =
          processSvf(this.igniteSubSvf, rawBlast, 180, 0.9, this.sr).lp * 1.1;
        igniteExhaust =
          (barkBlast + chestBlast) * (p.lpfIdleHz > 800 ? 1.18 : 0.92);

        this.igniteAge += dt;
      }

      const pipeFront = processDelay(
        this.delayFront,
        cylF.exhaust + air.front * 0.72 + igniteExhaust * 0.45,
        frontDelaySamples,
        p.pipeFeedback * 0.72,
      );
      const pipeRear = processDelay(
        this.delayRear,
        cylR.exhaust + air.rear * 0.72 + igniteExhaust * 0.45,
        rearDelaySamples,
        p.pipeFeedback * 0.72,
      );

      let popSample = 0;
      if (this.popCooldown > 0) {
        this.popCooldown -= dt;
      } else if (
        throttle < 0.06 &&
        this.rpmVelocity < -180 &&
        effectiveRpm > 1200 &&
        this.nextRand() < p.decelPopRate * 0.008
      ) {
        this.popAge = 0;
        this.popAmp = (0.48 + this.nextRand() * 0.52) * p.decelPopGain;
        this.popCooldown = 0.06 + this.nextRand() * 0.16;
      }

      if (this.popAge < 0.042) {
        const popEnv = Math.exp(-this.popAge / 0.0095);
        popSample = this.nextNoise() * popEnv * this.popAmp;
        this.popAge += dt;
      }

      const drive = p.driveBase + effectiveLoad * p.driveThrottle;
      const lpfCutoff =
        p.lpfIdleHz +
        (p.lpfLoadHz - p.lpfIdleHz) * Math.pow(effectiveLoad, 0.78);
      const barkMix = p.barkGain * (0.25 + 0.75 * effectiveLoad);
      const bassMix = (p.bassBoost - 1) * 0.8;
      const bodyMix = p.bodyResGain * (0.72 + 0.52 * effectiveLoad);
      const subGain =
        p.subThumpGain *
        (0.75 + 0.5 * effectiveLoad) *
        (1 + this.blipBloom * 0.25) *
        0.68;

      let leftExhaust = 0;
      let rightExhaust = 0;
      let leftSub = 0;
      let rightSub = 0;

      if (p.topology === "true-dual") {
        const sF = shapeExhaust(
          pipeFront + popSample * 0.65,
          drive,
          p.asymmetry,
        );
        const sR = shapeExhaust(
          pipeRear + popSample * 0.55,
          drive,
          p.asymmetry,
        );

        const fLpf = processSvf(this.lpfFront, sF, lpfCutoff, 0.75, this.sr).lp;
        const rLpf = processSvf(
          this.lpfRear,
          sR,
          lpfCutoff * 0.96,
          0.75,
          this.sr,
        ).lp;

        const fBark = processSvf(
          this.barkFront,
          sF,
          p.barkFreqHz,
          1.4,
          this.sr,
        ).bp;
        const rBark = processSvf(
          this.barkRear,
          sR,
          p.barkFreqHz * 0.93,
          1.4,
          this.sr,
        ).bp;

        const fBody = processSvf(
          this.bodyFront,
          sF,
          p.bodyResHz,
          1.9,
          this.sr,
        ).bp;
        const rBody = processSvf(
          this.bodyRear,
          sR,
          p.bodyResHz * 0.95,
          1.9,
          this.sr,
        ).bp;

        const fBass = processSvf(this.bassFront, sF, 82, 0.95, this.sr).lp;
        const rBass = processSvf(this.bassRear, sR, 76, 0.95, this.sr).lp;

        const chF = fLpf + fBark * barkMix + fBody * bodyMix + fBass * bassMix;
        const chR = rLpf + rBark * barkMix + rBody * bodyMix + rBass * bassMix;

        const subDrive = 1.15 + effectiveLoad * 0.35;
        const cleanSubF = processSvf(
          this.subFront,
          Math.tanh(cylF.sub * subDrive),
          132,
          0.85,
          this.sr,
        ).lp;
        const cleanSubR = processSvf(
          this.subRear,
          Math.tanh(cylR.sub * subDrive),
          126,
          0.85,
          this.sr,
        ).lp;

        const pan = p.dualPan;
        leftExhaust =
          chF * (0.5 + pan) +
          chR * (0.5 - pan) +
          igniteExhaust * 0.55 +
          air.front * 0.24 +
          air.rear * 0.14;
        rightExhaust =
          chF * (0.5 - pan) +
          chR * (0.5 + pan) +
          igniteExhaust * 0.55 +
          air.front * 0.14 +
          air.rear * 0.24;
        leftSub =
          (cleanSubF * (0.5 + pan * 0.6) + cleanSubR * (0.5 - pan * 0.6)) *
            subGain +
          igniteSub * 0.9;
        rightSub =
          (cleanSubF * (0.5 - pan * 0.6) + cleanSubR * (0.5 + pan * 0.6)) *
            subGain +
          igniteSub * 0.9;
      } else {
        const merged = pipeFront + pipeRear + popSample;
        const collected = processDelay(
          this.delayCollector,
          merged * 0.62,
          collectorDelaySamples,
          p.pipeFeedback,
        );
        const shaped = shapeExhaust(collected, drive * 1.05, p.asymmetry);
        const lpf = processSvf(
          this.lpfFront,
          shaped,
          lpfCutoff,
          0.8,
          this.sr,
        ).lp;
        const bark = processSvf(
          this.barkFront,
          shaped,
          p.barkFreqHz,
          1.65,
          this.sr,
        ).bp;
        const body = processSvf(
          this.bodyFront,
          shaped,
          p.bodyResHz,
          2.1,
          this.sr,
        ).bp;
        const bass = processSvf(this.bassFront, shaped, 78, 1.0, this.sr).lp;

        const subDrive = 1.15 + effectiveLoad * 0.35;
        const cleanSub =
          processSvf(
            this.subFront,
            Math.tanh((cylF.sub + cylR.sub) * 0.72 * subDrive),
            128,
            0.9,
            this.sr,
          ).lp * subGain;

        const mono =
          lpf +
          bark * barkMix +
          body * bodyMix +
          bass * bassMix +
          igniteExhaust * 0.55 +
          (air.front + air.rear) * 0.2;
        leftExhaust = mono;
        rightExhaust = mono;
        leftSub = cleanSub + igniteSub * 0.9;
        rightSub = cleanSub + igniteSub * 0.9;
      }

      const pressureBloom = 1 + effectiveLoad * p.pressureBloomGain * 0.32;
      const valveNoise = this.nextNoise() * this.valveEnv * p.valvetrainGain;
      this.valveEnv *= valveDecay;
      const valveClick = processSvf(
        this.valveSvf,
        valveNoise,
        p.valvetrainFreqHz,
        2.4,
        this.sr,
      ).bp;

      const intakeMod = 0.65 + 0.35 * Math.sin((this.crankDeg * Math.PI) / 180);
      const intakeRaw =
        this.nextNoise() * throttle * (0.55 + 0.45 * rpmNorm) * intakeMod;
      const intakeSig =
        processSvf(
          this.intakeSvf,
          intakeRaw,
          540 + throttle * 460,
          1.1,
          this.sr,
        ).bp * p.intakeGain;

      let solenoidSig = 0;
      if (this.solenoidAge < 0.028) {
        const sEnv = Math.exp(-this.solenoidAge / 0.0055);
        solenoidSig = processSvf(
          this.solenoidSvf,
          this.nextNoise() * sEnv * 0.95,
          1450,
          1.8,
          this.sr,
        ).bp;
        this.solenoidAge += dt;
      }

      let starterSig = 0;
      if (targetCranking > 0.01) {
        const rpmRatio = clamp(this.smoothRpm / 200, 0.4, 1.8);
        const motorFreq = 86 + rpmRatio * 48;
        this.starterPhase += Math.PI * 2 * motorFreq * dt;
        const rumble =
          Math.sin(this.starterPhase) * 0.55 +
          Math.sin(this.starterPhase * 1.98) * 0.25;
        const gearGrind = processSvf(
          this.starterSvf,
          this.nextNoise() * 0.45,
          460 + rpmRatio * 180,
          1.6,
          this.sr,
        ).bp;
        const compLoad =
          0.52 +
          0.48 *
            Math.pow(
              Math.max(0, Math.cos((this.crankDeg * Math.PI) / 180)),
              1.5,
            );
        starterSig =
          (rumble * 0.14 + gearGrind * 0.16) * targetCranking * compLoad;
      }

      const gain = this.smoothGain * 0.56 * pressureBloom;
      const rawL = softLimit(
        (this.dcBlock(leftExhaust + leftSub, 0) +
          valveClick +
          intakeSig +
          starterSig +
          solenoidSig) *
          gain,
      );
      const rawR = softLimit(
        (this.dcBlock(rightExhaust + rightSub, 1) +
          valveClick +
          intakeSig +
          starterSig +
          solenoidSig) *
          gain,
      );

      this.telSamples += 1;
      if (this.telSamples >= this.telInterval) {
        this.telSamples = 0;
        this.port.postMessage({
          type: "telemetry",
          crankDeg: this.crankDeg,
          rpmOffset: this.rpmOffset,
          fireF: this.pendingFireF,
          fireR: this.pendingFireR,
        });
        this.pendingFireF = 0;
        this.pendingFireR = 0;
      }

      outL[i] = rawL;
      if (outR) outR[i] = rawR;
    }

    return true;
  }
}

registerProcessor("v45-processor", V45Processor);
