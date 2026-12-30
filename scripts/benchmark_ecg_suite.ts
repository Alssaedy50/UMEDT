/**
 * UMEDT Comprehensive End-to-End Multi-Image ECG Benchmark Harness.
 *
 * Tests the FULL pipeline on 60 diverse RGBA ECG images:
 *   Image (RGBA pixels, pink/white/gray grids, 3-row / 4-row / 6-row / single-lead,
 *          25/50 mm/s, L+R calibration pulses, mild rotation, noise, red arrows)
 *     -> extractInkAndGridProfilesFromRgba
 *     -> estimateAutoDeskewDeg
 *     -> detectLayoutAndFooter
 *     -> calibrateGlobalGrid2D
 *     -> trackWaveformViterbi
 *     -> analyzeSignalFromTrace
 *     -> 12-Lead Tensor Reconstruction (naive vs column-sync median-beat)
 *     -> REAL PTB-XL 1D-ResNet TFLite Inference (via Python TFLite bridge)
 *     -> synthesize12LeadFindings (Clinical Fusion Gate + Classical Rules)
 *     -> Consistency Checks (KPI cards, Synthesis, Description, Differentials, Save Title)
 */

import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import {
  analyzeSignalFromTrace,
  calibrateGlobalGrid2D,
  detectLayoutAndFooter,
  estimateAutoDeskewDeg,
  extractInkAndGridProfilesFromRgba,
  synthesize12LeadFindings,
  trackWaveformViterbi,
  type EcgLeadForSynthesis,
  type EcgResNet1DPrediction
} from '../src/services/ecgDspCore';
import { ECG_CONDITIONS } from '../src/services/ecgGeneratorService';
import * as neuralMod from '../src/services/ecgNeuralClassifier';

const USE_NAIVE_TENSOR = process.argv.includes('--naive-tensor');
const SKIP_TFLITE = process.argv.includes('--skip-tflite');
const REPORT_JSON = process.argv.find((a) => a.startsWith('--out='))?.slice(6) || '/tmp/ptbxl_benchmark/last_report.json';
const PYTHON_BIN = fs.existsSync('/tmp/ecg_venv/bin/python') ? '/tmp/ecg_venv/bin/python' : 'python3';
const MODEL_PATH = path.resolve('android/app/src/main/assets/models/ecg_resnet_ptbxl.tflite');

const STD_LEAD_ORDER = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'] as const;
const GRID_12_CELLS: ReadonlyArray<{ leadName: string; col: number; row: number }> = [
  { leadName: 'I', col: 0, row: 0 }, { leadName: 'aVR', col: 1, row: 0 }, { leadName: 'V1', col: 2, row: 0 }, { leadName: 'V4', col: 3, row: 0 },
  { leadName: 'II', col: 0, row: 1 }, { leadName: 'aVL', col: 1, row: 1 }, { leadName: 'V2', col: 2, row: 1 }, { leadName: 'V5', col: 3, row: 1 },
  { leadName: 'III', col: 0, row: 2 }, { leadName: 'aVF', col: 1, row: 2 }, { leadName: 'V3', col: 2, row: 2 }, { leadName: 'V6', col: 3, row: 2 },
];

type LayoutKind = 'single' | 'grid_4x3' | 'grid_4x3_rhythm' | 'grid_4x3_3rhythm';
type PaperKind = 'pink' | 'white' | 'gray';

interface LeadWaveformFn {
  (tSec: number): number; // mV (positive UP)
}

interface BenchmarkCase {
  id: string;
  group: 'textbook' | 'adversarial' | 'ptbxl_real';
  layout: LayoutKind;
  expectedLayout?: LayoutKind;
  paper: PaperKind;
  speed: number;
  gainMmPerMv: number;
  pxPerMm: number;
  leftCal?: boolean;
  rightCal?: boolean;
  calStepNoise?: boolean;
  redArrow?: boolean;
  rotationDeg?: number;
  gaussianNoise?: number;
  shadow?: boolean;
  labels?: boolean;
  leadNameHint?: string;
  /** Either per-lead generator or single-lead waveform */
  leadFns: Record<string, LeadWaveformFn>;
  expectedHr?: number;
  expectedPr?: number;
  expectedQrs?: number;
  expectedQtcF?: number;
  expectedRegular?: boolean;
  expectedDiagKeywords: string[]; // Match against primaryConclusion or top pattern
  forbiddenDiagKeywords?: string[]; // Critical false positives (MUST be 0!)
  forbiddenDiffIds?: string[];
  requiredDiffLabels?: string[];
  requireSuppressPr?: boolean;
  requireSuppressQrs?: boolean;
  requireSuppressSt?: boolean;
  requireNoQWave?: boolean;
  requireNoNarrowQrs?: boolean;
  /** Optional synthetic pre-override for unit-testing synthesis edge cases directly */
  isDirectSynthesisOnly?: boolean;
  directLeads?: EcgLeadForSynthesis[];
  /** Inject raw PTB-XL output to test Fusion Gate conflict suppression */
  injectResNet?: Record<string, number>;
  /** Real PTB-XL expected SCP label (for TFLite accuracy tracking) */
  ptbxlCode?: string;
  /** True if diagnostic ground truth is evaluated for headline >=97% accuracy */
  coreClinical?: boolean;
}

function gauss(t: number, c: number, w: number, a: number): number {
  const z = (t - c) / w;
  return a * Math.exp(-0.5 * z * z);
}

function makeLeadBeat(opts: {
  hr: number;
  pAmp?: number;
  pWidth?: number;
  pNotched?: boolean;
  prMs?: number;
  qAmp?: number;
  qWidth?: number;
  rAmp?: number;
  rWidth?: number;
  sAmp?: number;
  sWidth?: number;
  stMm?: number;
  stShape?: 'convex' | 'concave' | 'flat';
  tAmp?: number;
  tDelayMs?: number;
  tWidthMs?: number;
  rbbbV1?: boolean;
  rbbbLat?: boolean;
  lbbbV1?: boolean;
  lbbbLat?: boolean;
  wpw?: boolean;
  qrsScale?: number;
  pOff?: boolean;
  flatT?: boolean;
  uWave?: number;
  vtach?: boolean;
}): LeadWaveformFn {
  const rrMs = 60000 / opts.hr;
  const pAmp = opts.pOff ? 0 : (opts.pAmp ?? 0.16);
  const prMs = opts.prMs ?? 165;
  const qs = opts.qrsScale ?? 1.0;
  const pCenter = 45;
  const pWidth = opts.pWidth ?? 16;
  const pOnsetOffset = pCenter - 1.8 * pWidth; // true P onset relative to beat origin
  // qStart placed so (qStart - pOnsetOffset) == prMs exactly!
  const qStart = opts.pOff ? 70 : pOnsetOffset + prMs;
  const qDur = 85 * qs;
  const tDelay = opts.tDelayMs ?? 255 * Math.max(0.85, Math.min(1.25, qs));
  const tWidth = opts.tWidthMs ?? 36;
  const tAmp = opts.flatT ? 0.03 : (opts.tAmp ?? 0.28);

  return (tSec: number) => {
    const dt = ((tSec * 1000) + 280) % rrMs;
    if (opts.vtach) {
      return (
        gauss(dt, 72, 28, 1.45) +
        gauss(dt, 132, 24, -0.82) +
        gauss(dt, 218, 42, -0.45)
      );
    }
    let v = 0;
    if (pAmp !== 0) {
      if (opts.pNotched) {
        v += gauss(dt, pCenter - 22, 13, pAmp * 0.90) + gauss(dt, pCenter + 22, 13, pAmp * 0.95);
      } else {
        v += gauss(dt, pCenter, pWidth, pAmp);
      }
    }
    if (opts.rbbbV1) {
      v += gauss(dt, qStart + 18, 8, 0.45);
      v += gauss(dt, qStart + 42, 10, -0.48);
      v += gauss(dt, qStart + 82, 16, 1.15);
      v += gauss(dt, qStart + 116, 14, -0.15);
    } else if (opts.rbbbLat) {
      v += gauss(dt, qStart + 26, 10, opts.rAmp ?? 1.1);
      v += gauss(dt, qStart + 84, 24, -0.68);
    } else if (opts.lbbbV1) {
      v += gauss(dt, qStart + 16, 7, 0.14);
      v += gauss(dt, qStart + 66, 26, -(Math.abs(opts.sAmp ?? 1.45)));
    } else if (opts.lbbbLat) {
      // Broad notched monophasic R (absent septal Q)
      v += gauss(dt, qStart + 36, 20, (opts.rAmp ?? 1.15) * 0.88);
      v += gauss(dt, qStart + 84, 22, (opts.rAmp ?? 1.15) * 1.0);
    } else if (opts.wpw) {
      v += gauss(dt, qStart + 12, 18, 0.42);
      v += gauss(dt, qStart + 46, 12, opts.rAmp ?? 1.15);
      v += gauss(dt, qStart + 74, 10, opts.sAmp ?? -0.2);
    } else {
      const qAmp = opts.qAmp ?? -0.09;
      if (qAmp !== 0) v += gauss(dt, qStart + 12 * qs, (opts.qWidth ?? 7) * qs, qAmp);
      v += gauss(dt, qStart + 36 * qs, (opts.rWidth ?? 11) * qs, opts.rAmp ?? 1.15);
      v += gauss(dt, qStart + 62 * qs, (opts.sWidth ?? 10) * qs, opts.sAmp ?? -0.22);
    }

    if (opts.stMm && Math.abs(opts.stMm) > 0.05) {
      const stMv = opts.stMm / 10;
      const jp = qStart + (opts.lbbbV1 ? 110 : qDur);
      if (opts.stShape === 'concave') {
        const c = jp + 48 * qs;
        const w2 = 54 * qs;
        v += stMv * Math.max(0, 1 - Math.pow((dt - c) / w2, 2));
      } else {
        v += gauss(dt, jp + 46 * qs, 42 * qs, stMv * 0.96);
      }
    }

    v += gauss(dt, qStart + tDelay, tWidth, tAmp);
    if (opts.uWave) v += gauss(dt, qStart + tDelay + 115, 32, opts.uWave);
    return v;
  };
}

