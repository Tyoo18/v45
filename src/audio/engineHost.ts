import {
  computeClutchLock,
  speedMsToKmh,
  stepDrivetrain,
  type Gear,
} from "../dsp/drivetrain";
import { DEFAULT_CONFIG, resolveDspParams } from "../dsp/harleySpec";
import {
  evaluateCrankRpm,
  rollStartSequence,
  type StartSequenceProfile,
} from "../dsp/starter";
import type { EngineConfig } from "../types/engine";

export interface EngineTelemetry {
  isRunning: boolean;
  isStalled: boolean;
  rpm: number;
  throttle: number;
  load: number;
  gear: Gear;
  clutchPull: number;
  speedKmh: number;
  brake: number;
  isRevLimiting: boolean;
  config: EngineConfig;
  crankDeg: number;
  rpmOffset: number;
  fireF: number;
  fireR: number;
  isCranking: boolean;
  startLabel: string | null;
  qsEnabled: boolean;
  shiftNotice: string | null;
}

function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

function isTextEntryElement(target: EventTarget | null): boolean {
  if (!(target instanceof HTMLElement)) return false;
  if (target.isContentEditable) return true;
  const tag = target.tagName;
  if (tag === "TEXTAREA") return true;
  if (tag === "INPUT") {
    const type = (target as HTMLInputElement).type.toLowerCase();
    return (
      type === "text" ||
      type === "search" ||
      type === "number" ||
      type === "email" ||
      type === "password" ||
      type === "url" ||
      type === "tel"
    );
  }
  return false;
}

export class HarleyEngineHost {
  private ctx: AudioContext | null = null;
  private workletNode: AudioWorkletNode | null = null;
  private analyser: AnalyserNode | null = null;

  private rpmParam: AudioParam | null = null;
  private throttleParam: AudioParam | null = null;
  private loadParam: AudioParam | null = null;
  private gainParam: AudioParam | null = null;
  private crankingParam: AudioParam | null = null;
  private shiftCutParam: AudioParam | null = null;

  private config: EngineConfig;
  private isRunning = false;
  private isStalled = false;
  private stallTimer = 0;
  private isDisposed = false;
  private initPromise: Promise<void> | null = null;

  private rpm = 0;
  private speedMs = 0;
  private gear: Gear = 0;
  private manualRpm: number | null = null;
  private manualThrottle = 0;
  private keyThrottle = 0;
  private prevThrottle = 0;
  private manualClutchPull = 0;
  private keyClutchPull = 0;
  private manualBrake = 0;
  private keyBrake = 0;
  private load = 0;
  private gain = 0.72;
  private revCutTimer = 0;

  private pointerClutchPull = 0;
  private pointerBrake = 0;
  private workletCrankDeg = 0;
  private workletRpmOffset = 0;
  private workletFireF = 0;
  private workletFireR = 0;

  private isCranking = false;
  private crankProfile: StartSequenceProfile | null = null;
  private crankElapsed = 0;
  private flarePhase: "none" | "surge" | "settle" = "none";
  private flareElapsed = 0;
  private activeFlareThrottle = 0.85;
  private activeSurgePeakRpm = 1850;
  private qsEnabled = false;
  private shiftCutTimer = 0;
  private autoBlipTimer = 0;
  private autoBlipTarget = 0;
  private shiftNotice: string | null = null;
  private shiftNoticeTimer = 0;

  private rafId: number | null = null;
  private lastFrameMs = 0;
  private unbindKeys: (() => void) | null = null;

  constructor(initialConfig: EngineConfig = DEFAULT_CONFIG) {
    this.config = { ...initialConfig };
  }

  private getMaxRpm(): number {
    const base = this.config.generation === "twin-cam" ? 5600 : 5800;
    return this.config.stage >= 2 ? base + 300 : base;
  }

  private getEffectiveThrottle(): number {
    return clamp(Math.max(this.manualThrottle, this.keyThrottle), 0, 1);
  }

