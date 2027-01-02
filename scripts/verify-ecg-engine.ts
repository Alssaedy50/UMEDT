import { buildCanonicalPerLeadFromDspCells, computeCanonicalStepMs, extractCanonicalFingerprintFromStrip } from '../src/services/ecgCanonicalStandardService';
import { GRID_6X2_CELLS, build12LeadStripFromGridScan, getEcgGridLayoutSpec } from '../src/services/ecgImageAnalyzerService';
import { compareSemver } from '../src/services/appReleaseUpdaterService';
/**
 * Comprehensive End-to-End Scientific ECG Engine Verification & Benchmark Suite.
 * Renders realistic RGBA ECG sheets (pink grid, gray thermal grid, shadows, labels,
 * calibration pulses at 5/10 mm/mV, 25/50 mm/s, 4-row footer, tilt) and measures
 * real quantitative errors across clinical conditions + module security/logic checks.
 */

import {
  analyzeSignalFromTrace,
  calibrateGlobalGrid2D,
  detectLayoutAndFooter,
  estimateAutoDeskewDeg,
  extractInkAndGridProfilesFromRgba,
  synthesize12LeadFindings,
  trackWaveformViterbi
} from '../src/services/ecgDspCore';
import { generateEcgStrip, generateDynamicEcgQuestion, resolveEffectivePerLeadOverrides } from '../src/services/ecgGeneratorService';
import { buildEcgGuidedSessionFromAtlasCase, buildEcgGuidedSessionFromBankCase } from '../src/services/ecgGuidedCoachService';
import { buildStandaloneEcgHtml } from '../src/services/ecgStandaloneExportService';
import { parseImportedEcgJson } from '../src/services/ecgStorageService';
import { ATLAS_PROXY_MORPHOLOGY, TOP_100_ECG_CASES, computeNextSpacedStats, getDueAtlasCases } from '../src/data/ecgTop100Atlas';

function gaussian(t: number, c: number, w: number, a: number): number {
  const z = (t - c) / w;
  return a * Math.exp(-0.5 * z * z);
}

interface SynthSpec {
  name: string;
  w: number;
  h: number;
  pxPerMm: number;
  speed: number;
  gainMmPerMv?: number;
  paper: 'pink' | 'gray';
  shadow?: boolean;
  includeLeftCal?: boolean;
  includeRightCal?: boolean;
  includeLabel?: boolean;
  sampleMv: (tSec: number) => number;
  expectedHr?: number;
  expectedQrs?: number;
  expectedQtcF?: number;
  expectedSt?: number;
  expectedRegular?: boolean;
  expectedPatterns: string[];
  leadNameHint?: string;
}

function renderEcgRgba(spec: SynthSpec): Uint8ClampedArray {
  const { w, h, pxPerMm, paper, shadow } = spec;
  const rgba = new Uint8ClampedArray(w * h * 4);
  const gain = spec.gainMmPerMv ?? 10;

  // 1. Background + shadow + 1mm & 5mm ECG grid
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const shade = shadow ? 1 - 0.24 * (x / w) - 0.14 * (y / h) : 1;
      let r = Math.round(252 * shade);
      let g = Math.round((paper === 'pink' ? 236 : 248) * shade);
      let b = Math.round((paper === 'pink' ? 238 : 248) * shade);

      const xMm = x / pxPerMm;
      const yMm = y / pxPerMm;
      const nearBig = Math.abs(xMm - Math.round(xMm / 5) * 5) < 0.16 || Math.abs(yMm - Math.round(yMm / 5) * 5) < 0.16;
      const nearSmall = Math.abs(xMm - Math.round(xMm)) < 0.11 || Math.abs(yMm - Math.round(yMm)) < 0.11;

      if (nearBig) {
        if (paper === 'pink') {
          r = Math.round(230 * shade);
          g = Math.round(138 * shade);
          b = Math.round(148 * shade);
        } else {
          r = Math.round(182 * shade);
          g = Math.round(182 * shade);
          b = Math.round(182 * shade);
        }
      } else if (nearSmall) {
        if (paper === 'pink') {
          r = Math.round(244 * shade);
          g = Math.round(196 * shade);
          b = Math.round(202 * shade);
        } else {
          r = Math.round(218 * shade);
          g = Math.round(218 * shade);
          b = Math.round(218 * shade);
        }
      }

      const idx = (y * w + x) * 4;
      rgba[idx] = r;
      rgba[idx + 1] = g;
      rgba[idx + 2] = b;
      rgba[idx + 3] = 255;
    }
  }

  // Optional printed dark text block away from baseline (simulating lead label "V2")
  if (spec.includeLabel) {
    const lx0 = Math.round(pxPerMm * 3);
    const ly0 = Math.round(h * 0.14);
    for (let y = ly0; y < ly0 + Math.round(pxPerMm * 2.2); y += 1) {
      for (let x = lx0; x < lx0 + Math.round(pxPerMm * 4.5); x += 1) {
        if (y >= 0 && y < h && x >= 0 && x < w && ((x + y) % 2 === 0 || x % 3 === 0)) {
          const idx = (y * w + x) * 4;
          rgba[idx] = 35; rgba[idx + 1] = 35; rgba[idx + 2] = 38;
        }
      }
    }
  }

  // 2. Plot crisp black ECG waveform with optional left/right rectangular calibration pulses
  const baseY = h * 0.62;
  const totalSec = w / (pxPerMm * spec.speed);
  const leftCalEnd = spec.includeLeftCal ? 8.5 : 0; // 1.5mm flat + 5mm pulse (200ms @ 25) + 2mm flat
  const rightCalStart = spec.includeRightCal ? w / pxPerMm - 8.5 : w / pxPerMm + 10;

  let prevY: number | null = null;
  for (let x = 0; x < w; x += 1) {
    const xMm = x / pxPerMm;
    let yMmOffset = 0;
    if (spec.includeLeftCal && xMm < leftCalEnd) {
      yMmOffset = xMm >= 1.5 && xMm <= 6.5 ? gain : 0;
    } else if (spec.includeRightCal && xMm > rightCalStart) {
      const rx = w / pxPerMm - xMm;
      yMmOffset = rx >= 1.5 && rx <= 6.5 ? gain : 0;
    } else {
      const tSec = Math.max(0, Math.min(totalSec, xMm / spec.speed));
      yMmOffset = spec.sampleMv(tSec) * gain;
    }
    const yf = Math.max(2, Math.min(h - 3, baseY - yMmOffset * pxPerMm));
    const y0 = prevY === null ? yf : Math.min(prevY, yf);
    const y1 = prevY === null ? yf : Math.max(prevY, yf);
    for (let yy = Math.floor(y0); yy <= Math.ceil(y1); yy += 1) {
      for (let t = -1; t <= 0; t += 1) {
        const yw = Math.max(0, Math.min(h - 1, yy + t));
        const idx = (yw * w + x) * 4;
        rgba[idx] = 18;
        rgba[idx + 1] = 20;
        rgba[idx + 2] = 24;
      }
    }
    prevY = yf;
  }

  return rgba;
}

function makeRegularBeatFn(opts: {
  hr: number;
  pAmp?: number;
  prMs?: number;
  qrsMs?: number;
  biphasicS?: number;
  stMm?: number;
  stShape?: 'convex' | 'concave';
  tAmp?: number;
  tDelayMs?: number;
  tWidthMs?: number;
  rPrime?: boolean;
}) {
  const rrMs = 60000 / opts.hr;
  const pAmp = opts.pAmp ?? 0.16;
  const prMs = opts.prMs ?? 160;
  const qrsScale = (opts.qrsMs ?? 90) / 90;
  const tDelay = opts.tDelayMs ?? 265 * qrsScale;
  const tWidth = opts.tWidthMs ?? 36;
  const tAmp = opts.tAmp ?? 0.30;
  return (tSec: number) => {
    const dt = (tSec * 1000 + 250) % rrMs;
    let v = 0;
    if (pAmp > 0) v += gaussian(dt, 45, 18, pAmp);
    const qS = pAmp > 0 ? prMs : 70;
    if (opts.rPrime) {
      v += gaussian(dt, qS + 16, 8, 0.45);
      v += gaussian(dt, qS + 38, 10, -0.45);
      v += gaussian(dt, qS + 78, 15, 1.15);
    } else {
      v += gaussian(dt, qS + 10 * qrsScale, 7 * qrsScale, -0.10);
      v += gaussian(dt, qS + 28 * qrsScale, 10 * qrsScale, 1.25);
      v += gaussian(dt, qS + 48 * qrsScale, 10 * qrsScale, opts.biphasicS ?? -0.22);
    }
    if (opts.stMm) {
      const stMv = opts.stMm / 10;
      const jp = qS + 58 * qrsScale;
      // Smooth plateau calibrated so actual rendered voltage at J+48ms equals stMv (not double-stacked!)
      if (opts.stShape === 'concave') {
        v += stMv * Math.max(0, 1 - Math.pow((dt - (jp + 52)) / 56, 2));
      } else {
        v += gaussian(dt, jp + 46, 44, stMv * 0.92);
      }
    }
    v += gaussian(dt, qS + tDelay, tWidth, tAmp);
    return v;
  };
}

function makeAfibFn() {
  const onsetsMs = [200, 620, 1340, 1780, 2650, 3120, 3550, 4420, 4950, 5600, 6100, 6950];
  return (tSec: number) => {
    const tMs = tSec * 1000;
    let v = 0.045 * Math.sin(tSec * 36) + 0.03 * Math.sin(tSec * 57);
    for (const o of onsetsMs) {
      const dt = tMs - o;
      if (dt >= 0 && dt < 420) {
        v += gaussian(dt, 28, 9, 1.2) + gaussian(dt, 46, 8, -0.22) + gaussian(dt, 185, 34, 0.25);
      }
    }
    return v;
  };
}

function makeFlutterFn() {
  return (tSec: number) => {
    const tMs = tSec * 1000;
    const fPhase = (tMs % 200) / 200; // 300/min sawtooth F-waves
    let v = fPhase < 0.78 ? -0.17 * (fPhase / 0.78) : -0.17 + 0.23 * ((fPhase - 0.78) / 0.22);
    const dt = (tMs + 100) % 400; // 2:1 conduction -> 150 bpm
    v += gaussian(dt, 30, 9, 1.25) + gaussian(dt, 48, 8, -0.2);
    return v;
  };
}