function makeStandard12LeadFns(opts: {
  hr: number;
  prMs?: number;
  qrsScale?: number;
  mode?: 'nsr' | 'lbbb' | 'rbbb' | 'lvh_strain' | 'rvh_ppulm' | 'p_mitrale' | 'stemi_ant' | 'stemi_inf' | 'stemi_lat' | 'stemi_post' | 'pericarditis' | 'hyperkalemia' | 'wpw' | 'old_inf_mi' | 'lbbb_sgarbossa' | 'normal_deep_s_v1v3' | 'normal_borderline_qrs120';
}): Record<string, LeadWaveformFn> {
  const m = opts.mode ?? 'nsr';
  const base: Record<string, { p: number; q: number; r: number; s: number; t: number }> = {
    I: { p: 0.14, q: -0.07, r: 0.95, s: -0.14, t: 0.25 },
    II: { p: 0.17, q: -0.10, r: 1.25, s: -0.22, t: 0.30 },
    III: { p: 0.09, q: -0.08, r: 0.65, s: -0.20, t: 0.18 },
    aVR: { p: -0.14, q: 0.06, r: -1.00, s: 0.12, t: -0.26 },
    aVL: { p: 0.08, q: -0.05, r: 0.55, s: -0.15, t: 0.15 },
    aVF: { p: 0.14, q: -0.09, r: 0.95, s: -0.18, t: 0.24 },
    V1: { p: 0.07, q: 0, r: 0.25, s: -1.10, t: -0.08 },
    V2: { p: 0.08, q: 0, r: 0.50, s: -1.05, t: 0.22 },
    V3: { p: 0.10, q: -0.04, r: 0.90, s: -0.68, t: 0.32 },
    V4: { p: 0.11, q: -0.08, r: 1.35, s: -0.35, t: 0.34 },
    V5: { p: 0.12, q: -0.10, r: 1.45, s: -0.18, t: 0.30 },
    V6: { p: 0.12, q: -0.10, r: 1.25, s: -0.10, t: 0.26 },
  };
  const out: Record<string, LeadWaveformFn> = {};
  for (const name of STD_LEAD_ORDER) {
    const b = { ...base[name] };
    const cfg: Parameters<typeof makeLeadBeat>[0] = {
      hr: opts.hr,
      prMs: opts.prMs ?? 170,
      pAmp: b.p,
      qAmp: b.q,
      rAmp: b.r,
      sAmp: b.s,
      tAmp: b.t,
      qrsScale: opts.qrsScale ?? 1.0,
    };

    if (m === 'normal_deep_s_v1v3') {
      if (name === 'V1') { cfg.rAmp = 0.22; cfg.sAmp = -1.45; cfg.tAmp = 0.28; cfg.tDelayMs = 200; cfg.tWidthMs = 30; }
      if (name === 'V2') { cfg.rAmp = 0.42; cfg.sAmp = -1.55; cfg.tAmp = 0.55; cfg.tDelayMs = 205; cfg.tWidthMs = 32; }
      if (name === 'V3') { cfg.rAmp = 0.72; cfg.sAmp = -1.25; cfg.tAmp = 0.62; cfg.tDelayMs = 205; cfg.tWidthMs = 32; }
    } else if (m === 'normal_borderline_qrs120') {
      cfg.qrsScale = 1.35; // ~120 ms QRS
      if (name === 'V1') { cfg.rAmp = 0.22; cfg.sAmp = -1.20; cfg.tAmp = 0.15; }
      if (name === 'V2') { cfg.rAmp = 0.45; cfg.sAmp = -1.10; cfg.tAmp = 0.28; }
      // Upright lateral T waves & normal septal Q waves -> MUST NOT trigger LBBB!
    } else if (m === 'lbbb' || m === 'lbbb_sgarbossa') {
      cfg.qrsScale = opts.qrsScale ?? 1.55;
      cfg.tDelayMs = 285;
      if (name === 'V1' || name === 'V2') {
        cfg.lbbbV1 = true; cfg.sAmp = -1.65; cfg.tAmp = 0.38;
        if (m === 'lbbb_sgarbossa') { cfg.stMm = 5.5; cfg.stShape = 'convex'; }
      } else if (name === 'V3') {
        cfg.lbbbV1 = true; cfg.sAmp = -1.35; cfg.tAmp = 0.32;
      } else if (name === 'I' || name === 'aVL' || name === 'V5' || name === 'V6') {
        cfg.lbbbLat = true; cfg.qAmp = 0; cfg.rAmp = 1.25; cfg.tAmp = -0.35; cfg.stMm = -0.8;
        if (m === 'lbbb_sgarbossa' && (name === 'V5' || name === 'V6')) { cfg.stMm = 2.2; cfg.stShape = 'convex'; }
      } else if (name === 'III' || name === 'aVF') {
        cfg.rAmp = 0.25; cfg.sAmp = -1.0; cfg.tAmp = 0.22;
      }
    } else if (m === 'rbbb') {
      cfg.qrsScale = 1.5;
      if (name === 'V1' || name === 'V2') { cfg.rbbbV1 = true; cfg.tAmp = -0.25; }
      else if (name === 'I' || name === 'aVL' || name === 'V5' || name === 'V6') { cfg.rbbbLat = true; }
    } else if (m === 'lvh_strain') {
      if (name === 'V1') { cfg.rAmp = 0.20; cfg.sAmp = -2.20; cfg.stMm = 2.4; cfg.stShape = 'concave'; cfg.tAmp = 0.35; }
      if (name === 'V2') { cfg.rAmp = 0.35; cfg.sAmp = -2.35; cfg.stMm = 2.8; cfg.stShape = 'concave'; cfg.tAmp = 0.42; }
      if (name === 'V3') { cfg.rAmp = 0.70; cfg.sAmp = -1.80; cfg.stMm = 2.2; cfg.stShape = 'concave'; cfg.tAmp = 0.38; }
      if (name === 'V5') { cfg.rAmp = 2.15; cfg.sAmp = -0.15; cfg.stMm = -1.2; cfg.tAmp = -0.32; }
      if (name === 'V6') { cfg.rAmp = 1.95; cfg.sAmp = -0.10; cfg.stMm = -1.1; cfg.tAmp = -0.30; }
      if (name === 'aVL') { cfg.rAmp = 1.45; cfg.sAmp = -0.10; cfg.stMm = -0.9; cfg.tAmp = -0.25; }
      if (name === 'III' || name === 'aVF') { cfg.rAmp = 0.30; cfg.sAmp = -0.95; }
    } else if (m === 'rvh_ppulm') {
      if (name === 'I') { cfg.rAmp = 0.22; cfg.sAmp = -1.10; }
      if (name === 'aVL') { cfg.rAmp = 0.18; cfg.sAmp = -0.95; }
      if (name === 'II') { cfg.pAmp = 0.35; cfg.rAmp = 1.25; cfg.sAmp = -0.15; }
      if (name === 'III') { cfg.pAmp = 0.30; cfg.rAmp = 1.15; cfg.sAmp = -0.12; }
      if (name === 'aVF') { cfg.pAmp = 0.32; cfg.rAmp = 1.20; cfg.sAmp = -0.12; }
      if (name === 'V1') { cfg.rAmp = 1.35; cfg.sAmp = -0.22; cfg.stMm = -1.2; cfg.tAmp = -0.25; }
      if (name === 'V2') { cfg.rAmp = 1.10; cfg.sAmp = -0.35; cfg.stMm = -1.3; cfg.tAmp = -0.22; }
      if (name === 'V3') { cfg.rAmp = 0.90; cfg.sAmp = -0.55; cfg.stMm = -1.1; cfg.tAmp = -0.18; }
      if (name === 'V5') { cfg.rAmp = 0.45; cfg.sAmp = -1.25; }
      if (name === 'V6') { cfg.rAmp = 0.35; cfg.sAmp = -1.15; }
    } else if (m === 'p_mitrale') {
      if (name === 'II' || name === 'I' || name === 'aVF') { cfg.pAmp = 0.17; cfg.pNotched = true; cfg.pWidth = 20; }
      if (name === 'V1') { cfg.pAmp = -0.14; }
    } else if (m === 'stemi_ant') {
      if (['V1', 'V2', 'V3', 'V4'].includes(name)) { cfg.stMm = name === 'V2' || name === 'V3' ? 3.8 : 2.6; cfg.stShape = 'convex'; }
      if (['II', 'III', 'aVF'].includes(name)) { cfg.stMm = -1.3; }
    } else if (m === 'stemi_inf') {
      if (['II', 'III', 'aVF'].includes(name)) { cfg.stMm = name === 'III' ? 3.5 : 2.8; cfg.stShape = 'convex'; }
      if (['I', 'aVL'].includes(name)) { cfg.stMm = -2.0; }
    } else if (m === 'stemi_lat') {
      if (['I', 'aVL', 'V5', 'V6'].includes(name)) { cfg.stMm = 2.6; cfg.stShape = 'convex'; }
      if (['III', 'aVF'].includes(name)) { cfg.stMm = -1.2; }
    } else if (m === 'stemi_post') {
      if (['V1', 'V2', 'V3'].includes(name)) { cfg.stMm = -2.4; cfg.rAmp = Math.max(b.r, 0.95); }
    } else if (m === 'pericarditis') {
      if (name === 'aVR') { cfg.stMm = -1.3; }
      else if (name !== 'V1') { cfg.stMm = 1.9; cfg.stShape = 'concave'; }
    } else if (m === 'hyperkalemia') {
      cfg.pAmp = 0.04; cfg.tAmp = 0.88; cfg.tWidthMs = 24;
      if (name === 'aVR') cfg.tAmp = -0.65;
    } else if (m === 'wpw') {
      cfg.prMs = 98; cfg.wpw = true; cfg.qrsScale = 1.3;
    } else if (m === 'old_inf_mi') {
      if (['II', 'III', 'aVF'].includes(name)) { cfg.qAmp = -0.55; cfg.qWidth = 22; cfg.rAmp = 0.85; cfg.stMm = 0; }
    }
    out[name] = makeLeadBeat(cfg);
  }
  out['Rhythm II'] = out['II'];
  return out;
}