  private getEffectiveClutchPull(): number {
    return clamp(
      Math.max(
        this.manualClutchPull,
        this.keyClutchPull,
        this.pointerClutchPull,
      ),
      0,
      1,
    );
  }

  private getEffectiveBrake(): number {
    return clamp(
      Math.max(this.manualBrake, this.keyBrake, this.pointerBrake),
      0,
      1,
    );
  }

  private setNotice(text: string, duration = 0.95): void {
    this.shiftNotice = text;
    this.shiftNoticeTimer = duration;
  }

  private async ensureInitialized(): Promise<void> {
    if (this.isDisposed) return;

    if (this.ctx && this.workletNode) {
      if (this.ctx.state === "suspended") {
        await this.ctx.resume();
      }
      return;
    }

    if (this.initPromise) {
      await this.initPromise;
      return;
    }

    this.initPromise = this.setupAudioGraph();
    try {
      await this.initPromise;
    } finally {
      this.initPromise = null;
    }
  }

  private async setupAudioGraph(): Promise<void> {
    const AudioCtx =
      window.AudioContext ||
      (window as Window & { webkitAudioContext?: typeof AudioContext })
        .webkitAudioContext;

    if (!AudioCtx) {
      throw new Error("Browser ini tidak mendukung Web Audio API.");
    }

    const ctx = new AudioCtx({ latencyHint: "interactive" });
    const workletUrl = `${import.meta.env.BASE_URL}worklets/v45-processor.js`;

    try {
      await ctx.audioWorklet.addModule(workletUrl);
      if (this.isDisposed) {
        await ctx.close();
        return;
      }

      const workletNode = new AudioWorkletNode(ctx, "v45-processor", {
        numberOfInputs: 0,
        numberOfOutputs: 1,
        outputChannelCount: [2],
      });

      workletNode.port.onmessage = (event) => {
        const msg = event.data as {
          type?: string;
          crankDeg?: number;
          rpmOffset?: number;
          fireF?: number;
          fireR?: number;
        };
        if (msg?.type !== "telemetry") return;
        if (typeof msg.crankDeg === "number")
          this.workletCrankDeg = msg.crankDeg;
        if (typeof msg.rpmOffset === "number")
          this.workletRpmOffset = msg.rpmOffset;
        if (typeof msg.fireF === "number" && msg.fireF > 0) {
          this.workletFireF = Math.max(this.workletFireF, msg.fireF);
        }
        if (typeof msg.fireR === "number" && msg.fireR > 0) {
          this.workletFireR = Math.max(this.workletFireR, msg.fireR);
        }
      };

      const analyser = ctx.createAnalyser();
      analyser.fftSize = 2048;
      analyser.smoothingTimeConstant = 0.78;

      workletNode.connect(analyser);
      analyser.connect(ctx.destination);

      this.ctx = ctx;
      this.workletNode = workletNode;
      this.analyser = analyser;

      this.rpmParam = workletNode.parameters.get("rpm") ?? null;
      this.throttleParam = workletNode.parameters.get("throttle") ?? null;
      this.loadParam = workletNode.parameters.get("load") ?? null;
      this.gainParam = workletNode.parameters.get("gain") ?? null;
      this.crankingParam = workletNode.parameters.get("cranking") ?? null;
      this.shiftCutParam = workletNode.parameters.get("shiftCut") ?? null;

      this.pushParamsToWorklet();
      this.syncAudioParams(this.getEffectiveThrottle(), this.load);

      if (ctx.state === "suspended") {
        await ctx.resume();
      }
    } catch (error) {
      await ctx.close().catch(() => {});
      throw error;
    }
  }

  private pushParamsToWorklet(): void {
    if (!this.workletNode) return;
    const params = resolveDspParams(this.config);
    this.workletNode.port.postMessage({ type: "config", params });
  }