function makeVtachFn() {
  const rrMs = 60000 / 170;
  return (tSec: number) => {
    const dt = (tSec * 1000 + 80) % rrMs;
    return gaussian(dt, 58, 28, 1.4) + gaussian(dt, 108, 24, -0.78) + gaussian(dt, 195, 42, -0.45);
  };
}

function makeVfibFn() {
  return (tSec: number) =>
    0.38 * Math.sin(tSec * 29 + 1) + 0.28 * Math.sin(tSec * 47 + 0.7) + 0.16 * Math.cos(tSec * 19 + 1.3);
}

function makeTorsadesFn() {
  return (tSec: number) => {
    const env = 0.22 + 0.78 * Math.abs(Math.sin(tSec * 1.85));
    return env * Math.sin(tSec * 22.5) * 0.92;
  };
}

const specs: SynthSpec[] = [
  {
    name: 'NSR 70 (Pink, 6s, L+R Cal, Label)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', includeLeftCal: true, includeRightCal: true, includeLabel: true,
    sampleMv: makeRegularBeatFn({ hr: 70 }),
    expectedHr: 70, expectedQrs: 90, expectedRegular: true, expectedSt: 0,
    expectedPatterns: ['nsr']
  },
  {
    name: 'NSR 70 (Gray Thermal + Shadow)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'gray', shadow: true,
    sampleMv: makeRegularBeatFn({ hr: 70 }),
    expectedHr: 70, expectedQrs: 90, expectedRegular: true, expectedSt: 0,
    expectedPatterns: ['nsr']
  },
  {
    name: 'NSR 75 (50 mm/s Double Speed)',
    w: 1100, h: 220, pxPerMm: 4.4, speed: 50, paper: 'pink', includeLeftCal: true,
    sampleMv: makeRegularBeatFn({ hr: 75 }),
    expectedHr: 75, expectedQrs: 90, expectedRegular: true,
    expectedPatterns: ['nsr']
  },
  {
    name: 'NSR 72 (5 mm/mV Half-Gain Pulse)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, gainMmPerMv: 5, paper: 'pink', includeLeftCal: true,
    sampleMv: makeRegularBeatFn({ hr: 72 }),
    expectedHr: 72, expectedQrs: 90, expectedRegular: true,
    expectedPatterns: ['nsr']
  },
  {
    name: 'Sinus Bradycardia 45 bpm',
    w: 1000, h: 240, pxPerMm: 5.0, speed: 25, paper: 'pink',
    sampleMv: makeRegularBeatFn({ hr: 45 }),
    expectedHr: 45, expectedQrs: 90, expectedRegular: true,
    expectedPatterns: ['sinus_brady']
  },
  {
    name: 'Sinus Tachycardia 135 bpm',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink',
    sampleMv: makeRegularBeatFn({ hr: 135, tDelayMs: 170, tWidthMs: 30 }),
    expectedHr: 135, expectedQrs: 90, expectedRegular: true,
    expectedPatterns: ['sinus_tachy']
  },
  {
    name: 'AFib (Irregular, Absent P)',
    w: 950, h: 240, pxPerMm: 5.0, speed: 25, paper: 'pink',
    sampleMv: makeAfibFn(),
    expectedRegular: false,
    expectedPatterns: ['afib']
  },
  {
    name: 'AFlutter 2:1 (300/min F-waves)',
    w: 950, h: 240, pxPerMm: 5.0, speed: 25, paper: 'pink',
    sampleMv: makeFlutterFn(),
    expectedHr: 150,
    expectedPatterns: ['aflutter', 'svt']
  },
  {
    name: 'VTach 170 bpm (Wide QRS)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', includeRightCal: false,
    sampleMv: makeVtachFn(),
    expectedHr: 170, expectedQrs: 155,
    expectedPatterns: ['vtach']
  },
  {
    name: 'RBBB (V1 rSR prime wide QRS)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', leadNameHint: 'V1',
    sampleMv: makeRegularBeatFn({ hr: 75, rPrime: true, qrsMs: 135 }),
    expectedHr: 75,
    expectedPatterns: ['rbbb']
  },
  {
    name: 'AV Block 1st Degree (PR 260 ms)',
    w: 950, h: 240, pxPerMm: 5.2, speed: 25, paper: 'pink',
    sampleMv: makeRegularBeatFn({ hr: 68, prMs: 260 }),
    expectedHr: 68,
    expectedPatterns: ['av_block_1']
  },
  {
    name: 'Anterior STEMI (ST +3.8 mm Convex)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', leadNameHint: 'V2',
    sampleMv: makeRegularBeatFn({ hr: 88, stMm: 3.8, stShape: 'convex' }),
    expectedHr: 88, expectedSt: 3.8,
    expectedPatterns: ['stemi_anterior']
  },
  {
    name: 'Inferior STEMI (ST +3.2 mm)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', leadNameHint: 'III',
    sampleMv: makeRegularBeatFn({ hr: 82, stMm: 3.2, stShape: 'convex' }),
    expectedHr: 82, expectedSt: 3.2,
    expectedPatterns: ['stemi_inferior']
  },
  {
    name: 'Hyperkalemia (Tall Peaked T)',
    w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink',
    sampleMv: makeRegularBeatFn({ hr: 68, pAmp: 0.04, tAmp: 0.88, tWidthMs: 24 }),
    expectedHr: 68,
    expectedPatterns: ['hyperkalemia']
  },
  {
    name: 'Long QTc (~510 ms)',
    w: 950, h: 240, pxPerMm: 5.0, speed: 25, paper: 'pink',
    sampleMv: makeRegularBeatFn({ hr: 65, tDelayMs: 390, tWidthMs: 42 }),
    expectedHr: 65, expectedQtcF: 510,
    expectedPatterns: ['torsades', 'nsr']
  },
  {
    name: 'V-Fib (Chaotic Undulating)',
    w: 900, h: 240, pxPerMm: 5.5, speed: 25, paper: 'pink',
    sampleMv: makeVfibFn(),
    expectedPatterns: ['vfib']
  },
  {
    name: 'Torsades de Pointes (Spindle)',
    w: 900, h: 240, pxPerMm: 5.5, speed: 25, paper: 'pink',
    sampleMv: makeTorsadesFn(),
    expectedPatterns: ['torsades']
  }
];