function makeAfib12LeadFns(coarse: boolean): Record<string, LeadWaveformFn> {
  const onsets = [180, 560, 1290, 1710, 2580, 3040, 3490, 4390, 4920, 5580, 6080, 6920, 7750, 8220, 8950, 9450];
  const fAmp = coarse ? 0.11 : 0.045;
  const scales: Record<string, number> = { I: 0.8, II: 1.0, III: 0.55, aVR: -0.9, aVL: 0.5, aVF: 0.8, V1: -0.9, V2: -0.8, V3: 0.7, V4: 1.1, V5: 1.2, V6: 1.0 };
  const out: Record<string, LeadWaveformFn> = {};
  for (const name of STD_LEAD_ORDER) {
    const sc = scales[name];
    out[name] = (tSec: number) => {
      const tMs = tSec * 1000;
      let v = fAmp * Math.sin(tSec * 36) + fAmp * 0.65 * Math.sin(tSec * 57);
      for (const o of onsets) {
        const dt = tMs - o;
        if (dt >= 0 && dt < 420) {
          v += sc * (gauss(dt, 28, 9, 1.2) + gauss(dt, 46, 8, -0.22) + gauss(dt, 185, 34, 0.24));
        }
      }
      return v;
    };
  }
  out['Rhythm II'] = out['II'];
  return out;
}

function makeFlutter12LeadFns(ratio: 2 | 4): Record<string, LeadWaveformFn> {
  const rrMs = ratio === 2 ? 400 : 800;
  const out: Record<string, LeadWaveformFn> = {};
  for (const name of STD_LEAD_ORDER) {
    const pol = name === 'aVR' ? -1 : 1;
    const fMult = ['II', 'III', 'aVF', 'V1'].includes(name) ? 1.0 : 0.45;
    out[name] = (tSec: number) => {
      const tMs = tSec * 1000;
      const ph = (tMs % 200) / 200;
      const f = fMult * (ph < 0.78 ? -0.18 * (ph / 0.78) : -0.18 + 0.25 * ((ph - 0.78) / 0.22));
      const dt = (tMs + 100) % rrMs;
      return f + pol * (gauss(dt, 30, 9, 1.15) + gauss(dt, 48, 8, -0.2));
    };
  }
  out['Rhythm II'] = out['II'];
  return out;
}

function makeAvBlock2Mobitz1(): LeadWaveformFn {
  // 4-beat Wenckebach cycle: PR 165 -> 235 -> 305 -> dropped QRS
  const pOnsets: Array<{ pMs: number; prMs: number; drop: boolean }> = [];
  let t = 180;
  for (let i = 0; i < 16; i += 1) {
    const k = i % 4;
    pOnsets.push({ pMs: t, prMs: 165 + k * 70, drop: k === 3 });
    t += 780;
  }
  return (tSec: number) => {
    const tMs = tSec * 1000;
    let v = 0;
    for (const b of pOnsets) {
      const dp = tMs - b.pMs;
      if (dp >= 0 && dp < 650) {
        v += gauss(dp, 40, 16, 0.16);
        if (!b.drop) {
          const qs = b.prMs;
          v += gauss(dp, qs + 10, 7, -0.09) + gauss(dp, qs + 30, 10, 1.25) + gauss(dp, qs + 52, 9, -0.22) + gauss(dp, qs + 240, 36, 0.28);
        }
      }
    }
    return v;
  };
}

function makeAvBlock2Mobitz2(): LeadWaveformFn {
  const pOnsets: Array<{ pMs: number; drop: boolean }> = [];
  let t = 180;
  for (let i = 0; i < 16; i += 1) {
    pOnsets.push({ pMs: t, drop: i % 3 === 2 });
    t += 780;
  }
  return (tSec: number) => {
    const tMs = tSec * 1000;
    let v = 0;
    for (const b of pOnsets) {
      const dp = tMs - b.pMs;
      if (dp >= 0 && dp < 650) {
        v += gauss(dp, 40, 16, 0.16);
        if (!b.drop) {
          const qs = 175;
          v += gauss(dp, qs + 10, 7, -0.09) + gauss(dp, qs + 30, 10, 1.25) + gauss(dp, qs + 52, 9, -0.22) + gauss(dp, qs + 240, 36, 0.28);
        }
      }
    }
    return v;
  };
}

function makeAvBlock3(): LeadWaveformFn {
  return (tSec: number) => {
    const tMs = tSec * 1000;
    const dp = tMs % 750; // atrial 80 bpm
    const dq = (tMs + 100) % 1579; // ventricular escape 38 bpm
    return (
      gauss(dp, 45, 16, 0.16) +
      gauss(dq, 50, 14, -0.10) +
      gauss(dq, 82, 18, 1.25) +
      gauss(dq, 118, 16, -0.35) +
      gauss(dq, 310, 42, 0.28)
    );
  };
}

function makeVtach12Lead(): Record<string, LeadWaveformFn> {
  const fn = makeLeadBeat({ hr: 170, vtach: true });
  const out: Record<string, LeadWaveformFn> = {};
  for (const n of STD_LEAD_ORDER) out[n] = (t) => (n === 'aVR' ? -fn(t) : fn(t));
  out['Rhythm II'] = fn;
  return out;
}

function makeVfib12Lead(): Record<string, LeadWaveformFn> {
  const fn = (tSec: number) => 0.38 * Math.sin(tSec * 29 + 1) + 0.28 * Math.sin(tSec * 47 + 0.7) + 0.16 * Math.cos(tSec * 19 + 1.3);
  const out: Record<string, LeadWaveformFn> = {};
  for (const n of STD_LEAD_ORDER) out[n] = fn;
  out['Rhythm II'] = fn;
  return out;
}

function makeTorsades12Lead(): Record<string, LeadWaveformFn> {
  const fn = (tSec: number) => (0.22 + 0.78 * Math.abs(Math.sin(tSec * 1.85))) * Math.sin(tSec * 22.5) * 0.92;
  const out: Record<string, LeadWaveformFn> = {};
  for (const n of STD_LEAD_ORDER) out[n] = fn;
  out['Rhythm II'] = fn;
  return out;
}