  private syncAudioParams(throttleValue: number, loadValue: number): void {
    if (this.rpmParam) {
      this.rpmParam.value = clamp(this.rpm, 0, 6500);
    }
    if (this.throttleParam) {
      this.throttleParam.value = clamp(throttleValue, 0, 1);
    }
    if (this.loadParam) {
      this.loadParam.value = clamp(loadValue, 0, 1);
    }
    if (this.gainParam) {
      this.gainParam.value = clamp(this.gain, 0, 1);
    }
    if (this.crankingParam) {
      this.crankingParam.value = this.isCranking ? 1 : 0;
    }
    if (this.shiftCutParam) {
      this.shiftCutParam.value = this.shiftCutTimer > 0 ? 1 : 0;
    }
  }

  private stepPhysics(dt: number): { throttle: number; load: number } {
    if (this.shiftNoticeTimer > 0) {
      this.shiftNoticeTimer = Math.max(0, this.shiftNoticeTimer - dt);
      if (this.shiftNoticeTimer <= 0) this.shiftNotice = null;
    }
    if (this.shiftCutTimer > 0) {
      this.shiftCutTimer = Math.max(0, this.shiftCutTimer - dt);
    }
    if (this.autoBlipTimer > 0) {
      this.autoBlipTimer = Math.max(0, this.autoBlipTimer - dt);
    }

    if (!this.isRunning) {
      this.isCranking = false;
      this.crankProfile = null;
      this.flarePhase = "none";
      this.flareElapsed = 0;
      this.revCutTimer = 0;
      this.stallTimer = 0;
      this.rpm = Math.max(0, this.rpm - 3800 * dt);
      this.speedMs = Math.max(0, this.speedMs - 2.6 * dt);
      this.load = 0;
      return { throttle: 0, load: 0 };
    }

    if (this.isCranking && this.crankProfile) {
      this.crankElapsed += dt;
      this.rpm = evaluateCrankRpm(this.crankProfile, this.crankElapsed);
      this.speedMs = Math.max(0, this.speedMs - 2.6 * dt);
      this.load = 0.2;

      if (this.crankElapsed >= this.crankProfile.durationSec) {
        const prof = this.crankProfile;
        this.isCranking = false;
        this.crankProfile = null;
        this.rpm = 640;
        this.flarePhase = "surge";
        this.flareElapsed = 0;
        this.activeFlareThrottle = prof.flareThrottle;
        this.activeSurgePeakRpm = prof.surgePeakRpm;
        this.workletNode?.port.postMessage({
          type: "ignite",
          strength: prof.blastStrength,
        });
        this.setNotice(prof.label === "NORMAL" ? "IGNITE" : prof.label, 0.95);
      }

      return { throttle: 0, load: 0.2 };
    }

    const maxRpm = this.getMaxRpm();
    const rawThrottle = this.isStalled ? 0 : this.getEffectiveThrottle();
    const blipThrottle = this.autoBlipTimer > 0 ? this.autoBlipTarget : 0;
    let effectiveThrottle = Math.max(rawThrottle, blipThrottle);

    if (rawThrottle > 0.12 && this.flarePhase !== "none") {
      this.flarePhase = "none";
    }

    if (this.flarePhase === "surge") {
      this.flareElapsed += dt;
      effectiveThrottle = Math.max(effectiveThrottle, this.activeFlareThrottle);
      if (this.rpm >= this.activeSurgePeakRpm || this.flareElapsed >= 0.95) {
        this.flarePhase = "settle";
        this.flareElapsed = 0;
      }
    } else if (this.flarePhase === "settle") {
      this.flareElapsed += dt;
      const decay = Math.max(0, 1 - this.flareElapsed / 0.45);
      effectiveThrottle = Math.max(effectiveThrottle, 0.18 * decay);
      if (decay <= 0) {
        this.flarePhase = "none";
      }
    }

    const effectiveClutch = this.getEffectiveClutchPull();
    const effectiveBrake = this.getEffectiveBrake();
    const throttleRate = clamp(
      (effectiveThrottle - this.prevThrottle) / dt,
      -8,
      8,
    );
    this.prevThrottle = effectiveThrottle;

    if (this.manualRpm !== null) {
      this.revCutTimer = 0;
      this.stallTimer = 0;
      this.isStalled = false;
      this.rpm = clamp(this.manualRpm, 0, maxRpm);
      this.load = clamp(
        effectiveThrottle * 0.8 + Math.max(0, throttleRate) * 0.2,
        0,
        1,
      );
      return { throttle: effectiveThrottle, load: this.load };
    }

    const idleRpm = clamp(this.config.idleRpm, 650, 1600);

    if (this.revCutTimer > 0) {
      this.revCutTimer = Math.max(0, this.revCutTimer - dt);
    }

    if (
      !this.isStalled &&
      this.rpm >= maxRpm - 10 &&
      effectiveThrottle > 0.15
    ) {
      this.revCutTimer = 0.085;
      this.rpm = maxRpm - 35;
    }

    const out = stepDrivetrain({
      rpm: this.rpm,
      speedMs: this.speedMs,
      gear: this.gear,
      clutchPull:
        this.autoBlipTimer > 0
          ? Math.max(effectiveClutch, 0.65)
          : effectiveClutch,
      throttle: effectiveThrottle,
      brake: effectiveBrake,
      throttleRate,
      idleRpm,
      config: this.config,
      isRevLimiting: this.revCutTimer > 0 || this.shiftCutTimer > 0,
      isStalled: this.isStalled,
      dt,
    });

    this.rpm = clamp(out.rpm, 0, maxRpm + 100);
    this.speedMs = out.speedMs;
    this.load = out.load;

    const clutchLock = this.gear === 0 ? 0 : computeClutchLock(effectiveClutch);
    if (
      !this.isStalled &&
      this.gear > 0 &&
      clutchLock > 0.45 &&
      this.rpm < 430
    ) {
      this.stallTimer += dt;
      if (this.stallTimer > 0.16) {
        this.isStalled = true;
        this.isRunning = false;
        this.load = 0;
      }
    } else {
      this.stallTimer = 0;
    }

    return {
      throttle:
        this.revCutTimer > 0 ? effectiveThrottle * 0.15 : effectiveThrottle,
      load: this.load,
    };
  }