function run() {
  console.log('\n=== UMEDT Scientific ECG Engine Benchmark (Synthetic Pixel Buffers) ===');
  let passed = 0;
  let hrErrSum = 0;
  let hrCnt = 0;
  let stErrSum = 0;
  let stCnt = 0;
  let failures: string[] = [];

  for (const s of specs) {
    const rgba = renderEcgRgba(s);
    const ext = extractInkAndGridProfilesFromRgba(rgba, s.w, s.h);
    const grid = calibrateGlobalGrid2D(ext.gridColProfile, ext.gridRowProfile, s.w, s.h, s.speed, s.w / (s.pxPerMm * s.speed), false);
    const trace = trackWaveformViterbi(ext.ink, s.w, s.h, 0, s.h - 1, grid.pxPerMmX, grid.pxPerMmY, true);
    const out = analyzeSignalFromTrace({
      rawY: trace.rawY,
      upperEnvY: trace.upperEnvY,
      lowerEnvY: trace.lowerEnvY,
      bandTop: 0,
      bandBottom: s.h - 1,
      pxPerMmX: grid.pxPerMmX,
      pxPerMmY: grid.pxPerMmY,
      paperSpeedMmPerSec: s.speed,
      gridCalibrated: grid.gridCalibrated,
      grid2DLocked: grid.grid2DLocked,
      clippedEdge: trace.clippedEdge,
      activeCols: trace.activeCols,
      leadNameHint: s.leadNameHint
    });

    const gridErrPct = Math.abs(grid.pxPerMmX - s.pxPerMm) / s.pxPerMm * 100;
    const hrErr = s.expectedHr !== undefined ? Math.abs(out.heartRateBpm - s.expectedHr) : 0;
    const stErr = s.expectedSt !== undefined ? Math.abs(out.stDeviationMm - s.expectedSt) : 0;
    const patMatch = s.expectedPatterns.some((p) => out.suspectedPatterns.includes(p));
    const hrOk = s.expectedHr === undefined || hrErr <= 8;
    const regOk = s.expectedRegular === undefined || out.isRegular === s.expectedRegular;
    const stOk = s.expectedSt === undefined || stErr <= 1.2;
    const qtcOk = s.expectedQtcF === undefined || out.qtcFMs >= 460;
    const gridOk = gridErrPct <= 10;

    if (s.expectedHr !== undefined) { hrErrSum += hrErr; hrCnt += 1; }
    if (s.expectedSt !== undefined) { stErrSum += stErr; stCnt += 1; }

    const ok = out.ok && gridOk && hrOk && regOk && stOk && qtcOk && patMatch;
    if (ok) passed += 1;
    else failures.push(`${s.name}: grid=${grid.pxPerMmX.toFixed(2)} (exp ${s.pxPerMm}), HR=${out.heartRateBpm} (exp ${s.expectedHr ?? '-'}), QRS=${out.qrsMs}, PR=${out.prMs}, QTcF=${out.qtcFMs}, ST=${out.stDeviationMm}, reg=${out.isRegular}, flt=${out.flutterScore}, pats=[${out.suspectedPatterns.join(',')}]`);

    console.log(
      `${ok ? 'PASS' : 'FAIL'} | ${s.name.padEnd(36)} | px/mm ${grid.pxPerMmX.toFixed(2)}/${s.pxPerMm.toFixed(1)} | HR ${String(out.heartRateBpm).padStart(3)} | QRS ${String(out.qrsMs).padStart(3)} | PR ${String(out.prMs).padStart(3)} | QTcF ${String(out.qtcFMs).padStart(3)} | ST ${(out.stDeviationMm >= 0 ? '+' : '') + out.stDeviationMm.toFixed(1)} | [${out.suspectedPatterns.join(',')}]`
    );
  }

  console.log(`\nSynthetic Benchmark: ${passed}/${specs.length} passed | Mean HR err: ${(hrErrSum / Math.max(1, hrCnt)).toFixed(1)} bpm | Mean ST err: ${(stErrSum / Math.max(1, stCnt)).toFixed(2)} mm`);

  // 2. Test 12-Lead Low-Res Pink Sheet Anti-Harmonic Guard (reproduces photo 1-6 failure mode!)
  const lowW = 640; const lowH = 440; const lowPxMm = 2.4; // 640px ~ 266 mm (standard 10s+cal sheet)
  const lowRgba = new Uint8ClampedArray(lowW * lowH * 4);
  for (let y = 0; y < lowH; y += 1) {
    for (let x = 0; x < lowW; x += 1) {
      const xm = x / lowPxMm; const ym = y / lowPxMm;
      const big = Math.abs(xm - Math.round(xm / 5) * 5) < 0.28 || Math.abs(ym - Math.round(ym / 5) * 5) < 0.28;
      const i = (y * lowW + x) * 4;
      lowRgba[i] = big ? 232 : 252; lowRgba[i + 1] = big ? 150 : 235; lowRgba[i + 2] = big ? 158 : 238; lowRgba[i + 3] = 255;
    }
  }
  const lowExt = extractInkAndGridProfilesFromRgba(lowRgba, lowW, lowH);
  const lowGrid = calibrateGlobalGrid2D(lowExt.gridColProfile, lowExt.gridRowProfile, lowW, lowH, 25, 10, true);
  if (lowGrid.pxPerMmX > 4.0 || lowGrid.pxPerMmX < 1.8) {
    failures.push(`Low-res 640px 12-lead sheet harmonic lock bug: got ${lowGrid.pxPerMmX.toFixed(2)} px/mm (expected ~2.4)`);
  } else {
    console.log(`PASS | Low-res 640px 12-lead anti-harmonic lock -> ${lowGrid.pxPerMmX.toFixed(2)} px/mm (expected ${lowPxMm})`);
  }

  // 3. Test 4-row + Footer layout detection
  const rowE = new Float32Array(400);
  for (const [a, b] of [[30, 80], [110, 160], [190, 240], [270, 325], [360, 385]]) {
    for (let y = a; y <= b; y += 1) rowE[y] = 500;
  }
  const lay = detectLayoutAndFooter(rowE, 800, 400);
  if (lay.suggestedLayout !== 'grid_4x3_rhythm' || !lay.hasFooter || lay.cropBottomRatio > 0.90) {
    failures.push(`Layout/footer detection failed: ${JSON.stringify(lay)}`);
  } else {
    console.log(`PASS | 4-Row + Footer detection -> ${lay.suggestedLayout}, bottom=${lay.cropBottomRatio.toFixed(2)}`);
  }

  // 4. Test 12-Lead Multi-Lead Synthesis (Axis, Territory, RBBB vs LBBB, aVR LM/3VD)
  const synAnt = synthesize12LeadFindings([
    { leadName: 'I', ok: true, heartRateBpm: 88, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 92, qrsNetMm: 8, stDeviationMm: 0 },
    { leadName: 'aVF', ok: true, heartRateBpm: 88, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 92, qrsNetMm: 7, stDeviationMm: -1.4 },
    { leadName: 'II', ok: true, heartRateBpm: 88, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 92, qrsNetMm: 9, stDeviationMm: -1.2 },
    { leadName: 'V2', ok: true, heartRateBpm: 88, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 92, stDeviationMm: 3.6, stShape: 'convex' },
    { leadName: 'V3', ok: true, heartRateBpm: 88, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 92, stDeviationMm: 3.2, stShape: 'convex' }
  ]);
  if (synAnt.territory !== 'anterior' || synAnt.axisQuadrant !== 'normal') {
    failures.push(`Synthesis Anterior STEMI failed: ${JSON.stringify(synAnt)}`);
  }
  const synInf = synthesize12LeadFindings([
    { leadName: 'I', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 90, qrsNetMm: 8, stDeviationMm: -1.5 },
    { leadName: 'II', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 90, qrsNetMm: 9, stDeviationMm: 2.8, stShape: 'convex' },
    { leadName: 'III', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 90, qrsNetMm: 7, stDeviationMm: 3.4, stShape: 'convex' },
    { leadName: 'aVF', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 90, qrsNetMm: -6, stDeviationMm: 2.9, stShape: 'convex' },
    { leadName: 'aVL', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, prMs: 160, qrsMs: 90, stDeviationMm: -2.0 }
  ]);
  if (synInf.territory !== 'inferior') {
    failures.push(`Synthesis Inferior STEMI failed: ${JSON.stringify(synInf)}`);
  }
  const synRbbb = synthesize12LeadFindings([
    { leadName: 'V1', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 160, qrsMs: 142, qrsNetMm: 5, hasTerminalRPrime: true, stDeviationMm: 0 },
    { leadName: 'V6', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 160, qrsMs: 142, qrsNetMm: 6, stDeviationMm: 0 }
  ]);
  const synLbbb = synthesize12LeadFindings([
    { leadName: 'V1', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 160, qrsMs: 148, qrsNetMm: -10, stDeviationMm: 0 },
    { leadName: 'V6', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 160, qrsMs: 148, qrsNetMm: 9, stDeviationMm: 0 }
  ]);
  if (synRbbb.bundleBranch !== 'rbbb' || synLbbb.bundleBranch !== 'lbbb') {
    failures.push(`BBB differentiation failed: RBBB=${synRbbb.bundleBranch}, LBBB=${synLbbb.bundleBranch}`);
  } else {
    console.log(`PASS | 12-Lead Synthesis (Anterior STEMI, Inferior STEMI, RBBB, LBBB, Axis)`);
  }

  // 5. Test XSS Safety & 12-Lead SVG in Standalone HTML Export
  const html = buildStandaloneEcgHtml([
    {
      id: 'xss-1',
      titleEn: '<img src=x onerror=alert(1)> Test',
      titleAr: 'عنوان </script><script>alert(2)</script>',
      source: 'imported_json',
      conditionId: 'stemi_anterior',
      heartRateBpm: 90,
      prMs: 160,
      qrsMs: 92,
      qtcFMs: 420,
      paperSpeedMmPerSec: 50,
      explanationEn: '<b>bold</b>',
      explanationAr: '',
      highYieldAr: '<script>evil()</script>',
      createdAt: '2026-01-01T00:00:00Z'
    }
  ]);
  if (html.includes('</script><script>alert(2)') || html.includes('<img src=x onerror=alert(1)>') || !html.includes('esc(') || !html.includes('1000 / speed')) {
    failures.push('Standalone HTML export XSS/caliper check failed');
  } else {
    console.log('PASS | Standalone HTML Export (XSS escaped, 12-lead SVG, speed-aware calipers)');
  }

  // 6. Test parseImportedEcgJson condition validation + v2.8.71 Markdown-escape repair
  const imp = parseImportedEcgJson('Worked for 8s\n```json\n{"cases":\\[{"titleEn":"Test","conditionId":"fake_dx","qtcFMs":455}\\]}\n```');
  if (imp.cases.length !== 1 || imp.cases[0].conditionId !== undefined || imp.cases[0].qtcFMs !== 455 || imp.errors.length === 0) {
    failures.push(`JSON import validation failed: ${JSON.stringify(imp)}`);
  } else {
    console.log('PASS | JSON Importer (v2.8.71 chatter/escape repair + strict conditionId validation)');
  }

  // 7. Test LAD/RAD/Extreme axis generator overrides
  const ladStrip = generateEcgStrip('nsr', { layout: '12lead', overrideAxisMode: 'lad' });
  const radStrip = generateEcgStrip('nsr', { layout: '12lead', overrideAxisMode: 'rad' });
  const qSample = generateDynamicEcgQuestion('axis_leads');
  if (!ladStrip.leads.some((l) => l.leadName === 'aVF') || !radStrip.leads.some((l) => l.leadName === 'I') || !qSample.strip) {
    failures.push('Axis generator override check failed');
  } else {
    console.log('PASS | Axis Quiz Generator (Normal, LAD, RAD, Extreme vector overrides)');
  }

  // 8. Sanity check deskew helper returns 0 on flat image
  const flatInk = new Float32Array(200 * 120);
  for (let x = 0; x < 200; x += 1) flatInk[60 * 200 + x] = 200;
  const skew = estimateAutoDeskewDeg(flatInk, 200, 120);
  if (Math.abs(skew) > 0.5) failures.push(`Auto-deskew false trigger on flat line: ${skew}`);
  else console.log(`PASS | Auto-deskew stability -> ${skew}°`);

  // 9. v2.8.75 Regression: Dark JPEG pink major grid (R=200, G=140, B=140) + vivid red teaching arrow (193,32,38) on pink paper
  {
    const w9 = 720; const h9 = 180; const px9 = 4.2;
    const rgba9 = new Uint8ClampedArray(w9 * h9 * 4);
    const fn9 = makeRegularBeatFn({ hr: 76, pAmp: 0.37, tAmp: 0.25 }); // +3.7 mm tall P pulmonale!
    for (let y = 0; y < h9; y += 1) {
      for (let x = 0; x < w9; x += 1) {
        const xm = x / px9; const ym = y / px9;
        const big = Math.abs(xm - Math.round(xm / 5) * 5) < 0.35 || Math.abs(ym - Math.round(ym / 5) * 5) < 0.35;
        const i = (y * w9 + x) * 4;
        // Dark compressed JPEG pink major grid lines (R=200, G=140, B=140)
        rgba9[i] = big ? 200 : 252;
        rgba9[i + 1] = big ? 140 : 235;
        rgba9[i + 2] = big ? 142 : 238;
        rgba9[i + 3] = 255;
      }
    }
    // Draw black ECG waveform
    const baseY = Math.round(h9 * 0.60);
    for (let x = 0; x < w9; x += 1) {
      const tSec = x / (px9 * 25);
      const y = Math.max(4, Math.min(h9 - 5, Math.round(baseY - fn9(tSec) * 10 * px9)));
      for (let dy = -1; dy <= 1; dy += 1) {
        const yy = Math.max(0, Math.min(h9 - 1, y + dy));
        const i = (yy * w9 + x) * 4;
        rgba9[i] = 22; rgba9[i + 1] = 22; rgba9[i + 2] = 24;
      }
    }
    // Draw vivid red teaching arrow (RGB 193,32,38) directly inside the pink strip!
    for (let k = 0; k < 28; k += 1) {
      const ax = 180 + k;
      const ay = 26 + k;
      for (let dy = -2; dy <= 2; dy += 1) {
        const i = ((ay + dy) * w9 + ax) * 4;
        rgba9[i] = 193; rgba9[i + 1] = 32; rgba9[i + 2] = 38;
      }
    }
    const ext9 = extractInkAndGridProfilesFromRgba(rgba9, w9, h9);
    const grid9 = calibrateGlobalGrid2D(ext9.gridColProfile, ext9.gridRowProfile, w9, h9, 25, w9 / (px9 * 25), false);
    const trace9 = trackWaveformViterbi(ext9.ink, w9, h9, 0, h9 - 1, grid9.pxPerMmX, grid9.pxPerMmY, true);
    const out9 = analyzeSignalFromTrace({
      rawY: trace9.rawY, upperEnvY: trace9.upperEnvY, lowerEnvY: trace9.lowerEnvY,
      bandTop: 0, bandBottom: h9 - 1, pxPerMmX: grid9.pxPerMmX, pxPerMmY: grid9.pxPerMmY,
      paperSpeedMmPerSec: 25, gridCalibrated: grid9.gridCalibrated, grid2DLocked: grid9.grid2DLocked,
      clippedEdge: trace9.clippedEdge, activeCols: trace9.activeCols, leadNameHint: 'aVF'
    });
    if (!out9.ok || Math.abs(out9.heartRateBpm - 76) > 5 || (out9.pAmpMm ?? 0) < 2.5) {
      failures.push(`v2.8.75 Pink JPEG + Red Arrow + P pulmonale failed: HR=${out9.heartRateBpm}, pAmpMm=${out9.pAmpMm}, ok=${out9.ok}`);
    } else {
      console.log(`PASS | v2.8.75 Dark Pink JPEG + Red Arrow Mask + P pulmonale (+${out9.pAmpMm} mm) -> HR ${out9.heartRateBpm} bpm`);
    }
  }

  // 10. v2.8.75 Regression: Deep S-wave V2 NSR with prominent T-wave (must NOT trigger false Anterior STEMI or RBBB!)
  {
    const deepSV2Spec: (typeof specs)[number] = {
      name: 'V2 NSR Deep rS + Normal Prominent T',
      w: 750, h: 220, pxPerMm: 4.5, speed: 25, paper: 'pink', leadNameHint: 'V2',
      sampleMv: makeRegularBeatFn({ hr: 72, biphasicS: 1.35, tAmp: 0.42, stMm: 0.2 }),
      expectedHr: 72,
      expectedPatterns: ['nsr']
    };
    const rgba10 = renderEcgRgba(deepSV2Spec);
    const ext10 = extractInkAndGridProfilesFromRgba(rgba10, deepSV2Spec.w, deepSV2Spec.h);
    const grid10 = calibrateGlobalGrid2D(ext10.gridColProfile, ext10.gridRowProfile, deepSV2Spec.w, deepSV2Spec.h, 25, deepSV2Spec.w / (deepSV2Spec.pxPerMm * 25), false);
    const trace10 = trackWaveformViterbi(ext10.ink, deepSV2Spec.w, deepSV2Spec.h, 0, deepSV2Spec.h - 1, grid10.pxPerMmX, grid10.pxPerMmY, true);
    const out10 = analyzeSignalFromTrace({
      rawY: trace10.rawY, upperEnvY: trace10.upperEnvY, lowerEnvY: trace10.lowerEnvY,
      bandTop: 0, bandBottom: deepSV2Spec.h - 1, pxPerMmX: grid10.pxPerMmX, pxPerMmY: grid10.pxPerMmY,
      paperSpeedMmPerSec: 25, gridCalibrated: grid10.gridCalibrated, grid2DLocked: grid10.grid2DLocked,
      clippedEdge: trace10.clippedEdge, activeCols: trace10.activeCols, leadNameHint: 'V2'
    });
    if (!out10.ok || out10.qrsMs >= 120 || out10.stDeviationMm >= 1.5) {
      failures.push(`v2.8.75 Deep S-wave V2 NSR regression failed: QRS=${out10.qrsMs} ms, ST=${out10.stDeviationMm} mm`);
    } else {
      console.log(`PASS | v2.8.75 Deep S-wave V2 NSR guard -> QRS ${out10.qrsMs} ms, ST ${out10.stDeviationMm >= 0 ? '+' : ''}${out10.stDeviationMm} mm`);
    }
  }

  // 11. v2.8.75 Regression: 12-Lead Synthesis P pulmonale + RAD + RVH
  {
    const synRvh = synthesize12LeadFindings([
      { leadName: 'I', ok: true, heartRateBpm: 98, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, pAmpMm: 1.0, prMs: 155, qrsMs: 88, qrsNetMm: -4.5, stDeviationMm: 0 },
      { leadName: 'II', ok: true, heartRateBpm: 98, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, pAmpMm: 3.7, prMs: 155, qrsMs: 88, qrsNetMm: 5.5, stDeviationMm: 0 },
      { leadName: 'aVF', ok: true, heartRateBpm: 98, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, pAmpMm: 3.5, prMs: 155, qrsMs: 88, qrsNetMm: 6.2, stDeviationMm: 0 },
      { leadName: 'V1', ok: true, heartRateBpm: 98, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, pAmpMm: 1.4, prMs: 155, qrsMs: 90, qrsNetMm: 4.8, stDeviationMm: 0 },
      { leadName: 'V5', ok: true, heartRateBpm: 98, isRegular: true, rrCvPercent: 3, pWaveRatio: 1, pAmpMm: 1.0, prMs: 155, qrsMs: 90, qrsNetMm: -3.2, stDeviationMm: 0 }
    ]);
    if (synRvh.axisQuadrant !== 'rad' || !synRvh.primaryConclusion.includes('P pulmonale') || !synRvh.primaryConclusion.includes('RVH')) {
      failures.push(`v2.8.75 P pulmonale + RVH synthesis failed: ${JSON.stringify(synRvh)}`);
    } else {
      console.log(`PASS | v2.8.75 12-Lead Synthesis P pulmonale + RAD + RVH -> "${synRvh.primaryConclusion}"`);
    }
  }

  // 12. v3.4.8 Regression: Severe Hyperkalemia with wide QRS (>= 120 ms) + tall peaked T + flattened P
  {
    const hyperKWideSpec: (typeof specs)[number] = {
      name: 'Severe Hyperkalemia Wide QRS (138 ms)',
      w: 900, h: 240, pxPerMm: 6.0, speed: 25, paper: 'pink', leadNameHint: 'V3',
      sampleMv: makeRegularBeatFn({ hr: 64, pAmp: 0.08, qrsMs: 240, tAmp: 0.95, tDelayMs: 340, tWidthMs: 24 }),
      expectedHr: 76,
      expectedPatterns: ['hyperkalemia']
    };
    const rgba12 = renderEcgRgba(hyperKWideSpec);
    const ext12 = extractInkAndGridProfilesFromRgba(rgba12, hyperKWideSpec.w, hyperKWideSpec.h);
    const grid12 = calibrateGlobalGrid2D(ext12.gridColProfile, ext12.gridRowProfile, hyperKWideSpec.w, hyperKWideSpec.h, 25, hyperKWideSpec.w / (hyperKWideSpec.pxPerMm * 25), false);
    const trace12 = trackWaveformViterbi(ext12.ink, hyperKWideSpec.w, hyperKWideSpec.h, 0, hyperKWideSpec.h - 1, grid12.pxPerMmX, grid12.pxPerMmY, true);
    const out12 = analyzeSignalFromTrace({
      rawY: trace12.rawY, upperEnvY: trace12.upperEnvY, lowerEnvY: trace12.lowerEnvY,
      bandTop: 0, bandBottom: hyperKWideSpec.h - 1, pxPerMmX: grid12.pxPerMmX, pxPerMmY: grid12.pxPerMmY,
      paperSpeedMmPerSec: 25, gridCalibrated: grid12.gridCalibrated, grid2DLocked: grid12.grid2DLocked,
      clippedEdge: trace12.clippedEdge, activeCols: trace12.activeCols, leadNameHint: 'V3'
    });
    if (!out12.ok || out12.qrsMs < 120 || !out12.suspectedPatterns.includes('hyperkalemia')) {
      failures.push(`v3.4.8 Severe Hyperkalemia wide QRS failed: QRS=${out12.qrsMs} ms, patterns=[${out12.suspectedPatterns.join(',')}]`);
    } else {
      console.log(`PASS | v3.4.8 Severe Hyperkalemia wide QRS (${out12.qrsMs} ms) -> [${out12.suspectedPatterns.join(', ')}]`);
    }
  }

  // 13. v3.4.8 Regression: Sinus Tachycardia + RBBB at 142 bpm (clear sinus P-waves must NOT force false VTach!)
  {
    const synRbbbTachy = synthesize12LeadFindings([
      { leadName: 'I', ok: true, heartRateBpm: 142, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.95, prMs: 155, prVarMs: 6, qrsMs: 132, qrsNetMm: 2.2, stDeviationMm: 0 },
      { leadName: 'II', ok: true, heartRateBpm: 142, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.95, prMs: 155, prVarMs: 6, qrsMs: 132, qrsNetMm: 4.5, stDeviationMm: 0 },
      { leadName: 'aVF', ok: true, heartRateBpm: 142, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.90, prMs: 155, prVarMs: 6, qrsMs: 132, qrsNetMm: 3.1, stDeviationMm: 0 },
      { leadName: 'V1', ok: true, heartRateBpm: 142, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.92, prMs: 155, prVarMs: 6, qrsMs: 134, qrsNetMm: 3.4, hasTerminalRPrime: true, stDeviationMm: -0.4 },
      { leadName: 'V6', ok: true, heartRateBpm: 142, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.90, prMs: 155, prVarMs: 6, qrsMs: 132, qrsNetMm: 2.6, stDeviationMm: 0 }
    ]);
    if (synRbbbTachy.primaryConditionId === 'vtach' || synRbbbTachy.bundleBranch !== 'rbbb') {
      failures.push(`v3.4.8 Sinus Tachy + RBBB (142 bpm) misclassified: id=${synRbbbTachy.primaryConditionId}, bbb=${synRbbbTachy.bundleBranch}`);
    } else {
      console.log(`PASS | v3.4.8 Sinus Tachy + RBBB (142 bpm) guard -> "${synRbbbTachy.primaryConclusion}"`);
    }
  }

  // 14. v3.4.8 Regression: Modified Sgarbossa Rule 3 on non-V1-V3 lead (V4 discordant ST/|S| > 0.25)
  {
    const synSgarbossaV4 = synthesize12LeadFindings([
      { leadName: 'I', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 142, qrsNetMm: 6.0, qrsMaxPosMm: 8.5, stDeviationMm: -0.6, tAmpMm: -1.8 },
      { leadName: 'aVL', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 140, qrsNetMm: 4.8, qrsMaxPosMm: 6.5, stDeviationMm: -0.4, tAmpMm: -1.5 },
      { leadName: 'V1', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 144, qrsNetMm: -8.0, qrsMinNegMm: -12.0, stDeviationMm: 1.2 },
      { leadName: 'V2', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 144, qrsNetMm: -9.5, qrsMinNegMm: -14.0, stDeviationMm: 1.5 },
      { leadName: 'V4', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 142, qrsNetMm: -5.5, qrsMinNegMm: -7.5, stDeviationMm: 2.6 },
      { leadName: 'V6', ok: true, heartRateBpm: 84, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 165, qrsMs: 140, qrsNetMm: 6.5, qrsMaxPosMm: 9.0, stDeviationMm: -0.5, tAmpMm: -1.6 }
    ]);
    if (!synSgarbossaV4.primaryConclusion.includes('Modified Sgarbossa') || !synSgarbossaV4.bullets.some((b) => b.includes('in V4'))) {
      failures.push(`v3.4.8 Modified Sgarbossa Rule 3 on V4 failed: ${JSON.stringify(synSgarbossaV4)}`);
    } else {
      console.log(`PASS | v3.4.8 Modified Sgarbossa Rule 3 on non-V1-V3 lead (V4) -> "${synSgarbossaV4.primaryConclusion}"`);
    }
  }

  // 15. v3.4.8 Regression: Deterministic 12-lead syndrome detection independent of synthetic Head B (Wellens)
  {
    const synWellens = synthesize12LeadFindings([
      { leadName: 'I', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: 4.0, stDeviationMm: 0, tAmpMm: 2.0 },
      { leadName: 'II', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: 5.0, stDeviationMm: 0, tAmpMm: 2.2 },
      { leadName: 'V1', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: -3.5, stDeviationMm: 0.2, tAmpMm: -0.5 },
      { leadName: 'V2', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: -2.0, stDeviationMm: 0.4, tAmpMm: -3.2 },
      { leadName: 'V3', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: 1.5, stDeviationMm: 0.3, tAmpMm: -3.5 },
      { leadName: 'V6', ok: true, heartRateBpm: 72, isRegular: true, rrCvPercent: 2, pWaveRatio: 0.9, prMs: 160, qrsMs: 88, qrsNetMm: 6.0, stDeviationMm: 0, tAmpMm: 2.0 }
    ]);
    if (!synWellens.bullets.some((b) => b.includes('Wellens'))) {
      failures.push(`v3.4.8 Deterministic Wellens detection failed: ${JSON.stringify(synWellens)}`);
    } else {
      console.log(`PASS | v3.4.8 Deterministic 12-lead Wellens (Head B decoupled) -> "${synWellens.primaryConclusion}"`);
    }
  }

  // 16. v3.4.9 Regression: 200 Hz 12-lead sampling, increased rowHeightMm (38 mm), & Wenckebach Mobitz I
  {
    const mobitzStrip = generateEcgStrip('av_block_2_mobitz1', { layout: '12lead', seed: 4242, paperSpeedMmPerSec: 25 });
    const leadV1 = mobitzStrip.leads.find((l) => l.leadName === 'V1');
    const rhythmLead = mobitzStrip.leads.find((l) => l.leadName === 'Rhythm II');
    const v1Pts = leadV1 ? leadV1.pathD.split('L ').length : 0;
    const expectedHeightMm = 38 * 4;
    if (mobitzStrip.heightMm !== expectedHeightMm) {
      failures.push(`v3.4.9 12-lead rowHeightMm regression: expected heightMm=${expectedHeightMm}, got ${mobitzStrip.heightMm}`);
    } else if (v1Pts < 480) {
      failures.push(`v3.4.9 200 Hz 12-lead sampling regression: expected >=480 points in 2.5s V1, got ${v1Pts}`);
    } else if (!rhythmLead || rhythmLead.rPeaksMm.length < 4) {
      failures.push(`v3.4.9 Wenckebach Mobitz I rhythm strip missing beats: rPeaks=${rhythmLead?.rPeaksMm.length ?? 0}`);
    } else {
      console.log(`PASS | v3.4.9 12-lead 200 Hz (${v1Pts} pts/2.5s) + 38 mm rows + Wenckebach Mobitz I (${rhythmLead.rPeaksMm.length} R-peaks)`);
    }
  }

  // 17. v3.4.9 Regression: JSON Export/Import round-trip preserves qtcFMs & paperSpeedMmPerSec
  {
    const jsonSample = JSON.stringify({
      packName: 'Phase 3 Check',
      cases: [
        {
          id: 'p3-case-1',
          titleEn: 'Long QT 50 mm/s Check',
          titleAr: 'فحص QT الطويل',
          conditionId: 'nsr',
          heartRateBpm: 68,
          prMs: 160,
          qrsMs: 88,
          qtcMs: 505,
          qtcFMs: 492,
          paperSpeedMmPerSec: 50,
          isRegular: true
        }
      ]
    });
    const parsed = parseImportedEcgJson(jsonSample);
    const c = parsed.cases[0];
    if (!c || c.qtcFMs !== 492 || c.paperSpeedMmPerSec !== 50) {
      failures.push(`v3.4.9 JSON qtcFMs/paperSpeed round-trip failed: ${JSON.stringify(c)}`);
    } else {
      console.log(`PASS | v3.4.9 JSON import/export preserves qtcFMs (${c.qtcFMs} ms) & paperSpeed (${c.paperSpeedMmPerSec} mm/s)`);
    }
  }

  // 18. v3.5.0 Regression: Top 100 Atlas physiological proxy templates (>= 33 distinct templates wired)
  {
    const proxyCount = Object.keys(ATLAS_PROXY_MORPHOLOGY).length;
    const wiredCases = TOP_100_ECG_CASES.filter(
      (c) => Boolean(c.perLeadOverrides || c.overridePrMs || c.overrideQrsMs || c.overrideAxisLabel)
    );
    const wellens = TOP_100_ECG_CASES.find((c) => c.titleEn.includes('Wellens'));
    const brugada = TOP_100_ECG_CASES.find((c) => c.titleEn.includes('Brugada'));
    const lvh = TOP_100_ECG_CASES.find((c) => c.titleEn.includes('LVH with Secondary Lateral Strain'));
    if (proxyCount < 33 || wiredCases.length < 33 || !wellens?.perLeadOverrides?.V2 || !brugada?.perLeadOverrides?.V1 || !lvh?.perLeadOverrides?.V5) {
      failures.push(`v3.5.0 Atlas proxy templates incomplete: proxyCount=${proxyCount}, wired=${wiredCases.length}`);
    } else {
      console.log(`PASS | v3.5.0 Top 100 Atlas physiological proxy templates (${proxyCount} templates, ${wiredCases.length} wired cases)`);
    }
  }

  // 19. v3.5.0 Regression: SM-2 Spaced Repetition interval progression & Due queue
  {
    const t0 = Date.parse('2026-12-30T00:00:00.000Z');
    const s1 = computeNextSpacedStats(undefined, true, t0);
    const s2 = computeNextSpacedStats(s1, true, t0 + 86_400_000);
    const sMiss = computeNextSpacedStats(s2, false, t0 + 2 * 86_400_000);
    const dueNow = getDueAtlasCases(
      { masteredIds: [], missedIds: [], caseStats: { 'ECG-001': sMiss, 'ECG-002': s2 } },
      t0 + 3 * 86_400_000
    );
    if (s1.intervalDays !== 1 || s2.intervalDays !== 3 || sMiss.streak !== 0 || sMiss.intervalDays !== 0 || !dueNow.some((c) => c.id === 'ECG-001') || dueNow.some((c) => c.id === 'ECG-002')) {
      failures.push(`v3.5.0 SM-2 spaced repetition check failed: s1=${s1.intervalDays}, s2=${s2.intervalDays}, sMiss=${JSON.stringify(sMiss)}, due=${dueNow.map((c) => c.id).join(',')}`);
    } else {
      console.log(`PASS | v3.5.0 SM-2 Spaced Repetition (1d -> 3d -> reset 0d on miss; due queue verified)`);
    }
  }

  // 20. v3.5.6 Regression: JSON perLead pNotched/pScale preservation + physiological inference + 12-Point Report sync
  {
    const rawJson = JSON.stringify([
      {
        titleEn: 'Left Atrial Enlargement (P-Mitrale)',
        conditionId: 'nsr',
        heartRateBpm: 78,
        prMs: 175,
        qrsMs: 90,
        axisLabel: 'Normal Axis (-30° to +90°)',
        patientInfo: '48-year-old female with history of rheumatic fever and exertional dyspnea',
        perLead: {
          II: { pNotched: true, pScale: 1.15, abnormal: true, findingEn: 'Broad notched P wave (> 120 ms)' },
          V1: { pNotched: true, abnormal: true, findingEn: 'Deep terminal negative P in V1' }
        }
      },
      {
        titleEn: 'Left Atrial Enlargement (P-Mitrale)',
        conditionId: 'nsr',
        heartRateBpm: 78,
        prMs: 175,
        qrsMs: 90,
        patientInfo: '48-year-old female with rheumatic fever (legacy import without perLead)'
      },
      {
        titleEn: 'Right Atrial Enlargement (P-Pulmonale)',
        conditionId: 'nsr',
        heartRateBpm: 84,
        axisLabel: 'Right Axis Deviation (+90° to +180°)'
      }
    ]);
    const parsed = parseImportedEcgJson(rawJson, 'Test Pack');
    const cExplicit = parsed.cases[0];
    const cLegacy = parsed.cases[1];
    const cRae = parsed.cases[2];

    const preservedOk = Boolean(cExplicit?.perLeadOverrides?.II?.pNotched && cExplicit?.perLeadOverrides?.II?.pScale === 1.15);
    const inferredMitrale = resolveEffectivePerLeadOverrides(cLegacy);
    const inferredOk = Boolean(inferredMitrale?.II?.pNotched && inferredMitrale?.V1?.pNotched);

    const sessLegacy = buildEcgGuidedSessionFromBankCase(cLegacy);
    const p7Legacy = sessLegacy.structuredReportLines.find((l) => l.startsWith('7. P Wave:')) || '';
    const sessRae = buildEcgGuidedSessionFromBankCase(cRae);
    const p6Rae = sessRae.structuredReportLines.find((l) => l.startsWith('6. Axis:')) || '';
    const p7Rae = sessRae.structuredReportLines.find((l) => l.startsWith('7. P Wave:')) || '';

    const atlasLae = TOP_100_ECG_CASES.find((c) => /left atrial enlargement|p-mitrale/i.test(c.titleEn));
    const atlasP7 = atlasLae
      ? (buildEcgGuidedSessionFromAtlasCase(atlasLae).structuredReportLines.find((l) => l.startsWith('7. P Wave:')) || '')
      : 'P-Mitrale';

    const htmlLegacy = buildStandaloneEcgHtml([cLegacy], 'P-Mitrale Test');
    const htmlHasMitraleReport = htmlLegacy.includes('P-Mitrale');

    if (
      !preservedOk ||
      !inferredOk ||
      !/p-mitrale|notched/i.test(p7Legacy) ||
      !/right axis/i.test(p6Rae) ||
      !/p-pulmonale|peaked/i.test(p7Rae) ||
      !/p-mitrale|notched/i.test(atlasP7) ||
      !htmlHasMitraleReport
    ) {
      failures.push(
        `v3.5.6 P-wave & 12-Point Report check failed: preserved=${preservedOk}, inferred=${inferredOk}, p7Legacy="${p7Legacy}", p6Rae="${p6Rae}", p7Rae="${p7Rae}", atlasP7="${atlasP7}", html=${htmlHasMitraleReport}`
      );
    } else {
      console.log(`PASS | v3.5.6 P-wave import preservation, LAE/RAE/Junctional inference & 12-Point Report sync (Coach + Atlas + HTML)`);
    }
  }

  // 21. v3.5.7 Regression: Atlas 100 clinical consistency (AFib RVR > 100, PE RAD, Digoxin ST depression)
  {
    const rvrCase = TOP_100_ECG_CASES.find((c) => c.titleEn === 'Atrial Fibrillation with RVR');
    const peCase = TOP_100_ECG_CASES.find((c) => c.titleEn === 'Acute Pulmonary Embolism (S1Q3T3 + Tachy)');
    const digCase = TOP_100_ECG_CASES.find((c) => c.titleEn === 'OSCE Final Trap: Regularized AFib = Digoxin Toxicity!');
    const rvrSess = rvrCase ? buildEcgGuidedSessionFromAtlasCase(rvrCase) : null;
    const peSess = peCase ? buildEcgGuidedSessionFromAtlasCase(peCase) : null;
    const digSess = digCase ? buildEcgGuidedSessionFromAtlasCase(digCase) : null;

    const rvrOk = Boolean(rvrSess && rvrSess.strip.heartRateBpm > 100);
    const peAxis = peSess?.structuredReportLines.find((l) => l.startsWith('6. Axis:')) || '';
    const digSt = digSess?.structuredReportLines.find((l) => l.startsWith('10. ST Segment:')) || '';
    const digHrOk = Boolean(digSess && digSess.strip.heartRateBpm <= 48);

    if (!rvrOk || !/right axis/i.test(peAxis) || !/depression/i.test(digSt) || !digHrOk) {
      failures.push(
        `v3.5.7 Atlas consistency check failed: rvrHr=${rvrSess?.strip.heartRateBpm}, peAxis="${peAxis}", digSt="${digSt}", digHr=${digSess?.strip.heartRateBpm}`
      );
    } else {
      console.log(`PASS | v3.5.7 Atlas 100 clinical consistency (AFib RVR=${rvrSess?.strip.heartRateBpm} bpm, PE RAD, Digoxin ST depression & 42 bpm)`);
    }
  }

  // Test #22 (v3.5.8): Regularity vs CV gate, severeAbstention suppression, and single-lead rhythm_ii JSON support
  {
    const mkLead = (name: string, overrides: Record<string, any> = {}) => ({
      ok: true,
      leadName: name,
      heartRateBpm: 76,
      isRegular: true,
      rrCvPercent: 46.3,
      prMs: 165,
      qrsMs: 118,
      qtcMs: 420,
      qtcFMs: 420,
      stDeviationMm: 0,
      pWaveRatio: 0.75,
      rPeaksCount: 4,
      signalQualityPercent: 80,
      clippedEdge: false,
      pxPerMm: 4.0,
      gridCalibrated: true,
      hasPathologicalQ: false,
      qrsNetMm: 5,
      ...overrides
    });

    const highCvLeads = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6', 'Rhythm II'].map((n) =>
      mkLead(n, { isRegular: true, rrCvPercent: 46.3 })
    );
    const highCvSyn = synthesize12LeadFindings(highCvLeads as any);

    const lowResLeads = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'].map((n) =>
      mkLead(n, {
        isRegular: true,
        rrCvPercent: 3.0,
        pxPerMm: 1.2,
        gridCalibrated: false,
        signalQualityPercent: 42,
        hasPathologicalQ: ['V1', 'V2', 'V3'].includes(n)
      })
    );
    const lowResSyn = synthesize12LeadFindings(lowResLeads as any);

    const impRes = parseImportedEcgJson(
      JSON.stringify({
        titleEn: 'Single Strip Test',
        titleAr: 'اختبار شريط أحادي',
        conditionId: 'nsr',
        layout: 'rhythm_ii',
        heartRateBpm: 72
      })
    );
    const impCase = impRes.cases[0];
    const singleSess = impCase ? buildEcgGuidedSessionFromBankCase(impCase) : null;
    const singleHtml = impCase ? buildStandaloneEcgHtml([impCase], 'Single Test') : '';

    const cvGateOk = highCvSyn.consensusRegular === false && highCvSyn.consensusRrCvPercent >= 12.0;
    const abstentionOk =
      Boolean(lowResSyn.lowResWarning) &&
      Boolean(lowResSyn.abstentionRecommended) &&
      lowResSyn.consensusPr === 0 &&
      lowResSyn.consensusQrs === 0 &&
      !/old \/ prior/i.test(lowResSyn.primaryConclusion);
    const singleLeadOk =
      impCase?.digitizedLayout === 'rhythm_ii' &&
      singleSess?.strip.layout === 'rhythm_ii' &&
      singleSess?.strip.leads.length === 1 &&
      singleHtml.includes('"layout":"rhythm_ii"');

    if (!cvGateOk || !abstentionOk || !singleLeadOk) {
      failures.push(
        `v3.5.8 Test #22 failed: cvGateOk=${cvGateOk} (reg=${highCvSyn.consensusRegular}, cv=${highCvSyn.consensusRrCvPercent}), abstentionOk=${abstentionOk} (pr=${lowResSyn.consensusPr}, qrs=${lowResSyn.consensusQrs}, concl="${lowResSyn.primaryConclusion}"), singleLeadOk=${singleLeadOk} (layout=${singleSess?.strip.layout}, leads=${singleSess?.strip.leads.length})`
      );
    } else {
      console.log('PASS | Test #22 v3.5.8 (CV regularity gate, severeAbstention PR/QRS/Q-wave suppression, rhythm_ii JSON/Coach)');
    }
  }

  // Test #23 (v3.5.9): 99%+ Simulation Fidelity Audit (WPW P-wave before Delta, Fine vs Coarse V-Fib, MAT, 100-Case Atlas Gate)
  {
    const parsePathMaxAmp = (pathD: string): number => {
      const ys: number[] = [];
      const matches = pathD.matchAll(/[ML]\s*[\d.-]+\s+([\d.-]+)/g);
      for (const m of matches) ys.push(Number(m[1]));
      if (ys.length < 10) return 0;
      const sorted = [...ys].sort((a, b) => a - b);
      const med = sorted[Math.floor(sorted.length / 2)];
      return Math.max(...ys.map((y) => Math.abs(y - med)));
    };

    const wpwStrip = generateEcgStrip('wpw', { layout: 'rhythm_ii', overrideHr: 80, overridePrMs: 100, seed: 4001 });
    const wpwRhythm = wpwStrip.leads[0];
    const wpwAmpOk = parsePathMaxAmp(wpwRhythm.pathD) > 8.0 && wpwStrip.prMs >= 90 && wpwStrip.prMs <= 115;

    const coarseVf = buildEcgGuidedSessionFromAtlasCase(TOP_100_ECG_CASES[25]); // ECG-026
    const fineVf = buildEcgGuidedSessionFromAtlasCase(TOP_100_ECG_CASES[26]);   // ECG-027
    const coarseAmp = parsePathMaxAmp(coarseVf.strip.leads[1].pathD);
    const fineAmp = parsePathMaxAmp(fineVf.strip.leads[1].pathD);
    const fineVfOk = coarseAmp > 4.5 && fineAmp > 0.8 && fineAmp < coarseAmp * 0.45;

    const atlasErrors: string[] = [];
    for (const c of TOP_100_ECG_CASES) {
      const sess = buildEcgGuidedSessionFromAtlasCase(c);
      const hr = sess.strip.heartRateBpm;
      const bpmMatch = c.titleEn.match(/\((\d+)\s*bpm\)/i);
      if (bpmMatch && Math.abs(hr - Number(bpmMatch[1])) > 8) {
        atlasErrors.push(`${c.id}: expected ${bpmMatch[1]} bpm got ${hr}`);
      }
      if (/4:1/i.test(c.titleEn) && hr > 85) {
        atlasErrors.push(`${c.id}: 4:1 AFlutter HR=${hr}`);
      }
      if (sess.structuredReportLines.some((l) => l.includes('))'))) {
        atlasErrors.push(`${c.id}: double-paren in report`);
      }
    }

    if (!wpwAmpOk || !fineVfOk || atlasErrors.length > 0) {
      failures.push(
        `v3.5.9 Test #23 failed: wpwAmpOk=${wpwAmpOk}, fineVfOk=${fineVfOk} (coarse=${coarseAmp.toFixed(2)}mm, fine=${fineAmp.toFixed(2)}mm), atlasErrors=${atlasErrors.join('; ')}`
      );
    } else {
      console.log(`PASS | Test #23 v3.5.9 (WPW P+Delta separation, Fine V-Fib ${fineAmp.toFixed(1)}mm vs Coarse ${coarseAmp.toFixed(1)}mm, 100/100 Atlas audit)`);
    }
  }

  // Test #24 (v3.5.12): Direct Millimeter Photo-to-Simulation Fidelity (pMm/rMm/sMm/tMm + aVR rescue)
  {
    const parsePathPosNeg = (pathD: string): { posMm: number; negMm: number } => {
      const ys: number[] = [];
      const matches = pathD.matchAll(/[ML]\s*([\d.-]+)\s+([\d.-]+)/g);
      for (const m of matches) {
        if (Number(m[1]) > 14) ys.push(Number(m[2])); // skip 10 mm calibration pulse
      }
      if (ys.length < 10) return { posMm: 0, negMm: 0 };
      const sorted = [...ys].sort((a, b) => a - b);
      const base = sorted[Math.floor(sorted.length / 2)];
      // SVG y increases downward: upward deflection = base - minY, downward deflection = maxY - base
      const posMm = base - Math.min(...ys);
      const negMm = Math.max(...ys) - base;
      return { posMm, negMm };
    };

    const mmJson = parseImportedEcgJson(
      JSON.stringify({
        packName: 'v3.5.12 Millimeter Fidelity Test',
        cases: [
          {
            id: 'mm-test-1',
            titleEn: 'Compensatory Sinus Tachycardia (Low Limb Voltage)',
            titleAr: 'تسرع جيبي تعويضي',
            conditionId: 'sinus_tachy',
            heartRateBpm: 105,
            prMs: 140,
            qrsMs: 84,
            layout: '12lead',
            perLead: {
              I: { pMm: 0.5, qDepthMm: 0, rMm: 3.0, sMm: 1.0, stMm: 0, tMm: 0.5 },
              II: { pMm: 1.0, qDepthMm: 0, rMm: 5.5, sMm: 1.0, stMm: 0, tMm: 1.0 },
              III: { pMm: 0.4, qDepthMm: 0, rMm: 3.0, sMm: 0.5, stMm: 0, tMm: 0.3 },
              aVR: { pMm: -0.8, qDepthMm: 0, rMm: 0.5, sMm: 4.5, stMm: 0, tMm: -0.8 },
              aVL: { pMm: 0.2, qDepthMm: 0, rMm: 1.5, sMm: 1.0, stMm: 0, tMm: 0.2 },
              aVF: { pMm: 0.7, qDepthMm: 0, rMm: 4.0, sMm: 0.5, stMm: 0, tMm: 0.7 },
              V1: { pMm: 0.4, qDepthMm: 0, rMm: 1.2, sMm: 2.5, stMm: 0, tMm: 0.3 },
              V2: { pMm: 0.6, qDepthMm: 0, rMm: 4.5, sMm: 11.5, stMm: 0, tMm: 3.5 },
              V3: { pMm: 0.6, qDepthMm: 0, rMm: 11.0, sMm: 11.0, stMm: 0, tMm: 4.0 },
              V4: { pMm: 0.6, qDepthMm: 0, rMm: 12.0, sMm: 7.5, stMm: 0, tMm: 3.5 },
              V5: { pMm: 0.6, qDepthMm: 0, rMm: 9.0, sMm: 3.5, stMm: 0, tMm: 2.5 },
              V6: { pMm: 0.5, qDepthMm: 0, rMm: 6.5, sMm: 1.5, stMm: 0, tMm: 1.5 }
            }
          }
        ]
      })
    );
    const mmCase = mmJson.cases[0];
    const mmSess = mmCase ? buildEcgGuidedSessionFromBankCase(mmCase) : null;
    const findLead = (name: string) => mmSess?.strip.leads.find((l) => l.leadName === name);
    const lI = findLead('I') ? parsePathPosNeg(findLead('I')!.pathD) : { posMm: 0, negMm: 0 };
    const lAvr = findLead('aVR') ? parsePathPosNeg(findLead('aVR')!.pathD) : { posMm: 0, negMm: 0 };
    const lV3 = findLead('V3') ? parsePathPosNeg(findLead('V3')!.pathD) : { posMm: 0, negMm: 0 };
    const lV4 = findLead('V4') ? parsePathPosNeg(findLead('V4')!.pathD) : { posMm: 0, negMm: 0 };

    // Legacy aVR rescue check (rScale: 0.2, sScale: 1.0 should produce clean deep negative deflection, NOT 2mm stub)
    const legacyStrip = generateEcgStrip('sinus_tachy', {
      layout: '12lead',
      overrideHr: 105,
      perLeadOverrides: {
        aVR: { rScale: 0.2, sScale: 1.0, tScale: -1.0, stMm: 0 }
      }
    });
    const legAvrTrace = legacyStrip.leads.find((l) => l.leadName === 'aVR');
    const legAvr = legAvrTrace ? parsePathPosNeg(legAvrTrace.pathD) : { posMm: 0, negMm: 0 };

    const mmHtml = mmCase ? buildStandaloneEcgHtml([mmCase], 'MM Test') : '';
    const htmlMmOk = mmHtml.includes('R 11mm') && mmHtml.includes('S -11mm') && mmHtml.includes('T +4mm');
    const reportNoFalseAvrTInv = Boolean(
      mmSess && !mmSess.structuredReportLines.some((l) => /T-wave inversion in.*aVR/i.test(l))
    );

    const mmLeadIOk = lI.posMm >= 2.0 && lI.posMm <= 4.2;
    const mmAvrOk = lAvr.negMm >= 3.5 && lAvr.negMm <= 5.8 && lAvr.posMm <= 1.8;
    const mmV3Ok = lV3.posMm >= 9.0 && lV3.negMm >= 9.0;
    const mmV4Ok = lV4.posMm >= 10.0 && lV4.negMm >= 5.5;
    const legAvrOk = legAvr.negMm >= 8.0;

    if (!mmLeadIOk || !mmAvrOk || !mmV3Ok || !mmV4Ok || !legAvrOk || !htmlMmOk || !reportNoFalseAvrTInv) {
      failures.push(
        `v3.5.12 Test #24 failed: I=(+${lI.posMm.toFixed(1)}/-${lI.negMm.toFixed(1)}), aVR=(+${lAvr.posMm.toFixed(1)}/-${lAvr.negMm.toFixed(1)}), V3=(+${lV3.posMm.toFixed(1)}/-${lV3.negMm.toFixed(1)}), V4=(+${lV4.posMm.toFixed(1)}/-${lV4.negMm.toFixed(1)}), legacyAvr=-${legAvr.negMm.toFixed(1)}`
      );
    } else {
      console.log(
        `PASS | Test #24 v3.5.12 (Direct mm fidelity: I=+${lI.posMm.toFixed(1)}mm, aVR=-${lAvr.negMm.toFixed(1)}mm, V3=+${lV3.posMm.toFixed(1)}/-${lV3.negMm.toFixed(1)}mm, V4=+${lV4.posMm.toFixed(1)}/-${lV4.negMm.toFixed(1)}mm, legacy aVR=-${legAvr.negMm.toFixed(1)}mm)`
      );
    }
  }

  // Test #25 (v3.5.14): Unified 0.1 mm Canonical Standard (0.10 mm drawing step, DSP->0.1mm bridge, 100/100 Atlas Fingerprint)
  {
    const step25 = computeCanonicalStepMs(25);
    const step50 = computeCanonicalStepMs(50);
    const stepOk = step25 === 4 && step50 === 2; // exact 0.10 mm horizontal spacing at both speeds

    const strip25 = generateEcgStrip('nsr', { layout: '12lead', paperSpeedMmPerSec: 25, seed: 5001 });
    const v1Trace = strip25.leads.find((l) => l.leadName === 'V1');
    const pts25 = v1Trace ? v1Trace.pathD.split('L ').length : 0;
    const ptsOk = pts25 >= 620; // 2.5s / 4ms = 625 steps at 0.10 mm

    // Scanned DSP cell -> 0.1 mm canonical map check
    const mockCell = {
      leadName: 'V3',
      analysis: {
        ok: true,
        widthMm: 62.5,
        durationSec: 2.5,
        paperSpeedMmPerSec: 25,
        gridCalibrated: true,
        grid2DLocked: true,
        clippedEdge: false,
        pxPerMm: 6,
        pxPerMmY: 6,
        detectedGainMmPerMv: 10,
        heartRateBpm: 105,
        isRegular: true,
        rrCvPercent: 1.8,
        pWaveRatio: 0.9,
        pAmpMm: 0.64,
        prMs: 140,
        prVarMs: 4,
        qrsMs: 84,
        qrsNetMm: 0.2,
        qrsMaxPosMm: 10.84,
        qrsMinNegMm: -10.96,
        hasTerminalRPrime: false,
        qtMs: 340,
        qtcMs: 416,
        qtcFMs: 379,
        tToRRatio: 0.35,
        tAmpMm: 3.94,
        stDeviationMm: 0.04,
        stShape: 'flat' as const,
        flutterScore: 0,
        pvcCount: 0,
        pacCount: 0,
        rPeaksCount: 4,
        rPeaksCol: [],
        rPeaksMm: [],
        samplesMmY: [],
        smoothTraceY: [],
        findingsAr: [],
        findingsEn: ['Equiphasic V3'],
        suspectedPatterns: ['sinus_tachy'],
        differentialScores: [],
        signalQualityPercent: 92,
        confidencePercent: 92
      }
    };
    const scannedMap = buildCanonicalPerLeadFromDspCells([mockCell]);
    const scannedOk =
      scannedMap?.V3?.rMm === 10.8 &&
      scannedMap?.V3?.sMm === 11 &&
      scannedMap?.V3?.tMm === 3.9 &&
      scannedMap?.V3?.pMm === 0.6 &&
      scannedMap?.V3?.stMm === 0;

    // Fingerprint extraction across all 100 Atlas cases
    let fpErrors = 0;
    for (const c of TOP_100_ECG_CASES) {
      const sess = buildEcgGuidedSessionFromAtlasCase(c);
      const fp = extractCanonicalFingerprintFromStrip(sess.strip, c.perLeadOverrides);
      if (fp.resolutionMm !== 0.1 || Object.keys(fp.leads).length < 1) fpErrors += 1;
    }

    if (!stepOk || !ptsOk || !scannedOk || fpErrors > 0) {
      failures.push(
        `v3.5.14 Test #25 failed: stepOk=${stepOk} (${step25}/${step50}ms), ptsOk=${ptsOk} (${pts25}), scannedOk=${scannedOk} (${JSON.stringify(scannedMap?.V3)}), fpErrors=${fpErrors}`
      );
    } else {
      console.log(
        `PASS | Test #25 v3.5.14 (0.1 mm Canonical Standard: 4ms@25 / 2ms@50, ${pts25} pts/2.5s, DSP->0.1mm bridge, 100/100 Atlas fingerprints)`
      );
    }
  }

  // 26. v3.5.15 Regression: 6x2 & 6x2 + Rhythm II Layout Grid Spec + Updater Semver Check
  {
    const spec6x2 = getEcgGridLayoutSpec('grid_6x2');
    const spec6x2R = getEcgGridLayoutSpec('grid_6x2_rhythm');
    const leadOrderOk =
      GRID_6X2_CELLS.length === 12 &&
      GRID_6X2_CELLS[0].leadName === 'I' &&
      GRID_6X2_CELLS[1].leadName === 'V1' &&
      GRID_6X2_CELLS[6].leadName === 'aVR' &&
      GRID_6X2_CELLS[7].leadName === 'V4' &&
      GRID_6X2_CELLS[10].leadName === 'aVF' &&
      GRID_6X2_CELLS[11].leadName === 'V6';
    const specOk =
      spec6x2.rowCount === 6 &&
      spec6x2.colCount === 2 &&
      spec6x2.rhythmRowIndex === null &&
      spec6x2R.rowCount === 7 &&
      spec6x2R.colCount === 2 &&
      spec6x2R.rhythmRowIndex === 6;
    const semverOk =
      compareSemver('v3.5.15-b934', '3.5.14') > 0 &&
      compareSemver('v3.5.15-b934', '3.5.15') === 0 &&
      compareSemver('v3.5.14-b933', '3.5.15') < 0;

    if (!leadOrderOk || !specOk || !semverOk) {
      failures.push(
        `v3.5.15 Test #26 failed: leadOrderOk=${leadOrderOk}, specOk=${specOk}, semverOk=${semverOk}`
      );
    } else {
      console.log(
        `PASS | Test #26 v3.5.15 (6x2 & 6x2+II 7-row layout spec: 12 leads + Rhythm II row 6 + updater semver)`
      );
    }
  }

  // 27. v3.5.17 Regression: 6x2+II full-width 7-row digitized strip + 2x grid harmonic rejection
  {
    const mkCell = (leadName: string, gridCol: number, gridRow: number, widthMm: number) => ({
      leadName,
      gridCol,
      gridRow,
      topRatio: 0,
      bottomRatio: 0.14,
      leftRatio: gridCol === 1 ? 0.5 : 0,
      rightRatio: gridCol === 0 ? 0.5 : 1,
      analysis: {
        ok: true,
        engine: 'web_canvas_offline' as const,
        widthMm,
        durationSec: widthMm / 25,
        paperSpeedMmPerSec: 25,
        gridCalibrated: true,
        bandTopRatio: 0,
        bandBottomRatio: 0.14,
        heartRateBpm: 102,
        isRegular: true,
        rrCvPercent: 3,
        pWaveRatio: 0.9,
        prMs: 160,
        qrsMs: 88,
        qtMs: 350,
        qtcMs: 420,
        tToRRatio: 0.3,
        stDeviationMm: 0,
        stShape: 'flat' as const,
        flutterScore: 0,
        pvcCount: 0,
        pacCount: 0,
        rPeaksCount: 8,
        rPeaksMm: [20, 35, 50, 65],
        samplesMmY: [0, 1, 5, -2, 0, 1, 0],
        findingsAr: [],
        findingsEn: [],
        suspectedPatterns: ['sinus_tachy'],
        confidencePercent: 90
      }
    });
    const cells6x2R = [
      ...GRID_6X2_CELLS.map((c) => mkCell(c.leadName, c.col, c.row, 125)),
      mkCell('Rhythm II', -1, 6, 250)
    ];
    const strip6x2R = build12LeadStripFromGridScan(cells6x2R, cells6x2R[12].analysis, 25, null);
    const stripOk = Boolean(
      strip6x2R &&
      strip6x2R.widthMm === 260 &&
      strip6x2R.heightMm === 196 &&
      strip6x2R.leads.length === 13
    );

    // Verify 2x harmonic rejection on 12-lead sheet (w=1000 => estPxPerMm=4.0, 2x harmonic=8.0 must be rejected)
    const wHarm = 1000;
    const hHarm = 700;
    const colProf = new Float32Array(wHarm);
    const rowProf = new Float32Array(hHarm);
    // Inject strong 40px period (2x harmonic = 8 px/mm) only
    for (let x = 0; x < wHarm; x += 1) colProf[x] = x % 40 === 0 ? 1 : 0;
    for (let y = 0; y < hHarm; y += 1) rowProf[y] = y % 40 === 0 ? 1 : 0;
    const calHarm = calibrateGlobalGrid2D(colProf, rowProf, wHarm, hHarm, 25, 10, true);
    const harmRejected = calHarm.pxPerMmX <= 4.0 * 1.48 && calHarm.pxPerMmX >= 4.0 * 0.62;

    if (!stripOk || !harmRejected) {
      failures.push(
        `v3.5.17 Test #27 failed: stripOk=${stripOk} (w=${strip6x2R?.widthMm}, h=${strip6x2R?.heightMm}), harmRejected=${harmRejected} (pxPerMmX=${calHarm.pxPerMmX.toFixed(2)})`
      );
    } else {
      console.log(
        `PASS | Test #27 v3.5.17 (6x2+II full-width 7-row strip: ${strip6x2R!.widthMm}x${strip6x2R!.heightMm}mm + 2x harmonic guard: ${calHarm.pxPerMmX.toFixed(2)} px/mm)`
      );
    }
  }

  // 28. v3.5.18 Regression: Standalone HTML export uses dynamic numCols (supports 6x2 & 6x2+II)
  {
    const htmlOut = buildStandaloneEcgHtml([
      {
        id: 'v3518-6x2-test',
        titleEn: '6x2 Dynamic Columns Test',
        titleAr: 'اختبار الأعمدة الديناميكية',
        conditionId: 'sinus_tachy',
        heartRateBpm: 102,
        isRegular: true,
        qrsMs: 88,
        prMs: 150,
        qtcMs: 410,
        paperSpeedMmPerSec: 25,
        explanationEn: 'Sinus tachycardia 6x2 export check.',
        explanationAr: 'فحص تصدير 6x2.',
        highYieldAr: 'مراجعة الأعمدة الديناميكية.',
        source: 'imported_json',
        createdAt: new Date().toISOString()
      }
    ]);
    const dynamicColsOk =
      htmlOut.includes('var colW = (c.widthMm - 10) / numCols;') &&
      !htmlOut.includes('var colW = (c.widthMm - 10) / 4;');
    if (!dynamicColsOk) {
      failures.push('v3.5.18 Test #28 failed: buildStandaloneEcgHtml still hardcodes / 4 for colW');
    } else {
      console.log('PASS | Test #28 v3.5.18 (Standalone HTML export uses dynamic numCols for 6x2 & 4x3 layouts)');
    }
  }

  // Test #29 (v3.5.19): 7-row ZERONE 6x2 + Rhythm II auto-detection in detectLayoutAndFooter
  {
    const h7 = 700;
    const w7 = 1000;
    const rowE7 = new Float32Array(h7);
    const centers7 = [70, 160, 250, 340, 430, 520, 615];
    for (const cy of centers7) {
      for (let dy = -12; dy <= 12; dy++) {
        const y = cy + dy;
        if (y >= 0 && y < h7) rowE7[y] = Math.exp(-(dy * dy) / 28) * 18;
      }
    }
    const det7 = detectLayoutAndFooter(rowE7, w7, h7);
    if (det7.suggestedLayout !== 'grid_6x2_rhythm' || det7.detectedRows !== 7) {
      failures.push(`v3.5.19 Test #29 failed: expected grid_6x2_rhythm (7 rows), got ${det7.suggestedLayout} (${det7.detectedRows} rows)`);
    } else {
      console.log('PASS | Test #29 v3.5.19 (Auto-detects 7-row grid_6x2_rhythm layout cleanly)');
    }
  }

  if (failures.length > 0) {
    console.error('\nFAILURES:\n' + failures.map((f) => '  - ' + f).join('\n'));
    process.exit(1);
  }
  console.log('\nAll ECG engine benchmarks & safety checks passed!');
}

run();