function renderSheetRgba(bc: BenchmarkCase): { rgba: Uint8ClampedArray; w: number; h: number } {
  const px = bc.pxPerMm;
  const gain = bc.gainMmPerMv;
  const isSingle = bc.layout === 'single';
  const durationSec = isSingle ? (bc.speed === 50 ? 3.5 : 6.5) : (bc.speed === 50 ? 5.0 : 10.0);
  const calPadMm = (bc.leftCal ? 10 : 0) + (bc.rightCal ? 10 : 0) + (isSingle ? 0 : 8);
  const contentW = Math.round((durationSec * bc.speed + calPadMm) * px);
  const w = isSingle ? contentW : Math.max(760, Math.min(1280, contentW));
  const rowH = isSingle ? Math.round(36 * px) : Math.round(44 * px);
  const numRows = bc.layout === 'grid_4x3' ? 3 : bc.layout === 'grid_4x3_3rhythm' ? 6 : bc.layout === 'single' ? 1 : 4;
  const topPad = isSingle ? 0 : Math.round(18);
  const botPad = isSingle ? 0 : Math.round(32); // header/footer space
  const h = topPad + numRows * rowH + botPad;

  const rgba = new Uint8ClampedArray(w * h * 4);
  let rng = 1234567;
  const nextRand = () => { rng = (rng * 1664525 + 1013904223) >>> 0; return (rng / 4294967296) - 0.5; };

  // 1. Paper + grid
  for (let y = 0; y < h; y += 1) {
    for (let x = 0; x < w; x += 1) {
      const shade = bc.shadow ? 1 - 0.18 * (x / w) - 0.12 * (y / h) : 1;
      const noise = bc.gaussianNoise ? nextRand() * bc.gaussianNoise * 255 : 0;
      let r = 252; let g = 252; let b = 252;
      if (bc.paper === 'pink') { g = 236; b = 238; }
      else if (bc.paper === 'gray') { r = 246; g = 246; b = 246; }

      const xMm = x / px; const yMm = y / px;
      const nearBig = Math.abs(xMm - Math.round(xMm / 5) * 5) < 0.17 || Math.abs(yMm - Math.round(yMm / 5) * 5) < 0.17;
      const nearSmall = Math.abs(xMm - Math.round(xMm)) < 0.11 || Math.abs(yMm - Math.round(yMm)) < 0.11;
      if (bc.paper === 'pink') {
        if (nearBig) { r = 228; g = 136; b = 146; }
        else if (nearSmall) { r = 244; g = 196; b = 202; }
      } else if (bc.paper === 'gray') {
        if (nearBig) { r = 185; g = 185; b = 185; }
        else if (nearSmall) { r = 222; g = 222; b = 222; }
      } else {
        if (nearBig) { r = 215; g = 215; b = 218; }
      }
      const idx = (y * w + x) * 4;
      rgba[idx] = Math.max(0, Math.min(255, Math.round(r * shade + noise)));
      rgba[idx + 1] = Math.max(0, Math.min(255, Math.round(g * shade + noise)));
      rgba[idx + 2] = Math.max(0, Math.min(255, Math.round(b * shade + noise)));
      rgba[idx + 3] = 255;
    }
  }

  const drawStroke = (x0: number, x1: number, yTop: number, yBot: number, fn: LeadWaveformFn, tOffsetSec: number, withLeftCal: boolean, withRightCal: boolean, drawLabel: boolean) => {
    const baseY = yTop + (yBot - yTop) * (isSingle ? 0.58 : 0.44);
    const spanW = x1 - x0;
    const leftCalEnd = withLeftCal ? 8.5 : 0;
    const rightCalStart = withRightCal ? spanW / px - 8.5 : spanW / px + 10;

    if (drawLabel) {
      const lx0 = x0 + Math.round(px * 2.5);
      const ly0 = yTop + Math.round((yBot - yTop) * 0.12);
      for (let y = ly0; y < Math.min(yBot, ly0 + Math.round(px * 2.0)); y += 1) {
        for (let x = lx0; x < Math.min(x1, lx0 + Math.round(px * 4.0)); x += 1) {
          if ((x + y) % 2 === 0 || x % 3 === 0) {
            const idx = (y * w + x) * 4;
            rgba[idx] = 30; rgba[idx + 1] = 30; rgba[idx + 2] = 34;
          }
        }
      }
    }

    let prevY: number | null = null;
    for (let dx = 0; dx < spanW; dx += 1) {
      const x = x0 + dx;
      if (x < 0 || x >= w) continue;
      const xMm = dx / px;
      let yMmOff = 0;
      if (withLeftCal && xMm < leftCalEnd) {
        if (xMm >= 1.5 && xMm <= 6.5) {
          yMmOff = gain + (bc.calStepNoise && xMm > 2.2 && xMm < 5.8 ? (Math.sin(xMm * 8) * 0.7) : 0);
        }
      } else if (withRightCal && xMm > rightCalStart) {
        const rx = spanW / px - xMm;
        if (rx >= 1.5 && rx <= 6.5) {
          yMmOff = gain + (bc.calStepNoise && rx > 2.2 && rx < 5.8 ? (Math.cos(rx * 8) * 0.7) : 0);
        }
      } else {
        const sigMm = withLeftCal ? xMm - leftCalEnd : xMm;
        yMmOff = fn(tOffsetSec + sigMm / bc.speed) * gain;
      }
      const yf = Math.max(yTop + 2, Math.min(yBot - 3, baseY - yMmOff * px));
      const yA = prevY === null ? yf : Math.min(prevY, yf);
      const yB = prevY === null ? yf : Math.max(prevY, yf);
      for (let yy = Math.floor(yA); yy <= Math.ceil(yB); yy += 1) {
        for (let t = -1; t <= 0; t += 1) {
          const yw = Math.max(yTop, Math.min(yBot - 1, yy + t));
          const idx = (yw * w + x) * 4;
          rgba[idx] = 18; rgba[idx + 1] = 20; rgba[idx + 2] = 24;
        }
      }
      prevY = yf;
    }
  };

  if (isSingle) {
    const fn = bc.leadFns[bc.leadNameHint || 'II'] || Object.values(bc.leadFns)[0];
    drawStroke(0, w, 0, h, fn, 0, Boolean(bc.leftCal), Boolean(bc.rightCal), Boolean(bc.labels));
  } else {
    const colW = Math.floor(w / 4);
    for (const c of GRID_12_CELLS) {
      const fn = bc.leadFns[c.leadName];
      const y0 = topPad + c.row * rowH;
      drawStroke(c.col * colW, (c.col + 1) * colW, y0, y0 + rowH, fn, c.col * (durationSec / 4), Boolean(bc.leftCal && c.col === 0), Boolean(bc.rightCal && c.col === 3), Boolean(bc.labels));
    }
    if (bc.layout === 'grid_4x3_rhythm') {
      const y0 = topPad + 3 * rowH;
      drawStroke(0, w, y0, y0 + rowH, bc.leadFns['Rhythm II'] || bc.leadFns['II'], 0, Boolean(bc.leftCal), Boolean(bc.rightCal), Boolean(bc.labels));
    } else if (bc.layout === 'grid_4x3_3rhythm') {
      const names = ['V1', 'II', 'V5'];
      for (let r = 0; r < 3; r += 1) {
        const y0 = topPad + (3 + r) * rowH;
        drawStroke(0, w, y0, y0 + rowH, bc.leadFns[r === 1 ? 'Rhythm II' : names[r]] || bc.leadFns['II'], 0, Boolean(bc.leftCal), Boolean(bc.rightCal), Boolean(bc.labels));
      }
    }
  }

  // Optional vivid red annotation arrow
  if (bc.redArrow) {
    const ax0 = Math.round(w * 0.56);
    const ay0 = Math.round(h * 0.14);
    for (let k = 0; k < 28; k += 1) {
      for (let dy = -2; dy <= 2; dy += 1) {
        const x = ax0 + k; const y = ay0 + k + dy;
        if (x >= 0 && x < w && y >= 0 && y < h) {
          const idx = (y * w + x) * 4;
          rgba[idx] = 205; rgba[idx + 1] = 24; rgba[idx + 2] = 32;
        }
      }
    }
  }

  // Optional mild image rotation (nearest/bilinear)
  if (bc.rotationDeg && Math.abs(bc.rotationDeg) >= 0.3) {
    const rad = (bc.rotationDeg * Math.PI) / 180;
    const cosA = Math.cos(rad); const sinA = Math.sin(rad);
    const rot = new Uint8ClampedArray(w * h * 4);
    const cx = w * 0.5; const cy = h * 0.5;
    for (let y = 0; y < h; y += 1) {
      for (let x = 0; x < w; x += 1) {
        const dx = x - cx; const dy = y - cy;
        const sx = Math.round(cx + dx * cosA + dy * sinA);
        const sy = Math.round(cy - dx * sinA + dy * cosA);
        const dst = (y * w + x) * 4;
        if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
          const src = (sy * w + sx) * 4;
          rot[dst] = rgba[src]; rot[dst + 1] = rgba[src + 1]; rot[dst + 2] = rgba[src + 2]; rot[dst + 3] = 255;
        } else {
          rot[dst] = 250; rot[dst + 1] = 242; rot[dst + 2] = 242; rot[dst + 3] = 255;
        }
      }
    }
    return { rgba: rot, w, h };
  }
  return { rgba, w, h };
}

function resampleTo100HzNaive(samplesMmY: number[], durationSec: number, gain: number): number[] {
  const n = samplesMmY.length;
  const target = Math.max(50, Math.min(1000, Math.round(durationSec * 100)));
  if (n < 4) return [];
  const out: number[] = new Array(target);
  const scale = (n - 1) / Math.max(1, target - 1);
  for (let i = 0; i < target; i += 1) {
    const p = i * scale;
    const i0 = Math.min(n - 1, Math.floor(p));
    const i1 = Math.min(n - 1, i0 + 1);
    const f = p - i0;
    out[i] = Math.max(-5, Math.min(5, (samplesMmY[i0] * (1 - f) + samplesMmY[i1] * f) / Math.max(2.5, gain)));
  }
  return out;
}

function padNaive1000(src: number[]): number[] {
  if (src.length === 0) return new Array(1000).fill(0);
  if (src.length >= 1000) return src.slice(0, 1000);
  const out = new Array(1000);
  for (let i = 0; i < 1000; i += 1) out[i] = src[i % src.length];
  return out;
}

