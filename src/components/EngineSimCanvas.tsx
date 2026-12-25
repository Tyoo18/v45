import { useEffect, useRef, useState } from "react";
import type { HarleyEngineHost } from "../audio/engineHost";
import type { EngineConfig } from "../types/engine";

interface EngineSimCanvasProps {
  hostRef: React.RefObject<HarleyEngineHost | null>;
  config: EngineConfig;
}

type TimebaseDiv = 1 | 4 | 16;

const DEG = Math.PI / 180;
const FRONT_ANGLE = 22.5 * DEG;
const REAR_ANGLE = -22.5 * DEG;

function drawCylinderDynamic(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  crankR: number,
  rodL: number,
  boreHalf: number,
  alpha: number,
  phi: number,
  ghostAlpha: number,
) {
  const ux = Math.sin(alpha);
  const uy = -Math.cos(alpha);
  const nx = Math.cos(alpha);
  const ny = Math.sin(alpha);
  const pt = (s: number, d: number): [number, number] => [
    cx + s * ux + d * nx,
    cy + s * uy + d * ny,
  ];

  const delta = phi - alpha;
  const a = crankR * Math.cos(delta);
  const lat = crankR * Math.sin(delta);
  const sWrist = a + Math.sqrt(Math.max(1, rodL * rodL - lat * lat));
  const pistonTopOffset = crankR * 0.48;
  const pistonSkirtOffset = crankR * 0.34;
  const sCrown = sWrist + pistonTopOffset;

  const pW = boreHalf * 0.92;
  const p0 = pt(sCrown, -pW);
  const p1 = pt(sCrown, pW);
  const p2 = pt(sWrist - pistonSkirtOffset, pW);
  const p3 = pt(sWrist - pistonSkirtOffset, -pW);

  const wrist = pt(sWrist, 0);
  const pinX = cx + crankR * Math.sin(phi);
  const pinY = cy - crankR * Math.cos(phi);

  ctx.save();
  ctx.globalAlpha = ghostAlpha;

  // Piston body
  ctx.fillStyle = ghostAlpha < 1 ? "rgba(220,220,220,0.08)" : "#171717";
  ctx.strokeStyle = "#ececec";
  ctx.lineWidth = ghostAlpha < 1 ? 0.9 : 1.3;
  ctx.beginPath();
  ctx.moveTo(p0[0], p0[1]);
  ctx.lineTo(p1[0], p1[1]);
  ctx.lineTo(p2[0], p2[1]);
  ctx.lineTo(p3[0], p3[1]);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  if (ghostAlpha >= 1) {
    // Domed crown line & compression/oil rings
    ctx.strokeStyle = "#7c7c7c";
    ctx.lineWidth = 0.95;
    for (const rOff of [0.11, 0.2, 0.3]) {
      const rL = pt(sCrown - crankR * rOff, -pW + 1);
      const rR = pt(sCrown - crankR * rOff, pW - 1);
      ctx.beginPath();
      ctx.moveTo(rL[0], rL[1]);
      ctx.lineTo(rR[0], rR[1]);
      ctx.stroke();
    }

    // Piston skirt cutaway arc
    ctx.strokeStyle = "#404040";
    const skL = pt(sWrist - pistonSkirtOffset * 0.85, -pW * 0.56);
    const skR = pt(sWrist - pistonSkirtOffset * 0.85, pW * 0.56);
    ctx.beginPath();
    ctx.moveTo(skL[0], skL[1]);
    ctx.lineTo(skR[0], skR[1]);
    ctx.stroke();
  }

  // Connecting rod
  ctx.strokeStyle = ghostAlpha < 1 ? "#cccccc" : "#d6d6d6";
  ctx.lineWidth = Math.max(3.6, crankR * 0.17);
  ctx.lineCap = "round";
  ctx.beginPath();
  ctx.moveTo(pinX, pinY);
  ctx.lineTo(wrist[0], wrist[1]);
  ctx.stroke();

  if (ghostAlpha >= 1) {
    ctx.strokeStyle = "#121212";
    ctx.lineWidth = Math.max(1.4, crankR * 0.055);
    ctx.beginPath();
    ctx.moveTo(pinX, pinY);
    ctx.lineTo(wrist[0], wrist[1]);
    ctx.stroke();

    ctx.fillStyle = "#f0f0f0";
    ctx.beginPath();
    ctx.arc(wrist[0], wrist[1], Math.max(2.4, crankR * 0.08), 0, Math.PI * 2);
    ctx.fill();
  }

  ctx.restore();
}