  private startLoop(): void {
    if (this.rafId !== null || this.isDisposed) return;
    this.lastFrameMs = performance.now();

    const tick = (nowMs: number) => {
      if (this.isDisposed) {
        this.rafId = null;
        return;
      }

      const dt = clamp((nowMs - this.lastFrameMs) / 1000, 0.001, 0.05);
      this.lastFrameMs = nowMs;

      const applied = this.stepPhysics(dt);
      this.syncAudioParams(applied.throttle, applied.load);

      const fireDecay = Math.exp(-dt / 0.085);
      this.workletFireF *= fireDecay;
      this.workletFireR *= fireDecay;
      if (!this.isRunning && this.rpm < 150) {
        this.workletRpmOffset = 0;
        this.workletFireF = 0;
        this.workletFireR = 0;
      }

      if (!this.isRunning && this.rpm <= 0 && this.speedMs <= 0.01) {
        this.rafId = null;
        return;
      }

      this.rafId = requestAnimationFrame(tick);
    };

    this.rafId = requestAnimationFrame(tick);
  }

  async start(): Promise<void> {
    await this.ensureInitialized();
    if (this.isDisposed) return;

    if (
      this.gear > 0 &&
      this.getEffectiveClutchPull() < 0.5 &&
      this.speedMs < 0.5
    ) {
      this.gear = 0;
    }

    this.isStalled = false;
    this.stallTimer = 0;
    this.isRunning = true;

    if (this.manualRpm === null && this.rpm < 450) {
      this.crankProfile = rollStartSequence(this.config);
      this.crankElapsed = 0;
      this.isCranking = true;
      this.rpm = 110;
      this.setNotice(
        `CRANK ${this.crankProfile.label}`,
        this.crankProfile.durationSec + 0.2,
      );
    } else {
      this.isCranking = false;
      this.crankProfile = null;
    }

    this.startLoop();
  }