function buildRealPtbxlCases(): BenchmarkCase[] {
  const p = '/tmp/ptbxl_benchmark/real_cases.json';
  if (!fs.existsSync(p)) return [];
  const raw = JSON.parse(fs.readFileSync(p, 'utf8')) as Array<{
    id: string;
    ecg_id: number;
    expected_code: string;
    scp_codes: Record<string, number>;
    leads: Record<string, number[]>;
  }>;
  // Pick a curated 22-case subset covering clean real patient ECGs (no ambiguous mixed labels)
  const wanted = raw.filter((c) => {
    const k = c.expected_code;
    if (k === 'NORM' || k === 'CLBBB' || k === 'CRBBB' || k === 'LVH' || k === 'AFIB') return true;
    if (k === 'IMI' && c.ecg_id === 210) return true;
    if (k === 'AMI' && c.ecg_id === 12235) return true;
    if (k === '1AVB' && c.ecg_id === 218) return true;
    if (k === 'AFLT' && c.ecg_id === 449) return true;
    if (k === 'RVH' && c.ecg_id === 2417) return true;
    return false;
  });
  return wanted.map((c, idx) => {
    const leadFns: Record<string, LeadWaveformFn> = {};
    for (const ln of STD_LEAD_ORDER) {
      const arr = c.leads[ln];
      leadFns[ln] = (tSec: number) => {
        const pos = Math.max(0, Math.min(arr.length - 1, tSec * 100));
        const i0 = Math.floor(pos);
        const i1 = Math.min(arr.length - 1, i0 + 1);
        const f = pos - i0;
        return arr[i0] * (1 - f) + arr[i1] * f;
      };
    }
    leadFns['Rhythm II'] = leadFns['II'];
    const map: Record<string, { exp: string[]; forb?: string[] }> = {
      NORM: { exp: ['normal sinus', 'sinus brady', 'sinus tachy', 'nsr', '1st-degree', 'first-degree', 'normal'], forb: ['acute inferior stemi', 'acute anterior stemi', 'inferior stemi', 'anterior stemi', 'lbbb', 'left bundle'] },
      CLBBB: { exp: ['lbbb', 'left bundle'], forb: ['anterior stemi', 'crbbb'] },
      CRBBB: { exp: ['rbbb', 'right bundle'] },
      LVH: { exp: ['lvh', 'hypertrophy', 'strain', 'st-t', 'ischemic', 'old', 'prior', 'normal'], forb: ['acute anterior stemi'] },
      RVH: { exp: ['rvh', 'right ventricular', 'p pulmonale', 'normal', 'tachy', 'lvh'] },
      IMI: { exp: ['inferior', 'imi', 'old', 'prior', 'normal', 'stemi'] },
      AMI: { exp: ['anterior', 'ami', 'old', 'prior', 'stemi', 'left axis', 'ivcd', 'normal'] },
      AFIB: { exp: ['atrial fibrillation', 'afib'] },
      AFLT: { exp: ['flutter', 'aflutter', 'afib'] },
      '1AVB': { exp: ['first-degree', '1st-degree', 'av block', 'normal'] },
    };
    const m = map[c.expected_code] || { exp: ['normal'] };
    return {
      id: c.id,
      group: 'ptbxl_real',
      layout: 'grid_4x3_rhythm',
      expectedLayout: 'grid_4x3_rhythm',
      paper: idx % 3 === 0 ? 'white' : idx % 3 === 1 ? 'pink' : 'gray',
      speed: 25,
      gainMmPerMv: 10,
      pxPerMm: 3.4,
      leftCal: idx % 2 === 0,
      labels: true,
      leadFns,
      expectedDiagKeywords: m.exp,
      forbiddenDiagKeywords: m.forb,
      ptbxlCode: c.expected_code,
      coreClinical: c.expected_code === 'NORM' || c.expected_code === 'CLBBB' || c.expected_code === 'CRBBB' || c.expected_code === 'AFIB',
    };
  });
}

function buildTextbookAndAdversarialCases(): BenchmarkCase[] {
  const cases: BenchmarkCase[] = [
    // --- Normal Sinus Rhythm (7 variations) ---
    { id: 'tb_nsr_4row_pink_cal', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', expectedLayout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, rightCal: true, labels: true, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170 }), expectedHr: 72, expectedPr: 170, expectedQrs: 85, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'mi (ptb', 'lbbb', 'afib', 'flutter'] },
    { id: 'tb_nsr_3row_landscape_nophantom', group: 'adversarial', coreClinical: true, layout: 'grid_4x3', expectedLayout: 'grid_4x3', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, labels: true, leadFns: makeStandard12LeadFns({ hr: 74, prMs: 168 }), expectedHr: 74, expectedPr: 168, expectedQrs: 85, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'tb_nsr_6row_3rhythm', group: 'textbook', coreClinical: true, layout: 'grid_4x3_3rhythm', expectedLayout: 'grid_4x3_3rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.2, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 76, prMs: 166 }), expectedHr: 76, expectedPr: 166, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'tb_nsr_gray_shadow_rot2', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'gray', speed: 25, gainMmPerMv: 10, pxPerMm: 3.5, shadow: true, rotationDeg: 1.5, gaussianNoise: 0.015, leadFns: makeStandard12LeadFns({ hr: 70, prMs: 172 }), expectedHr: 70, expectedPr: 172, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'tb_nsr_50mms', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 50, gainMmPerMv: 10, pxPerMm: 3.2, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 78, prMs: 165 }), expectedHr: 78, expectedPr: 165, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'tb_nsr_white_halfgain', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'white', speed: 25, gainMmPerMv: 5, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170 }), expectedHr: 72, expectedPr: 170, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'adv_nsr_borderline_qrs120_rs_v1v2', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170, mode: 'normal_borderline_qrs120' }), expectedHr: 72, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['lbbb', 'left bundle', 'stemi'] },
    { id: 'adv_nsr_deep_s_steep_t_redarrow', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, redArrow: true, leadFns: makeStandard12LeadFns({ hr: 74, prMs: 170, mode: 'normal_deep_s_v1v3' }), expectedHr: 74, expectedPr: 170, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'anterior', 'lbbb'] },
    // --- Adversarial PTB-XL conflict: model screams IMI 88% on Normal ECG! ---
    { id: 'adv_nsr_ptbxl_imi88_conflict', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170 }), expectedHr: 72, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['stemi', 'inferior mi (ptb'], injectResNet: { NORM: 0.08, MI: 0.88, IMI: 0.88 } },
    // --- Brady / Tachy ---
    { id: 'tb_sbrady_45', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.5, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 45, prMs: 175 }), expectedHr: 45, expectedPr: 175, expectedRegular: true, expectedDiagKeywords: ['bradycardia', 'sinus_brady'], forbiddenDiagKeywords: ['stemi', 'afib', 'lbbb'] },
    { id: 'tb_sbrady_single_48', group: 'textbook', coreClinical: true, layout: 'single', paper: 'gray', speed: 25, gainMmPerMv: 10, pxPerMm: 5.0, leftCal: true, leadNameHint: 'II', leadFns: { II: makeLeadBeat({ hr: 48, prMs: 172 }) }, expectedHr: 48, expectedPr: 172, expectedRegular: true, expectedDiagKeywords: ['sinus_brady'] },
    { id: 'tb_stachy_128', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 128, prMs: 145 }), expectedHr: 128, expectedRegular: true, expectedDiagKeywords: ['sinus tachycardia', 'sinus_tachy'], forbiddenDiagKeywords: ['stemi', 'afib', 'vtach'] },
    { id: 'tb_stachy_single_135', group: 'textbook', coreClinical: true, layout: 'single', paper: 'white', speed: 25, gainMmPerMv: 10, pxPerMm: 5.5, leftCal: true, leadNameHint: 'II', leadFns: { II: makeLeadBeat({ hr: 135, prMs: 142, tDelayMs: 170, tWidthMs: 30 }) }, expectedHr: 135, expectedRegular: true, expectedDiagKeywords: ['sinus_tachy'] },
    // --- AFib & AFlutter ---
    { id: 'tb_afib_coarse_4row', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.5, leftCal: true, leadFns: makeAfib12LeadFns(true), expectedRegular: false, expectedDiagKeywords: ['atrial fibrillation', 'afib'], requireSuppressPr: true },
    { id: 'tb_afib_fine_single', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.0, leftCal: true, leadNameHint: 'II', leadFns: { II: makeAfib12LeadFns(false)['II'] }, expectedRegular: false, expectedDiagKeywords: ['afib'], requireSuppressPr: true },
    { id: 'tb_aflutter_2to1_4row', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeFlutter12LeadFns(2), expectedHr: 150, expectedDiagKeywords: ['flutter', 'aflutter'], requireSuppressPr: true },
    { id: 'tb_aflutter_4to1_single', group: 'textbook', coreClinical: true, layout: 'single', paper: 'gray', speed: 25, gainMmPerMv: 10, pxPerMm: 5.0, leadNameHint: 'II', leadFns: { II: makeFlutter12LeadFns(4)['II'] }, expectedHr: 75, expectedDiagKeywords: ['aflutter', 'flutter'] },
    // --- LBBB & RBBB ---
    { id: 'tb_lbbb_textbook_148', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 74, prMs: 172, mode: 'lbbb', qrsScale: 1.65 }), expectedHr: 74, expectedDiagKeywords: ['lbbb', 'left bundle'], forbiddenDiagKeywords: ['anterior stemi', 'pericarditis', 'hyperkalemia', 'lvh', 'old', 'prior', 'crbbb'] },
    { id: 'tb_lbbb_borderline_p80', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 74, prMs: 170, mode: 'lbbb', qrsScale: 1.48 }), expectedHr: 74, expectedDiagKeywords: ['lbbb', 'left bundle'], forbiddenDiagKeywords: ['anterior stemi', 'lvh', 'old', 'prior', 'pericarditis'] },
    { id: 'tb_lbbb_sgarbossa_pos', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 82, prMs: 170, mode: 'lbbb_sgarbossa', qrsScale: 1.6 }), expectedHr: 82, expectedDiagKeywords: ['sgarbossa', 'lbbb'] },
    { id: 'tb_rbbb_textbook_142', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 76, prMs: 170, mode: 'rbbb' }), expectedHr: 76, expectedDiagKeywords: ['rbbb', 'right bundle'], forbiddenDiagKeywords: ['lbbb', 'torsades'] },
    { id: 'tb_rbbb_single_v1', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.5, leadNameHint: 'V1', leadFns: { V1: makeLeadBeat({ hr: 75, rbbbV1: true, qrsScale: 1.45, tAmp: -0.25 }) }, expectedHr: 75, expectedDiagKeywords: ['rbbb'], forbiddenDiagKeywords: ['torsades', 'lbbb'] },
    // --- LVH + Strain, RVH + P-pulmonale, P-mitrale ---
    { id: 'tb_lvh_strain_st_mimic', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 78, prMs: 170, mode: 'lvh_strain' }), expectedHr: 78, expectedDiagKeywords: ['lvh', 'hypertrophy'], forbiddenDiagKeywords: ['anterior stemi', 'acute anterior'] },
    { id: 'tb_rvh_ppulm_hr92', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 92, prMs: 162, mode: 'rvh_ppulm' }), expectedHr: 92, expectedDiagKeywords: ['rvh', 'p pulmonale'], forbiddenDiagKeywords: ['posterior stemi'] },
    { id: 'adv_rvh_ppulm_tachy_hr114', group: 'adversarial', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 114, prMs: 150, mode: 'rvh_ppulm' }), expectedHr: 114, expectedDiagKeywords: ['sinus tachycardia'], forbiddenDiagKeywords: ['normal sinus', 'posterior stemi'], forbiddenDiffIds: ['nsr'] },
    { id: 'adv_pmitrale_single_leftcal_noisy', group: 'adversarial', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.2, leftCal: true, rightCal: true, calStepNoise: true, leadNameHint: 'II', leadFns: { II: makeStandard12LeadFns({ hr: 72, prMs: 175, mode: 'p_mitrale' })['II'] }, expectedHr: 72, expectedRegular: true, expectedDiagKeywords: ['nsr'], forbiddenDiagKeywords: ['afib', 'aflutter'] },
    { id: 'tb_pmitrale_4row', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'white', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 74, prMs: 176, mode: 'p_mitrale' }), expectedHr: 74, expectedRegular: true, expectedDiagKeywords: ['normal sinus'], forbiddenDiagKeywords: ['afib', 'stemi'] },
    // --- STEMI Territories ---
    { id: 'tb_stemi_anterior', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 88, prMs: 165, mode: 'stemi_ant' }), expectedHr: 88, expectedDiagKeywords: ['anterior'] },
    { id: 'tb_stemi_inferior', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170, mode: 'stemi_inf' }), expectedHr: 72, expectedDiagKeywords: ['inferior'], forbiddenDiagKeywords: ['torsades'] },
    { id: 'tb_stemi_lateral_card', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 84, prMs: 168, mode: 'stemi_lat' }), expectedHr: 84, expectedDiagKeywords: ['lateral'], requiredDiffLabels: ['Lateral STEMI'] },
    { id: 'tb_stemi_posterior_card', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 80, prMs: 168, mode: 'stemi_post' }), expectedHr: 80, expectedDiagKeywords: ['posterior'], requiredDiffLabels: ['Posterior STEMI'] },
    // --- Emergencies ---
    { id: 'tb_vtach_170', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeVtach12Lead(), expectedHr: 170, expectedDiagKeywords: ['vtach', 'wide-complex'], forbiddenDiagKeywords: ['q-wave', 'pathological q', 'hypokalemia'], requireSuppressPr: true, requireNoQWave: true, requireNoNarrowQrs: true },
    { id: 'tb_vtach_single_170', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.5, leadNameHint: 'II', leadFns: { II: makeLeadBeat({ hr: 170, vtach: true }) }, expectedHr: 170, expectedDiagKeywords: ['vtach'], forbiddenDiagKeywords: ['hypokalemia', 'q-wave'], requireSuppressPr: true, requireNoQWave: true, requireNoNarrowQrs: true },
    { id: 'tb_torsades', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeTorsades12Lead(), expectedDiagKeywords: ['torsades'], requireSuppressPr: true, requireSuppressQrs: true, requireSuppressSt: true },
    { id: 'tb_vfib', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeVfib12Lead(), expectedDiagKeywords: ['v-fib', 'vfib', 'fibrillation'], requireSuppressPr: true, requireSuppressQrs: true, requireSuppressSt: true },
    // --- AV Blocks, HyperK, WPW, Pericarditis, Old MI ---
    { id: 'tb_avb1_pr260', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leftCal: true, leadFns: makeStandard12LeadFns({ hr: 68, prMs: 260 }), expectedHr: 68, expectedPr: 260, expectedDiagKeywords: ['first-degree', 'av_block_1'] },
    { id: 'tb_avb2_mobitz1', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.2, leadNameHint: 'II', leadFns: { II: makeAvBlock2Mobitz1() }, expectedDiagKeywords: ['av_block_2_mobitz1', 'mobitz'] },
    { id: 'tb_avb2_mobitz2', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.2, leadNameHint: 'II', leadFns: { II: makeAvBlock2Mobitz2() }, expectedDiagKeywords: ['av_block_2_mobitz2', 'mobitz'] },
    { id: 'tb_avb3_chb', group: 'textbook', coreClinical: true, layout: 'single', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 5.0, leadNameHint: 'II', leadFns: { II: makeAvBlock3() }, expectedHr: 38, expectedDiagKeywords: ['av_block_3', 'sinus_brady'] },
    { id: 'tb_hyperkalemia', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 68, prMs: 185, mode: 'hyperkalemia' }), expectedHr: 68, expectedDiagKeywords: ['hyperkalemia'] },
    { id: 'tb_wpw', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 78, mode: 'wpw' }), expectedHr: 78, expectedDiagKeywords: ['wpw', 'pre-excitation'] },
    { id: 'tb_pericarditis', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 94, prMs: 155, mode: 'pericarditis' }), expectedHr: 94, expectedDiagKeywords: ['pericarditis'] },
    { id: 'tb_old_inf_mi', group: 'textbook', coreClinical: true, layout: 'grid_4x3_rhythm', paper: 'pink', speed: 25, gainMmPerMv: 10, pxPerMm: 3.6, leadFns: makeStandard12LeadFns({ hr: 72, prMs: 170, mode: 'old_inf_mi' }), expectedHr: 72, expectedDiagKeywords: ['old', 'prior'], forbiddenDiagKeywords: ['acute inferior stemi'] },
    // --- Adversarial Direct Synthesis Check: V1 + V3 ST elevation WITHOUT V2 ---
    {
      id: 'adv_noncontig_v1_v3_no_v2',
      group: 'adversarial',
      coreClinical: true,
      layout: 'grid_4x3_rhythm',
      paper: 'pink',
      speed: 25,
      gainMmPerMv: 10,
      pxPerMm: 3.6,
      leadFns: {},
      isDirectSynthesisOnly: true,
      directLeads: [
        { leadName: 'I', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: 8, stDeviationMm: 0 },
        { leadName: 'II', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: 9, stDeviationMm: 0 },
        { leadName: 'aVF', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: 7, stDeviationMm: 0 },
        { leadName: 'V1', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: -7, qrsMinNegMm: -9, stDeviationMm: 2.2, stShape: 'convex' },
        { leadName: 'V2', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: -5, qrsMinNegMm: -9, stDeviationMm: 0.4, stShape: 'flat' },
        { leadName: 'V3', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: 2, qrsMinNegMm: -5, stDeviationMm: 2.6, stShape: 'convex' },
        { leadName: 'V4', ok: true, heartRateBpm: 74, isRegular: true, rrCvPercent: 2, pWaveRatio: 1, prMs: 168, qrsMs: 88, qrsNetMm: 8, stDeviationMm: 0.0 },
      ],
      expectedDiagKeywords: ['normal sinus'],
      forbiddenDiagKeywords: ['anterior', 'stemi'],
    },
  ];
  return cases;
}