function drawCylinderShell(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  crankR: number,
  rodL: number,
  boreHalf: number,
  alpha: number,
  phi: number,
  cycleDeg: number,
  flash: number,
  sparkSeed: number,
  config: EngineConfig,
) {
  const ux = Math.sin(alpha);
  const uy = -Math.cos(alpha);
  const nx = Math.cos(alpha);
  const ny = Math.sin(alpha);
  const pt = (s: number, d: number): [number, number] => [
    cx + s * ux + d * nx,
    cy + s * uy + d * ny,
  ];

  const delta = phi - alpha;
  const a = crankR * Math.cos(delta);
  const lat = crankR * Math.sin(delta);
  const sWrist = a + Math.sqrt(Math.max(1, rodL * rodL - lat * lat));
  const pistonTopOffset = crankR * 0.48;
  const sTdc = crankR + rodL;
  const sDeck = sTdc + pistonTopOffset + crankR * 0.36;
  const sBoreStart = crankR * 1.48;
  const sCrown = sWrist + pistonTopOffset;

  const isTwinCam = config.generation === "twin-cam";
  const finCount = isTwinCam ? 7 : 8;
  const finSpan = isTwinCam ? boreHalf * 1.62 : boreHalf * 1.72;
  const innerSign = alpha > 0 ? -1 : 1;
  const outerSign = -innerSign;

  ctx.save();

  // Cooling fins
  ctx.strokeStyle = "#333333";
  ctx.lineWidth = 1;
  for (let i = 0; i < finCount; i++) {
    const sFin =
      sBoreStart + ((sDeck - crankR * 0.22 - sBoreStart) * i) / (finCount - 1);
    const lEnd = pt(sFin, -finSpan);
    const lIn = pt(sFin, -boreHalf * 1.1);
    const rIn = pt(sFin, boreHalf * 1.1);
    const rEnd = pt(sFin, finSpan);
    ctx.beginPath();
    ctx.moveTo(lEnd[0], lEnd[1]);
    ctx.lineTo(lIn[0], lIn[1]);
    ctx.moveTo(rIn[0], rIn[1]);
    ctx.lineTo(rEnd[0], rEnd[1]);
    ctx.stroke();
  }

  // Harley pushrod tubes (signature pair on outer-lower edge)
  ctx.strokeStyle = "#4e4e4e";
  ctx.lineWidth = 1.6;
  for (const offset of [1.2, 1.38]) {
    const prBot = pt(crankR * 1.45, outerSign * boreHalf * offset);
    const prTop = pt(
      sDeck + crankR * 0.28,
      outerSign * boreHalf * (offset - 0.14),
    );
    ctx.beginPath();
    ctx.moveTo(prBot[0], prBot[1]);
    ctx.lineTo(prTop[0], prTop[1]);
    ctx.stroke();
  }

  // Compression tint before TDC (540..720)
  if (cycleDeg > 540) {
    const comp = (cycleDeg - 540) / 180;
    const c0 = pt(sDeck, -boreHalf);
    const c1 = pt(sDeck, boreHalf);
    const c2 = pt(sCrown, boreHalf);
    const c3 = pt(sCrown, -boreHalf);
    ctx.fillStyle = `rgba(235, 235, 235, ${comp * 0.15})`;
    ctx.beginPath();
    ctx.moveTo(c0[0], c0[1]);
    ctx.lineTo(c1[0], c1[1]);
    ctx.lineTo(c2[0], c2[1]);
    ctx.lineTo(c3[0], c3[1]);
    ctx.closePath();
    ctx.fill();
  }

  // Combustion explosion inside chamber
  if (flash > 0.04) {
    const chamberTop = pt(sDeck, 0);
    const c0 = pt(sDeck, -boreHalf);
    const c1 = pt(sDeck, boreHalf);
    const c2 = pt(sCrown, boreHalf);
    const c3 = pt(sCrown, -boreHalf);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(c0[0], c0[1]);
    ctx.lineTo(c1[0], c1[1]);
    ctx.lineTo(c2[0], c2[1]);
    ctx.lineTo(c3[0], c3[1]);
    ctx.closePath();
    ctx.clip();

    const coreR = Math.max(8, boreHalf * (1.2 + (1 - flash) * 1.1));
    const grad = ctx.createRadialGradient(
      chamberTop[0],
      chamberTop[1],
      1,
      chamberTop[0],
      chamberTop[1],
      coreR,
    );
    const coreA = Math.min(0.95, flash * 0.95);
    grad.addColorStop(0, `rgba(255, 255, 255, ${coreA})`);
    grad.addColorStop(0.38, `rgba(224, 224, 224, ${coreA * 0.58})`);
    grad.addColorStop(1, "rgba(180, 180, 180, 0)");
    ctx.fillStyle = grad;
    ctx.fillRect(cx - crankR * 7, cy - crankR * 7, crankR * 14, crankR * 14);

    // Expanding flame-front arc & radial blast rays
    const waveS = sDeck - (1 - flash) * Math.max(6, sDeck - sCrown) * 0.85;
    const waveSpan = boreHalf * Math.min(1, 0.35 + (1 - flash) * 0.95);
    const wL = pt(waveS, -waveSpan);
    const wM = pt(waveS - crankR * 0.22 * flash, 0);
    const wR = pt(waveS, waveSpan);
    ctx.strokeStyle = `rgba(255, 255, 255, ${flash * 0.88})`;
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(wL[0], wL[1]);
    ctx.quadraticCurveTo(wM[0], wM[1], wR[0], wR[1]);
    ctx.stroke();

    ctx.strokeStyle = `rgba(255, 255, 255, ${flash * 0.72})`;
    ctx.lineWidth = 1;
    const rayCount = 6;
    for (let i = 0; i < rayCount; i++) {
      const spread = -0.82 + (i / (rayCount - 1)) * 1.64;
      const jitter = Math.sin(sparkSeed * 12.7 + i * 4.3) * 0.16;
      const rStart = pt(sDeck - 2, spread * boreHalf * 0.22);
      const rLen =
        crankR * (0.38 + Math.abs(Math.cos(sparkSeed + i)) * 0.52) * flash;
      const rEnd = pt(sDeck - rLen, (spread + jitter) * boreHalf * 0.9);
      ctx.beginPath();
      ctx.moveTo(rStart[0], rStart[1]);
      ctx.lineTo(rEnd[0], rEnd[1]);
      ctx.stroke();
    }

    ctx.restore();
  }

  // Cylinder walls
  ctx.strokeStyle = "#a6a6a6";
  ctx.lineWidth = 1.35;
  const wl0 = pt(sBoreStart, -boreHalf);
  const wl1 = pt(sDeck, -boreHalf);
  const wr0 = pt(sBoreStart, boreHalf);
  const wr1 = pt(sDeck, boreHalf);
  ctx.beginPath();
  ctx.moveTo(wl0[0], wl0[1]);
  ctx.lineTo(wl1[0], wl1[1]);
  ctx.lineTo(wr1[0], wr1[1]);
  ctx.lineTo(wr0[0], wr0[1]);
  ctx.stroke();

  // Rocker box & head profile (Twin Cam 2V vs M8 4V)
  const headW = isTwinCam ? boreHalf * 1.48 : boreHalf * 1.64;
  const headTop = sDeck + (isTwinCam ? crankR * 0.9 : crankR * 0.98);
  const h0 = pt(sDeck, -headW);
  const h1 = pt(headTop, -headW * 0.92);
  const h2 = pt(headTop, headW * 0.92);
  const h3 = pt(sDeck, headW);

  ctx.strokeStyle = "#5c5c5c";
  ctx.lineWidth = 1.1;
  ctx.beginPath();
  ctx.moveTo(h0[0], h0[1]);
  ctx.lineTo(h1[0], h1[1]);
  ctx.lineTo(h2[0], h2[1]);
  ctx.lineTo(h3[0], h3[1]);
  ctx.closePath();
  ctx.stroke();

  // Rocker partition line
  const rkL = pt(sDeck + crankR * 0.56, -headW * 0.95);
  const rkR = pt(sDeck + crankR * 0.56, headW * 0.95);
  ctx.strokeStyle = "#2d2d2d";
  ctx.beginPath();
  ctx.moveTo(rkL[0], rkL[1]);
  ctx.lineTo(rkR[0], rkR[1]);
  ctx.stroke();

  // Spark plugs (Twin Cam single, M8 dual) + crisp ignition arc
  const plugs = isTwinCam ? [0] : [-0.24, 0.24];
  for (const offset of plugs) {
    const sp0 = pt(sDeck, boreHalf * offset);
    const sp1 = pt(sDeck + crankR * 0.34, boreHalf * offset);
    ctx.strokeStyle = flash > 0.25 ? "#ffffff" : "#6c6c6c";
    ctx.lineWidth = flash > 0.25 ? 1.5 : 1.1;
    ctx.beginPath();
    ctx.moveTo(sp0[0], sp0[1]);
    ctx.lineTo(sp1[0], sp1[1]);
    ctx.stroke();

    if (flash > 0.55) {
      const z1 = pt(sDeck - crankR * 0.14, boreHalf * offset + 2.5);
      const z2 = pt(sDeck - crankR * 0.28, boreHalf * offset - 2);
      ctx.strokeStyle = "#ffffff";
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(sp0[0], sp0[1]);
      ctx.lineTo(z1[0], z1[1]);
      ctx.lineTo(z2[0], z2[1]);
      ctx.stroke();
    }
  }

  // Valves + helical valve springs + exhaust blowdown burst ticks (straight outward)
  const overlapDeg = config.camOverlap * 28;
  const maxLift = crankR * (0.16 + config.camOverlap * 0.08);
  let intakeLift = 0;
  if (cycleDeg >= 360 - overlapDeg && cycleDeg <= 540 + overlapDeg * 0.5) {
    const u = (cycleDeg - (360 - overlapDeg)) / (180 + overlapDeg * 1.5);
    intakeLift = Math.sin(Math.max(0, Math.min(1, u)) * Math.PI) * maxLift;
  }
  let exhaustLift = 0;
  if (cycleDeg >= 180 - overlapDeg * 0.5 && cycleDeg <= 360 + overlapDeg) {
    const u = (cycleDeg - (180 - overlapDeg * 0.5)) / (180 + overlapDeg * 1.5);
    exhaustLift = Math.sin(Math.max(0, Math.min(1, u)) * Math.PI) * maxLift;
  }

  const drawValve = (sideSign: number, lift: number, active: boolean) => {
    const d = sideSign * boreHalf * 0.54;
    const headPos = pt(sDeck - lift, d);
    const stemTop = pt(sDeck + crankR * 0.62 - lift, d);
    const vL = pt(sDeck - lift, d - boreHalf * 0.22);
    const vR = pt(sDeck - lift, d + boreHalf * 0.22);

    // Valve spring coils
    ctx.strokeStyle = "#4f4f4f";
    ctx.lineWidth = 0.85;
    ctx.beginPath();
    const springBase = sDeck + crankR * 0.08;
    const springTop = sDeck + crankR * 0.52 - lift * 0.9;
    for (let k = 0; k <= 5; k++) {
      const f = k / 5;
      const sp = pt(
        springBase + (springTop - springBase) * f,
        d + (k % 2 === 0 ? -1 : 1) * boreHalf * 0.14,
      );
      if (k === 0) ctx.moveTo(sp[0], sp[1]);
      else ctx.lineTo(sp[0], sp[1]);
    }
    ctx.stroke();

    ctx.strokeStyle = active ? "#f5f5f5" : "#737373";
    ctx.lineWidth = active ? 1.8 : 1.15;
    ctx.beginPath();
    ctx.moveTo(headPos[0], headPos[1]);
    ctx.lineTo(stemTop[0], stemTop[1]);
    ctx.moveTo(vL[0], vL[1]);
    ctx.lineTo(vR[0], vR[1]);
    ctx.stroke();
  };

  drawValve(innerSign, intakeLift, intakeLift > 0.6);
  drawValve(outerSign, exhaustLift, exhaustLift > 0.6 || flash > 0.18);

  // Straight exhaust port blowdown puffs (no curved pipe noodles)
  if (flash > 0.1) {
    const portOrigin = pt(sDeck + crankR * 0.08, outerSign * headW);
    for (let p = 0; p < 3; p++) {
      const dist = crankR * (0.28 + (1 - flash) * 1.15 + p * 0.24);
      const spread = (p - 1) * 0.22 * crankR;
      const b0 = pt(
        sDeck + crankR * 0.08 + spread,
        outerSign * (headW + dist * 0.55),
      );
      const b1 = pt(
        sDeck + crankR * 0.08 + spread * 1.35,
        outerSign * (headW + dist),
      );
      ctx.strokeStyle = `rgba(240, 240, 240, ${Math.min(0.85, flash * (0.8 - p * 0.18))})`;
      ctx.lineWidth = p === 1 ? 1.6 : 1;
      ctx.beginPath();
      ctx.moveTo(
        p === 1 ? portOrigin[0] : b0[0],
        p === 1 ? portOrigin[1] : b0[1],
      );
      ctx.lineTo(b1[0], b1[1]);
      ctx.stroke();
    }
  }

  ctx.restore();
}