  stop(immediate = false): void {
    this.isRunning = false;
    this.isStalled = false;
    this.stallTimer = 0;
    this.keyThrottle = 0;
    this.keyBrake = 0;
    this.revCutTimer = 0;

    this.isCranking = false;
    this.crankProfile = null;
    this.crankElapsed = 0;
    this.flarePhase = "none";
    this.flareElapsed = 0;
    this.shiftCutTimer = 0;
    this.autoBlipTimer = 0;
    this.shiftNotice = null;
    this.shiftNoticeTimer = 0;

    if (immediate) {
      this.rpm = 0;
      this.speedMs = 0;
      this.load = 0;
      this.syncAudioParams(0, 0);
    }
  }

  updateConfig(config: EngineConfig): void {
    this.config = { ...config };
    this.pushParamsToWorklet();
  }

  setThrottle(value: number): void {
    this.manualThrottle = clamp(value, 0, 1);
  }

  setClutchPull(value: number): void {
    this.manualClutchPull = clamp(value, 0, 1);
  }

  setBrake(value: number): void {
    this.manualBrake = clamp(value, 0, 1);
  }

  setPointerClutch(active: boolean): void {
    this.pointerClutchPull = active ? 1 : 0;
  }

  setPointerBrake(active: boolean): void {
    this.pointerBrake = active ? 1 : 0;
  }

  setQuickshifter(enabled: boolean): void {
    this.qsEnabled = enabled;
    this.setNotice(enabled ? "QS ON" : "QS OFF", 0.7);
  }

  setGear(gear: Gear): void {
    const target = clamp(gear, 0, 6) as Gear;
    if (target === this.gear) return;

    const clutchPulled = this.getEffectiveClutchPull() >= 0.45;

    if (!this.isRunning) {
      this.gear = target;
      return;
    }

    if (this.gear === 0 && target > 0) {
      if (!clutchPulled) {
        this.setNotice("CLUTCH REQ");
        return;
      }
      this.gear = target;
      return;
    }

    if (target === 0) {
      const lowSpeedNeutral = this.gear <= 2 && speedMsToKmh(this.speedMs) < 16;
      if (clutchPulled || lowSpeedNeutral) {
        this.gear = 0;
        return;
      }
      this.setNotice("CLUTCH REQ");
      return;
    }

    if (clutchPulled) {
      this.gear = target;
      return;
    }

    if (this.qsEnabled && !this.isCranking) {
      if (target > this.gear) {
        this.gear = target;
        this.shiftCutTimer = 0.072;
        this.setNotice("QS CUT", 0.45);
      } else {
        this.gear = target;
        this.autoBlipTimer = 0.105;
        this.autoBlipTarget = clamp(
          0.72 + (target <= 2 ? 0.12 : 0.04),
          0.7,
          0.86,
        );
        this.rpm = Math.min(this.getMaxRpm() - 120, this.rpm + 360);
        this.setNotice("AUTO-BLIP", 0.45);
      }
      return;
    }

    this.setNotice("CLUTCH / QS");
  }

  shiftGear(delta: 1 | -1): void {
    this.setGear((this.gear + delta) as Gear);
  }

  setGain(value: number): void {
    this.gain = clamp(value, 0, 1);
    if (this.gainParam) {
      this.gainParam.value = this.gain;
    }
  }

  setManualRpm(rpm: number | null): void {
    this.manualRpm = rpm === null ? null : clamp(rpm, 0, this.getMaxRpm());
  }

  getAnalyser(): AnalyserNode | null {
    return this.analyser;
  }