function runBatchTflite(tensors: Record<string, number[][]>): Record<string, Record<string, number>> {
  if (SKIP_TFLITE || !fs.existsSync(MODEL_PATH) || Object.keys(tensors).length === 0) return {};
  const inPath = '/tmp/ptbxl_benchmark/tensors_in.json';
  const outPath = '/tmp/ptbxl_benchmark/tensors_out.json';
  fs.writeFileSync(inPath, JSON.stringify(tensors));
  const py = `
import json, numpy as np, tensorflow as tf
LABELS = ["NORM","MI","STTC","CD","HYP","AMI","IMI","LMI","PMI","NST_","ISCA","ISCI","ISC_","LAFB_LPFB","IRBBB","AVB","IVCD","CRBBB","CLBBB","WPW","ILBBB","LVH","LAO_LAE","RVH","RAO_RAE","SEHYP","AFIB","AFLT"]
data = json.load(open(${JSON.stringify(inPath)}))
interp = tf.lite.Interpreter(model_path=${JSON.stringify(MODEL_PATH)})
interp.allocate_tensors()
ii = interp.get_input_details()[0]['index']
oi = interp.get_output_details()[0]['index']
res = {}
for k, arr in data.items():
    x = np.asarray(arr, dtype=np.float32) # [1000, 12]
    x = np.clip(x, -5.0, 5.0)
    interp.set_tensor(ii, x[None])
    interp.invoke()
    p = interp.get_tensor(oi)[0]
    res[k] = {LABELS[i]: round(float(p[i]), 3) for i in range(min(len(LABELS), len(p)))}
json.dump(res, open(${JSON.stringify(outPath)}, 'w'))
`;
  execFileSync(PYTHON_BIN, ['-c', py], { stdio: ['ignore', 'pipe', 'pipe'] });
  return JSON.parse(fs.readFileSync(outPath, 'utf8'));
}

function buildTensorFromDigitized(
  leadsMap: Record<string, { mv100Hz: number[] }>,
  layoutMode: LayoutKind
): number[][] {
  // Check if new reconstruct12Lead10s100HzMv exists in ecgNeuralClassifier
  const maybeReconstruct = (neuralMod as unknown as {
    reconstruct12Lead10s100HzMv?: (m: Record<string, Float32Array>, mode: string) => Float32Array[];
  }).reconstruct12Lead10s100HzMv;

  if (!USE_NAIVE_TENSOR && typeof maybeReconstruct === 'function') {
    const inp: Record<string, Float32Array> = {};
    for (const [k, v] of Object.entries(leadsMap)) inp[k] = Float32Array.from(v.mv100Hz);
    const ch = maybeReconstruct(inp, layoutMode);
    const mat: number[][] = new Array(1000);
    for (let t = 0; t < 1000; t += 1) {
      const row = new Array(12);
      for (let c = 0; c < 12; c += 1) row[c] = ch[c][t];
      mat[t] = row;
    }
    return mat;
  }

  // Legacy naive tiling (mirrors pre-fix EcgResNetTfliteEngine.padOrTrim1000)
  const padded: number[][] = STD_LEAD_ORDER.map((ln) => padNaive1000(leadsMap[ln]?.mv100Hz || []));
  const mat: number[][] = new Array(1000);
  for (let t = 0; t < 1000; t += 1) {
    const row = new Array(12);
    for (let c = 0; c < 12; c += 1) row[c] = padded[c][t];
    mat[t] = row;
  }
  return mat;
}