export function EngineSimCanvas({ hostRef, config }: EngineSimCanvasProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const configRef = useRef<EngineConfig>(config);
  configRef.current = config;

  const [timebase, setTimebase] = useState<TimebaseDiv>(1);
  const timebaseRef = useRef<TimebaseDiv>(1);
  timebaseRef.current = timebase;

  useEffect(() => {
    const canvas = canvasRef.current;
    const wrap = wrapRef.current;
    if (!canvas || !wrap) return;

    const ctx = canvas.getContext("2d");
    if (!ctx) return;

    let width = 320;
    let height = 260;
    const resize = () => {
      const rect = wrap.getBoundingClientRect();
      width = Math.max(200, rect.width);
      height = Math.max(160, rect.height);
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      canvas.width = Math.round(width * dpr);
      canvas.height = Math.round(height * dpr);
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    };

    resize();
    const ro = new ResizeObserver(resize);
    ro.observe(wrap);

    let visualDeg = 0;
    let flashF = 0;
    let flashR = 0;
    let shakeMag = 0;
    let sparkSeed = 1;
    let lastTime = performance.now();
    let rafId = 0;

    const render = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const host = hostRef.current;
      const snap = host?.getSnapshot();
      const cfg = configRef.current;

      const rpm = snap?.rpm ?? 0;
      const isCranking = snap?.isCranking ?? false;
      const effectiveRpm =
        snap && snap.isRunning && !isCranking
          ? Math.max(0, rpm + snap.rpmOffset)
          : rpm;
      const load = snap?.load ?? 0;
      const div = isCranking ? 1 : timebaseRef.current;

      const prevDeg = visualDeg;
      const stepDeg = (effectiveRpm / div / 60) * 360 * dt;
      const nextDeg = prevDeg + stepDeg;
      const wrapped = nextDeg >= 720;

      if (snap && rpm > 80) {
        const hitF = Math.floor(nextDeg / 720) > Math.floor(prevDeg / 720);
        const modPrev = prevDeg % 720;
        const modNext = nextDeg % 720;
        const hitR =
          stepDeg >= 720
            ? true
            : wrapped
              ? 315 >= modPrev || 315 < modNext
              : 315 >= modPrev && 315 < modNext;

        const basePower = isCranking ? 0.16 : 0.62 + load * 0.38;
        const shakeScale = cfg.generation === "twin-cam" ? 2.6 : 1.3;
        const lopeShake = cfg.camOverlap * (rpm < 1500 ? 1.8 : 0.3);

        if (hitF) {
          sparkSeed += 1.37;
          const strength = isCranking
            ? 0.22
            : basePower *
              Math.max(
                0.45,
                Math.min(1.25, snap.fireF > 0.05 ? snap.fireF : 1),
              );
          flashF = Math.max(flashF, strength);
          if (!isCranking)
            shakeMag = Math.min(5, shakeMag + (shakeScale + lopeShake) * 0.72);
        }
        if (hitR) {
          sparkSeed += 2.11;
          const strength = isCranking
            ? 0.22
            : basePower *
              Math.max(
                0.45,
                Math.min(1.25, snap.fireR > 0.05 ? snap.fireR : 1),
              );
          flashR = Math.max(flashR, strength);
          if (!isCranking)
            shakeMag = Math.min(5, shakeMag + (shakeScale + lopeShake) * 0.72);
        }
      }

      visualDeg = mod720(nextDeg);
      const decay = Math.exp(-dt / (div === 1 ? 0.085 : 0.11));
      flashF *= decay;
      flashR *= decay;
      shakeMag *= Math.exp(-dt / 0.06);

      const shakeX =
        (Math.sin(now * 0.43) * 0.8 + (Math.random() - 0.5) * 0.4) * shakeMag;
      const shakeY =
        (Math.cos(now * 0.57) * 0.7 + (Math.random() - 0.5) * 0.5) * shakeMag;

      ctx.clearRect(0, 0, width, height);

      const cx = width * 0.5 + shakeX;
      const cy = height * 0.74 + shakeY;
      const crankR = Math.min(height / 7.8, width / 9.8);
      const rodL = crankR * 2.82;
      const ciNorm = Math.max(0, Math.min(1, (cfg.displacementCi - 88) / 47));
      const boreHalf = crankR * (0.64 + ciNorm * 0.14);

      // Subtle architectural crosshairs
      ctx.strokeStyle = "#141414";
      ctx.lineWidth = 1;
      ctx.beginPath();
      ctx.moveTo(width * 0.5, 10);
      ctx.lineTo(width * 0.5, height - 10);
      ctx.moveTo(14, height * 0.74);
      ctx.lineTo(width - 14, height * 0.74);
      ctx.stroke();

      ctx.strokeStyle = "#1f1f1f";
      ctx.setLineDash([3, 4]);
      for (const a of [FRONT_ANGLE, REAR_ANGLE]) {
        ctx.beginPath();
        ctx.moveTo(cx, cy);
        ctx.lineTo(
          cx + Math.sin(a) * crankR * 5.8,
          cy - Math.cos(a) * crankR * 5.8,
        );
        ctx.stroke();
      }
      ctx.setLineDash([]);

      // Crankcase outer shell + perimeter flange bolts
      const caseR = crankR * 1.54;
      ctx.fillStyle = "#0c0c0c";
      ctx.strokeStyle = "#404040";
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.arc(cx, cy, caseR, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      ctx.fillStyle = "#525252";
      for (let b = 0; b < 8; b++) {
        const ang = (b / 8) * Math.PI * 2 + Math.PI / 8;
        ctx.beginPath();
        ctx.arc(
          cx + Math.cos(ang) * (caseR - 4.5),
          cy + Math.sin(ang) * (caseR - 4.5),
          1.4,
          0,
          Math.PI * 2,
        );
        ctx.fill();
      }

      const phi = FRONT_ANGLE + visualDeg * DEG;
      const rearCycleDeg = mod720(visualDeg - 315);

      // Motion-blur ghost passes when rotating rapidly (e.g. 1:1 mode at 1000+ RPM)
      const ghostCount = stepDeg > 55 ? 3 : stepDeg > 22 ? 2 : 0;
      const ghostStepRad = Math.min(stepDeg, 115) * DEG;

      // Rotating flywheel counterweight
      for (let g = ghostCount; g >= 0; g--) {
        const gPhi =
          phi - (g / Math.max(1, ghostCount + 1)) * ghostStepRad * 0.72;
        const gAlpha = g === 0 ? 1 : (0.14 * (ghostCount - g + 1)) / ghostCount;
        ctx.save();
        ctx.globalAlpha = gAlpha;
        ctx.translate(cx, cy);
        ctx.rotate(gPhi);
        ctx.fillStyle = g === 0 ? "#181818" : "#2a2a2a";
        ctx.strokeStyle = g === 0 ? "#666666" : "#808080";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(0, 0, crankR * 1.24, Math.PI * 0.14, Math.PI * 0.86);
        ctx.arc(0, 0, crankR * 0.36, Math.PI * 0.86, Math.PI * 0.14, true);
        ctx.closePath();
        ctx.fill();
        ctx.stroke();

        if (g === 0) {
          ctx.strokeStyle = "#3c3c3c";
          ctx.beginPath();
          ctx.moveTo(0, -crankR);
          ctx.lineTo(0, 0);
          ctx.stroke();
        }
        ctx.restore();
      }

      // M8 counterbalancer wheel indicator
      if (cfg.generation === "m8") {
        ctx.save();
        ctx.strokeStyle = "#4a4a4a";
        ctx.lineWidth = 1;
        ctx.beginPath();
        ctx.arc(
          cx + crankR * 1.72,
          cy + crankR * 0.25,
          crankR * 0.34,
          0,
          Math.PI * 2,
        );
        ctx.stroke();
        const bx = cx + crankR * 1.72 + Math.cos(-phi) * crankR * 0.22;
        const by = cy + crankR * 0.25 + Math.sin(-phi) * crankR * 0.22;
        ctx.fillStyle = "#888888";
        ctx.beginPath();
        ctx.arc(bx, by, 2.2, 0, Math.PI * 2);
        ctx.fill();
        ctx.restore();
      }

      // Static shells + combustion explosion layer
      drawCylinderShell(
        ctx,
        cx,
        cy,
        crankR,
        rodL,
        boreHalf,
        REAR_ANGLE,
        phi,
        rearCycleDeg,
        flashR,
        sparkSeed + 0.5,
        cfg,
      );
      drawCylinderShell(
        ctx,
        cx,
        cy,
        crankR,
        rodL,
        boreHalf,
        FRONT_ANGLE,
        phi,
        visualDeg,
        flashF,
        sparkSeed,
        cfg,
      );

      // Moving pistons & rods with motion-blur ghosts
      for (let g = ghostCount; g >= 0; g--) {
        const gPhi =
          phi - (g / Math.max(1, ghostCount + 1)) * ghostStepRad * 0.72;
        const gAlpha = g === 0 ? 1 : (0.2 * (ghostCount - g + 1)) / ghostCount;
        drawCylinderDynamic(
          ctx,
          cx,
          cy,
          crankR,
          rodL,
          boreHalf,
          REAR_ANGLE,
          gPhi,
          gAlpha,
        );
        drawCylinderDynamic(
          ctx,
          cx,
          cy,
          crankR,
          rodL,
          boreHalf,
          FRONT_ANGLE,
          gPhi,
          gAlpha,
        );
      }

      // Common crankpin & mainshaft
      const pinX = cx + crankR * Math.sin(phi);
      const pinY = cy - crankR * Math.cos(phi);
      ctx.fillStyle = "#efefef";
      ctx.beginPath();
      ctx.arc(pinX, pinY, Math.max(3, crankR * 0.11), 0, Math.PI * 2);
      ctx.fill();

      ctx.fillStyle = "#0c0c0c";
      ctx.strokeStyle = "#999999";
      ctx.lineWidth = 1.2;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(3.5, crankR * 0.12), 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();

      // Corner HUD
      const liveF = snap?.fireF ?? 0;
      const liveR = snap?.fireR ?? 0;
      ctx.font = '10px "IBM Plex Mono", ui-monospace, monospace';
      ctx.textBaseline = "middle";

      const drawLamp = (
        lx: number,
        ly: number,
        label: string,
        energy: number,
      ) => {
        ctx.fillStyle =
          energy > 0.12
            ? `rgba(240,240,240,${Math.min(1, energy)})`
            : "#1d1d1d";
        ctx.strokeStyle = energy > 0.12 ? "#efefef" : "#3a3a3a";
        ctx.lineWidth = 1;
        ctx.fillRect(lx, ly - 5, 9, 9);
        ctx.strokeRect(lx, ly - 5, 9, 9);
        ctx.fillStyle = energy > 0.12 ? "#efefef" : "#6c6c6c";
        ctx.fillText(label, lx + 14, ly);
      };

      drawLamp(12, 16, "R CYL 315", liveR);
      drawLamp(12, 32, "F CYL 000", liveF);

      ctx.fillStyle = "#6c6c6c";
      ctx.textAlign = "right";
      ctx.fillText(
        `CRANK ${Math.round(visualDeg).toString().padStart(3, "0")} DEG`,
        width - 12,
        16,
      );
      ctx.fillText(
        `${cfg.generation === "twin-cam" ? "TWIN CAM 2V" : "M8 4V"} / ${cfg.displacementCi} CI`,
        width - 12,
        32,
      );
      ctx.fillText(
        cfg.topology === "true-dual" ? "TRUE DUAL" : "2-INTO-1",
        width - 12,
        height - 12,
      );
      ctx.textAlign = "left";
      ctx.fillText(
        isCranking ? "STARTER CRANKING" : "45 DEG V-TWIN",
        12,
        height - 12,
      );

      rafId = requestAnimationFrame(render);
    };

    rafId = requestAnimationFrame(render);

    return () => {
      cancelAnimationFrame(rafId);
      ro.disconnect();
    };
  }, [hostRef]);

  return (
    <section className="panel canvas-panel">
      <div className="panel-header">
        <h2 className="panel-title">V45 Cross-Section Simulation</h2>
        <div className="inline-tabs">
          {([1, 4, 16] as TimebaseDiv[]).map((div) => (
            <button
              key={div}
              type="button"
              className={`btn-rect ${timebase === div ? "is-active" : ""}`}
              onClick={() => setTimebase(div)}
            >
              1:{div}
            </button>
          ))}
        </div>
      </div>
      <div ref={wrapRef} className="canvas-wrap">
        <canvas ref={canvasRef} />
      </div>
    </section>
  );
}

function mod720(deg: number): number {
  const m = deg % 720;
  return m < 0 ? m + 720 : m;
}