  getSnapshot(): EngineTelemetry {
    return {
      isRunning: this.isRunning,
      isStalled: this.isStalled,
      rpm: this.rpm,
      throttle: this.getEffectiveThrottle(),
      load: this.load,
      gear: this.gear,
      clutchPull: this.getEffectiveClutchPull(),
      speedKmh: speedMsToKmh(this.speedMs),
      brake: this.getEffectiveBrake(),
      isRevLimiting: this.revCutTimer > 0,
      config: { ...this.config },
      crankDeg: this.workletCrankDeg,
      rpmOffset: this.workletRpmOffset,
      fireF: this.workletFireF,
      fireR: this.workletFireR,
      isCranking: this.isCranking,
      startLabel: this.crankProfile?.label ?? null,
      qsEnabled: this.qsEnabled,
      shiftNotice: this.shiftNotice,
    };
  }

  bindThrottleKeys(target: Window = window): () => void {
    this.unbindKeys?.();

    const throttleKeys = new Set<string>();
    const clutchKeys = new Set<string>();
    const brakeKeys = new Set<string>();

    const syncKeys = () => {
      this.keyThrottle = throttleKeys.size > 0 ? 1 : 0;
      this.keyClutchPull = clutchKeys.size > 0 ? 1 : 0;
      this.keyBrake = brakeKeys.size > 0 ? 1 : 0;
    };

    const onKeyDown = (event: KeyboardEvent) => {
      if (event.metaKey || event.ctrlKey || event.altKey) return;
      if (isTextEntryElement(event.target)) return;

      const code = event.code;
      if (code === "Space" || code === "KeyW") {
        event.preventDefault();
        if (event.repeat) return;
        throttleKeys.add(code);
        syncKeys();
      } else if (code === "ShiftLeft" || code === "KeyC") {
        event.preventDefault();
        if (event.repeat) return;
        clutchKeys.add(code);
        syncKeys();
      } else if (code === "KeyS") {
        event.preventDefault();
        if (event.repeat) return;
        brakeKeys.add(code);
        syncKeys();
      } else if (code === "KeyE" || code === "ArrowUp") {
        event.preventDefault();
        if (event.repeat) return;
        this.shiftGear(1);
      } else if (code === "KeyQ" || code === "ArrowDown") {
        event.preventDefault();
        if (event.repeat) return;
        this.shiftGear(-1);
      } else if (code === "KeyN") {
        event.preventDefault();
        if (event.repeat) return;
        this.setGear(0);
      }
    };

    const onKeyUp = (event: KeyboardEvent) => {
      const code = event.code;
      throttleKeys.delete(code);
      clutchKeys.delete(code);
      brakeKeys.delete(code);
      syncKeys();
    };

    const onBlur = () => {
      throttleKeys.clear();
      clutchKeys.clear();
      brakeKeys.clear();
      syncKeys();
    };

    target.addEventListener("keydown", onKeyDown);
    target.addEventListener("keyup", onKeyUp);
    target.addEventListener("blur", onBlur);

    const cleanup = () => {
      target.removeEventListener("keydown", onKeyDown);
      target.removeEventListener("keyup", onKeyUp);
      target.removeEventListener("blur", onBlur);
      throttleKeys.clear();
      clutchKeys.clear();
      brakeKeys.clear();
      syncKeys();
      if (this.unbindKeys === cleanup) {
        this.unbindKeys = null;
      }
    };

    this.unbindKeys = cleanup;
    return cleanup;
  }

  dispose(): void {
    this.isDisposed = true;
    this.isRunning = false;

    if (this.rafId !== null) {
      cancelAnimationFrame(this.rafId);
      this.rafId = null;
    }

    this.unbindKeys?.();

    this.workletNode?.disconnect();
    this.analyser?.disconnect();
    this.workletNode = null;
    this.analyser = null;
    this.rpmParam = null;
    this.throttleParam = null;
    this.loadParam = null;
    this.gainParam = null;
    this.crankingParam = null;
    this.shiftCutParam = null;

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      void ctxToClose.close().catch(() => {});
    }
  }
}