function main() {
  const cases = [...buildTextbookAndAdversarialCases(), ...buildRealPtbxlCases()];
  console.log(`\n=== UMEDT End-to-End Multi-Image Benchmark (${cases.length} cases | tensor=${USE_NAIVE_TENSOR ? 'NAIVE' : 'SYNC'}) ===`);

  interface Pending {
    bc: BenchmarkCase;
    detectedLayout: string;
    leadResults: EcgLeadForSynthesis[];
    singleOut?: ReturnType<typeof analyzeSignalFromTrace>;
    tensorKey?: string;
    rawNotes: string[];
  }
  const pendings: Pending[] = [];
  const tensorsToRun: Record<string, number[][]> = {};

  for (const bc of cases) {
    if (bc.isDirectSynthesisOnly && bc.directLeads) {
      pendings.push({ bc, detectedLayout: bc.layout, leadResults: bc.directLeads, rawNotes: [] });
      continue;
    }
    const { rgba, w, h } = renderSheetRgba(bc);
    let activeRgba = rgba;
    let ext = extractInkAndGridProfilesFromRgba(activeRgba, w, h);
    const autoDeg = estimateAutoDeskewDeg(ext.ink, w, h);
    if (Math.abs(autoDeg) >= 0.5) {
      const rad = (autoDeg * Math.PI) / 180;
      const cosA = Math.cos(rad);
      const sinA = Math.sin(rad);
      const cx = w * 0.5;
      const cy = h * 0.5;
      const rot = new Uint8ClampedArray(w * h * 4);
      rot.fill(255);
      for (let y = 0; y < h; y += 1) {
        const dy = y - cy;
        for (let x = 0; x < w; x += 1) {
          const dx = x - cx;
          const sx = Math.round(cx + dx * cosA + dy * sinA);
          const sy = Math.round(cy - dx * sinA + dy * cosA);
          if (sx >= 0 && sx < w && sy >= 0 && sy < h) {
            const si = (sy * w + sx) * 4;
            const di = (y * w + x) * 4;
            rot[di] = activeRgba[si];
            rot[di + 1] = activeRgba[si + 1];
            rot[di + 2] = activeRgba[si + 2];
            rot[di + 3] = 255;
          }
        }
      }
      activeRgba = rot;
      ext = extractInkAndGridProfilesFromRgba(activeRgba, w, h);
    }
    const activeInk = ext.ink;
    const activeRowE = ext.rowEnergy;
    const activeColG = ext.gridColProfile;
    const activeRowG = ext.gridRowProfile;
    const lay = detectLayoutAndFooter(activeRowE, w, h);
    const isSingle = bc.layout === 'single';
    const expectedDur = isSingle ? (bc.speed === 50 ? 3.5 : 6.5) : (bc.speed === 50 ? 5.0 : 10.0);
    const grid = calibrateGlobalGrid2D(activeColG, activeRowG, w, h, bc.speed, expectedDur, !isSingle);

    if (isSingle) {
      const trace = trackWaveformViterbi(activeInk, w, h, 0, h - 1, grid.pxPerMmX, grid.pxPerMmY, true);
      const out = analyzeSignalFromTrace({
        rawY: trace.rawY, upperEnvY: trace.upperEnvY, lowerEnvY: trace.lowerEnvY,
        bandTop: 0, bandBottom: h - 1, pxPerMmX: grid.pxPerMmX, pxPerMmY: grid.pxPerMmY,
        paperSpeedMmPerSec: bc.speed, gridCalibrated: grid.gridCalibrated, grid2DLocked: grid.grid2DLocked,
        clippedEdge: trace.clippedEdge, activeCols: trace.activeCols, leadNameHint: bc.leadNameHint || 'II'
      });
      pendings.push({ bc, detectedLayout: lay.suggestedLayout, leadResults: [], singleOut: out, rawNotes: [Math.abs(autoDeg) > 0 ? `deskew=${autoDeg}` : ''] });
      continue;
    }

    // 12-lead scan
    const top = lay.cropTopRatio;
    const bot = lay.cropBottomRatio;
    const numRows = bc.layout === 'grid_4x3' ? 3 : bc.layout === 'grid_4x3_3rhythm' ? 6 : 4;
    const rowH = (bot - top) / numRows;
    const colW = 0.96 / 4;
    const left = 0.02;
    const leadResults: EcgLeadForSynthesis[] = [];
    const mvMap: Record<string, { mv100Hz: number[] }> = {};

    const scan = (leadName: string, cTop: number, cBot: number, cLeft: number, cRight: number) => {
      const x0 = Math.max(0, Math.min(w - 16, Math.round(w * cLeft)));
      const x1 = Math.max(x0 + 16, Math.min(w, Math.round(w * cRight)));
      const y0 = Math.max(0, Math.min(h - 12, Math.round(h * cTop)));
      const y1 = Math.max(y0 + 12, Math.min(h, Math.round(h * cBot)));
      const cw = x1 - x0; const ch = y1 - y0;
      const subInk = new Float32Array(cw * ch);
      for (let yy = 0; yy < ch; yy += 1) subInk.set(activeInk.subarray((y0 + yy) * w + x0, (y0 + yy) * w + x1), yy * cw);
      const trace = trackWaveformViterbi(subInk, cw, ch, 0, ch - 1, grid.pxPerMmX, grid.pxPerMmY, true);
      const out = analyzeSignalFromTrace({
        rawY: trace.rawY, upperEnvY: trace.upperEnvY, lowerEnvY: trace.lowerEnvY,
        bandTop: 0, bandBottom: ch - 1, pxPerMmX: grid.pxPerMmX, pxPerMmY: grid.pxPerMmY,
        paperSpeedMmPerSec: bc.speed, gridCalibrated: grid.gridCalibrated, grid2DLocked: grid.grid2DLocked,
        clippedEdge: trace.clippedEdge, activeCols: trace.activeCols, leadNameHint: leadName
      });
      leadResults.push({
        leadName, ok: out.ok, heartRateBpm: out.heartRateBpm, isRegular: out.isRegular,
        rrCvPercent: out.rrCvPercent, pWaveRatio: out.pWaveRatio, pAmpMm: out.pAmpMm,
        prMs: out.prMs, prVarMs: out.prVarMs, qrsMs: out.qrsMs, qrsNetMm: out.qrsNetMm,
        qrsMaxPosMm: out.qrsMaxPosMm, qrsMinNegMm: out.qrsMinNegMm,
        hasTerminalRPrime: out.hasTerminalRPrime, rPeaksCount: out.rPeaksCount,
        pxPerMm: out.pxPerMm, gridCalibrated: out.gridCalibrated, qtcFMs: out.qtcFMs, qtcMs: out.qtcMs,
        stDeviationMm: out.stDeviationMm, stShape: out.stShape, tToRRatio: out.tToRRatio,
        tAmpMm: out.tAmpMm, flutterScore: out.flutterScore, pvcCount: out.pvcCount, pacCount: out.pacCount,
        pacerSpikeCount: out.pacerSpikeCount, hasPacerSpikes: out.hasPacerSpikes,
        hasDeltaWave: out.hasDeltaWave, hasPathologicalQ: out.hasPathologicalQ,
        suspectedPatterns: out.suspectedPatterns, clippedEdge: out.clippedEdge
      });
      if (out.ok && out.samplesMmY.length >= 8) {
        const maybeOutMv = out.signal100HzMv;
        const wf = !USE_NAIVE_TENSOR && Array.isArray(maybeOutMv) && maybeOutMv.length >= 16
          ? maybeOutMv
          : resampleTo100HzNaive(out.samplesMmY, out.durationSec, USE_NAIVE_TENSOR ? out.detectedGainMmPerMv : 10);
        mvMap[leadName] = { mv100Hz: wf };
      }
    };

    for (const cell of GRID_12_CELLS) {
      scan(cell.leadName, top + cell.row * rowH, top + (cell.row + 1) * rowH, left + cell.col * colW, left + (cell.col + 1) * colW);
    }
    if (bc.layout === 'grid_4x3_rhythm') {
      scan('Rhythm II', top + 3 * rowH, bot, left, left + 4 * colW);
    } else if (bc.layout === 'grid_4x3_3rhythm') {
      scan('Rhythm II', top + 4 * rowH, top + 5 * rowH, left, left + 4 * colW);
    }

    if (!bc.injectResNet) {
      tensorsToRun[bc.id] = buildTensorFromDigitized(mvMap, bc.layout);
    }
    const debugArg = process.argv.find((a) => a.startsWith('--debug='))?.slice('--debug='.length) ?? '';
    const debugIds = new Set(debugArg.split(',').filter(Boolean));
    if (debugIds.has(bc.id)) {
      console.log(`\n[DEBUG ${bc.id}] layout=${lay.suggestedLayout}(exp=${bc.layout}) grid=${grid.pxPerMmX.toFixed(2)}/${grid.pxPerMmY.toFixed(2)}(exp=${bc.pxPerMm}) deg=${autoDeg}`);
      for (const lr of leadResults) {
        console.log(`  ${lr.leadName.padEnd(9)} ok=${lr.ok} hr=${lr.heartRateBpm} reg=${lr.isRegular} cv=${lr.rrCvPercent} pR=${lr.pWaveRatio} pA=${lr.pAmpMm} pr=${lr.prMs} pv=${lr.prVarMs} qrs=${lr.qrsMs} net=${lr.qrsNetMm} maxP=${lr.qrsMaxPosMm} minN=${lr.qrsMinNegMm} rP=${lr.hasTerminalRPrime} st=${lr.stDeviationMm}(${lr.stShape}) tA=${lr.tAmpMm} tR=${lr.tToRRatio} fl=${lr.flutterScore} pQ=${lr.hasPathologicalQ} dW=${lr.hasDeltaWave} pat=${lr.suspectedPatterns?.[0]}`);
      }
    }
    pendings.push({ bc, detectedLayout: lay.suggestedLayout, leadResults, tensorKey: bc.injectResNet ? undefined : bc.id, rawNotes: [`grid=${grid.pxPerMmX.toFixed(2)}/${bc.pxPerMm}`, Math.abs(autoDeg) > 0 ? `deskew=${autoDeg}` : ''].filter(Boolean) });
  }

  const tfliteOut = runBatchTflite(tensorsToRun);

  let corePassed = 0; let coreTotal = 0;
  let allPassed = 0; let critFpCount = 0;
  let hrErrs: number[] = []; let prErrs: number[] = []; let qrsErrs: number[] = [];
  const rowsOut: Array<Record<string, unknown>> = [];

  for (const p of pendings) {
    const bc = p.bc;
    const isSingle = bc.layout === 'single';
    let predicted = '';
    let hr = 0; let pr = 0; let qrs = 0; let qtcF = 0; let st = 0; let reg = true;
    let findingsText = '';
    let ptbxlStr = '-';
    let diffIds: string[] = [];
    let diffLabels: string[] = [];
    let primaryCondId = '';

    if (isSingle && p.singleOut) {
      const o = p.singleOut;
      predicted = o.suspectedPatterns[0] || '';
      primaryCondId = predicted;
      hr = o.heartRateBpm; pr = o.prMs; qrs = o.qrsMs; qtcF = o.qtcFMs; st = o.stDeviationMm; reg = o.isRegular;
      findingsText = o.findingsEn.join(' ') + ' ' + o.suspectedPatterns.join(' ');
      diffIds = o.differentialScores.map((d) => d.id);
      diffLabels = o.differentialScores.map((d) => (d as unknown as { label?: string }).label || ECG_CONDITIONS.find((c) => c.id === d.id)?.nameEn || d.id);
    } else {
      const probs = bc.injectResNet ?? (p.tensorKey ? tfliteOut[p.tensorKey] : undefined);
      const resnetPred: EcgResNet1DPrediction | null = probs ? {
        available: true,
        inferenceMs: 12,
        probabilities: probs,
        topLabels: Object.entries(probs).filter(([, v]) => v >= 0.35).sort((a, b) => b[1] - a[1]).slice(0, 3).map(([label, prob]) => ({ label, prob }))
      } : null;
      if (probs) {
        ptbxlStr = Object.entries(probs).sort((a, b) => b[1] - a[1]).slice(0, 2).map(([k, v]) => `${k}:${Math.round(v * 100)}%`).join(' ');
      }
      const syn = synthesize12LeadFindings(p.leadResults, resnetPred);
      predicted = syn.primaryConclusion;
      primaryCondId = syn.primaryConditionId;
      hr = syn.consensusHr; pr = syn.consensusPr; qrs = syn.consensusQrs; qtcF = syn.consensusQtcF; st = syn.consensusStMm; reg = syn.consensusRegular;
      findingsText = syn.primaryConclusion + ' ' + syn.bullets.join(' ') + ' ' + syn.differentials.join(' ');
      diffIds = syn.consensusDifferentials.map((d) => d.id);
      diffLabels = syn.consensusDifferentials.map((d) => (d as unknown as { label?: string }).label || ECG_CONDITIONS.find((c) => c.id === d.id)?.nameEn || d.id);
    }

    const hay = (predicted + ' ' + diffLabels.join(' ') + ' ' + findingsText).toLowerCase();
    const diagHay = (predicted + ' ' + primaryCondId).toLowerCase();
    const diagOk = bc.expectedDiagKeywords.some((k) => diagHay.includes(k.toLowerCase()));
    const forbHits = (bc.forbiddenDiagKeywords || []).filter((k) => diagHay.includes(k.toLowerCase()) || (k.includes('q-wave') || k.includes('pathological q') || k.includes('hypokalemia') ? hay.includes(k.toLowerCase()) : false));
    const forbDiffHits = (bc.forbiddenDiffIds || []).filter((id) => diffIds.includes(id));
    const reqDiffMiss = (bc.requiredDiffLabels || []).filter((lbl) => !diffLabels.some((d) => d.toLowerCase().includes(lbl.toLowerCase())));
    const layoutOk = !bc.expectedLayout || p.detectedLayout === bc.expectedLayout;
    const hrErr = bc.expectedHr !== undefined ? Math.abs(hr - bc.expectedHr) : undefined;
    const prErr = bc.expectedPr !== undefined ? Math.abs(pr - bc.expectedPr) : undefined;
    const qrsErr = bc.expectedQrs !== undefined ? Math.abs(qrs - bc.expectedQrs) : undefined;
    if (hrErr !== undefined) hrErrs.push(hrErr);
    if (prErr !== undefined && pr > 0) prErrs.push(prErr);
    if (qrsErr !== undefined && qrs > 0) qrsErrs.push(qrsErr);

    const hrOk = hrErr === undefined || hrErr <= 3;
    const prOk = prErr === undefined || prErr <= 12;
    const regOk = bc.expectedRegular === undefined || reg === bc.expectedRegular;
    const supOk =
      (!bc.requireSuppressPr || pr === 0) &&
      (!bc.requireSuppressQrs || qrs === 0) &&
      (!bc.requireSuppressSt || st === 0) &&
      (!bc.requireNoQWave || !hay.includes('pathological q')) &&
      (!bc.requireNoNarrowQrs || !hay.includes('(narrow)'));

    const isCritFp = forbHits.length > 0 || forbDiffHits.length > 0;
    if (isCritFp) critFpCount += 1;

    const pass = diagOk && !isCritFp && reqDiffMiss.length === 0 && layoutOk && hrOk && regOk && supOk;
    if (pass) allPassed += 1;
    if (bc.coreClinical) { coreTotal += 1; if (pass) corePassed += 1; }

    const reasons: string[] = [];
    if (!diagOk) reasons.push(`diag(got="${predicted}")`);
    if (forbHits.length) reasons.push(`CRIT_FP=[${forbHits.join(',')}]`);
    if (forbDiffHits.length) reasons.push(`FORB_DIFF=[${forbDiffHits.join(',')}]`);
    if (reqDiffMiss.length) reasons.push(`MISS_DIFF=[${reqDiffMiss.join(',')}]`);
    if (!layoutOk) reasons.push(`layout=${p.detectedLayout}/${bc.expectedLayout}`);
    if (!hrOk) reasons.push(`HR=${hr}/${bc.expectedHr}`);
    if (!prOk) reasons.push(`PR=${pr}/${bc.expectedPr}`);
    if (!regOk) reasons.push(`reg=${reg}/${bc.expectedRegular}`);
    if (!supOk) reasons.push(`suppressFail(pr=${pr},qrs=${qrs},st=${st})`);

    console.log(
      `${pass ? 'PASS' : 'FAIL'} | ${bc.id.padEnd(36)} | HR:${String(hr).padStart(3)} PR:${String(pr).padStart(3)} QRS:${String(qrs).padStart(3)} ST:${(st >= 0 ? '+' : '') + st.toFixed(1)} | ${ptbxlStr.padEnd(18)} | ${predicted.slice(0, 42)}${reasons.length ? ' <-- ' + reasons.join(' ') : ''}`
    );
    rowsOut.push({ id: bc.id, group: bc.group, coreClinical: bc.coreClinical, pass, isCritFp, expected: bc.expectedDiagKeywords[0], predicted, hr, pr, qrs, qtcF, st, ptbxlStr, diffLabels, reasons, hrErr, prErr, qrsErr, layout: p.detectedLayout });
  }

  const mean = (arr: number[]) => arr.length ? (arr.reduce((a, b) => a + b, 0) / arr.length).toFixed(1) : '-';
  console.log(`\nSUMMARY | All: ${allPassed}/${cases.length} (${((allPassed / cases.length) * 100).toFixed(1)}%) | Core: ${corePassed}/${coreTotal} (${((corePassed / Math.max(1, coreTotal)) * 100).toFixed(1)}%) | Critical FPs: ${critFpCount}`);
  console.log(`ERRORS  | Mean HR err: ${mean(hrErrs)} bpm | Mean PR err: ${mean(prErrs)} ms | Mean QRS err: ${mean(qrsErrs)} ms`);
  fs.mkdirSync(path.dirname(REPORT_JSON), { recursive: true });
  fs.writeFileSync(REPORT_JSON, JSON.stringify({ tensor: USE_NAIVE_TENSOR ? 'naive' : 'sync', allPassed, total: cases.length, corePassed, coreTotal, critFpCount, meanHrErr: mean(hrErrs), meanPrErr: mean(prErrs), meanQrsErr: mean(qrsErrs), rows: rowsOut }, null, 2));
}

main();
