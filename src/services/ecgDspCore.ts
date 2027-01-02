import { extractSpectralFeatures100Hz, predictEcgNeuralProbabilities, resampleSignalTo100HzMv } from './ecgNeuralClassifier';
/**
 * Pure TypeScript Classical Biomedical ECG DSP Core (Zero DOM / Node dependencies).
 * Shared identically by:
 *  - Web / PWA offline Canvas fallback (ecgImageAnalyzerService.ts)
 *  - Automated Node benchmark suite (scripts/verify-ecg-engine.ts)
 * Mirrored 1-for-1 in Kotlin JVM (EcgSignalDsp.kt) for Android NativeEcgEngine + JUnit tests.
 */

export type EcgMatchTier = 'strong' | 'consider' | 'rule_out';
export type EcgStShape = 'convex' | 'concave' | 'flat';

export interface EcgDifferentialItem {
  id: string;
  score: number;
  tier: EcgMatchTier;
  label?: string;
  subtitle?: string;
}

export interface EcgDspSignalOutput {
  ok: boolean;
  error?: string;
  widthMm: number;
  durationSec: number;
  paperSpeedMmPerSec: number;
  gridCalibrated: boolean;
  grid2DLocked: boolean;
  clippedEdge: boolean;
  pxPerMm: number;
  pxPerMmY: number;
  detectedGainMmPerMv: number;
  heartRateBpm: number;
  isRegular: boolean;
  rrCvPercent: number;
  pWaveRatio: number;
  pAmpMm?: number;
  prMs: number;
  prVarMs: number;
  qrsMs: number;
  qrsNetMm: number;
  qrsMaxPosMm?: number;
  qrsMinNegMm?: number;
  hasTerminalRPrime: boolean;
  qtMs: number;
  qtcMs: number; // Bazett
  qtcFMs: number; // Fridericia (preferred at abnormal HR)
  tToRRatio: number;
  tAmpMm?: number;
  stDeviationMm: number;
  stShape: EcgStShape;
  flutterScore: number;
  pvcCount: number;
  pacCount: number;
  pacerSpikeCount?: number;
  hasPacerSpikes?: boolean;
  hasDeltaWave?: boolean;
  hasPathologicalQ?: boolean;
  suppressMetrics?: boolean;
  rPeaksCount: number;
  rPeaksCol: number[];
  rPeaksMm: number[];
  samplesMmY: number[];
  signal100HzMv?: number[];
  smoothTraceY: number[];
  findingsAr: string[];
  findingsEn: string[];
  suspectedPatterns: string[];
  differentialScores: EcgDifferentialItem[];
  /** Honest signal/image quality score (0-100), NOT diagnostic probability */
  signalQualityPercent: number;
  /** Compatibility alias mirroring signalQualityPercent */
  confidencePercent: number;
}

export interface EcgGridCalibration {
  gridCalibrated: boolean;
  grid2DLocked: boolean;
  pxPerMmX: number;
  pxPerMmY: number;
  corrX: number;
  corrY: number;
}

export interface EcgLayoutDetection {
  suggestedLayout: 'single' | 'grid_4x3' | 'grid_4x3_rhythm' | 'grid_4x3_3rhythm' | 'grid_6x2' | 'grid_6x2_rhythm' | 'stacked_4_rows';
  detectedRows: number;
  cropTopRatio: number;
  cropBottomRatio: number;
  hasFooter: boolean;
  detectedPaperSpeedMmPerSec?: number;
  detectedGainMmPerMv?: number;
  detectedRowLabels?: string[];
}

export interface EcgInkExtraction {
  ink: Float32Array;
  rowEnergy: Float32Array;
  gridColProfile: Float32Array;
  gridRowProfile: Float32Array;
  isPinkPaper: boolean;
  isGreenPaper: boolean;
  useGrayGrid: boolean;
}

export interface EcgResNet1DPrediction {
  available: boolean;
  ensembleActive?: boolean;
  inferenceMs?: number;
  probabilities?: Record<string, number>;
  topLabels?: Array<{ label: string; prob: number }>;
}

export interface EcgMultiLeadSynthesis {
  consensusHr: number;
  consensusQrs: number;
  consensusQtcF: number;
  consensusPr: number;
  consensusStMm: number;
  consensusRegular: boolean;
  consensusRrCvPercent: number;
  suppressMetrics?: boolean;
  axisLabel: string;
  axisQuadrant: 'normal' | 'lad' | 'rad' | 'extreme' | 'unknown';
  bundleBranch: 'rbbb' | 'lbbb' | 'ivcd' | 'none';
  territory: 'anterior' | 'inferior' | 'lateral' | 'anterolateral' | 'pericarditis' | 'lm_3vd' | 'none';
  sgarbossaPositive?: boolean;
  lowResWarning?: boolean;
  abstentionRecommended?: boolean;
  ensembleActive?: boolean;
  primaryConclusion: string;
  primaryConditionId: string;
  differentials: string[];
  consensusDifferentials: EcgDifferentialItem[];
  bullets: string[];
  resnet1D?: EcgResNet1DPrediction | null;
}

export interface EcgLeadForSynthesis {
  leadName: string;
  ok: boolean;
  heartRateBpm: number;
  isRegular: boolean;
  rrCvPercent: number;
  pWaveRatio: number;
  pAmpMm?: number;
  prMs: number;
  prVarMs?: number;
  qrsMs: number;
  qrsNetMm?: number;
  qrsMaxPosMm?: number;
  qrsMinNegMm?: number;
  hasTerminalRPrime?: boolean;
  qtcFMs?: number;
  qtcMs?: number;
  stDeviationMm: number;
  stShape?: EcgStShape;
  tToRRatio?: number;
  tAmpMm?: number;
  flutterScore?: number;
  pvcCount?: number;
  pacCount?: number;
  pacerSpikeCount?: number;
  hasPacerSpikes?: boolean;
  hasDeltaWave?: boolean;
  hasPathologicalQ?: boolean;
  rPeaksCount?: number;
  pxPerMm?: number;
  gridCalibrated?: boolean;
  suspectedPatterns?: string[];
  clippedEdge?: boolean;
  signalQualityPercent?: number;
}

function clamp(v: number, lo: number, hi: number): number {
  return v < lo ? lo : v > hi ? hi : v;
}

function round1(v: number): number {
  return Math.round(v * 10) / 10;
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function medianSorted(arr: number[]): number {
  if (arr.length === 0) return 0;
  const mid = Math.floor(arr.length / 2);
  return arr.length % 2 === 1 ? arr[mid] : (arr[mid - 1] + arr[mid]) * 0.5;
}

function medianOf(values: number[]): number {
  if (values.length === 0) return 0;
  const copy = [...values].sort((a, b) => a - b);
  return medianSorted(copy);
}

/**
 * Physical-prior 1D Comb-Filter Autocorrelation Grid Pitch Detector.
 * Returns pxPerMm (large box lag / 5) and normalized comb correlation score.
 */
export function detectGridPitchCombFilter(
  profile: Float32Array,
  minLag: number,
  maxLag: number,
  expectedLagPx: number = -1,
  minCorr: number = 0.24
): { pxPerMm: number; corr: number } {
  const n = profile.length;
  const lo = Math.max(5, Math.floor(minLag));
  const hi = Math.min(Math.floor(n / 3), Math.ceil(maxLag));
  if (n < 60 || hi <= lo) return { pxPerMm: -1, corr: 0 };

  // 3-tap smoothing eliminates half-integer pixel grid beating (e.g. 5.5 px/mm -> 27.5 px alternating 27/28 px!)
  const smoothed = new Float64Array(n);
  for (let i = 0; i < n; i += 1) {
    const a = i > 0 ? profile[i - 1] : profile[i];
    const b = profile[i];
    const c = i < n - 1 ? profile[i + 1] : profile[i];
    smoothed[i] = 0.25 * a + 0.5 * b + 0.25 * c;
  }

  // Remove slow illumination trend from 1D profile using local moving average (~hi/2 window)
  const detrendRadius = Math.max(8, Math.min(Math.floor(n / 6), Math.round(hi * 1.2)));
  const prefix = new Float64Array(n + 1);
  for (let i = 0; i < n; i += 1) prefix[i + 1] = prefix[i] + smoothed[i];

  const centered = new Float64Array(n);
  let meanAbs = 0;
  for (let i = 0; i < n; i += 1) {
    const a = Math.max(0, i - detrendRadius);
    const b = Math.min(n - 1, i + detrendRadius);
    const localMean = (prefix[b + 1] - prefix[a]) / (b - a + 1);
    const c = smoothed[i] - localMean;
    centered[i] = c;
    meanAbs += Math.abs(c);
  }
  if (meanAbs / n < 0.08) return { pxPerMm: -1, corr: 0 };

  let zeroLag = 0;
  for (let i = 0; i < n; i += 1) zeroLag += centered[i] * centered[i];
  if (zeroLag <= 1e-3) return { pxPerMm: -1, corr: 0 };

  const acfLen = Math.min(n - 1, Math.max(hi + 4, Math.min(Math.floor(n * 0.65), hi * 3 + 4)));
  const acf = new Float64Array(acfLen + 1);
  for (let lag = 1; lag <= acfLen; lag += 1) {
    const limit = n - lag;
    let sum = 0;
    for (let i = 0; i < limit; i += 1) {
      sum += centered[i] * centered[i + lag];
    }
    acf[lag] = sum / (zeroLag * (limit / n));
  }

  // Score each candidate 5 mm large-box pitch using multi-harmonic comb filter
  let bestLag = -1;
  let bestRawCorr = -1;
  let bestScore = -1;
  const combScores = new Float64Array(hi + 1);

  for (let lag = lo; lag <= hi; lag += 1) {
    const c1 = acf[lag];
    if (c1 < minCorr * 0.55) continue;

    let weightSum = 0.55;
    let comb = 0.55 * c1;
    if (lag * 2 <= acfLen) {
      comb += 0.30 * Math.max(-0.2, acf[lag * 2]);
      weightSum += 0.30;
    }
    if (lag * 3 <= acfLen) {
      comb += 0.15 * Math.max(-0.2, acf[lag * 3]);
      weightSum += 0.15;
    }
    comb /= weightSum;

    // Fine 1 mm sub-grid confirmation (lag / 5)
    const fineLag = Math.round(lag / 5);
    let fineBonus = 0;
    if (fineLag >= 2 && fineLag < lo && fineLag <= acfLen) {
      const fBest = Math.max(
        acf[fineLag],
        fineLag > 2 ? acf[fineLag - 1] : 0,
        fineLag + 1 <= acfLen ? acf[fineLag + 1] : 0
      );
      if (fBest > 0.12) fineBonus = Math.min(0.18, fBest * 0.25);
    }

    // Soft physical prior penalty if lag is wildly far from expected 5 mm spacing
    let priorMult = 1.0;
    if (expectedLagPx > 5) {
      const ratio = lag / expectedLagPx;
      if (ratio < 0.38 || ratio > 2.45) {
        priorMult = 0.45;
      } else if (ratio < 0.55 || ratio > 1.85) {
        priorMult = 0.80;
      }
    }

    const total = (comb + fineBonus) * priorMult;
    combScores[lag] = comb + fineBonus;
    if (total > bestScore && c1 >= minCorr) {
      bestScore = total;
      bestRawCorr = c1;
      bestLag = lag;
    }
  }

  if (bestLag <= 0) return { pxPerMm: -1, corr: Math.max(0, bestRawCorr) };

  // 5:1 Small-to-Large Box Promotion: if bestLag locked onto 1 mm fine grid lines while 5*bestLag is the bold 5 mm large box, promote it!
  if (bestLag * 5 <= hi && bestLag * 5 <= acfLen) {
    let superLag = bestLag * 5;
    let superAcf = -1;
    for (let cand = Math.max(lo, bestLag * 5 - 3); cand <= Math.min(hi, bestLag * 5 + 3); cand += 1) {
      if (cand <= acfLen && acf[cand] > superAcf) {
        superAcf = acf[cand];
        superLag = cand;
      }
    }
    if (superAcf >= Math.max(minCorr, bestRawCorr * 0.80)) {
      bestLag = superLag;
      bestRawCorr = superAcf;
    }
  }

  // Verify whether bestLag has a genuine 1 mm sub-grid at bestLag/5 (proves bestLag is a true 5 mm large box!)
  const fineCheck = Math.round(bestLag / 5);
  const hasFiveToOneSubgrid =
    fineCheck >= 2 &&
    fineCheck <= acfLen &&
    Math.max(
      acf[fineCheck],
      fineCheck > 2 ? acf[fineCheck - 1] : 0,
      fineCheck + 1 <= acfLen ? acf[fineCheck + 1] : 0
    ) >= 0.18;

  // Harmonic aliasing guard: snap to fundamental lag/4, lag/3, lag/2 if strong comb peak exists there
  // (Skip dividing down if bestLag already confirmed a 5:1 fine sub-grid unless the sub-lag ALSO has a 5:1 sub-grid!)
  for (const div of [4, 3, 2]) {
    const sub = Math.round(bestLag / div);
    if (sub >= lo) {
      let subBestLag = sub;
      let subBestAcf = -1;
      for (let cand = Math.max(lo, sub - 2); cand <= Math.min(hi, sub + 2); cand += 1) {
        if (acf[cand] > subBestAcf) {
          subBestAcf = acf[cand];
          subBestLag = cand;
        }
      }
      const subFine = Math.round(subBestLag / 5);
      const subHasFine = subFine >= 2 && subFine <= acfLen && acf[subFine] >= 0.18;
      const reqRatio = hasFiveToOneSubgrid && !subHasFine ? 0.92 : 0.58;
      if (subBestAcf >= Math.max(minCorr, bestRawCorr * reqRatio)) {
        bestLag = subBestLag;
        bestRawCorr = subBestAcf;
        break;
      }
    }
  }

  // Parabolic sub-pixel interpolation around peak lag
  let refinedLag = bestLag;
  if (bestLag > lo && bestLag < hi) {
    const yL = acf[bestLag - 1];
    const yC = acf[bestLag];
    const yR = acf[bestLag + 1];
    const denom = yL - 2 * yC + yR;
    if (Math.abs(denom) > 1e-6) {
      const delta = clamp((0.5 * (yL - yR)) / denom, -0.45, 0.45);
      refinedLag = bestLag + delta;
    }
  }

  return { pxPerMm: refinedLag / 5.0, corr: clamp(bestRawCorr, 0, 1) };
}

/**
 * Global Dual-Axis 2D Square-Grid Calibration with Physical Duration Validation.
 */
export function calibrateGlobalGrid2D(
  colProfile: Float32Array,
  rowProfile: Float32Array,
  w: number,
  h: number,
  paperSpeedMmPerSec: number,
  expectedDurationSec: number,
  is12LeadGrid: boolean
): EcgGridCalibration {
  const safeSpeed = clamp(paperSpeedMmPerSec || 25, 10, 50);
  const safeDur = clamp(expectedDurationSec || (is12LeadGrid ? 10 : 6), 1.5, 16);
  const speedFactor = safeSpeed / 25.0;
  const estWidthMm = safeSpeed * safeDur;
  const estPxPerMm = w / estWidthMm;
  const expectedLagPx = estPxPerMm * 5.0;

  // Constrain lag range using physical priors:
  // 12-lead sheets span ~160-340 mm; single-lead zoomed strips span ~50-285 mm (2.0s to 11.4s @ 25 mm/s) regardless of UI default!
  const minWidthMm = is12LeadGrid ? 160 : 50;
  const maxWidthMm = is12LeadGrid ? 340 * Math.max(1, speedFactor * 1.1) : Math.max(285, estWidthMm * 1.25);

  const minLagX = Math.max(6, Math.floor((w / maxWidthMm) * 5.0));
  const maxLagX = Math.min(Math.floor(w / (is12LeadGrid ? 10 : 6)), Math.ceil((w / minWidthMm) * 5.0));
  const minLagY = Math.max(6, Math.floor(Math.min(minLagX, h / 45)));
  const maxLagY = Math.min(Math.floor(h / 3), Math.ceil(Math.max(maxLagX * 1.35, h / 5)));

  // For single-strip images, do not penalize zoomed 3s strips when UI default is 10s (pass expectedLagPx = -1)
  const resX = detectGridPitchCombFilter(colProfile, minLagX, maxLagX, is12LeadGrid ? expectedLagPx : -1, 0.24);
  const resY = detectGridPitchCombFilter(rowProfile, minLagY, maxLagY, resX.pxPerMm > 0 ? resX.pxPerMm * 5.0 : (is12LeadGrid ? expectedLagPx : -1), 0.20);

  let gridCalibrated = false;
  let grid2DLocked = false;
  let pxPerMmX = estPxPerMm;
  let pxPerMmY = estPxPerMm;

  // 2x harmonic rejection guard for 12-lead sheets: true pitch stays within 0.62x..1.48x of 250mm estimate
  const minValidPxMm = Math.max(1.2, is12LeadGrid ? estPxPerMm * 0.62 : w / maxWidthMm);
  const maxValidPxMm = Math.min(48.0, is12LeadGrid ? estPxPerMm * 1.48 : w / minWidthMm);

  if (resX.pxPerMm >= minValidPxMm && resX.pxPerMm <= maxValidPxMm) {
    pxPerMmX = resX.pxPerMm;
    pxPerMmY = resX.pxPerMm;
    gridCalibrated = true;
    if (resY.pxPerMm >= minValidPxMm * 0.8 && resY.pxPerMm <= maxValidPxMm * 1.25) {
      const ratio = resY.pxPerMm / resX.pxPerMm;
      if (ratio >= 0.80 && ratio <= 1.25) {
        pxPerMmY = resY.pxPerMm;
        grid2DLocked = true;
      }
    }
  } else if (resY.pxPerMm >= minValidPxMm && resY.pxPerMm <= maxValidPxMm && resY.corr >= 0.34) {
    // Rescue square grid scale from clean horizontal lines when vertical grid lines are obscured by QRS strokes
    pxPerMmX = resY.pxPerMm;
    pxPerMmY = resY.pxPerMm;
    gridCalibrated = true;
  }

  return {
    gridCalibrated,
    grid2DLocked,
    pxPerMmX,
    pxPerMmY,
    corrX: resX.corr,
    corrY: resY.corr
  };
}

/**
 * Counts horizontal ECG waveform rows & detects bottom printed footer boxes
 * (e.g., "Speed: 25 mm/s  Limb: 10 mm/mV  50Hz 0.15-150 Hz").
 */
export function detectLayoutAndFooter(
  rowEnergy: Float32Array,
  w: number,
  h: number
): EcgLayoutDetection {
  if (h < 60 || w < 80) {
    return { suggestedLayout: 'single', detectedRows: 1, cropTopRatio: 0.04, cropBottomRatio: 0.96, hasFooter: false };
  }
  const smoothWin = Math.max(1, Math.floor(h / 110));
  const smooth = new Float32Array(h);
  let maxE = 0;
  let totalE = 0;
  for (let y = 0; y < h; y += 1) {
    let sum = 0;
    let cnt = 0;
    const a = Math.max(0, y - smoothWin);
    const b = Math.min(h - 1, y + smoothWin);
    for (let yy = a; yy <= b; yy += 1) {
      sum += rowEnergy[yy];
      cnt += 1;
    }
    const v = sum / Math.max(1, cnt);
    smooth[y] = v;
    if (v > maxE) maxE = v;
    totalE += v;
  }

  if (maxE <= 1 || totalE <= 1) {
    return { suggestedLayout: 'grid_4x3_rhythm', detectedRows: 4, cropTopRatio: 0.04, cropBottomRatio: 0.94, hasFooter: false };
  }

  // Detect bottom printed footer strip separated by a clear horizontal gap in the bottom 18%
  // Guard: never mistake Row 4 (Rhythm II) of an edge-to-edge 4-row ECG for a footer!
  let footerStart = h;
  let hasFooter = false;
  const footSearchStart = Math.floor(h * 0.82);
  let gapStart = -1;
  for (let y = footSearchStart; y < h - 4; y += 1) {
    if (smooth[y] < maxE * 0.10) {
      if (gapStart < 0) gapStart = y;
    } else if (gapStart >= 0 && y - gapStart >= Math.max(4, Math.floor(h * 0.02))) {
      const rem = h - y;
      if (rem <= h * 0.12) {
        // Count how many full waveform bands already exist above gapStart
        let bandsAbove = 0;
        let inB = false;
        let bs = 0;
        for (let yy = Math.floor(h * 0.02); yy < gapStart; yy += 1) {
          if (smooth[yy] >= maxE * 0.18) {
            if (!inB) { inB = true; bs = yy; }
          } else if (inB) {
            if (yy - bs >= Math.max(6, Math.floor(h * 0.04))) bandsAbove += 1;
            inB = false;
          }
        }
        if (inB && gapStart - bs >= Math.max(6, Math.floor(h * 0.04))) bandsAbove += 1;
        if (bandsAbove >= 4 || rem <= h * 0.08) {
          footerStart = gapStart;
          hasFooter = true;
        }
      }
      gapStart = -1;
      break;
    } else {
      gapStart = -1;
    }
  }

  // 1. Primary: detect distinct active row bands above energy threshold
  const usableH = footerStart;
  const thresh = maxE * 0.18;
  const bands: Array<{ top: number; bot: number; energy: number }> = [];
  let inBand = false;
  let bStart = 0;
  let bEnergy = 0;
  const yStart = Math.floor(h * 0.02);
  for (let y = yStart; y < usableH; y += 1) {
    if (smooth[y] >= thresh) {
      if (!inBand) {
        inBand = true;
        bStart = y;
        bEnergy = 0;
      }
      bEnergy += smooth[y];
    } else if (inBand) {
      if (y - bStart >= Math.max(6, Math.floor(h * 0.04)) && bEnergy >= totalE * 0.025) {
        bands.push({ top: bStart, bot: y, energy: bEnergy });
      }
      inBand = false;
    }
  }
  if (inBand && usableH - bStart >= Math.max(6, Math.floor(h * 0.04)) && bEnergy >= totalE * 0.025) {
    bands.push({ top: bStart, bot: usableH, energy: bEnergy });
  }

  // 2. Secondary baseline-peak detector handles ECGs where tall V1-V3 R/S tips bridge adjacent rows
  const minPeakDist = Math.max(18, Math.floor(usableH * 0.105));
  const peakFloor = maxE * 0.34;
  const rawPeaks: Array<{ y: number; v: number }> = [];
  const winR = Math.max(4, Math.floor(usableH * 0.025));
  for (let y = yStart + 2; y < usableH - 2; y += 1) {
    const v = smooth[y];
    if (v < peakFloor) continue;
    let isMax = true;
    for (let k = Math.max(yStart, y - winR); k <= Math.min(usableH - 1, y + winR); k += 1) {
      if (smooth[k] > v) { isMax = false; break; }
    }
    if (!isMax) continue;
    if (rawPeaks.length === 0 || y - rawPeaks[rawPeaks.length - 1].y >= minPeakDist) {
      if (rawPeaks.length > 0) {
        let minBetween = v;
        for (let k = rawPeaks[rawPeaks.length - 1].y + 1; k < y; k += 1) {
          if (smooth[k] < minBetween) minBetween = smooth[k];
        }
        if (minBetween >= Math.min(rawPeaks[rawPeaks.length - 1].v, v) * 0.78) {
          if (v > rawPeaks[rawPeaks.length - 1].v) rawPeaks[rawPeaks.length - 1] = { y, v };
          continue;
        }
      }
      rawPeaks.push({ y, v });
    } else if (v > rawPeaks[rawPeaks.length - 1].v) {
      rawPeaks[rawPeaks.length - 1] = { y, v };
    }
  }

  // Trust cleanly separated row bands when >= 3 exist; only fall back to rawPeaks when tall QRS tips merge rows!
  const realRows = bands.length >= 3 ? bands.length : Math.max(bands.length, rawPeaks.length);
  const rowCenters: number[] =
    bands.length >= 3
      ? bands.map((b) => Math.round((b.top + b.bot) * 0.5))
      : rawPeaks.length >= 2
        ? rawPeaks.map((p) => p.y)
        : bands.map((b) => Math.round((b.top + b.bot) * 0.5));
  let estRowH = realRows >= 2 ? (usableH - Math.round(h * 0.04)) / realRows : usableH;
  if (rowCenters.length >= 2) {
    const diffs: number[] = [];
    for (let i = 1; i < rowCenters.length; i += 1) diffs.push(rowCenters[i] - rowCenters[i - 1]);
    diffs.sort((a, b) => a - b);
    const medDiff = diffs[Math.floor(diffs.length / 2)];
    if (medDiff >= h * 0.085 && medDiff <= h * 0.36) estRowH = medDiff;
  }
  const effectiveTop = rowCenters.length >= 2
    ? Math.max(0, rowCenters[0] - Math.round(estRowH * 0.56))
    : bands.length > 0
      ? Math.max(0, bands[0].top - Math.round(h * 0.06))
      : Math.round(h * 0.04);
  let lastActiveY = 0;
  for (let y = usableH - 1; y >= Math.floor(h * 0.70); y -= 1) {
    if (smooth[y] >= maxE * 0.15) { lastActiveY = y; break; }
  }
  const baseBot = rowCenters.length >= 2
    ? Math.min(usableH, rowCenters[rowCenters.length - 1] + Math.round(estRowH * 0.46))
    : bands.length > 0
      ? Math.min(usableH, bands[bands.length - 1].bot + Math.round(h * 0.05))
      : usableH;
  const effectiveBot = !hasFooter && lastActiveY >= Math.floor(h * 0.90)
    ? Math.min(h, Math.max(baseBot, lastActiveY + Math.round(h * 0.03)))
    : baseBot;
  const aspect = w / Math.max(1, h);
  const topR = clamp(effectiveTop / h, 0.01, 0.14);
  const botR = clamp(
    (hasFooter ? footerStart - h * 0.01 : effectiveBot) / h,
    0.72,
    !hasFooter && lastActiveY >= Math.floor(h * 0.90) ? 0.99 : 0.98
  );

  if (aspect >= 2.7 && realRows <= 1) {
    return { suggestedLayout: 'single', detectedRows: 1, cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
  }
  if (realRows >= 7) {
    return { suggestedLayout: 'grid_6x2_rhythm', detectedRows: 7, cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
  }
  if (realRows >= 6 && bands.length >= 6 && aspect < 1.55) {
    return { suggestedLayout: 'grid_4x3_3rhythm', detectedRows: 6, cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
  }
  if (realRows >= 4) {
    return { suggestedLayout: 'grid_4x3_rhythm', detectedRows: realRows, cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
  }
  if (realRows === 3) {
    return { suggestedLayout: 'grid_4x3', detectedRows: 3, cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
  }
  return { suggestedLayout: realRows <= 1 ? 'single' : 'grid_4x3', detectedRows: Math.max(1, realRows), cropTopRatio: topR, cropBottomRatio: botR, hasFooter };
}

/**
 * Downsampled 4x morphological closing (scale-adaptive shadow/glare removal)
 * followed by bilinear upsampling. Kernel scales with image resolution (~14 mm)
 * so wide convex STEMI ST domes and broad T-waves stay 100% intact.
 */
function buildDownsampledBgClose(gray: Uint8Array, w: number, h: number, kernelPxFull: number): Uint8Array {
  const ds = Math.max(2, Math.min(4, Math.floor(Math.min(w, h) / 60)));
  const dw = Math.max(8, Math.floor(w / ds));
  const dh = Math.max(8, Math.floor(h / ds));
  const small = new Uint8Array(dw * dh);

  for (let y = 0; y < dh; y += 1) {
    const sy0 = y * ds;
    const sy1 = Math.min(h, sy0 + ds);
    for (let x = 0; x < dw; x += 1) {
      const sx0 = x * ds;
      const sx1 = Math.min(w, sx0 + ds);
      let maxV = 0;
      for (let sy = sy0; sy < sy1; sy += 1) {
        const off = sy * w;
        for (let sx = sx0; sx < sx1; sx += 1) {
          const v = gray[off + sx];
          if (v > maxV) maxV = v;
        }
      }
      small[y * dw + x] = maxV;
    }
  }

  const r = Math.max(1, Math.min(6, Math.round(kernelPxFull / (ds * 2))));
  // Separable dilation (already max-pooled) then erosion for closing approximation
  const tmp = new Uint8Array(dw * dh);
  const dilated = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y += 1) {
    const rowOff = y * dw;
    for (let x = 0; x < dw; x += 1) {
      let mx = 0;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(dw - 1, x + r);
      for (let k = x0; k <= x1; k += 1) {
        const v = small[rowOff + k];
        if (v > mx) mx = v;
      }
      tmp[rowOff + x] = mx;
    }
  }
  for (let y = 0; y < dh; y += 1) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(dh - 1, y + r);
    for (let x = 0; x < dw; x += 1) {
      let mx = 0;
      for (let k = y0; k <= y1; k += 1) {
        const v = tmp[k * dw + x];
        if (v > mx) mx = v;
      }
      dilated[y * dw + x] = mx;
    }
  }
  // Erode
  for (let y = 0; y < dh; y += 1) {
    const rowOff = y * dw;
    for (let x = 0; x < dw; x += 1) {
      let mn = 255;
      const x0 = Math.max(0, x - r);
      const x1 = Math.min(dw - 1, x + r);
      for (let k = x0; k <= x1; k += 1) {
        const v = dilated[rowOff + k];
        if (v < mn) mn = v;
      }
      tmp[rowOff + x] = mn;
    }
  }
  const closedSmall = new Uint8Array(dw * dh);
  for (let y = 0; y < dh; y += 1) {
    const y0 = Math.max(0, y - r);
    const y1 = Math.min(dh - 1, y + r);
    for (let x = 0; x < dw; x += 1) {
      let mn = 255;
      for (let k = y0; k <= y1; k += 1) {
        const v = tmp[k * dw + x];
        if (v < mn) mn = v;
      }
      closedSmall[y * dw + x] = mn;
    }
  }

  // Bilinear upsample back to (w, h)
  const bg = new Uint8Array(w * h);
  const scaleX = (dw - 1) / Math.max(1, w - 1);
  const scaleY = (dh - 1) / Math.max(1, h - 1);
  for (let y = 0; y < h; y += 1) {
    const fy = y * scaleY;
    const y0 = Math.floor(fy);
    const y1 = Math.min(dh - 1, y0 + 1);
    const wy = fy - y0;
    const rowOut = y * w;
    for (let x = 0; x < w; x += 1) {
      const fx = x * scaleX;
      const x0 = Math.floor(fx);
      const x1 = Math.min(dw - 1, x0 + 1);
      const wx = fx - x0;
      const v00 = closedSmall[y0 * dw + x0];
      const v10 = closedSmall[y0 * dw + x1];
      const v01 = closedSmall[y1 * dw + x0];
      const v11 = closedSmall[y1 * dw + x1];
      const top = v00 + (v10 - v00) * wx;
      const bot = v01 + (v11 - v01) * wx;
      bg[rowOut + x] = Math.round(top + (bot - top) * wy);
    }
  }
  return bg;
}

/**
 * Pure-TS ink extraction & 2D grid profile builder from RGBA pixel array.
 * Handles pink/red/orange paper, green/cyan paper, and gray/B&W thermal paper
 * with scale-adaptive shadow removal and directional gray grid line suppression.
 */
export function extractInkAndGridProfilesFromRgba(
  rgba: Uint8ClampedArray | Uint8Array,
  w: number,
  h: number
): EcgInkExtraction {
  const n = w * h;
  const sampleStep = Math.max(1, Math.floor(n / 3600));
  const lumSamples: number[] = [];
  const redSamples: number[] = [];
  let pinkCnt = 0;
  let greenCnt = 0;
  let sCnt = 0;
  for (let pi = 0; pi < n; pi += sampleStep) {
    const p = pi * 4;
    const r = rgba[p];
    const g = rgba[p + 1];
    const b = rgba[p + 2];
    const lum = 0.299 * r + 0.587 * g + 0.114 * b;
    lumSamples.push(lum);
    redSamples.push(r);
    if (r - g > 12 && r > 130) pinkCnt += 1;
    if ((g - r > 14 || b - r > 14) && Math.max(g, b) > 130) greenCnt += 1;
    sCnt += 1;
  }
  lumSamples.sort((a, b) => a - b);
  redSamples.sort((a, b) => a - b);
  const bgLum = lumSamples.length > 4 ? clamp(lumSamples[Math.floor(lumSamples.length * 0.85)], 125, 250) : 215;
  const bgRed = redSamples.length > 4 ? clamp(redSamples[Math.floor(redSamples.length * 0.85)], 145, 252) : 235;
  const isPinkPaper = sCnt > 10 && pinkCnt / sCnt > 0.14;
  const isGreenPaper = !isPinkPaper && sCnt > 10 && greenCnt / sCnt > 0.14;
  const darkThresh = clamp(bgLum * 0.74, 92, 178);

  const gray = new Uint8Array(n);
  const redMask = new Uint8Array(n);
  let redAnnotCount = 0;
  let darkInkEstCount = 0;

  const gridColProfile = new Float32Array(w);
  const gridRowProfile = new Float32Array(h);
  const grayGridColProfile = new Float32Array(w);
  const grayGridRowProfile = new Float32Array(h);
  let colorGridEnergy = 0;

  for (let y = 0; y < h; y += 1) {
    const rowOff = y * w;
    let gRow = 0;
    let grayRow = 0;
    for (let x = 0; x < w; x += 1) {
      const idx = rowOff + x;
      const p = idx * 4;
      const r = rgba[p];
      const g = rgba[p + 1];
      const b = rgba[p + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);

      const isRedPinkGrid = r - g > 14 && r - b > 10 && lum > 68;
      const isGreenCyanGrid = (g - r > 16 || b - r > 18) && lum > 80;
      // Vivid red teaching arrows / markers (e.g. rgb ~ 193,32,38) are masked EVEN on pink ECG paper
      const isVividRedOnPink = isPinkPaper && r - g > 82 && r - b > 72 && r > 120 && g < 95 && b < 95;
      const isRedAnnot = (!isPinkPaper && r - g > 44 && r - b > 38 && r > 105) || isVividRedOnPink;
      if (isRedAnnot) {
        redMask[idx] = 1;
        redAnnotCount += 1;
      }
      if (lum < darkThresh) darkInkEstCount += 1;

      if (isRedPinkGrid) {
        const redExc = r - (g + b) * 0.5;
        if (redExc > 10) {
          gridColProfile[x] += redExc;
          gRow += redExc;
          colorGridEnergy += redExc;
        }
      } else if (isGreenCyanGrid) {
        const gcExc = Math.max(g - r, b - r);
        if (gcExc > 12) {
          gridColProfile[x] += gcExc;
          gRow += gcExc;
          colorGridEnergy += gcExc;
        }
      } else if (lum >= darkThresh && lum < bgLum - 6 && sat < 36) {
        const faint = Math.min(65, bgLum - lum);
        grayGridColProfile[x] += faint;
        grayRow += faint;
      }

      // Color-blind grid suppression channel:
      // Suppress JPEG-compressed dark pink major grid lines (chromatic pink with R > 140) while preserving thin achromatic black/gray R-peaks!
      if (isPinkPaper) {
        const isDarkBrownPinkGridPx = r - g > 20 && r - b > 16 && r > 92 && lum > 58 && !isVividRedOnPink;
        const isPinkGridPx = (r - g > 15 && r - b > 11 && r > 140 && g > 75 && lum > 95 && !isVividRedOnPink) || isDarkBrownPinkGridPx;
        if (isPinkGridPx) {
          gray[idx] = Math.round(Math.max(r, bgRed - 4));
        } else if (sat < 45 && lum < bgLum - 18) {
          gray[idx] = Math.round(Math.min(r, lum));
        } else {
          gray[idx] = r;
        }
      } else {
        gray[idx] = isGreenPaper ? Math.max(g, b) : Math.round(lum);
      }
    }
    gridRowProfile[y] = gRow;
    grayGridRowProfile[y] = grayRow;
  }

  // Only suppress red/orange markings if sparse (< 5.5% of ink) so red/orange ECG waveforms are preserved!
  const applyRedMask = redAnnotCount > 0 && redAnnotCount < Math.max(24, darkInkEstCount * 0.055);

  const kernelFull = Math.max(15, Math.min(55, Math.round(Math.min(w, h) * 0.08)));
  const bg = buildDownsampledBgClose(gray, w, h, kernelFull);

  const ink = new Float32Array(n);
  const useGrayGrid = colorGridEnergy < n * 0.22;

  for (let i = 0; i < n; i += 1) {
    if (applyRedMask && redMask[i]) {
      ink[i] = 0;
      continue;
    }
    const diff = bg[i] - gray[i];
    // Adaptive noise floor: suppress faint pink JPEG residuals and gray grid lines cleanly
    const floor = useGrayGrid ? 24 : isPinkPaper ? 16 : 12;
    ink[i] = diff > floor ? clamp((diff - floor) * 3.1, 0, 255) : 0;
  }

  // v3.4.1: Suppress long straight uniform horizontal/vertical faint grid lines on both gray and pink/brown grid paper
  if ((useGrayGrid || isPinkPaper) && w >= 40 && h >= 40) {
    const hWin = Math.max(12, Math.min(40, Math.round(w / 18)));
    const vWin = Math.max(10, Math.min(30, Math.round(h / 18)));
    const rowDarkFrac = new Float32Array(h);
    const colDarkFrac = new Float32Array(w);
    for (let y = 0; y < h; y += 1) {
      let c = 0;
      const off = y * w;
      for (let x = 0; x < w; x += 1) if (ink[off + x] > 18 && ink[off + x] < 145) c += 1;
      rowDarkFrac[y] = c / w;
    }
    for (let x = 0; x < w; x += 1) {
      let c = 0;
      for (let y = 0; y < h; y += 1) if (ink[y * w + x] > 18 && ink[y * w + x] < 145) c += 1;
      colDarkFrac[x] = c / h;
    }
    for (let y = 0; y < h; y += 1) {
      const isHorizGrid = rowDarkFrac[y] > 0.55;
      const off = y * w;
      for (let x = 0; x < w; x += 1) {
        const isVertGrid = colDarkFrac[x] > 0.55;
        if ((isHorizGrid || isVertGrid) && ink[off + x] < 150) {
          ink[off + x] *= 0.22;
        }
      }
    }
    void hWin;
    void vWin;
  }

  const rowEnergy = new Float32Array(h);
  const marginX = Math.max(2, Math.round(w * 0.03));
  for (let y = 0; y < h; y += 1) {
    const off = y * w;
    let sum = 0;
    for (let x = marginX; x < w - marginX; x += 1) {
      const v = ink[off + x];
      if (v > 24) sum += v;
    }
    rowEnergy[y] = sum;
  }

  return {
    ink,
    rowEnergy,
    gridColProfile: useGrayGrid ? grayGridColProfile : gridColProfile,
    gridRowProfile: useGrayGrid ? grayGridRowProfile : gridRowProfile,
    isPinkPaper,
    isGreenPaper,
    useGrayGrid
  };
}

/**
 * Pure-TS Connected-Components Surgical Label & Dust Eraser.
 * NEVER deletes tall thin vertical QRS spikes (compH/compW >= 2.2 or narrow tall vertical strokes).
 */
export function suppressDisconnectedLabels(
  colInk: Float32Array,
  w: number,
  states: number,
  baseState: number,
  pxPerMmX: number = 4,
  pxPerMmY: number = 4
): void {
  const total = w * states;
  const visited = new Uint8Array(total);
  const queue = new Int32Array(Math.min(total, 16384));
  const distThresh = Math.max(4.5, states * 0.14);
  const maxTextW = Math.max(20, Math.round(w * 0.10));
  const minSpikeH = Math.max(6, Math.round(pxPerMmY * 2.2));
  const maxSpikeW = Math.max(4, Math.round(pxPerMmX * 1.1));

  for (let x0 = 0; x0 < w; x0 += 1) {
    const xOff0 = x0 * states;
    for (let s0 = 0; s0 < states; s0 += 1) {
      const startIdx = xOff0 + s0;
      if (visited[startIdx] || colInk[startIdx] <= 26) continue;

      let head = 0;
      let tail = 0;
      queue[tail++] = startIdx;
      visited[startIdx] = 1;

      let minX = x0;
      let maxX = x0;
      let minS = s0;
      let maxS = s0;
      let sumS = 0;
      let area = 0;
      const compPixels: number[] = [];

      while (head < tail) {
        const cur = queue[head++];
        const cx = Math.floor(cur / states);
        const cs = cur - cx * states;
        if (cx < minX) minX = cx;
        if (cx > maxX) maxX = cx;
        if (cs < minS) minS = cs;
        if (cs > maxS) maxS = cs;
        sumS += cs;
        area += 1;
        if (compPixels.length < 4096) compPixels.push(cur);

        for (let dx = -1; dx <= 1; dx += 1) {
          const nx = cx + dx;
          if (nx < 0 || nx >= w) continue;
          const nOff = nx * states;
          for (let ds = -1; ds <= 1; ds += 1) {
            if (dx === 0 && ds === 0) continue;
            const ns = cs + ds;
            if (ns < 0 || ns >= states) continue;
            const nIdx = nOff + ns;
            if (!visited[nIdx] && colInk[nIdx] > 26) {
              visited[nIdx] = 1;
              if (tail < queue.length) queue[tail++] = nIdx;
            }
          }
        }
      }

      const compW = maxX - minX + 1;
      const compH = maxS - minS + 1;
      const cy = sumS / Math.max(1, area);
      const distFromBase = Math.abs(cy - baseState);
      const touchesBaseline = minS <= baseState + 2.5 && maxS >= baseState - 2.5;
      const looksLikeQrsSpike =
        (compH >= minSpikeH && compW <= maxSpikeW) || compH / Math.max(1, compW) >= 2.2;

      if (looksLikeQrsSpike || touchesBaseline) continue;

      const isIsolatedDust = area <= 4 && distFromBase >= 3.0;
      const isCompactTextBlock = distFromBase >= distThresh && compW <= maxTextW && compPixels.length < 4096;
      if (isIsolatedDust || isCompactTextBlock) {
        for (const pIdx of compPixels) colInk[pIdx] = 0;
      }
    }
  }
}

/**
 * Estimates fine tilt angle (-8..+8 deg) by maximizing horizontal projection variance
 * of non-background ink/grid rows. Lightweight 1-pass sweep on downsampled image.
 */
export function estimateAutoDeskewDeg(
  rowSourceInk: Float32Array,
  w: number,
  h: number
): number {
  if (w < 80 || h < 60) return 0;
  const stepX = Math.max(2, Math.floor(w / 140));
  const stepY = Math.max(2, Math.floor(h / 100));
  let bestDeg = 0;
  let bestVar = -1;
  let zeroVar = 0;
  const hist = new Float64Array(h);

  for (let deg = -8; deg <= 8; deg += 0.5) {
    hist.fill(0);
    const rad = (deg * Math.PI) / 180;
    const tanA = Math.tan(rad);
    const cx = w * 0.5;
    for (let y = 0; y < h; y += stepY) {
      const off = y * w;
      for (let x = 0; x < w; x += stepX) {
        const v = rowSourceInk[off + x];
        if (v < 28) continue;
        const ry = Math.round(y + (x - cx) * tanA);
        if (ry >= 0 && ry < h) hist[ry] += v;
      }
    }
    let sum = 0;
    let sumSq = 0;
    for (let y = 0; y < h; y += 1) {
      const v = hist[y];
      sum += v;
      sumSq += v * v;
    }
    const mean = sum / h;
    const variance = sumSq / h - mean * mean;
    if (deg === 0) zeroVar = variance;
    if (variance > bestVar) {
      bestVar = variance;
      bestDeg = deg;
    }
  }

  return bestVar > zeroVar * 1.06 && Math.abs(bestDeg) >= 0.5 ? bestDeg : 0;
}

export interface EcgViterbiTraceResult {
  rawY: Float32Array;
  upperEnvY: Float32Array;
  lowerEnvY: Float32Array;
  traceState: Int32Array;
  clippedEdge: boolean;
  activeCols: number;
  baseState: number;
}

/**
 * 240-State Viterbi DP Continuous Waveform Tracker with Vertical Ink Envelope Peak-Tip Refinement
 * and crop-band-relative clipped-edge detection.
 */
export function trackWaveformViterbi(
  ink: Float32Array,
  w: number,
  h: number,
  bandTop: number,
  bandBottom: number,
  pxPerMmX: number,
  pxPerMmY: number,
  runLabelSuppressor: boolean = true
): EcgViterbiTraceResult {
  const safeTop = clamp(Math.floor(bandTop), 0, Math.max(0, h - 10));
  const safeBot = clamp(Math.floor(bandBottom), safeTop + 8, h - 1);
  const actualBandH = safeBot - safeTop + 1;
  const states = Math.min(actualBandH, 240);
  const stateToY = new Float32Array(states);
  for (let s = 0; s < states; s += 1) {
    stateToY[s] = safeTop + (s / Math.max(1, states - 1)) * (actualBandH - 1);
  }

  const colInk = new Float32Array(w * states);
  let activeCols = 0;
  for (let x = 0; x < w; x += 1) {
    let colMax = 0;
    const xOff = x * states;
    for (let s = 0; s < states; s += 1) {
      const yCenter = clamp(Math.round(stateToY[s]), safeTop, safeBot);
      const yPrev = Math.max(safeTop, yCenter - 1);
      const yNext = Math.min(safeBot, yCenter + 1);
      const v = Math.max(ink[yCenter * w + x], 0.65 * Math.max(ink[yPrev * w + x], ink[yNext * w + x]));
      colInk[xOff + s] = v;
      if (v > colMax) colMax = v;
    }
    if (colMax > 26) activeCols += 1;
  }

  // Estimate dominant continuous baseline state inside band
  const bestStates: number[] = [];
  for (let x = 0; x < w; x += 1) {
    const xOff = x * states;
    let bS = -1;
    let bV = 22;
    for (let s = 0; s < states; s += 1) {
      const v = colInk[xOff + s];
      if (v > bV) {
        bV = v;
        bS = s;
      }
    }
    if (bS >= 0) bestStates.push(bS);
  }
  bestStates.sort((a, b) => a - b);
  const baseState = bestStates.length > 2 ? bestStates[Math.floor(bestStates.length / 2)] : states / 2;

  if (runLabelSuppressor) {
    suppressDisconnectedLabels(colInk, w, states, baseState, pxPerMmX, pxPerMmY);
  }

  const dpPrev = new Float32Array(states);
  const dpCurr = new Float32Array(states);
  const backPtr = new Int16Array(w * states);

  for (let s = 0; s < states; s += 1) {
    dpPrev[s] = colInk[s] - 0.45 * Math.abs(s - baseState);
  }

  const maxJump = Math.min(64, Math.max(20, Math.round(states * 0.58)));
  const jumpPenalty = 0.65;
  const blankStepPenalty = 3.8;

  for (let x = 1; x < w; x += 1) {
    const xOff = x * states;
    let colHasInk = false;
    for (let s = 0; s < states; s += 1) {
      if (colInk[xOff + s] > 20) {
        colHasInk = true;
        break;
      }
    }
    const pen = colHasInk ? jumpPenalty : blankStepPenalty;

    for (let s = 0; s < states; s += 1) {
      const emit = colInk[xOff + s] - 0.05 * Math.abs(s - baseState);
      const pStart = Math.max(0, s - maxJump);
      const pEnd = Math.min(states - 1, s + maxJump);
      let bestVal = -1e12;
      let bestPrev = s;
      for (let p = pStart; p <= pEnd; p += 1) {
        const diff = Math.abs(s - p);
        const jumpCost = diff <= 6 ? pen * diff : pen * 6 + 0.11 * (diff - 6);
        const cost = dpPrev[p] - jumpCost;
        if (cost > bestVal) {
          bestVal = cost;
          bestPrev = p;
        }
      }
      dpCurr[s] = bestVal + emit;
      backPtr[xOff + s] = bestPrev;
    }
    dpPrev.set(dpCurr);
  }

  let bestEndState = 0;
  let bestEndScore = dpPrev[0];
  for (let s = 1; s < states; s += 1) {
    if (dpPrev[s] > bestEndScore) {
      bestEndScore = dpPrev[s];
      bestEndState = s;
    }
  }

  const rawY = new Float32Array(w);
  const upperEnvY = new Float32Array(w);
  const lowerEnvY = new Float32Array(w);
  const traceState = new Int32Array(w);

  let curS = bestEndState;
  let edgeClippedCols = 0;
  const bandMargin = Math.max(2.5, actualBandH * 0.025);

  for (let x = w - 1; x >= 0; x -= 1) {
    traceState[x] = curS;
    const yVal = stateToY[curS];
    rawY[x] = yVal;

    // Crop-band-relative edge clipping check (fixed from whole-image check!)
    if (yVal <= safeTop + bandMargin || yVal >= safeBot - bandMargin) {
      edgeClippedCols += 1;
    }

    // Vertical Ink Envelope Peak-Tip Refinement: walk upward & downward along continuous ink stroke at column x
    const yc = clamp(Math.round(yVal), safeTop, safeBot);
    let topTip = yc;
    let botTip = yc;
    if (ink[yc * w + x] > 24 || (yc > safeTop && ink[(yc - 1) * w + x] > 24) || (yc < safeBot && ink[(yc + 1) * w + x] > 24)) {
      let gap = 0;
      for (let yy = yc - 1; yy >= safeTop; yy -= 1) {
        if (ink[yy * w + x] > 24) {
          topTip = yy;
          gap = 0;
        } else {
          gap += 1;
          if (gap > 1) break;
        }
      }
      gap = 0;
      for (let yy = yc + 1; yy <= safeBot; yy += 1) {
        if (ink[yy * w + x] > 24) {
          botTip = yy;
          gap = 0;
        } else {
          gap += 1;
          if (gap > 1) break;
        }
      }
    }
    upperEnvY[x] = topTip;
    lowerEnvY[x] = botTip;

    if (x > 0) curS = backPtr[x * states + curS];
  }

  return {
    rawY,
    upperEnvY,
    lowerEnvY,
    traceState,
    clippedEdge: edgeClippedCols / Math.max(1, w) >= 0.14,
    activeCols,
    baseState
  };
}

/**
 * Pure DSP Physiological Analysis from Extracted Column Trace y(x).
 * Exact same math mirrored in Kotlin EcgSignalDsp.kt.
 */
export function analyzeSignalFromTrace(params: {
  rawY: Float32Array;
  upperEnvY: Float32Array;
  lowerEnvY: Float32Array;
  bandTop: number;
  bandBottom: number;
  pxPerMmX: number;
  pxPerMmY: number;
  paperSpeedMmPerSec: number;
  gridCalibrated: boolean;
  grid2DLocked: boolean;
  clippedEdge: boolean;
  activeCols: number;
  leadNameHint?: string;
}): EcgDspSignalOutput {
  const {
    rawY,
    upperEnvY,
    lowerEnvY,
    pxPerMmX: rawPxMmX,
    pxPerMmY: rawPxMmY,
    gridCalibrated,
    grid2DLocked,
    clippedEdge,
    activeCols,
    leadNameHint
  } = params;
  const w = rawY.length;
  const safeSpeed = clamp(params.paperSpeedMmPerSec || 25, 10, 50);
  const pxPerMmX = Math.max(0.5, rawPxMmX);
  const pxPerMmY = Math.max(0.5, rawPxMmY);
  const widthMm = clamp(w / pxPerMmX, 20, 420);
  const durationSec = clamp(widthMm / safeSpeed, 0.8, 18);
  const msPerMm = 1000 / safeSpeed;
  const msPerPx = msPerMm / pxPerMmX;

  if (w < 24 || activeCols < w * 0.10) {
    return makeErrorDsp('No clear ECG waveform detected. Adjust Crop or Tilt to isolate one lead.', widthMm, durationSec, safeSpeed);
  }

  // Merge sharp vertical ink envelope tips into trace (pick extreme farther from local baseline estimate)
  const sortedRaw = Array.from(rawY).sort((a, b) => a - b);
  const globalBaseY = sortedRaw[Math.floor(sortedRaw.length * 0.5)] || rawY[0];
  const tipY = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    const upDist = Math.abs(upperEnvY[x] - globalBaseY);
    const dnDist = Math.abs(lowerEnvY[x] - globalBaseY);
    const envExtreme = upDist >= dnDist ? upperEnvY[x] : lowerEnvY[x];
    // Trust continuous vertical ink span only if sharper than rawY (recovers full R/S apex without pulling noise!)
    if (Math.abs(envExtreme - globalBaseY) > Math.abs(rawY[x] - globalBaseY) + 0.8 && Math.abs(envExtreme - rawY[x]) <= Math.max(6, pxPerMmY * 9)) {
      tipY[x] = envExtreme;
    } else {
      tipY[x] = rawY[x];
    }
  }

  // Peak-preserving 3-point impulse denoiser
  const medY = new Float32Array(w);
  medY[0] = tipY[0];
  medY[w - 1] = tipY[w - 1];
  for (let x = 1; x < w - 1; x += 1) {
    const a = tipY[x - 1];
    const b = tipY[x];
    const c = tipY[x + 1];
    const localMed = Math.max(Math.min(a, b), Math.min(Math.max(a, b), c));
    // Preserve real sharp peaks that are consistent with vertical ink envelope
    const envSupports = Math.abs(b - upperEnvY[x]) < 1.5 || Math.abs(b - lowerEnvY[x]) < 1.5;
    medY[x] = envSupports && Math.abs(b - localMed) >= 1.8 ? b : localMed;
  }

  const smoothY = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    const a = Math.max(0, x - 1);
    const b = Math.min(w - 1, x + 1);
    const sharpPeak = Math.abs(medY[x] - medY[a]) >= 2.0 || Math.abs(medY[x] - medY[b]) >= 2.0;
    smoothY[x] = sharpPeak ? medY[x] : (medY[a] + 2 * medY[x] + medY[b]) * 0.25;
  }

  // Stage 1 Baseline Wander Removal: WIDE ~1.05s sliding median (never pulls toward slow T-waves or STEMI ST domes!)
  const stage1Radius = Math.max(18, Math.min(Math.floor(w * 0.48), Math.round(0.525 * safeSpeed * pxPerMmX)));
  const stepMed = Math.max(1, Math.floor((stage1Radius * 2) / 90));
  const baseline1 = new Float32Array(w);
  const buf: number[] = [];
  for (let x = 0; x < w; x += 1) {
    buf.length = 0;
    const s = Math.max(0, x - stage1Radius);
    const e = Math.min(w - 1, x + stage1Radius);
    for (let k = s; k <= e; k += stepMed) buf.push(smoothY[k]);
    buf.sort((a, b) => a - b);
    baseline1[x] = buf[Math.floor(buf.length / 2)] ?? smoothY[x];
  }

  const signalPx = new Float32Array(w);
  for (let x = 0; x < w; x += 1) signalPx[x] = baseline1[x] - smoothY[x];

  // Vertical calibration (grid locked -> preserve true mV; fallback only if grid unlocked or wildly distorted)
  const sortedSig = Array.from(signalPx).sort((a, b) => a - b);
  const p02 = sortedSig[Math.floor(w * 0.02)] ?? 0;
  const p98 = sortedSig[Math.floor(w * 0.98)] ?? 0;
  const p2pPx = Math.max(4, p98 - p02);
  const rawP2pMm = p2pPx / pxPerMmY;
  const verticalPxPerMm =
    grid2DLocked && rawP2pMm >= 1.8 && rawP2pMm <= 36
      ? pxPerMmY
      : gridCalibrated && rawP2pMm >= 2.2 && rawP2pMm <= 30
        ? pxPerMmY
        : rawP2pMm >= 4.0 && rawP2pMm <= 22
          ? pxPerMmY
          : p2pPx / 13.5;

  const signalMmRaw = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    signalMmRaw[x] = clamp(signalPx[x] / verticalPxPerMm, -28, 35);
  }
  // Boundary & Label Guard: suppress printed lead-label text spikes (e.g. 'I', 'V1'..'V6') on left 5.5%
  // AND vertical column divider spikes on right 5.0% of multi-lead cells so axis & RVH are never corrupted.
  if (leadNameHint && leadNameHint !== 'Rhythm II' && w >= 60) {
    const leftGuardCols = Math.min(Math.round(w * 0.055), Math.round(0.14 * safeSpeed * pxPerMmX));
    const rightGuardCols = Math.min(Math.round(w * 0.050), Math.round(0.13 * safeSpeed * pxPerMmX));
    for (let x = 0; x < leftGuardCols; x += 1) {
      if (Math.abs(signalMmRaw[x]) > 3.5) {
        signalMmRaw[x] *= 0.18;
      }
    }
    for (let x = Math.max(leftGuardCols, w - rightGuardCols); x < w; x += 1) {
      if (Math.abs(signalMmRaw[x]) > 3.5) {
        signalMmRaw[x] *= 0.18;
      }
    }
  }

  // True Rectangular Calibration Pulse Detector (Left & Right edges — works on 12-lead AND single-lead strips!)
  // Uses median + MAD/IQR flatness so noisy/stepped 10mm x 5mm calibration boxes are always masked and never trigger R-Peak #1.
  const detectCalPulse = (startX: number, endX: number, isRightEdge: boolean): { found: boolean; xMin: number; xMax: number; heightMm: number } => {
    const minW = Math.max(3, Math.round(0.065 * safeSpeed * pxPerMmX)); // handles 2.5-5 mm boxes at 25 & 50 mm/s
    const maxW = Math.max(minW + 4, Math.round(0.42 * safeSpeed * pxPerMmX)); // handles wide/10 mm boxes
    const stepSpan = Math.max(1, Math.min(3, Math.round(0.035 * safeSpeed * pxPerMmX)));
    let best = { found: false, xMin: -1, xMax: -1, heightMm: 0 };
    let runStart = -1;
    const scanStart = Math.max(1, startX);
    const scanEnd = Math.min(w - 1, endX);
    for (let x = scanStart; x <= scanEnd + 1; x += 1) {
      const v = x <= scanEnd ? signalMmRaw[x] : 0;
      if (v >= 2.8) {
        if (runStart < 0) runStart = x;
      } else if (runStart >= 0) {
        const len = x - runStart;
        if (len >= minW && len <= maxW) {
          const innerStart = runStart + Math.max(1, Math.floor(len * 0.18));
          const innerEnd = x - Math.max(1, Math.ceil(len * 0.18));
          const plat: number[] = [];
          for (let k = innerStart; k < innerEnd; k += 1) plat.push(signalMmRaw[k]);
          if (plat.length >= 3) {
            const pMed = medianOf(plat);
            const absDevs = plat.map((pv) => Math.abs(pv - pMed)).sort((a, b) => a - b);
            const mad = absDevs[Math.floor(absDevs.length * 0.5)] ?? 0;
            const p85Dev = absDevs[Math.min(absDevs.length - 1, Math.floor(absDevs.length * 0.85))] ?? 0;
            const leftLow = runStart >= 2 ? Math.min(signalMmRaw[runStart - 1], signalMmRaw[Math.max(0, runStart - 2)]) : 0;
            const atRightBoundary = isRightEdge && x >= w - 2;
            const rightLow = atRightBoundary ? 0 : (x < w - 1 ? Math.min(signalMmRaw[x], signalMmRaw[Math.min(w - 1, x + 1)]) : 0);
            // Require true rectangular flat top AND sharp vertical rising/falling edges (rejects rounded T-waves & ST domes!)
            const riseIn = Math.max(signalMmRaw[Math.min(x - 1, runStart + stepSpan - 1)], signalMmRaw[Math.min(x - 1, runStart + stepSpan)]);
            const fallIn = Math.max(signalMmRaw[Math.max(runStart, x - stepSpan)], signalMmRaw[Math.max(runStart, x - stepSpan - 1)]);
            const sharpLeft = runStart < 2 || (riseIn - leftLow) >= Math.max(2.6, pMed * 0.58);
            const sharpRight = atRightBoundary || (fallIn - rightLow) >= Math.max(2.6, pMed * 0.58);
            const flatOk = mad <= Math.max(0.45, pMed * 0.08) && p85Dev <= Math.max(0.85, pMed * 0.14);
            if (flatOk && sharpLeft && sharpRight && pMed >= 3.5 && pMed - leftLow >= 2.8 && (atRightBoundary || pMed - rightLow >= 2.8)) {
              best = { found: true, xMin: runStart, xMax: Math.min(w - 1, x - 1), heightMm: pMed };
              break;
            }
          }
        }
        runStart = -1;
      }
    }
    return best;
  };

  let calPulseEndCol = 0;
  let trimRight = w;
  let detectedGainMmPerMv = 10;

  const isShortLeadCellForCal = w / Math.max(1, safeSpeed * pxPerMmX) <= 4.0;
  const allowLeftCal =
    !isShortLeadCellForCal ||
    !leadNameHint ||
    leadNameHint === 'Rhythm II' ||
    leadNameHint === 'I' ||
    leadNameHint === 'II' ||
    leadNameHint === 'III' ||
    leadNameHint === 'aVR' ||
    leadNameHint === 'aVL' ||
    leadNameHint === 'aVF';
  const allowRightCal =
    !isShortLeadCellForCal ||
    !leadNameHint ||
    leadNameHint === 'Rhythm II' ||
    leadNameHint === 'V4' ||
    leadNameHint === 'V5' ||
    leadNameHint === 'V6';

  const leftScanEnd = Math.min(Math.floor(w * 0.24), Math.round(18 * pxPerMmX));
  const leftPulse = allowLeftCal ? detectCalPulse(0, leftScanEnd, false) : { found: false, xMin: -1, xMax: -1, heightMm: 0 };
  if (leftPulse.found) {
    calPulseEndCol = Math.min(Math.floor(w * 0.28), leftPulse.xMax + Math.max(2, Math.round(0.06 * safeSpeed * pxPerMmX)));
    if (leftPulse.heightMm >= 4.0 && leftPulse.heightMm <= 6.2) detectedGainMmPerMv = 5;
    else if (leftPulse.heightMm >= 17.0 && leftPulse.heightMm <= 23.0) detectedGainMmPerMv = 20;
    else detectedGainMmPerMv = 10;
  }

  const rightScanStart = Math.max(calPulseEndCol + Math.round(10 * pxPerMmX), w - Math.min(Math.floor(w * 0.24), Math.round(18 * pxPerMmX)));
  const rightPulse = allowRightCal ? detectCalPulse(rightScanStart, w - 1, true) : { found: false, xMin: -1, xMax: -1, heightMm: 0 };
  if (rightPulse.found) {
    trimRight = Math.max(calPulseEndCol + 16, rightPulse.xMin - Math.max(2, Math.round(0.06 * safeSpeed * pxPerMmX)));
    if (!leftPulse.found) {
      if (rightPulse.heightMm >= 4.0 && rightPulse.heightMm <= 6.2) detectedGainMmPerMv = 5;
      else if (rightPulse.heightMm >= 17.0 && rightPulse.heightMm <= 23.0) detectedGainMmPerMv = 20;
    }
  }

  // Normalize voltage to standard 10 mm/mV if 5 mm/mV or 20 mm/mV gain pulse confirmed
  const gainScale = detectedGainMmPerMv === 5 ? 2.0 : detectedGainMmPerMv === 20 ? 0.5 : 1.0;
  let signalMm = new Float32Array(w);
  for (let x = 0; x < w; x += 1) {
    if ((leftPulse.found && x < calPulseEndCol) || (rightPulse.found && x >= trimRight)) {
      signalMm[x] = 0;
    } else {
      signalMm[x] = clamp(signalMmRaw[x] * gainScale, -28, 35);
    }
  }

  // Pan-Tompkins++ Steep-Slope QRS Energy Detector
  const diffSpan = Math.max(1, Math.min(3, Math.round(0.014 * safeSpeed * pxPerMmX)));
  const diffSq = new Float32Array(w);
  for (let x = diffSpan; x < w - diffSpan; x += 1) {
    const d = (signalMm[x + diffSpan] - signalMm[x - diffSpan]) / (2 * diffSpan);
    diffSq[x] = d * d;
  }
  const intWin = Math.max(3, Math.round(0.095 * safeSpeed * pxPerMmX));
  const integrated = new Float32Array(w);
  let runSum = 0;
  for (let x = 0; x < w; x += 1) {
    runSum += diffSq[x];
    if (x >= intWin) runSum -= diffSq[x - intWin];
    integrated[x] = runSum / intWin;
  }

  // Cell boundary guard: ignore left 11% (lead labels like I, II, III, V1..V6) and right 7% (dividers / right cal pulse) on short 2.5s lead cells
  const isShortLeadCell = w / Math.max(1, safeSpeed * pxPerMmX) <= 4.0;
  const leftMarginCol = isShortLeadCell ? Math.round(w * 0.11) : 0;
  const rightMarginCol = isShortLeadCell ? Math.round(w * 0.07) : 0;
  const activeStart = Math.min(Math.max(calPulseEndCol, leftMarginCol), Math.max(0, trimRight - 2));
  const activeEnd = Math.max(activeStart + 2, Math.min(trimRight, w - rightMarginCol));
  let maxInt = 0;
  const activeIntVals: number[] = [];
  for (let x = activeStart; x < activeEnd; x += 1) {
    const v = integrated[x];
    if (v > maxInt) maxInt = v;
    activeIntVals.push(v);
  }
  activeIntVals.sort((a, b) => a - b);
  const p75 = activeIntVals[Math.floor(activeIntVals.length * 0.75)] ?? 0;
  const p95Int = activeIntVals[Math.floor(activeIntVals.length * 0.95)] ?? maxInt;
  const p98Int = activeIntVals[Math.floor(activeIntVals.length * 0.98)] ?? maxInt;
  const robustPeak = Math.max(p95Int, p98Int * 0.92);
  const threshold = Math.max(0.016, p75 + (robustPeak - p75) * 0.22);

  const minPeakDistPx = Math.max(8, Math.round(0.20 * safeSpeed * pxPerMmX)); // 200 ms refractory period
  const tWaveWindowPx = Math.round(0.38 * safeSpeed * pxPerMmX); // 380 ms T-wave discrimination window

  interface CandPeak { x: number; signedVal: number; absVal: number; energy: number }
  const rawCands: CandPeak[] = [];
  let xi = activeStart;
  while (xi < activeEnd) {
    if (integrated[xi] > threshold) {
      const s = Math.max(activeStart, xi - intWin);
      const e = Math.min(activeEnd - 1, xi + Math.round(intWin * 1.4));
      let bestX = xi;
      let bestAbs = Math.abs(signalMm[xi]);
      let bestEn = integrated[xi];
      for (let k = s; k <= e; k += 1) {
        if (integrated[k] > bestEn) bestEn = integrated[k];
        const a = Math.abs(signalMm[k]);
        if (a > bestAbs) {
          bestAbs = a;
          bestX = k;
        }
      }
      if (bestAbs >= 1.1) {
        const cand: CandPeak = { x: bestX, signedVal: signalMm[bestX], absVal: bestAbs, energy: bestEn };
        if (rawCands.length === 0 || bestX - rawCands[rawCands.length - 1].x >= minPeakDistPx) {
          rawCands.push(cand);
        } else {
          const prev = rawCands[rawCands.length - 1];
          if (cand.energy > prev.energy * 1.15 || (Math.abs(cand.energy - prev.energy) <= prev.energy * 0.15 && cand.absVal > prev.absVal)) {
            rawCands[rawCands.length - 1] = cand;
          }
        }
      }
      xi = e + 1;
    } else {
      xi += 1;
    }
  }

  // T-wave discrimination & amplitude consistency filter
  let dominantPolarity = 1;
  if (rawCands.length > 0) {
    let posSum = 0;
    let negSum = 0;
    for (const c of rawCands) {
      if (c.signedVal >= 0) posSum += c.absVal;
      else negSum += c.absVal;
    }
    dominantPolarity = posSum >= negSum ? 1 : -1;
  }

  const peakObjs: CandPeak[] = [];
  for (const c of rawCands) {
    if (peakObjs.length > 0) {
      const prev = peakObjs[peakObjs.length - 1];
      const dtPx = c.x - prev.x;
      // Reject T-wave double counting: < 380 ms after strong R, much lower slope energy
      if (dtPx < tWaveWindowPx && c.energy < prev.energy * 0.46 && c.absVal < prev.absVal * 0.78) {
        continue;
      }
      // If candidate is right after a smaller false trigger, replace with stronger true R
      if (dtPx < tWaveWindowPx && prev.energy < c.energy * 0.42 && prev.absVal < c.absVal * 0.75) {
        peakObjs[peakObjs.length - 1] = c;
        continue;
      }
    }
    peakObjs.push(c);
  }

  // Defense-in-depth: reject flat-top calibration boxes (10mm x 5mm) sitting in outer strip edges
  // so a calibration pulse is NEVER counted as R-Peak #1 (false AFib on regular P-mitrale strips).
  const isCalBoxPeak = (x: number): boolean => {
    const relPos = (x - activeStart) / Math.max(1, activeEnd - activeStart);
    if (relPos > 0.16 && relPos < 0.86) return false;
    const pkVal = signalMm[x];
    const pkAbs = Math.abs(pkVal);
    if (pkAbs < 4.0) return false;
    const sgn = pkVal >= 0 ? 1 : -1;
    const tol = Math.max(0.85, pkAbs * 0.14);
    let lEdge = x;
    while (lEdge > activeStart && Math.abs(signalMm[lEdge - 1] - pkVal) <= tol) lEdge -= 1;
    let rEdge = x;
    while (rEdge < activeEnd - 1 && Math.abs(signalMm[rEdge + 1] - pkVal) <= tol) rEdge += 1;
    const platWidthMs = (rEdge - lEdge + 1) * msPerPx;
    const minPlatMs = safeSpeed >= 40 ? 45 : 90;
    if (platWidthMs < minPlatMs) return false;
    const dropSpan = Math.max(2, Math.round(0.045 * safeSpeed * pxPerMmX));
    const lDrop = lEdge - dropSpan >= activeStart ? (pkVal - signalMm[lEdge - dropSpan]) * sgn : pkAbs;
    const rDrop = rEdge + dropSpan < activeEnd ? (pkVal - signalMm[rEdge + dropSpan]) * sgn : pkAbs;
    return lDrop >= pkAbs * 0.55 && rDrop >= pkAbs * 0.55;
  };
  const filteredPeakObjs = peakObjs.filter((p) => !isCalBoxPeak(p.x));
  const usedPeakObjs = filteredPeakObjs.length >= 2 ? filteredPeakObjs : peakObjs;

  let peakCols: number[] = [];
  const medAbsAll = usedPeakObjs.length >= 3 ? medianOf(usedPeakObjs.map((p) => p.absVal)) : 2.0;
  if (usedPeakObjs.length >= 3) {
    const medEn = medianOf(usedPeakObjs.map((p) => p.energy));
    peakCols = usedPeakObjs
      .filter((p) => p.absVal >= medAbsAll * 0.34 && p.energy >= medEn * 0.20)
      .map((p) => p.x);
  } else {
    peakCols = usedPeakObjs.map((p) => p.x);
  }

  // Missed-beat gap recovery for thin low-res R-peaks (e.g. 588x327 strips):
  // If a gap is ~2x median R-R, search the midpoint window for a slightly attenuated true R-peak.
  if (peakCols.length >= 3) {
    const gaps: number[] = [];
    for (let i = 1; i < peakCols.length; i += 1) gaps.push(peakCols[i] - peakCols[i - 1]);
    const medGap = medianOf(gaps);
    if (medGap >= minPeakDistPx * 1.4) {
      const recovered: number[] = [peakCols[0]];
      for (let i = 1; i < peakCols.length; i += 1) {
        const prevX = recovered[recovered.length - 1];
        const currX = peakCols[i];
        const gap = currX - prevX;
        if (gap >= medGap * 1.65 && gap <= medGap * 2.40) {
          const midX = Math.round((prevX + currX) * 0.5);
          const halfSearch = Math.max(4, Math.round(medGap * 0.26));
          const sLo = Math.max(prevX + minPeakDistPx, midX - halfSearch);
          const sHi = Math.min(currX - minPeakDistPx, midX + halfSearch);
          let bestX = -1;
          let bestScore = 0;
          for (let k = sLo; k <= sHi; k += 1) {
            const a = Math.abs(signalMm[k]);
            const en = integrated[k];
            if (a >= Math.max(1.2, medAbsAll * 0.30) && en >= threshold * 0.45) {
              const sc = a * 0.65 + en * 0.35;
              if (sc > bestScore) {
                bestScore = sc;
                bestX = k;
              }
            }
          }
          if (bestX >= 0) recovered.push(bestX);
        }
        recovered.push(currX);
      }
      peakCols = recovered;
    }
  }

  // Compute preliminary R-R CV so regular monomorphic VTach is NEVER misclassified as chaotic V-Fib!
  let prelimRrCv = 99;
  if (peakCols.length >= 3) {
    const tmpRrs: number[] = [];
    for (let i = 1; i < peakCols.length; i += 1) tmpRrs.push(peakCols[i] - peakCols[i - 1]);
    const mRr = tmpRrs.reduce((a, b) => a + b, 0) / tmpRrs.length;
    const sRr = Math.sqrt(tmpRrs.reduce((acc, v) => acc + (v - mRr) * (v - mRr), 0) / tmpRrs.length);
    prelimRrCv = mRr > 0 ? (sRr / mRr) * 100 : 99;
  }

  // Chaotic Undulating Rhythm Check (V-Fib vs Torsades de Pointes)
  let zeroCrossings = 0;
  let prevSign = signalMm[activeStart] >= 0 ? 1 : -1;
  const activeSpanSec = Math.max(0.5, (activeEnd - activeStart) * (msPerPx / 1000));
  const envChunks: number[] = [];
  const chunkLen = Math.max(8, Math.round(0.30 * safeSpeed * pxPerMmX));
  for (let x = activeStart; x < activeEnd; x += 1) {
    const s = signalMm[x] >= 0.4 ? 1 : signalMm[x] <= -0.4 ? -1 : prevSign;
    if (s !== prevSign) {
      zeroCrossings += 1;
      prevSign = s;
    }
  }
  for (let x = activeStart; x + chunkLen <= activeEnd; x += Math.max(4, Math.floor(chunkLen / 2))) {
    let mn = 1e9;
    let mx = -1e9;
    for (let k = x; k < x + chunkLen; k += 1) {
      if (signalMm[k] < mn) mn = signalMm[k];
      if (signalMm[k] > mx) mx = signalMm[k];
    }
    envChunks.push(mx - mn);
  }
  const zcrHz = (zeroCrossings * 0.5) / activeSpanSec;
  const sortedEnv = [...envChunks].sort((a, b) => a - b);
  const envLow = sortedEnv.length >= 4 ? sortedEnv[Math.floor(sortedEnv.length * 0.08)] : 1;
  const envHigh = sortedEnv.length >= 4 ? sortedEnv[Math.floor(sortedEnv.length * 0.92)] : 1;
  const spindleRatio = envHigh / Math.max(0.4, envLow);
  const p50Int = activeIntVals[Math.floor(activeIntVals.length * 0.5)] ?? 0;
  const p25Int = activeIntVals[Math.floor(activeIntVals.length * 0.25)] ?? 0;
  // Use p98Int so 1-2px trace glitches on zoomed Torsades strips never inflate spikiness
  const spikiness = p98Int / Math.max(1e-4, p50Int);
  const quietBase = p98Int / Math.max(1e-4, p25Int);
  let flatBaseSamples = 0;
  for (let x = activeStart; x < activeEnd; x += 1) {
    if (Math.abs(signalMm[x]) < 0.75) flatBaseSamples += 1;
  }
  const flatBaselineFrac = flatBaseSamples / Math.max(1, activeEnd - activeStart);
  // True chaotic VF/Torsades lacks discrete regular high-crest QRS complexes
  const isRegularMonomorphic = peakCols.length >= 3 && prelimRrCv < 16.0 && quietBase >= 6.0;
  const looksChaotic =
    !isRegularMonomorphic &&
    zcrHz >= 2.2 &&
    zcrHz <= 9.5 &&
    p2pPx / verticalPxPerMm >= 3.0 &&
    spikiness < 14.0 &&
    activeSpanSec >= 2.5;
  const isTorsades = looksChaotic && spindleRatio >= 1.80 && zcrHz >= 2.2 && zcrHz <= 6.2;
  const isVfib = looksChaotic && !isTorsades;

  // Helper: multi-lobe QRS delineation (NEVER truncates at broad/notched R-peak apex or climbs steep T-wave upslope!)
  const delineateQrs = (sig: Float32Array, pk: number): { left: number; right: number; netMm: number; maxPos: number; minNeg: number; terminalRPrime: boolean } => {
    const maxHalf = Math.max(6, Math.round(0.115 * safeSpeed * pxPerMmX)); // 115 ms each side
    const settleLen = Math.max(2, Math.round(0.014 * safeSpeed * pxPerMmX)); // 14 ms quiet plateau
    const minFromPk = Math.max(2, Math.round(0.020 * safeSpeed * pxPerMmX));
    const isNegDominant = sig[pk] < -1.5;
    const absR = Math.max(1.5, Math.abs(sig[pk]));
    const pxQuantMm = 1.8 / Math.max(1.5, pxPerMmY);
    const ampFloor = Math.max(0.55, Math.min(1.15, Math.max(absR * 0.085, pxQuantMm)));
    let pkSlope = 0;
    const sLo = Math.max(activeStart + 1, pk - maxHalf);
    const sHi = Math.min(activeEnd - 2, pk + maxHalf);
    for (let k = sLo; k <= sHi; k += 1) {
      pkSlope = Math.max(pkSlope, Math.abs(sig[k + 1] - sig[k - 1]) * 0.5);
    }
    const slopeFloor = Math.max(0.16, pkSlope * 0.14);
    // Flat-plateau exit (for elevated STEMI J-points) ONLY allowed once trace is well below the R/S peak!
    const plateauMaxAmp = Math.max(1.8, absR * 0.52);

    // Find deepest post-R S-trough (within 65 ms) for biphasic rS/Rs leads (V1-V3) so J-point tracks ascending S limb
    let postSTroughIdx = pk;
    let postSTroughVal = sig[pk];
    if (!isNegDominant) {
      const sSearchEnd = Math.min(sHi, pk + Math.round(0.068 * safeSpeed * pxPerMmX));
      for (let k = pk; k <= sSearchEnd; k += 1) {
        if (sig[k] < postSTroughVal) {
          postSTroughVal = sig[k];
          postSTroughIdx = k;
        }
      }
    }
    const hasDeepSTrough = isNegDominant || postSTroughVal <= -2.2;
    const sAnchorIdx = isNegDominant ? pk : postSTroughIdx;

    // Walk left: stop on quiet isoelectric baseline OR low-amplitude flat PR segment (never inside broad/notched R!)
    let left = pk;
    let quiet = 0;
    let flatPlateau = 0;
    for (let k = pk; k >= sLo; k -= 1) {
      const a = Math.abs(sig[k]);
      const sl = k > 0 && k < w - 1 ? Math.abs(sig[k + 1] - sig[k - 1]) * 0.5 : 0;
      if (a <= ampFloor && sl <= slopeFloor) {
        quiet += 1;
        if (quiet >= settleLen) {
          left = k + quiet - 1;
          break;
        }
      } else {
        quiet = 0;
        left = k;
      }
      // Left walk: PR segment is near isoelectric baseline (<=1.1 mm); never stop midway up a slurred WPW delta wave!
      if (pk - k >= minFromPk && a <= 1.1 && sl <= slopeFloor * 0.85) {
        flatPlateau += 1;
        if (flatPlateau >= settleLen) {
          left = k + flatPlateau - 1;
          break;
        }
      } else {
        flatPlateau = 0;
      }
    }

    // Walk right: stop on quiet isoelectric baseline, deep-S J-point elbow, OR true low-level flat ST plateau (never at R-peak/notch!)
    let right = sAnchorIdx;
    quiet = 0;
    flatPlateau = 0;
    const rightStart = hasDeepSTrough ? sAnchorIdx : pk;
    for (let k = rightStart; k <= sHi; k += 1) {
      const v = sig[k];
      const a = Math.abs(v);
      const sl = k > 0 && k < w - 1 ? Math.abs(sig[k + 1] - sig[k - 1]) * 0.5 : 0;
      const dRight = k - rightStart;
      // 1. Returned to quiet isoelectric baseline
      if (a <= ampFloor && sl <= slopeFloor) {
        quiet += 1;
        if (quiet >= settleLen) {
          right = k - quiet + 1;
          break;
        }
      } else {
        quiet = 0;
        right = k;
      }
      // 2. Deep S-wave J-point elbow (V1-V3 rS/QS): stop right as ascending S crosses near baseline into gentler T-wave slope!
      if (hasDeepSTrough && dRight >= Math.max(2, Math.round(0.014 * safeSpeed * pxPerMmX))) {
        const slSigned = k > 0 && k < w - 1 ? (sig[k + 1] - sig[k - 1]) * 0.5 : 0;
        if (v >= -Math.max(0.55, ampFloor) && slSigned >= -0.05 && sl <= pkSlope * 0.42) {
          right = k;
          break;
        }
        // If S-wave crosses above +0.4mm while slope already dropped substantially below peak S slope, clamp back to zero crossing
        if (v >= 0.4 && slSigned > 0 && sl <= pkSlope * 0.65 && v < 3.5) {
          right = Math.max(sAnchorIdx + 1, k - 1);
          break;
        }
      }
      // 3. Flat elevated ST plateau (STEMI J-point) — ONLY when descending past the R-wave crest (a <= plateauMaxAmp)!
      if (dRight >= minFromPk && a <= plateauMaxAmp && a <= 6.2 && sl <= slopeFloor * 0.90) {
        flatPlateau += 1;
        if (flatPlateau >= settleLen) {
          right = k - flatPlateau + 1;
          break;
        }
      } else {
        flatPlateau = 0;
      }
    }

    let maxPos = 0;
    let minNeg = 0;
    let seenPosEarly = false;
    let seenNegMid = false;
    let rPrimePeakVal = 0;
    let rPrimePeakIdx = -1;
    for (let k = left; k <= right; k += 1) {
      const v = sig[k];
      if (v > maxPos) maxPos = v;
      if (v < minNeg) minNeg = v;
      if (!seenNegMid && v > 0.9) seenPosEarly = true;
      if (seenPosEarly && v < -0.8) seenNegMid = true;
      if (seenNegMid && v > 1.5 && k > left + (right - left) * 0.45) {
        if (v > rPrimePeakVal) {
          rPrimePeakVal = v;
          rPrimePeakIdx = k;
        }
      }
    }
    let rPrimeReturns = false;
    if (rPrimePeakIdx > 0) {
      for (let k = rPrimePeakIdx + 1; k <= Math.min(activeEnd - 1, right + 2); k += 1) {
        if (sig[k] <= rPrimePeakVal - 0.8 || sig[k] <= 0.6) {
          rPrimeReturns = true;
          break;
        }
      }
    }
    const netMmVal = maxPos + minNeg;
    const negBeforePos = rPrimePeakIdx > 0 && rPrimeReturns && netMmVal > -2.0;
    return { left, right, netMm: netMmVal, maxPos, minNeg, terminalRPrime: negBeforePos };
  };

  // Stage 2 Baseline Removal: Piecewise-linear quiet near-zero P-R / T-P anchor baseline (preserves true ST shifts & ignores P-pulmonale/WPW P-wave peaks!)
  const findQuietBaseline = (dLeft: number): { x: number; y: number } | null => {
    const prStart = Math.max(activeStart, dLeft - Math.round(0.080 * safeSpeed * pxPerMmX));
    const prEnd = Math.max(prStart, dLeft - Math.round(0.008 * safeSpeed * pxPerMmX));
    const subLen = Math.max(3, Math.round(0.018 * safeSpeed * pxPerMmX));
    let bestMed = 0;
    let bestCost = 1e9;
    let bestX = Math.round((prStart + prEnd) * 0.5);
    let found = false;
    const scanWindow = (wStart: number, wEnd: number) => {
      if (wEnd - wStart + 1 < subLen) return;
      for (let s = wStart; s + subLen - 1 <= wEnd && s + subLen - 1 < activeEnd; s += 1) {
        let mn = 1e9;
        let mx = -1e9;
        const winVals: number[] = [];
        for (let k = s; k < s + subLen; k += 1) {
          const v = signalMm[k];
          if (v < mn) mn = v;
          if (v > mx) mx = v;
          winVals.push(v);
        }
        const med = medianOf(winVals);
        const cost = (mx - mn) + 1.15 * Math.abs(med);
        if (cost < bestCost) {
          bestCost = cost;
          bestMed = med;
          bestX = s + Math.floor(subLen / 2);
          found = true;
        }
      }
    };
    scanWindow(prStart, prEnd);
    // Short-PR WPW / tall P-pulmonale guard: if [dLeft-80ms, dLeft-8ms] sits high on a P-wave, also check the preceding flat T-P window.
    if (!found || Math.abs(bestMed) > 0.75) {
      const tpStart = Math.max(activeStart, dLeft - Math.round(0.220 * safeSpeed * pxPerMmX));
      const tpEnd = Math.max(tpStart, dLeft - Math.round(0.115 * safeSpeed * pxPerMmX));
      scanWindow(tpStart, tpEnd);
    }
    if (!found) return null;
    return { x: bestX, y: Math.abs(bestMed) > 1.8 ? 0 : bestMed };
  };

  const minAnchorMarginPx = Math.round(0.055 * safeSpeed * pxPerMmX);
  let fallbackInteriorPrRefMm = 0;
  let hasFallbackPrRef = false;
  if (peakCols.length >= 2 && !looksChaotic) {
    const anchors: Array<{ x: number; y: number }> = [];
    for (let i = 0; i < peakCols.length; i += 1) {
      const d = delineateQrs(signalMm, peakCols[i]);
      // Skip beats whose QRS onset sits within 55 ms of activeStart (truncated cell edge has no PR/TP baseline!)
      if (d.left - activeStart < minAnchorMarginPx) continue;
      if (prelimRrCv >= 16) {
        const prStart = Math.max(activeStart, d.left - Math.round(0.08 * safeSpeed * pxPerMmX));
        const prEnd = Math.max(prStart + 1, d.left - Math.round(0.015 * safeSpeed * pxPerMmX));
        const vals: number[] = [];
        for (let k = prStart; k <= prEnd && k < activeEnd; k += 1) vals.push(signalMm[k]);
        if (vals.length >= 2) anchors.push({ x: Math.round((prStart + prEnd) * 0.5), y: medianOf(vals) });
      } else {
        const anc = findQuietBaseline(d.left);
        if (anc) anchors.push(anc);
      }
    }
    if (anchors.length >= 2) {
      const corrected = new Float32Array(w);
      for (let x = 0; x < w; x += 1) {
        let baseOff = anchors[0].y;
        if (x <= anchors[0].x) {
          baseOff = anchors[0].y;
        } else if (x >= anchors[anchors.length - 1].x) {
          baseOff = anchors[anchors.length - 1].y;
        } else {
          for (let i = 0; i < anchors.length - 1; i += 1) {
            if (x >= anchors[i].x && x <= anchors[i + 1].x) {
              const frac = (x - anchors[i].x) / Math.max(1, anchors[i + 1].x - anchors[i].x);
              baseOff = anchors[i].y + (anchors[i + 1].y - anchors[i].y) * frac;
              break;
            }
          }
        }
        corrected[x] = clamp(signalMm[x] - baseOff, -30, 35);
      }
      signalMm = corrected;
    } else if (anchors.length === 1 && Math.abs(anchors[0].y) <= 1.8) {
      const baseOff = anchors[0].y;
      const corrected = new Float32Array(w);
      for (let x = 0; x < w; x += 1) {
        corrected[x] = clamp(signalMm[x] - baseOff, -30, 35);
      }
      signalMm = corrected;
    }
  }

  // Heart rate & R-R regularity
  const rPeaksMm = peakCols.map((c) => round2(c / pxPerMmX));
  const rawRrMm: number[] = [];
  for (let i = 1; i < rPeaksMm.length; i += 1) rawRrMm.push(rPeaksMm[i] - rPeaksMm[i - 1]);
  const prelimMedRr = rawRrMm.length > 0 ? medianOf(rawRrMm) : 20;
  const cleanRrMm = rawRrMm.filter((rr) => rr >= prelimMedRr * 0.42 && rr <= prelimMedRr * 2.35);
  const usedRrMm = cleanRrMm.length > 0 ? cleanRrMm : rawRrMm;
  const medianRrMm = usedRrMm.length > 0 ? medianOf(usedRrMm) : 20;
  const heartRateBpm =
    !looksChaotic && usedRrMm.length > 0 && medianRrMm > 2.5
      ? clamp(Math.round((safeSpeed * 60) / medianRrMm), 25, 260)
      : 0;
  const rrMean = usedRrMm.length > 0 ? usedRrMm.reduce((a, b) => a + b, 0) / usedRrMm.length : 20;
  const rrStd =
    usedRrMm.length >= 2
      ? Math.sqrt(usedRrMm.reduce((acc, v) => acc + (v - rrMean) * (v - rrMean), 0) / usedRrMm.length)
      : 0;
  const rrCvPercent = rrMean > 0.1 ? round1((rrStd / rrMean) * 100) : 0;
  const isRegular = usedRrMm.length < 2 ? true : rrCvPercent < 12.0;
  const rrMs = heartRateBpm > 0 ? 60000 / heartRateBpm : 850;

  // Beat-by-beat Wave Delineation
  const qrsList: number[] = [];
  const qrsNetList: number[] = [];
  const qrsInteriorNetList: number[] = [];
  const qrsMaxPosList: number[] = [];
  const qrsMinNegList: number[] = [];
  const stList: number[] = [];
  const stShapeVotes: EcgStShape[] = [];
  const prList: number[] = [];
  const pAmpList: number[] = [];
  const pPolarityVotes: number[] = [];
  const pWinBiphasicList: number[] = [];
  const qtList: number[] = [];
  const tToRList: number[] = [];
  const tAmpList: number[] = [];
  const tSignedList: number[] = [];
  let pDetected = 0;
  let pInspected = 0;
  let rPrimeVotes = 0;
  let pvcCount = 0;
  let pacCount = 0;
  let pacerSpikeCount = 0;
  let deltaWaveVotes = 0;
  let pathQCount = 0;

  const residual = Float32Array.from(signalMm);
  const residualMask = new Uint8Array(w);
  for (let x = activeStart; x < activeEnd; x += 1) residualMask[x] = 1;

  for (let i = 0; i < peakCols.length; i += 1) {
    const pk = peakCols[i];
    const absR = Math.abs(signalMm[pk]);
    if (absR < 1.1) continue;

    const d = delineateQrs(signalMm, pk);
    const qrsMsVal = clamp((d.right - d.left) * msPerPx, 45, 240);
    qrsList.push(qrsMsVal);
    qrsNetList.push(d.netMm);
    qrsMaxPosList.push(d.maxPos);
    qrsMinNegList.push(d.minNeg);
    const isMultiLeadCell = Boolean(leadNameHint && leadNameHint !== 'Rhythm II');
    const isInteriorBeat = !isMultiLeadCell || (pk >= w * 0.05 && pk <= w * 0.95);
    if (isInteriorBeat) qrsInteriorNetList.push(d.netMm);
    if (d.terminalRPrime && isInteriorBeat) rPrimeVotes += 1;

    // Mask only tight QRS spike for Atrial Flutter F-wave periodicity check
    const blankL = Math.max(0, d.left - Math.round(0.01 * safeSpeed * pxPerMmX));
    const blankR = Math.min(w - 1, d.right + Math.round(0.015 * safeSpeed * pxPerMmX));
    for (let k = blankL; k <= blankR; k += 1) {
      residual[k] = 0;
      residualMask[k] = 0;
    }

    if (i >= 1 && heartRateBpm > 0 && rawRrMm.length >= 2) {
      const prevRrMs = (pk - peakCols[i - 1]) * msPerPx;
      const isPremature = prevRrMs < rrMs * 0.78;
      if (isPremature && qrsMsVal >= 120 && signalMm[pk] * dominantPolarity < 0) pvcCount += 1;
      else if (isPremature && qrsMsVal < 118) pacCount += 1;
    }

    // Quietest near-zero flat PR / T-P sub-window so P-pulmonale peaks or short-PR WPW P-waves never shift baseline
    // Skip beats whose QRS onset sits within 55 ms of activeStart (no PR/TP baseline exists to their left!)
    const ancPr = d.left - activeStart >= minAnchorMarginPx ? findQuietBaseline(d.left) : null;
    if (ancPr && !hasFallbackPrRef) {
      fallbackInteriorPrRefMm = ancPr.y;
      hasFallbackPrRef = true;
    }
    const prRefMm = ancPr ? ancPr.y : (hasFallbackPrRef ? fallbackInteriorPrRefMm : 0);

    // v3.3.1 Physical Detector 1: Pacemaker Spike (ultra-narrow razor-sharp vertical impulse immediately preceding QRS on quiet baseline)
    if (!looksChaotic && isInteriorBeat) {
      const edgePad = Math.max(4, Math.round((activeEnd - activeStart) * 0.04));
      const spStart = Math.max(activeStart + edgePad, d.left - Math.round(0.055 * safeSpeed * pxPerMmX));
      const spEnd = Math.min(activeEnd - edgePad, d.left + Math.round(0.004 * safeSpeed * pxPerMmX));
      const halfSpan = Math.max(2, Math.round(0.012 * safeSpeed * pxPerMmX));
      const minDistToPk = Math.max(4, Math.round(0.022 * safeSpeed * pxPerMmX));
      let beatHasSpike = false;
      for (let k = spStart; k <= spEnd; k += 1) {
        if (Math.abs(k - pk) < minDistToPk) continue;
        const amp = Math.abs(signalMm[k] - prRefMm);
        if (amp < 2.8) continue;
        const aL = Math.abs(signalMm[k - 1] - prRefMm);
        const aR = Math.abs(signalMm[k + 1] - prRefMm);
        if (amp > aL && amp >= aR) {
          const leftDrop = Math.abs(signalMm[Math.max(activeStart, k - halfSpan)] - prRefMm);
          const rightDrop = Math.abs(signalMm[Math.min(activeEnd - 1, k + halfSpan)] - prRefMm);
          if (leftDrop <= amp * 0.28 && rightDrop <= amp * 0.28) {
            // Reject grid-jumping / high-jitter leads by verifying quiet pre-spike baseline
            const qLo = Math.max(activeStart + 1, k - halfSpan * 3);
            const qHi = Math.max(qLo, k - halfSpan - 1);
            let jitterSum = 0;
            let jitterCnt = 0;
            for (let j = qLo; j < qHi; j += 1) {
              jitterSum += Math.abs(signalMm[j + 1] - signalMm[j]);
              jitterCnt += 1;
            }
            const avgJitter = jitterCnt > 0 ? jitterSum / jitterCnt : 0;
            if (avgJitter <= 0.55) {
              beatHasSpike = true;
              break;
            }
          }
        }
      }
      if (beatHasSpike) pacerSpikeCount += 1;
    }

    // v2.9.6 Physical Detector 2: WPW Delta Wave Slurred Upstroke (slow initial ramp before steeper R upstroke)
    if (!looksChaotic && qrsMsVal >= 102 && signalMm[pk] - prRefMm >= 2.5) {
      const riseSpan = pk - d.left;
      const initSpan = Math.min(Math.max(2, Math.round(0.035 * safeSpeed * pxPerMmX)), Math.max(2, Math.floor(riseSpan * 0.45)));
      if (riseSpan >= initSpan + 2) {
        const initRise = signalMm[d.left + initSpan] - signalMm[d.left];
        const initSlope = initRise / initSpan;
        let maxUpSlope = 0;
        for (let k = d.left + initSpan; k < pk; k += 1) {
          const sl = signalMm[k + 1] - signalMm[k];
          if (sl > maxUpSlope) maxUpSlope = sl;
        }
        if (initRise >= 0.8 && maxUpSlope > 0.35 && initSlope > 0.04 && initSlope / maxUpSlope <= 0.55) {
          deltaWaveVotes += 1;
        }
      }
    }

    // v2.9.6 Physical Detector 3: Pathological Q-Wave (ACC/AHA: width >= 40ms, depth >= 1.5mm & >= 25% of R)
    if (!looksChaotic && d.maxPos >= 2.0 && pk > d.left + 2) {
      let qDepth = 0;
      let qCols = 0;
      for (let k = d.left; k < pk; k += 1) {
        const diff = signalMm[k] - prRefMm;
        if (diff <= -0.35) {
          qCols += 1;
          if (-diff > qDepth) qDepth = -diff;
        } else if (qCols > 0) {
          break;
        }
      }
      const qWidthMs = qCols * msPerPx;
      if (qWidthMs >= 36.0 && qDepth >= 1.5 && qDepth >= d.maxPos * 0.25) {
        pathQCount += 1;
      }
    }

    // Tight J-point elbow right at QRS offset (never walks forward onto T-wave!)
    const jSearchEnd = Math.min(activeEnd - 1, d.right + Math.round(0.015 * safeSpeed * pxPerMmX));
    let jPoint = d.right;
    let minCurvSlope = 1e9;
    for (let k = d.right; k <= jSearchEnd; k += 1) {
      const sl = k > 0 && k < w - 1 ? Math.abs(signalMm[k + 1] - signalMm[k - 1]) * 0.5 : 0;
      if (sl < minCurvSlope) {
        minCurvSlope = sl;
        jPoint = k;
      }
    }

    // Rate-adapted T-wave search window (extends up to 620 ms for Long QT, stops before next QRS!)
    const nextPk = i + 1 < peakCols.length ? peakCols[i + 1] - Math.round(0.08 * safeSpeed * pxPerMmX) : activeEnd - 1;
    const tWinStart = Math.min(activeEnd - 2, jPoint + Math.max(2, Math.round(0.045 * safeSpeed * pxPerMmX)));
    const maxTWMs = Math.min(620, rrMs * 0.68);
    const tWinEnd = Math.min(nextPk, activeEnd - 1, d.left + Math.round((maxTWMs / 1000) * safeSpeed * pxPerMmX));

    let bestTX = -1;
    let bestTAmp = 0;
    let bestTSigned = 0;
    if (tWinEnd - tWinStart >= 5) {
      for (let k = tWinStart; k <= tWinEnd; k += 1) {
        const diff = signalMm[k] - prRefMm;
        if (Math.abs(diff) > bestTAmp) {
          bestTAmp = Math.abs(diff);
          bestTSigned = diff;
          bestTX = k;
        }
      }
    }

    // ACC/AHA & ESC standard ST measurement at J-point / J+20ms (strictly before T-wave upslope!)
    const jtMs = bestTX > jPoint ? (bestTX - jPoint) * msPerPx : 180;
    const stOffsetMs = clamp(Math.min(20, jtMs * 0.14), 12, 20);
    let stIdx = Math.min(activeEnd - 1, jPoint + Math.round((stOffsetMs / 1000) * safeSpeed * pxPerMmX));
    if (bestTX > jPoint + 3) {
      stIdx = Math.min(stIdx, Math.max(jPoint + 1, bestTX - Math.round(0.065 * safeSpeed * pxPerMmX)));
    }
    const stAvgEnd = Math.min(activeEnd - 1, stIdx + Math.max(1, Math.round(0.012 * safeSpeed * pxPerMmX)));
    let stSum = 0;
    let stCnt = 0;
    for (let k = stIdx; k <= stAvgEnd; k += 1) {
      stSum += signalMm[k] - prRefMm;
      stCnt += 1;
    }
    const stMm = stCnt > 0 ? clamp(stSum / stCnt, -8, 10) : 0;
    stList.push(stMm);

    if (stMm >= 1.0 && bestTX > jPoint + 6) {
      const midX = Math.round((jPoint + bestTX) * 0.5);
      const chordMid = (signalMm[jPoint] + signalMm[bestTX]) * 0.5;
      const bow = signalMm[midX] - chordMid;
      if (bow >= 0.22) stShapeVotes.push('convex');
      else if (bow <= -0.18) stShapeVotes.push('concave');
      else stShapeVotes.push('flat');
    }

    if (bestTX > tWinStart && bestTAmp >= 0.45 && tWinEnd - bestTX >= 3) {
      tToRList.push(bestTAmp / absR);
      const tSign = bestTSigned >= 0 ? 1 : -1;
      const slopeEnd = Math.min(tWinEnd, bestTX + Math.round(0.18 * safeSpeed * pxPerMmX));
      let maxDownSlope = 0;
      let slopeX = bestTX + 1;
      for (let k = bestTX + 1; k < slopeEnd; k += 1) {
        const sl = -(signalMm[k + 1] - signalMm[k - 1]) * 0.5 * tSign;
        if (sl > maxDownSlope) {
          maxDownSlope = sl;
          slopeX = k;
        }
      }
      let tEndX = bestTX + Math.round(0.08 * safeSpeed * pxPerMmX);
      if (maxDownSlope > 0.04) {
        const yAtSlope = (signalMm[slopeX] - prRefMm) * tSign;
        if (yAtSlope > 0.1) {
          tEndX = clamp(Math.round(slopeX + yAtSlope / maxDownSlope), bestTX + 2, tWinEnd);
        }
      }
      tAmpList.push(bestTAmp);
      tSignedList.push(bestTSigned);
      // Prevent T-end from bleeding into the next beat's tall P wave at HR >= 90 bpm
      const nextPeakCol = i + 1 < peakCols.length ? peakCols[i + 1] : activeEnd;
      const nextPSafeStop =
        i + 1 < peakCols.length
          ? Math.max(bestTX + 2, nextPeakCol - Math.round(0.22 * safeSpeed * pxPerMmX))
          : tWinEnd;
      const safeTEndX = Math.min(tEndX, nextPSafeStop);
      const qtMsVal = clamp((safeTEndX - d.left) * msPerPx, 240, 620);
      qtList.push(qtMsVal);
    }

    // Rate-adapted P-wave & PR detector (mirrors physiological QT shortening at HR > 105 bpm!)
    const prevPeak = i > 0 ? peakCols[i - 1] : activeStart;
    const tClearMs = heartRateBpm > 105 ? Math.min(310, rrMs * 0.46) : Math.min(390, rrMs * 0.55);
    const prevSafeClear = i > 0 ? prevPeak + Math.round((tClearMs / 1000) * safeSpeed * pxPerMmX) : activeStart;
    const pWinBackMs = Math.min(330, Math.max(170, rrMs * 0.42));
    const pWinStart = Math.max(activeStart, prevSafeClear, d.left - Math.round((pWinBackMs / 1000) * safeSpeed * pxPerMmX));
    const pWinEnd = d.left - Math.max(2, Math.round(0.032 * safeSpeed * pxPerMmX));

    if (pWinEnd - pWinStart >= Math.max(5, Math.round(0.07 * safeSpeed * pxPerMmX))) {
      pInspected += 1;
      let bestPX = pWinStart;
      let bestPAmp = 0;
      let bestPSigned = 0;
      let beatMinDiff = 0;
      let beatMaxDiff = 0;
      for (let k = pWinStart; k <= pWinEnd; k += 1) {
        const diff = signalMm[k] - prRefMm;
        if (diff < beatMinDiff) beatMinDiff = diff;
        if (diff > beatMaxDiff) beatMaxDiff = diff;
        if (Math.abs(diff) > bestPAmp) {
          bestPAmp = Math.abs(diff);
          bestPSigned = diff;
          bestPX = k;
        }
      }
      const pPosMag = Math.max(0, beatMaxDiff);
      const pNegMag = Math.max(0, -beatMinDiff);
      pWinBiphasicList.push(Math.min(pPosMag, pNegMag) / Math.max(0.35, Math.max(pPosMag, pNegMag)));
      const pHalfSpan = Math.max(1, Math.round(0.018 * safeSpeed * pxPerMmX));
      let pWidthOk = false;
      // Allow tall P pulmonale waves up to 5.5 mm (previously capped at 3.6 mm!)
      if (bestPAmp >= 0.52 && bestPAmp <= 5.5) {
        const leftV = Math.abs(signalMm[Math.max(pWinStart, bestPX - pHalfSpan)] - prRefMm);
        const rightV = Math.abs(signalMm[Math.min(pWinEnd, bestPX + pHalfSpan)] - prRefMm);
        pWidthOk = leftV >= bestPAmp * 0.25 || rightV >= bestPAmp * 0.25;
      }
      if (pWidthOk) {
        pDetected += 1;
        pAmpList.push(bestPSigned);
        pPolarityVotes.push(bestPSigned >= 0 ? 1 : -1);
        let pOnset = bestPX;
        const pSign = bestPSigned >= 0 ? 1 : -1;
        const pThresh = Math.max(0.14, bestPAmp * 0.20);
        const maxBack = Math.round((bestPAmp >= 1.2 ? 0.080 : 0.064) * safeSpeed * pxPerMmX);
        while (pOnset > Math.max(pWinStart, bestPX - maxBack)) {
          const prevVal = (signalMm[pOnset - 1] - prRefMm) * pSign;
          if (prevVal <= pThresh) break;
          pOnset -= 1;
        }
        prList.push(clamp((d.left - pOnset) * msPerPx, 80, 360));
      }
    }
  }

  // Strict Atrial Flutter sawtooth detector (250-350 /min -> 171-240 ms, >=1.5mm p2p, no flat TP segment)
  let flutterScore = 0;
  if (!looksChaotic && w >= Math.round(1.6 * safeSpeed * pxPerMmX)) {
    const fMinLag = Math.max(4, Math.round(0.171 * safeSpeed * pxPerMmX));
    const fMaxLag = Math.min(Math.floor(w * 0.35), Math.round(0.240 * safeSpeed * pxPerMmX));
    if (fMaxLag > fMinLag) {
      const resVals: number[] = [];
      for (let x = activeStart; x < activeEnd; x += 1) {
        if (residualMask[x]) resVals.push(residual[x]);
      }
      if (resVals.length >= 16) {
        const meanRes = resVals.reduce((a, b) => a + b, 0) / resVals.length;
        const sortedRes = [...resVals].sort((a, b) => a - b);
        const p05 = sortedRes[Math.floor(sortedRes.length * 0.05)] ?? 0;
        const p95 = sortedRes[Math.min(sortedRes.length - 1, Math.floor(sortedRes.length * 0.95))] ?? 0;
        const resP2pMm = p95 - p05;
        const flatFrac = resVals.filter((v) => Math.abs(v - meanRes) < 0.28).length / resVals.length;
        if (resP2pMm >= 1.15 && flatFrac < 0.62) {
          for (let lag = fMinLag; lag <= fMaxLag; lag += 1) {
            let num = 0;
            let denA = 0;
            let denB = 0;
            let pairs = 0;
            const lim = activeEnd - lag;
            for (let x = activeStart; x < lim; x += 1) {
              if (residualMask[x] && residualMask[x + lag]) {
                const a = residual[x] - meanRes;
                const b = residual[x + lag] - meanRes;
                num += a * b;
                denA += a * a;
                denB += b * b;
                pairs += 1;
              }
            }
            if (pairs >= Math.max(12, Math.round((activeEnd - activeStart) * 0.25)) && denA > 1.5 && denB > 1.5) {
              const corr = num / Math.sqrt(denA * denB);
              if (corr > flutterScore) flutterScore = corr;
            }
          }
        }
      }
    }
  }
  flutterScore = round2(clamp(flutterScore, 0, 1));

  const qrsMs = qrsList.length > 0 ? Math.round(medianOf(qrsList)) : 0;
  const qrsNetSource = qrsInteriorNetList.length > 0 ? qrsInteriorNetList : qrsNetList;
  const qrsNetMm = qrsNetSource.length > 0 ? round1(medianOf(qrsNetSource)) : 0;
  const qrsMaxPosMm = qrsMaxPosList.length > 0 ? round1(medianOf(qrsMaxPosList)) : 0;
  const qrsMinNegMm = qrsMinNegList.length > 0 ? round1(medianOf(qrsMinNegList)) : 0;
  const hasTerminalRPrime = peakCols.length > 0 && rPrimeVotes >= Math.ceil(peakCols.length * 0.5);
  const stDeviationMm = stList.length > 0 ? round1(medianOf(stList)) : 0;
  const convexCnt = stShapeVotes.filter((s) => s === 'convex').length;
  const concaveCnt = stShapeVotes.filter((s) => s === 'concave').length;
  const stShape: EcgStShape =
    stDeviationMm < 1.0 ? 'flat' : convexCnt > concaveCnt ? 'convex' : concaveCnt > convexCnt ? 'concave' : 'flat';

  const rawPRatio = pInspected > 0 ? pDetected / pInspected : 0;
  const posVotes = pPolarityVotes.filter((p) => p > 0).length;
  const negVotes = pPolarityVotes.length - posVotes;
  const pPolarityConsistent = pPolarityVotes.length <= 1 || Math.max(posVotes, negVotes) / pPolarityVotes.length >= 0.72;
  let prVarMs = 0;
  if (!clippedEdge && prList.length >= 2) {
    // Robust PR variance: drop 1 extreme outlier beat when >= 4 beats exist (prevents 1 missed P in Rhythm II from causing false Flutter/AFib!)
    let trimmed = prList;
    if (prList.length >= 4) {
      const sortedPr = [...prList].sort((a, b) => a - b);
      const medPr = sortedPr[Math.floor(sortedPr.length / 2)];
      let worstIdx = 0;
      let worstDist = -1;
      for (let k = 0; k < sortedPr.length; k += 1) {
        const dist = Math.abs(sortedPr[k] - medPr);
        if (dist > worstDist) {
          worstDist = dist;
          worstIdx = k;
        }
      }
      if (worstDist >= 45) {
        trimmed = sortedPr.filter((_, idx) => idx !== worstIdx);
      }
    }
    const m = trimmed.reduce((a, b) => a + b, 0) / trimmed.length;
    prVarMs = round1(Math.sqrt(trimmed.reduce((acc, v) => acc + (v - m) * (v - m), 0) / trimmed.length));
  }
  const medPAmpAbs = pAmpList.length > 0 ? Math.abs(medianOf(pAmpList)) : 0;
  const medPBiphasic = pWinBiphasicList.length > 0 ? medianOf(pWinBiphasicList) : 0;
  // Fine AFib f-waves stay < 1.1 mm or oscillate (biPh >= 0.18); coarse AFib f-waves exceed 3.8 mm or oscillate;
  // genuine Mobitz I/II sinus P-waves stay unipolar (biPh ~0.02, < 0.18) and 1.1..3.6 mm on >=78% of beats.
  const isConsistentTallP = pPolarityConsistent && rawPRatio >= 0.78 && medPAmpAbs >= 1.1 && medPAmpAbs <= 3.6 && medPBiphasic < 0.18;
  const fWavePolluted = !isRegular && (!pPolarityConsistent || medPAmpAbs > 3.8 || medPBiphasic >= 0.18 || (!isConsistentTallP && (prVarMs >= 22 || rrCvPercent >= 15)));
  const pWaveRatio = round2(fWavePolluted ? Math.min(rawPRatio, 0.30) : rawPRatio);
  let pAmpMm = !clippedEdge && !fWavePolluted && pAmpList.length > 0 ? round1(medianOf(pAmpList)) : 0;
  let prMs = !clippedEdge && !fWavePolluted && prList.length > 0 ? Math.round(medianOf(prList)) : 0;
  if (isRegular && heartRateBpm > 0 && heartRateBpm < 118 && pWaveRatio >= 0.60 && pPolarityConsistent && prMs >= 115 && prMs <= 220 && prVarMs < 22 && flutterScore < 0.85) {
    flutterScore = 0;
  }

  let qtMs = !clippedEdge && qtList.length > 0 ? Math.round(medianOf(qtList)) : 0;
  const rrSec = heartRateBpm > 0 ? 60 / heartRateBpm : 0;
  let qtcMs = !clippedEdge && qtMs > 0 && rrSec > 0.23 ? clamp(Math.round(qtMs / Math.sqrt(rrSec)), 290, 680) : 0;
  let qtcFMs = !clippedEdge && qtMs > 0 && rrSec > 0.23 ? clamp(Math.round(qtMs / Math.cbrt(rrSec)), 290, 660) : 0;
  const tToRRatio = tToRList.length > 0 ? round2(medianOf(tToRList)) : 0;
  const tAmpMm = tAmpList.length > 0 ? round1(medianOf(tAmpList)) : 0;
  const tSignedMm = tSignedList.length > 0 ? round1(medianOf(tSignedList)) : 0;
  const hasPacerSpikesOut = peakCols.length >= 3 && pacerSpikeCount >= 2 && pacerSpikeCount >= peakCols.length * 0.60;
  const hasDeltaWaveOut = !isTorsades && !isVfib && prMs > 0 && prMs <= 122 && qrsMs >= 104 && isRegular && pWaveRatio >= 0.55 && deltaWaveVotes >= Math.max(1, Math.ceil(qrsList.length * 0.4));
  let hasPathologicalQOut = !isTorsades && !isVfib && qrsList.length >= 1 && pathQCount >= Math.max(1, Math.ceil(qrsList.length * 0.5));

  // Deterministic 24-Condition Differential Scoring Model (no fake diagnostic probability %!)
  const scoreMap = new Map<string, number>();
  const bump = (id: string, pts: number) => scoreMap.set(id, (scoreMap.get(id) ?? 0) + pts);

  const isV1 = leadNameHint === 'V1' || leadNameHint === 'V2';
  const isV6OrI = leadNameHint === 'V5' || leadNameHint === 'V6' || leadNameHint === 'I' || leadNameHint === 'aVL';
  const isInfLead = leadNameHint === 'II' || leadNameHint === 'III' || leadNameHint === 'aVF' || leadNameHint === 'Rhythm II';
  const clearSinusTachyBbb =
    isRegular &&
    pPolarityConsistent &&
    pWaveRatio >= 0.72 &&
    prMs >= 110 &&
    prMs <= 240 &&
    prVarMs < 20 &&
    heartRateBpm < 165;
  const looksMonomorphicVtach =
    !isTorsades &&
    !isVfib &&
    !clearSinusTachyBbb &&
    heartRateBpm >= 135 &&
    isRegular &&
    (qrsMs >= 120 || (qrsMs >= 105 && flatBaselineFrac < 0.30 && p2pPx / verticalPxPerMm >= 5.0));
  const suppressMetrics = isTorsades || isVfib;
  let outHr = heartRateBpm;
  let outQrsMs = qrsMs;
  let outStDeviationMm = stDeviationMm;
  let outPWaveRatio = pWaveRatio;
  if (suppressMetrics) {
    outHr = 0;
    outQrsMs = 0;
    outStDeviationMm = 0;
    outPWaveRatio = 0;
    pAmpMm = 0;
    prMs = 0;
    prVarMs = 0;
    qtMs = 0;
    qtcMs = 0;
    qtcFMs = 0;
    hasPathologicalQOut = false;
  } else if (looksMonomorphicVtach) {
    prMs = 0;
    prVarMs = 0;
    hasPathologicalQOut = false;
  }

  if (isTorsades) {
    bump('torsades', 92);
    bump('vfib', 52);
  } else if (isVfib) {
    bump('vfib', 92);
    bump('torsades', 45);
  } else {
    if (outHr >= 60 && outHr <= 100 && isRegular && outPWaveRatio >= 0.65 && outQrsMs > 0 && outQrsMs < 120 && prMs >= 115 && prMs <= 205 && Math.abs(outStDeviationMm) < 1.2) {
      bump('nsr', 82);
    }
    if (looksMonomorphicVtach) {
      bump('vtach', 92);
      bump('svt', 48);
    } else {
      const isFlutterRate = Math.abs(outHr - 150) <= 12 || Math.abs(outHr - 100) <= 8 || Math.abs(outHr - 75) <= 8;
      const flutterStrong =
        flutterScore >= 0.50 &&
        outQrsMs < 120 &&
        (isFlutterRate || outHr >= 135 || (outPWaveRatio < 0.55 && prVarMs > 25) || flutterScore >= 0.78);
      if (
        flutterScore >= 0.44 &&
        outQrsMs < 120 &&
        !(isRegular && pPolarityConsistent && outPWaveRatio >= 0.65 && outHr < 118 && !isFlutterRate && flutterScore < 0.78) &&
        (isFlutterRate || outPWaveRatio < 0.62 || flutterStrong)
      ) {
        bump('aflutter', flutterStrong ? 94 : 80 + (isFlutterRate ? 10 : 0));
      }
      const isChbSingle = outHr > 0 && outHr <= 44 && isRegular && (prVarMs >= 32 || (rawPRatio >= 0.35 && prMs === 0) || (outQrsMs >= 120 && prVarMs >= 25));
      if (isChbSingle) {
        bump('av_block_3', 92);
        prMs = 0;
      }
      if (outHr > 100 && isRegular && outPWaveRatio >= 0.55 && outQrsMs < 120 && !flutterStrong) bump('sinus_tachy', 76);
      if (outHr > 0 && outHr < 60 && isRegular && outPWaveRatio >= 0.55 && outQrsMs < 120 && !isChbSingle) bump('sinus_brady', 78);
      if (!isRegular && outPWaveRatio < 0.45 && outQrsMs < 120 && rrCvPercent >= 10) bump('afib', 86);
      const hasDroppedBeatGap = rawRrMm.some((r) => r >= prelimMedRr * 1.65);
      const isMobitz1 = !isRegular && pPolarityConsistent && outPWaveRatio >= 0.50 && prVarMs >= 24;
      const isMobitz2 = !isRegular && pPolarityConsistent && outPWaveRatio >= 0.50 && prVarMs < 24 && hasDroppedBeatGap;
      if (isMobitz1) bump('av_block_2_mobitz1', 84);
      if (isMobitz2) bump('av_block_2_mobitz2', 82);
      if (!isRegular && outPWaveRatio >= 0.65 && prVarMs < 24 && outQrsMs < 120 && !isMobitz1 && !isMobitz2) bump('sinus_arrhythmia', 68);
      if (outHr >= 145 && isRegular && outPWaveRatio < 0.45 && outQrsMs < 120 && flutterScore < 0.42) bump('svt', 76);
      if (prMs > 205 && isRegular && outPWaveRatio >= 0.55 && !flutterStrong && !isChbSingle) bump('av_block_1', 82);
      if (pvcCount >= 1) bump('pvc', 68);
      if (pacCount >= 1 && !scoreMap.has('afib') && !isMobitz1 && !isMobitz2) bump('pac', 64);
    }
    if (!looksMonomorphicVtach && outQrsMs >= 120 && outHr < 165 && outHr > 0) {
      if (isV1 && hasTerminalRPrime) bump('rbbb', 80);
      else if (isV1 && qrsNetMm < -1.0) bump('lbbb', 80);
      else if (isV6OrI && qrsNetMm > 1.5) bump('lbbb', 60);
      else {
        bump('rbbb', 52);
        bump('lbbb', 52);
      }
    }
    const hasDeltaWaveIn = !looksMonomorphicVtach && prMs > 0 && prMs <= 122 && outQrsMs >= 104 && isRegular && outPWaveRatio >= 0.55 && deltaWaveVotes >= Math.max(1, Math.ceil(qrsList.length * 0.4));
    if (hasDeltaWaveIn) bump('wpw', 84);
    else if (!looksMonomorphicVtach && prMs > 0 && prMs < 118 && outQrsMs >= 108 && isRegular && outPWaveRatio >= 0.6) bump('wpw', 70);
    const singleLooksLbbb = !looksMonomorphicVtach && outQrsMs >= 120 && isV1 && qrsNetMm < -1.0 && !hasTerminalRPrime;
    const singleSgarbossaRatio = singleLooksLbbb && qrsMinNegMm < -1.0 ? outStDeviationMm / Math.abs(qrsMinNegMm) : 0;
    const stElevThresh = isV1 ? 2.0 : 1.0;
    if (!looksMonomorphicVtach) {
      if (outStDeviationMm >= stElevThresh && (!singleLooksLbbb || singleSgarbossaRatio > 0.25)) {
        if (isInfLead) bump('stemi_inferior', 78);
        else bump('stemi_anterior', 74);
        if (stShape === 'concave' && outStDeviationMm < 2.5) bump('pericarditis', 58);
      } else if (outStDeviationMm <= -1.0 && !singleLooksLbbb) {
        bump('hypokalemia', 52);
      }
      if (tToRRatio >= 0.64 && tAmpMm >= 4.0 && pAmpMm < 2.4 && !singleLooksLbbb) {
        bump('hyperkalemia', outQrsMs >= 120 && pAmpMm < 1.8 && tAmpMm >= 4.5 ? 78 : 72);
      }
      if (
        qtcFMs >= 480 &&
        outQrsMs < 120 &&
        !scoreMap.has('afib') &&
        !scoreMap.has('stemi_anterior') &&
        !scoreMap.has('stemi_inferior')
      ) {
        bump('torsades', 58);
      }
    }
    if (scoreMap.size === 0) bump('nsr', 25);
  }

  // v2.9.5 Dual-Head Offline Neural + 100 Hz Spectral Fusion Layer (Head A: 24 Canonical Classes)
  const signal100HzMv = resampleSignalTo100HzMv(signalMm, activeStart, activeEnd, pxPerMmX, safeSpeed);
  const spectral = extractSpectralFeatures100Hz(signal100HzMv);
  const v1DeepNeg = isV1 && qrsNetMm < -1.5 ? Math.min(1.0, Math.abs(qrsNetMm) / 8.0) : 0.0;
  const maxRrRatio = rawRrMm.length > 0 && prelimMedRr > 0 ? Math.max(...rawRrMm) / prelimMedRr : 1.0;
  const neuralPred = predictEcgNeuralProbabilities({
    heartRateBpm: outHr,
    rrCvPercent,
    pWaveRatio: outPWaveRatio,
    prMs,
    qrsMs: outQrsMs,
    qtcFMs,
    stDeviationMm: outStDeviationMm,
    stConvex: stShape === 'convex',
    stConcave: stShape === 'concave',
    tToRRatio,
    tAmpMm: tSignedMm,
    flutterScore,
    flatBaselineFrac,
    crestFactor: spectral.crestFactor,
    spindleRatio,
    zcrHz,
    band2to4Ratio: spectral.band2to4Ratio,
    band4to6Ratio: spectral.band4to6Ratio,
    spectralEntropy: spectral.spectralEntropy,
    v1DeepNeg,
    hasTerminalRPrime,
    isInferiorLead: isInfLead,
    maxRrRatio,
    prVarMs,
    pvcCount,
    pacCount,
  });
  // v3.4.8: Isolate synthetic Head A so it cannot override confident deterministic DSP classifications;
  // only permitted as a low-weight tie-breaker (+8 max) when deterministic DSP has no confident match (< 60).
  const maxDspScore = scoreMap.size > 0 ? Math.max(...scoreMap.values()) : 0;
  if (!isTorsades && !isVfib && maxDspScore < 60 && neuralPred.topProb >= 0.70) {
    const nc = neuralPred.topClass;
    const blockedBySafety =
      (nc === 'sinus_brady' && outHr >= 60) ||
      (nc === 'sinus_tachy' && (outHr <= 100 || scoreMap.has('aflutter'))) ||
      (nc === 'nsr' && (outHr < 60 || outHr > 100)) ||
      (nc === 'vtach' && (outQrsMs < 105 || outHr < 130 || clearSinusTachyBbb)) ||
      (nc === 'wpw' && (prMs <= 0 || prMs >= 120)) ||
      (nc === 'av_block_1' && (prMs <= 205 || scoreMap.has('aflutter'))) ||
      (nc === 'afib' && (isRegular || scoreMap.has('av_block_2_mobitz1') || scoreMap.has('av_block_2_mobitz2'))) ||
      (nc === 'pvc' && pvcCount < 1) ||
      (nc === 'pac' && (pacCount < 1 || scoreMap.has('afib'))) ||
      (nc === 'hypokalemia' && (outStDeviationMm > -0.8 || looksMonomorphicVtach)) ||
      (nc === 'torsades' && (looksMonomorphicVtach || qtcFMs < 480 || outQrsMs >= 120)) ||
      (scoreMap.has('vtach') && (nc === 'sinus_tachy' || nc === 'stemi_anterior' || nc === 'stemi_inferior' || nc === 'hypokalemia' || nc === 'torsades')) ||
      (outQrsMs >= 120 && isV1 && qrsNetMm < -1.5 && (nc === 'rbbb' || nc === 'stemi_anterior'));
    if (!blockedBySafety) {
      bump(neuralPred.topClass, Math.round(neuralPred.topProb * 8));
    }
  }

  const ranked = Array.from(scoreMap.entries())
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3);
  const suspectedPatterns = ranked.map((r) => r[0]);
  const differentialScores: EcgDifferentialItem[] = ranked.map(([id, score]) => ({
    id,
    score: clamp(score, 10, 95),
    tier: score >= 70 ? 'strong' : score >= 48 ? 'consider' : 'rule_out'
  }));

  // Honest Signal / Image Quality Score (NOT diagnostic confidence!)
  let quality = 20;
  if (grid2DLocked) quality += 30;
  else if (gridCalibrated) quality += 20;
  if (activeCols > w * 0.65) quality += 20;
  else if (activeCols > w * 0.38) quality += 12;
  if (peakCols.length >= 4 || looksChaotic) quality += 20;
  else if (peakCols.length >= 2) quality += 10;
  if (leftPulse.found || rightPulse.found) quality += 10;
  if (clippedEdge) quality = Math.min(quality, 45);
  const signalQualityPercent = clamp(quality, 15, 98);

  // Findings descriptions
  const findingsEn: string[] = [];
  const findingsAr: string[] = [];
  if (clippedEdge) {
    findingsEn.push('Clipped Lead: Waveform contacts the crop border — PR/QTc suppressed.');
    findingsAr.push('تنبيه: الإشارة ملامسة لحافة القص — تم إخفاء PR/QTc غير الموثوقين.');
  }
  findingsEn.push(
    grid2DLocked
      ? `2D Grid Locked (X: ${round1(pxPerMmX)} px/mm, Y: ${round1(pxPerMmY)} px/mm • ~${round1(durationSec)} s • ${detectedGainMmPerMv} mm/mV).`
      : gridCalibrated
        ? `Grid Locked (${round1(pxPerMmX)} px/mm • ~${round1(durationSec)} s • ${detectedGainMmPerMv} mm/mV).`
        : `Estimated scale (${round1(pxPerMmX)} px/mm • ${safeSpeed} mm/s).`
  );
  findingsAr.push(gridCalibrated ? 'تم قفل مقياس الشبكة بنجاح.' : 'تم استخدام مقياس تقديري للشبكة.');

  if (isTorsades) {
    findingsEn.push('Polymorphic undulating sinusoidal activity with spindle modulation — evaluate immediately for Torsades de Pointes.');
  } else if (isVfib) {
    findingsEn.push('Chaotic irregular oscillation without discrete QRS complexes — evaluate immediately for Ventricular Fibrillation.');
  } else if (outHr > 0) {
    const rateLabel = outHr > 100 ? 'Tachycardia' : outHr < 60 ? 'Bradycardia' : 'Normal rate';
    findingsEn.push(`${rateLabel} (~${outHr} bpm) • ${isRegular ? 'Regular' : 'Irregular'} R-R (CV ${rrCvPercent}%).`);
    findingsAr.push(`المعدل ~${outHr} نبضة/دقيقة (${isRegular ? 'منتظم' : 'غير منتظم'}، CV ${rrCvPercent}%).`);
  }
  if (pInspected > 0 && !looksChaotic && !looksMonomorphicVtach) {
    const pPct = Math.round(outPWaveRatio * 100);
    findingsEn.push(`P-wave presence: ${pPct}%${prMs > 0 ? ` • PR ~${prMs} ms` : ''}${flutterScore >= 0.36 ? ` • Sawtooth F-wave index ${flutterScore}` : ''}.`);
  }
  if (outQrsMs > 0 && !looksChaotic) {
    const qrsTag = looksMonomorphicVtach ? 'Wide — VTach suspect' : outQrsMs >= 120 ? 'Wide' : 'Narrow';
    findingsEn.push(
      `QRS ~${outQrsMs} ms (${qrsTag})${qtcFMs > 0 ? ` • QTcF ~${qtcFMs} ms (Bazett ${qtcMs} ms)` : ''}.`
    );
  }
  if (!looksChaotic) {
    const stSign = outStDeviationMm >= 0 ? '+' : '';
    findingsEn.push(
      `ST (J+20ms): ${stSign}${outStDeviationMm.toFixed(1)} mm${outStDeviationMm >= 1.0 ? ` (${stShape})` : ''}.`
    );
    if (hasPacerSpikesOut) {
      findingsEn.push(`Pacemaker spikes detected (${pacerSpikeCount}/${peakCols.length} beats) — evaluate Paced Rhythm (standard STEMI/LBBB rules suppressed unless Sgarbossa+).`);
    }
    if (hasDeltaWaveOut) {
      findingsEn.push('Slurred QRS initial upstroke (Delta wave) with short PR — classic WPW pre-excitation.');
    }
    if (hasPathologicalQOut) {
      findingsEn.push('Pathological Q-wave morphology (>=40 ms, >=25% R depth) — correlate for prior/old myocardial infarction.');
    }
  }

  // Peak-preserving output samples (up to 900 pts)
  const outPoints = Math.min(w, 900);
  const samplesMmY: number[] = [];
  for (let i = 0; i < outPoints; i += 1) {
    const bStart = clamp(Math.floor((i * w) / outPoints), 0, w - 1);
    const bEnd = clamp(Math.max(bStart, Math.floor(((i + 1) * w) / outPoints) - 1), bStart, w - 1);
    let bestVal = signalMm[bStart];
    let bestAbs = Math.abs(bestVal);
    for (let k = bStart; k <= bEnd; k += 1) {
      const a = Math.abs(signalMm[k]);
      if (a > bestAbs) {
        bestAbs = a;
        bestVal = signalMm[k];
      }
    }
    samplesMmY.push(round2(bestVal));
  }

  return {
    ok: true,
    widthMm: round1(widthMm),
    durationSec: round1(durationSec),
    paperSpeedMmPerSec: safeSpeed,
    gridCalibrated,
    grid2DLocked,
    clippedEdge,
    pxPerMm: round1(pxPerMmX),
    pxPerMmY: round1(pxPerMmY),
    detectedGainMmPerMv,
    heartRateBpm: outHr,
    isRegular,
    rrCvPercent,
    pWaveRatio: outPWaveRatio,
    pAmpMm,
    prMs,
    prVarMs,
    qrsMs: outQrsMs,
    qrsNetMm,
    qrsMaxPosMm,
    qrsMinNegMm,
    hasTerminalRPrime,
    qtMs,
    qtcMs,
    qtcFMs,
    tToRRatio,
    tAmpMm: tSignedMm,
    stDeviationMm: outStDeviationMm,
    stShape,
    flutterScore,
    pvcCount,
    pacCount,
    pacerSpikeCount,
    hasPacerSpikes: hasPacerSpikesOut,
    hasDeltaWave: hasDeltaWaveOut,
    hasPathologicalQ: hasPathologicalQOut,
    suppressMetrics,
    signal100HzMv: Array.from(signal100HzMv),
    rPeaksCount: peakCols.length,
    rPeaksCol: peakCols,
    rPeaksMm,
    samplesMmY,
    smoothTraceY: Array.from(smoothY),
    findingsAr,
    findingsEn,
    suspectedPatterns,
    differentialScores,
    signalQualityPercent,
    confidencePercent: signalQualityPercent
  };
}

function makeErrorDsp(error: string, widthMm: number, durationSec: number, speed: number): EcgDspSignalOutput {
  return {
    ok: false,
    error,
    widthMm: round1(widthMm),
    durationSec: round1(durationSec),
    paperSpeedMmPerSec: speed,
    gridCalibrated: false,
    grid2DLocked: false,
    clippedEdge: false,
    pxPerMm: 0,
    pxPerMmY: 0,
    detectedGainMmPerMv: 10,
    heartRateBpm: 0,
    isRegular: true,
    rrCvPercent: 0,
    pWaveRatio: 0,
    pAmpMm: 0,
    prMs: 0,
    prVarMs: 0,
    qrsMs: 0,
    qrsNetMm: 0,
    hasTerminalRPrime: false,
    qtMs: 0,
    qtcMs: 0,
    qtcFMs: 0,
    tToRRatio: 0,
    stDeviationMm: 0,
    stShape: 'flat',
    flutterScore: 0,
    pvcCount: 0,
    pacCount: 0,
    rPeaksCount: 0,
    rPeaksCol: [],
    rPeaksMm: [],
    samplesMmY: [],
    smoothTraceY: [],
    findingsAr: [],
    findingsEn: [],
    suspectedPatterns: [],
    differentialScores: [],
    signalQualityPercent: 0,
    confidencePercent: 0
  };
}

/**
 * Full 12-Lead Multi-Lead Clinical Synthesis:
 *  - Electrical Axis from Leads I, II, aVF
 *  - Contiguous ST Territories (Anterior, Inferior, Lateral, Anterolateral, Diffuse Pericarditis, aVR/LM)
 *  - RBBB vs LBBB differentiation (V1 rSR' vs deep QS + I/V6 broad R vs slurred S)
 *  - Consensus Rhythm, HR, PR, QRS, QTcF
 */
export function synthesize12LeadFindings(leads: EcgLeadForSynthesis[], resnet1D?: EcgResNet1DPrediction | null): EcgMultiLeadSynthesis {
  const valid = leads.filter((l) => l.ok);
  const byName = new Map(valid.map((l) => [l.leadName, l]));
  const bullets: string[] = [];
  const differentials: string[] = [];

  // Low-resolution / uncalibrated thumbnail guard (pxPerMm < 2.0 or uncalibrated)
  const pxVals = valid.map((l) => l.pxPerMm).filter((v): v is number => typeof v === 'number' && v > 0);
  const minOrMedPx = pxVals.length > 0 ? medianOf(pxVals) : 4.0;
  const anyCalibrated = valid.some((l) => l.gridCalibrated !== false);
  const lowResWarning = (pxVals.length > 0 && minOrMedPx < 2.0) || !anyCalibrated;
  const qualityVals = valid.map((l) => l.signalQualityPercent).filter((q): q is number => typeof q === 'number' && q > 0);
  const avgQuality = qualityVals.length > 0 ? qualityVals.reduce((a, b) => a + b, 0) / qualityVals.length : 100;
  const clippedRatio = valid.length > 0 ? valid.filter((l) => l.clippedEdge).length / valid.length : 0;
  const abstentionRecommended = lowResWarning || (valid.length >= 4 && clippedRatio >= 0.5) || (qualityVals.length >= 3 && avgQuality < 55);
  const severeAbstention = abstentionRecommended && (lowResWarning || (valid.length >= 4 && clippedRatio >= 0.5) || (qualityVals.length >= 3 && avgQuality < 55));

  // v3.3.1 Multi-lead Consensus Gate for V-Fib / Torsades:
  // Never let a single clipped, low-quality, or tombstone-ST lead hijack a 12-lead ECG into V-Fib/Torsades!
  let isTorsades = false;
  let isVfib = false;
  if (valid.length >= 3) {
    const cleanForChaos = valid.filter((l) => !l.clippedEdge && (l.signalQualityPercent ?? 100) >= 55);
    const regularHrLeads = valid.filter(
      (l) => !l.clippedEdge && l.heartRateBpm > 0 && l.heartRateBpm <= 240 && (l.rPeaksCount ?? 2) >= 2
    ).length;
    const torsadesVotes = cleanForChaos.filter((l) => l.suspectedPatterns?.[0] === 'torsades' && l.heartRateBpm === 0).length;
    const vfibVotes = cleanForChaos.filter((l) => l.suspectedPatterns?.[0] === 'vfib' && l.heartRateBpm === 0).length;
    const chaoticVotes = torsadesVotes + vfibVotes;
    const minChaoticVotes = Math.max(3, Math.ceil(Math.max(3, cleanForChaos.length) * 0.40));
    const consensusChaotic =
      cleanForChaos.length >= 2 &&
      chaoticVotes >= minChaoticVotes &&
      regularHrLeads < Math.ceil(valid.length * 0.45);
    isTorsades = consensusChaotic && torsadesVotes >= vfibVotes;
    isVfib = consensusChaotic && !isTorsades;
  } else {
    isTorsades = valid.some(
      (l) => !l.clippedEdge && (l.signalQualityPercent ?? 100) >= 45 && l.suspectedPatterns?.[0] === 'torsades' && l.heartRateBpm === 0
    );
    isVfib =
      !isTorsades &&
      valid.some(
        (l) => !l.clippedEdge && (l.signalQualityPercent ?? 100) >= 45 && l.suspectedPatterns?.[0] === 'vfib' && l.heartRateBpm === 0
      );
  }
  const suppressMetrics = isTorsades || isVfib;

  const hrs = valid.map((l) => l.heartRateBpm).filter((h) => h > 0);
  const rhythmII = byName.get('Rhythm II');
  const rhythmHasValidRate = Boolean(rhythmII && rhythmII.heartRateBpm > 0 && (rhythmII.rPeaksCount ?? 2) >= 2);
  let consensusHr = suppressMetrics ? 0 : rhythmHasValidRate && rhythmII ? rhythmII.heartRateBpm : Math.round(medianOf(hrs));

  // AHA/ACC Global QRS Duration: 80th percentile (75th-85th) of clean non-clipped standard leads
  // (deduplicate Rhythm II when >= 6 standard leads are valid so Rhythm II doesn't double-weight Lead II).
  const nonClipped = valid.filter((l) => !l.clippedEdge);
  const highQualityNonClipped = nonClipped.filter((l) => (l.signalQualityPercent ?? 100) >= 60);
  const stdClean = highQualityNonClipped.filter((l) => l.leadName !== 'Rhythm II');
  const stdNonClipped = nonClipped.filter((l) => l.leadName !== 'Rhythm II');
  const qrsSource =
    stdClean.length >= 5
      ? stdClean
      : stdNonClipped.length >= 6
        ? stdNonClipped
        : nonClipped.length >= 3
          ? nonClipped
          : valid;
  const qrsPool = qrsSource.map((l) => l.qrsMs).filter((q) => q > 0).sort((a, b) => a - b);
  let consensusQrs = 0;
  const medianQrs = qrsPool.length > 0 ? Math.round(medianOf(qrsPool)) : 0;
  if (!suppressMetrics && qrsPool.length > 0) {
    const pIdx = clamp(Math.floor((qrsPool.length - 1) * 0.80), 0, qrsPool.length - 1);
    const pIdxHi = Math.min(qrsPool.length - 1, pIdx + 1);
    const frac = (qrsPool.length - 1) * 0.80 - pIdx;
    consensusQrs = Math.round(qrsPool[pIdx] + (qrsPool[pIdxHi] - qrsPool[pIdx]) * frac);
  }
  const qtcList = valid.filter((l) => !l.clippedEdge && (l.qtcFMs || l.qtcMs || 0) > 0).map((l) => l.qtcFMs || l.qtcMs || 0);
  let consensusQtcF = suppressMetrics ? 0 : Math.round(medianOf(qtcList));
  const prList = valid.filter((l) => !l.clippedEdge && l.prMs > 0).map((l) => l.prMs);
  let consensusPr = suppressMetrics ? 0 : Math.round(medianOf(prList));
  if (lowResWarning || severeAbstention) {
    consensusPr = 0;
    consensusQrs = 0;
  }

  const irregLeads = valid.filter((l) => !l.isRegular).length;
  const rrCvList = valid.filter((l) => l.heartRateBpm > 0).map((l) => l.rrCvPercent);
  const consensusRrCvPercent = rhythmHasValidRate && rhythmII ? rhythmII.rrCvPercent : round1(medianOf(rrCvList));
  const baseRegular = rhythmHasValidRate && rhythmII ? rhythmII.isRegular : irregLeads < Math.ceil(valid.length * 0.5);
  const consensusRegular = baseRegular && consensusRrCvPercent < 12.0;
  const avgP = valid.length > 0 ? valid.reduce((s, l) => s + l.pWaveRatio, 0) / valid.length : 0;
  const globalP = rhythmHasValidRate && rhythmII ? rhythmII.pWaveRatio : avgP;
  const maxFlutter = Math.max(0, ...valid.map((l) => l.flutterScore ?? 0));
  const avgTR = valid.length > 0 ? valid.reduce((s, l) => s + (l.tToRRatio ?? 0), 0) / valid.length : 0;
  const prVarList = valid.filter((l) => !l.clippedEdge && typeof l.prVarMs === 'number' && l.prVarMs > 0).map((l) => l.prVarMs as number);
  const consensusPrVar = prVarList.length > 0 ? medianOf(prVarList) : 0;

  if (lowResWarning) {
    bullets.push('Low-resolution / estimated scale detected — time-sensitive Wide QRS / BBB / Severe Bradycardia calls suppressed.');
  }

  // 1. Electrical Axis (Two-Lead Rule + Lead II confirmation using cleaned interior-beat qrsNetMm)
  const leadI = byName.get('I');
  const leadII = byName.get('II') || rhythmII;
  const leadAVF = byName.get('aVF');
  let axisQuadrant: EcgMultiLeadSynthesis['axisQuadrant'] = 'unknown';
  let axisLabel = 'Axis pending (need I & aVF)';
  if (!suppressMetrics && leadI && leadAVF && typeof leadI.qrsNetMm === 'number' && typeof leadAVF.qrsNetMm === 'number') {
    const iPos = leadI.qrsNetMm >= 0;
    const fPos = leadAVF.qrsNetMm >= 0;
    const iiNeg = leadII && typeof leadII.qrsNetMm === 'number' ? leadII.qrsNetMm < 0 : false;
    if (iPos && fPos) {
      axisQuadrant = 'normal';
      axisLabel = 'Normal Axis (-30° to +90°)';
    } else if (iPos && !fPos) {
      axisQuadrant = iiNeg ? 'lad' : 'normal';
      axisLabel = iiNeg ? 'Left Axis Deviation (-30° to -90°)' : 'Borderline Left Axis (~0° to -30°)';
    } else if (!iPos && fPos) {
      axisQuadrant = 'rad';
      axisLabel = 'Right Axis Deviation (+90° to +180°)';
    } else {
      axisQuadrant = 'extreme';
      axisLabel = 'Extreme Axis Deviation (-90° to ±180°)';
    }
    bullets.push(`Electrical axis: ${axisLabel} (I net ${leadI.qrsNetMm >= 0 ? '+' : ''}${leadI.qrsNetMm} mm, aVF net ${leadAVF.qrsNetMm >= 0 ? '+' : ''}${leadAVF.qrsNetMm} mm).`);
  }

  // 2. STRICT BBB CLASSIFIER FIRST (runs BEFORE ST/STEMI rules!)
  // LBBB requires ALL: global QRS >= 125 ms + median QRS >= 115 ms + deep QS/rS in V1-V2 (no R') + broad/notched dominant R
  // (absent septal Q) AND majority discordant/inverted T or ST depression in lateral leads (I, aVL, V5, V6).
  let bundleBranch: EcgMultiLeadSynthesis['bundleBranch'] = 'none';
  const v1Lead = byName.get('V1');
  const v2Lead = byName.get('V2');
  const v3Lead = byName.get('V3');
  const v5Lead = byName.get('V5');
  const v6Lead = byName.get('V6');
  const avlLead = byName.get('aVL');
  const allowBbbAtRate =
    consensusHr < 135 ||
    (consensusHr < 165 && consensusRegular && globalP >= 0.72 && consensusPr >= 110 && consensusPr <= 240 && consensusPrVar < 20);
  if (!suppressMetrics && !lowResWarning && allowBbbAtRate && consensusQrs >= 120) {
    const v1Net = v1Lead?.qrsNetMm ?? 0;
    const v1DeepQsOrRs = Boolean(v1Lead && v1Net <= -1.5 && !v1Lead.hasTerminalRPrime);
    const v2DeepNeg = Boolean(v2Lead && ((v2Lead.qrsNetMm ?? 0) <= -0.8 || (v2Lead.qrsMinNegMm ?? 0) <= -2.5));
    const latLeads = [leadI, avlLead, v5Lead, v6Lead].filter((l): l is EcgLeadForSynthesis => Boolean(l));
    const latUpright = latLeads.filter((l) => (l.qrsNetMm ?? 0) > 0.5 || (l.qrsMaxPosMm ?? 0) >= 2.5);
    const latQCount = latUpright.filter((l) => l.hasPathologicalQ).length;
    const latNoSeptalQ =
      latQCount <= (latUpright.length >= 3 ? 1 : 0) &&
      !(leadI?.hasPathologicalQ && avlLead?.hasPathologicalQ);
    const latDiscordant = latUpright.filter((l) => (l.tAmpMm ?? 0) <= 0.15 || l.stDeviationMm <= -0.3);
    const v1V2Confirm = v1DeepQsOrRs && (!v2Lead || v2DeepNeg || latDiscordant.length >= 3);
    const meetsStrictLbbb =
      consensusQrs >= 125 &&
      medianQrs >= 115 &&
      v1V2Confirm &&
      (latLeads.length === 0 || (
        latUpright.length >= Math.min(2, latLeads.length) &&
        latNoSeptalQ &&
        latDiscordant.length >= Math.max(1, Math.ceil(latUpright.length * 0.6))
      ));

    if (meetsStrictLbbb) {
      bundleBranch = 'lbbb';
      bullets.push(`Global QRS (~${consensusQrs} ms, p80) with deep QS/rS in V1${v2DeepNeg ? '/V2' : ''}, broad monophasic lateral R (no septal Q), and lateral discordant T/ST confirms LBBB.`);
    } else if (v1Lead && v1Net > -1.0 && (v1Lead.hasTerminalRPrime || (v1Lead.qrsMs >= 120 && v1Net > 0.8))) {
      bundleBranch = 'rbbb';
      bullets.push(`Wide QRS (~${consensusQrs} ms) with terminal R' / upright complex in V1 favors RBBB.`);
    } else if (consensusQrs >= 125 && medianQrs >= 120) {
      bundleBranch = 'ivcd';
      bullets.push(`Wide QRS (~${consensusQrs} ms) — non-specific intraventricular conduction delay (IVCD).`);
    }
  }

  // 3. STRICT ANATOMICAL CONTIGUITY & LVH/RVH STEMI-MIMIC GUARDS
  const stOf = (name: string) => byName.get(name)?.stDeviationMm ?? 0;
  const infDepr = ['II', 'III', 'aVF'].filter((n) => byName.has(n) && stOf(n) <= -0.9);
  const meetsStElev = (name: string): boolean => {
    const lead = byName.get(name);
    if (!lead || lead.clippedEdge) return false;
    const isConcaveNoRecip = lead.stShape !== 'convex' && infDepr.length < 2;
    if (name === 'V2' || name === 'V3') {
      return lead.stDeviationMm >= (isConcaveNoRecip ? 2.5 : 2.0);
    }
    if (name === 'V1') {
      const v2ConvexOrHigh = stOf('V2') >= 3.0 || byName.get('V2')?.stShape === 'convex' || stOf('V4') >= 2.0;
      return lead.stDeviationMm >= (isConcaveNoRecip && !v2ConvexOrHigh ? 2.0 : 1.0);
    }
    return lead.stDeviationMm >= 1.0;
  };
  const hasAdjacentPair = (pairs: ReadonlyArray<readonly [string, string]>, elevatedSet: Set<string>): boolean =>
    pairs.some(([a, b]) => elevatedSet.has(a) && elevatedSet.has(b));

  const antElev = ['V1', 'V2', 'V3', 'V4'].filter(meetsStElev);
  const infElev = ['II', 'III', 'aVF'].filter(meetsStElev);
  const latElev = ['I', 'aVL', 'V5', 'V6'].filter(meetsStElev);
  const elevSet = new Set([...antElev, ...infElev, 'V4', ...latElev].filter(meetsStElev));
  const hasAntContig = hasAdjacentPair([['V1', 'V2'], ['V2', 'V3'], ['V3', 'V4']], elevSet);
  const hasInfContig = hasAdjacentPair([['II', 'III'], ['III', 'aVF'], ['II', 'aVF']], elevSet);
  const hasLatContig = hasAdjacentPair([['I', 'aVL'], ['V4', 'V5'], ['V5', 'V6']], elevSet);

  const allElev = valid.filter((l) => l.leadName !== 'aVR' && l.leadName !== 'Rhythm II' && meetsStElev(l.leadName));
  const latDepr = ['I', 'aVL'].filter((n) => byName.has(n) && stOf(n) <= -0.9);
  const diffDepr = valid.filter((l) => l.leadName !== 'aVR' && l.leadName !== 'Rhythm II' && l.stDeviationMm <= -1.0);
  const concaveCount = allElev.filter((l) => l.stShape === 'concave').length;
  const convexCount = allElev.filter((l) => l.stShape === 'convex').length;
  const latStrainDepr = ['I', 'aVL', 'V5', 'V6'].filter(
    (n) => byName.has(n) && (stOf(n) <= -0.8 || (byName.get(n)?.tAmpMm ?? 0) <= -1.5)
  );

  // LVH Voltage Criteria (Sokolow-Lyon >= 35 mm OR Cornell >= 28 mm OR Romhilt-Estes R(aVL)>=11mm + lateral strain) BEFORE STEMI rules!
  const sDepthV1 = Math.abs(Math.min(0, v1Lead?.qrsMinNegMm ?? v1Lead?.qrsNetMm ?? 0));
  const sDepthV2 = Math.abs(Math.min(0, v2Lead?.qrsMinNegMm ?? v2Lead?.qrsNetMm ?? 0));
  const sDepthV3 = Math.abs(Math.min(0, v3Lead?.qrsMinNegMm ?? v3Lead?.qrsNetMm ?? 0));
  const rHeightV5 = Math.max(0, v5Lead?.qrsMaxPosMm ?? v5Lead?.qrsNetMm ?? 0);
  const rHeightV6 = Math.max(0, v6Lead?.qrsMaxPosMm ?? v6Lead?.qrsNetMm ?? 0);
  const rHeightAvl = Math.max(0, avlLead?.qrsMaxPosMm ?? avlLead?.qrsNetMm ?? 0);
  const sokolowMm = Math.max(sDepthV1, sDepthV2) + Math.max(rHeightV5, rHeightV6);
  const cornellMm = rHeightAvl + sDepthV3;
  const hasLvhPattern =
    !suppressMetrics &&
    bundleBranch !== 'lbbb' &&
    (sokolowMm >= 35 ||
      cornellMm >= 28 ||
      ((sokolowMm >= 30 || cornellMm >= 24) && (axisQuadrant === 'lad' || latStrainDepr.length >= 2)) ||
      (rHeightAvl >= 11 && latStrainDepr.length >= 2 && (Math.max(rHeightV5, rHeightV6) >= 14 || sokolowMm >= 26)) ||
      (sokolowMm >= 28 && latStrainDepr.length >= 3));
  const antOnlyV1toV3 = hasAntContig && !antElev.includes('V4') && !hasLatContig;
  const lvhSecondaryStMimic =
    hasLvhPattern &&
    antOnlyV1toV3 &&
    infDepr.length === 0 &&
    convexCount === 0 &&
    antElev.every((n) => {
      const ld = byName.get(n);
      const sD = Math.abs(Math.min(0, ld?.qrsMinNegMm ?? ld?.qrsNetMm ?? 0));
      return sD < 2.0 ? false : (ld?.stDeviationMm ?? 0) / sD < 0.25;
    });

  let territory: EcgMultiLeadSynthesis['territory'] = 'none';
  let sgarbossaPositive = false;

  if (!suppressMetrics) {
    if (bundleBranch === 'lbbb') {
      // LBBB Appropriate Discordance & Modified Sgarbossa Criteria Gate:
      // Standard STEMI, Pericarditis, Hyperkalemia, LVH Strain, and Q-wave MI rules are SUPPRESSED in LBBB!
      const sgarbossaReasons: string[] = [];
      const sgarbossaLeads: string[] = [];
      for (const l of valid) {
        if (l.leadName === 'aVR' || l.leadName === 'Rhythm II' || l.clippedEdge) continue;
        const net = l.qrsNetMm ?? 0;
        const st = l.stDeviationMm;
        if (net > 1.0 && st >= 1.0) {
          sgarbossaReasons.push(`Concordant ST elevation in ${l.leadName} (+${st.toFixed(1)} mm)`);
          sgarbossaLeads.push(l.leadName);
        }
        if ((l.leadName === 'V1' || l.leadName === 'V2' || l.leadName === 'V3') && net < -1.0 && st <= -1.0) {
          sgarbossaReasons.push(`Concordant ST depression in ${l.leadName} (${st.toFixed(1)} mm)`);
          sgarbossaLeads.push(l.leadName);
        }
        // v3.4.8: Smith Modified Sgarbossa Rule 3 (ST/|S| > 0.25) applies to ALL valid leads, not only V1-V3
        if (net < -1.0 && st >= 1.0) {
          const sDepth = Math.abs(l.qrsMinNegMm ?? net);
          if (sDepth >= 2.0 && st / sDepth > 0.25) {
            sgarbossaReasons.push(`Excessive discordant ST/|S| = ${(st / sDepth).toFixed(2)} (>0.25) in ${l.leadName}`);
            sgarbossaLeads.push(l.leadName);
          }
        }
      }
      if (sgarbossaReasons.length > 0) {
        sgarbossaPositive = true;
        territory = sgarbossaLeads.some((n) => n === 'II' || n === 'III' || n === 'aVF')
          ? 'inferior'
          : sgarbossaLeads.some((n) => n === 'I' || n === 'aVL' || n === 'V5' || n === 'V6')
            ? 'lateral'
            : 'anterior';
        bullets.push(`Modified Sgarbossa POSITIVE in LBBB (${sgarbossaReasons.slice(0, 2).join('; ')}) — evaluate urgently for acute MI.`);
      } else {
        bullets.push('Appropriate LBBB ST-T discordance (Modified Sgarbossa negative — standard STEMI, Pericarditis, Hyperkalemia, LVH Strain & Q-wave MI rules suppressed).');
      }
    } else {
      const lm3vdMet =
        bundleBranch === 'none' &&
        !hasLvhPattern &&
        byName.has('aVR') &&
        diffDepr.length >= 5 &&
        (stOf('aVR') >= 1.5 || (diffDepr.length >= 6 && stOf('aVR') >= 1.0 && stOf('aVR') > stOf('V1')));
      const v6StT = v6Lead && (v6Lead.tAmpMm ?? 0) > 1.0 ? v6Lead.stDeviationMm / (v6Lead.tAmpMm as number) : null;
      const v5StT = v5Lead && (v5Lead.tAmpMm ?? 0) > 1.0 ? v5Lead.stDeviationMm / (v5Lead.tAmpMm as number) : null;
      const refStTRatio = v6StT ?? v5StT;
      const pericarditisStTOk = refStTRatio !== null ? refStTRatio >= 0.25 : stOf('aVR') <= -0.8;
      const pericarditisMet =
        allElev.length >= 4 &&
        infDepr.length === 0 &&
        latDepr.length === 0 &&
        concaveCount >= convexCount &&
        pericarditisStTOk &&
        (stOf('aVR') <= -0.3 || (allElev.length >= 5 && convexCount === 0));

      if (lm3vdMet) {
        territory = 'lm_3vd';
        bullets.push(`Lead aVR elevation (+${stOf('aVR').toFixed(1)} mm) with diffuse depression across ${diffDepr.length} leads — evaluate urgently for Left Main / severe 3-vessel ischemia.`);
      } else if (pericarditisMet) {
        territory = 'pericarditis';
        bullets.push(`Diffuse concave ST elevation across ${allElev.length} leads without reciprocal depression (aVR ST ${stOf('aVR').toFixed(1)} mm) — favors Acute Pericarditis.`);
      } else if (hasAntContig && hasLatContig) {
        territory = 'anterolateral';
        bullets.push(`Contiguous ST elevation (J+20ms) in ${[...new Set([...antElev, ...latElev])].join(', ')}${infDepr.length >= 1 ? ` with reciprocal depression in ${infDepr.join(', ')}` : ''}.`);
      } else if (
        hasInfContig &&
        latDepr.length >= 1 &&
        infDepr.length === 0 &&
        ((resnet1D?.probabilities?.IMI ?? 0) >= 0.55 && (resnet1D?.probabilities?.AMI ?? 0) < 0.35)
      ) {
        // v3.4.1: When physical contiguous inferior ST elevation + reciprocal lateral (I/aVL) depression
        // is strongly corroborated by PTB-XL IMI (and not AMI), prioritize Inferior STEMI over noisy V1-V4 spikes.
        territory = 'inferior';
        bullets.push(`Contiguous ST elevation (J+20ms) in ${infElev.join(', ')} with reciprocal depression in ${latDepr.join(', ')}.`);
      } else if (hasAntContig && !lvhSecondaryStMimic) {
        territory = 'anterior';
        bullets.push(`Contiguous ST elevation (J+20ms) in ${antElev.join(', ')}${infDepr.length >= 1 ? ` with reciprocal inferior depression (${infDepr.join(', ')})` : ''}.`);
      } else if (lvhSecondaryStMimic) {
        bullets.push(`Left Ventricular Hypertrophy (LVH) voltage with secondary concave ST elevation in ${antElev.join(', ')} (ST/|S| < 0.25, no reciprocal depression — STEMI mimic suppressed).`);
      } else if (hasInfContig) {
        territory = 'inferior';
        bullets.push(`Contiguous ST elevation (J+20ms) in ${infElev.join(', ')}${latDepr.length >= 1 ? ` with reciprocal depression in ${latDepr.join(', ')}` : ''}.`);
      } else if (hasLatContig) {
        territory = 'lateral';
        bullets.push(`Contiguous lateral ST elevation (J+20ms) in ${latElev.join(', ')}.`);
      }
    }
  }

  // 4. Rhythm Classification (Emergencies / Major Arrhythmias)
  const clearSinusBbbTachy =
    (bundleBranch === 'lbbb' || bundleBranch === 'rbbb') &&
    consensusHr < 165 &&
    consensusRegular &&
    globalP >= 0.72 &&
    consensusPr >= 110 &&
    consensusPr <= 240 &&
    consensusPrVar < 20;
  const isVtach = !suppressMetrics && !lowResWarning && !clearSinusBbbTachy && consensusQrs >= 120 && medianQrs >= 116 && consensusHr >= 135 && consensusRegular;
  const v1ClearSinusRbbb = Boolean(
    bundleBranch === 'rbbb' &&
      v1Lead &&
      v1Lead.pWaveRatio >= 0.75 &&
      (v1Lead.prVarMs ?? 0) < 20 &&
      v1Lead.prMs >= 110 &&
      v1Lead.prMs <= 260
  );
  const isChb =
    !suppressMetrics &&
    !lowResWarning &&
    !v1ClearSinusRbbb &&
    consensusHr > 0 &&
    consensusHr <= 46 &&
    consensusRegular &&
    (consensusPrVar >= 35 || valid.some((l) => l.suspectedPatterns?.[0] === 'av_block_3'));
  const rhythmHasCoarseFWave = Boolean(rhythmII && Math.abs(rhythmII.pAmpMm ?? 0) > 3.8);
  const effGlobalP = rhythmHasCoarseFWave || avgP < 0.48 ? Math.min(globalP, avgP) : globalP;
  const hasLongRhythmStrip = Boolean(rhythmII && rhythmHasValidRate && (rhythmII.rPeaksCount ?? 0) >= 5);
  const afibCvFloor = !hasLongRhythmStrip && bundleBranch !== 'none' && (resnet1D?.probabilities?.AFIB ?? 0) < 0.35 ? 14.0 : 10.0;
  const isAfib = !suppressMetrics && !consensusRegular && (effGlobalP < 0.48 || (rhythmHasCoarseFWave && avgP < 0.72)) && consensusRrCvPercent >= afibCvFloor;
  const flutterLeadCount = valid.filter((l) => (l.flutterScore ?? 0) >= 0.45).length;
  const infFlutter = Math.max(0, ...['II', 'III', 'aVF', 'Rhythm II'].map((n) => byName.get(n)?.flutterScore ?? 0));
  const isSynthFlutterRate = Math.abs(consensusHr - 150) <= 12 || Math.abs(consensusHr - 100) <= 8 || Math.abs(consensusHr - 75) <= 8;
  const clearSinusP =
    consensusRegular &&
    globalP >= 0.55 &&
    !isSynthFlutterRate &&
    ((consensusPr >= 110 && consensusPr <= 340) || avgP >= 0.72) &&
    !(infFlutter >= 0.75 && consensusHr >= 135);
  const isAflutter =
    !suppressMetrics &&
    !isAfib &&
    !clearSinusP &&
    consensusQrs < 120 &&
    maxFlutter >= 0.50 &&
    (infFlutter >= 0.50 || (flutterLeadCount >= 3 && maxFlutter >= 0.65)) &&
    (isSynthFlutterRate || globalP < 0.55 || infFlutter >= 0.75);
  const mobitz1Votes = valid.filter((l) => l.suspectedPatterns?.[0] === 'av_block_2_mobitz1').length;
  const mobitz2Votes = valid.filter((l) => l.suspectedPatterns?.[0] === 'av_block_2_mobitz2').length;
  const isMobitz1 =
    !suppressMetrics &&
    !isAfib &&
    !isAflutter &&
    !consensusRegular &&
    avgP >= 0.50 &&
    (rhythmII?.suspectedPatterns?.[0] === 'av_block_2_mobitz1' || mobitz1Votes >= Math.max(2, Math.ceil(valid.length * 0.35)));
  const isMobitz2 =
    !suppressMetrics &&
    !isAfib &&
    !isAflutter &&
    !isMobitz1 &&
    !consensusRegular &&
    avgP >= 0.50 &&
    (rhythmII?.suspectedPatterns?.[0] === 'av_block_2_mobitz2' || mobitz2Votes >= Math.max(2, Math.ceil(valid.length * 0.35)));
  const isSvt = !suppressMetrics && !isAfib && !isAflutter && !isVtach && consensusHr >= 145 && consensusRegular && globalP < 0.45 && consensusQrs < 120;

  if (isAfib || isAflutter || isChb || isVtach || isTorsades || isVfib) {
    consensusPr = 0;
  }

  // 5. Right Atrial Enlargement (P pulmonale) & RVH (blocked during AFib/Flutter/LBBB/emergencies)
  // Clinical > 2.5 mm (>= 2.75 mm digitized floor avoids borderline 2.5 mm quantization noise on normal ECGs)
  const infLeadsForP = ['II', 'III', 'aVF', 'Rhythm II']
    .map((n) => byName.get(n))
    .filter((l): l is EcgLeadForSynthesis => Boolean(l && !l.clippedEdge && l.pWaveRatio >= 0.45 && (l.pAmpMm ?? 0) >= 2.75));
  const leadIIHasTallP = Boolean(leadII && !leadII.clippedEdge && leadII.pWaveRatio >= 0.55 && (leadII.pAmpMm ?? 0) >= 2.75);
  const maxInfPAmp = infLeadsForP.reduce((mx, l) => Math.max(mx, l.pAmpMm ?? 0), 0);
  const hasPPulmonale =
    !suppressMetrics &&
    !isVtach &&
    !isAfib &&
    !isAflutter &&
    maxInfPAmp >= 2.75 &&
    (bundleBranch === 'lbbb' ? leadIIHasTallP : (leadIIHasTallP || infLeadsForP.length >= 2));
  const v1DominantR = Boolean(v1Lead && (v1Lead.qrsNetMm ?? 0) >= 0.6);
  const lateralDeepS = Boolean((v5Lead && (v5Lead.qrsNetMm ?? 0) <= -0.5) || (v6Lead && (v6Lead.qrsNetMm ?? 0) <= -0.5));
  const hasRvhPattern = !suppressMetrics && !isVtach && axisQuadrant === 'rad' && bundleBranch !== 'rbbb' && bundleBranch !== 'lbbb' && (v1DominantR || lateralDeepS);

  if (hasPPulmonale) {
    bullets.push(`Tall peaked inferior P-waves (up to +${maxInfPAmp.toFixed(1)} mm in ${infLeadsForP.map((l) => l.leadName).join(', ')}) — classic P pulmonale (Right Atrial Enlargement).`);
  }
  if (hasRvhPattern) {
    bullets.push(`Right Axis Deviation with ${v1DominantR ? 'dominant R in V1' : ''}${v1DominantR && lateralDeepS ? ' and ' : ''}${lateralDeepS ? 'deep S in V5/V6' : ''} — favors Right Ventricular Hypertrophy (RVH).`);
  }

  // 5B. Deterministic 12-Lead Clinical Syndrome Detector (v3.4.8: decoupled from synthetic Head B weights!)
  const v1v3Depr = ['V1', 'V2', 'V3'].filter((n) => byName.has(n) && stOf(n) <= -0.9);
  const maxV1V3DeprMag = v1v3Depr.reduce((mx, n) => Math.max(mx, Math.abs(stOf(n))), 0);
  const rvhStrainMimic = hasRvhPattern && axisQuadrant === 'rad' && maxV1V3DeprMag <= 2.2 && !hasInfContig && !hasLatContig;
  const v2v3DeepNegT =
    bundleBranch === 'none' &&
    !hasRvhPattern &&
    !hasLvhPattern &&
    !v1DominantR &&
    Boolean(v2Lead && v3Lead && (v2Lead.tAmpMm ?? 0) <= -2.0 && (v3Lead.tAmpMm ?? 0) <= -2.0 && stOf('V2') < 1.5 && stOf('V3') < 1.5);
  const v1v2CovedNegT =
    bundleBranch === 'none' &&
    Boolean(
      (v1Lead && stOf('V1') >= 1.8 && v1Lead.stShape === 'convex' && (v1Lead.tAmpMm ?? 0) <= -1.0) ||
      (v2Lead && stOf('V2') >= 1.8 && v2Lead.stShape === 'convex' && (v2Lead.tAmpMm ?? 0) <= -1.0)
    ) &&
    infDepr.length === 0 &&
    !antElev.includes('V4');
  const s1Deep = Boolean(leadI && ((leadI.qrsMinNegMm ?? 0) <= -2.0 || (leadI.qrsNetMm ?? 0) < 0));
  const leadIII = byName.get('III');
  const q3t3Inv = Boolean(leadIII && (leadIII.qrsMinNegMm ?? 0) <= -1.5 && (leadIII.tAmpMm ?? 0) <= -1.0);
  const hasWellens = !suppressMetrics && !isVtach && bundleBranch === 'none' && v2v3DeepNegT;
  const hasBrugadaType1 = !suppressMetrics && !isVtach && bundleBranch === 'none' && v1v2CovedNegT;
  const hasPosteriorStemi =
    !suppressMetrics &&
    !isVtach &&
    bundleBranch === 'none' &&
    !rvhStrainMimic &&
    v1v3Depr.length >= 2;
  const hasPeS1Q3T3 = !suppressMetrics && !isVtach && s1Deep && q3t3Inv && consensusHr > 100 && !hasPPulmonale;
  const hasLvhWithStrain = hasLvhPattern && bundleBranch !== 'lbbb' && latStrainDepr.length >= 2;

  if (hasPosteriorStemi) {
    bullets.push(`Horizontal ST depression in ${v1v3Depr.join(', ')} — evaluate urgently for Posterior STEMI (obtain V7–V9 posterior leads).`);
  } else if (rvhStrainMimic && v1v3Depr.length >= 2) {
    bullets.push(`Mild ST depression in ${v1v3Depr.join(', ')} with RAD + RVH pattern — favors RVH Strain rather than Posterior STEMI.`);
  }
  if (hasWellens) {
    bullets.push('Deep symmetric T-wave inversions in V2–V3 — classic Wellens Syndrome (critical proximal LAD stenosis; avoid stress testing).');
  }
  if (hasBrugadaType1) {
    bullets.push('Coved ST elevation (>=2 mm) with negative T-wave in V1–V2 — Brugada Type 1 Pattern (high sudden arrhythmic risk).');
  }
  if (hasPeS1Q3T3) {
    bullets.push(`Sinus tachycardia (~${consensusHr} bpm) with S1Q3T3 pattern (deep S in I, Q-wave + T-inversion in III) — consider Acute Pulmonary Embolism / RV strain.`);
  }
  if (hasLvhWithStrain) {
    bullets.push(`LVH voltage with lateral ST-T strain pattern in ${latStrainDepr.join(', ')}.`);
  }

  // 5C. Physical 12-Lead Detectors: Pacemaker, WPW Delta Wave, & Contiguous Pathological Q-Waves (suppressed in LBBB/WPW/Paced/VTach/VFib/Torsades!)
  const pacedLeads = valid.filter((l) => !l.clippedEdge && (l.signalQualityPercent ?? 100) >= 65 && l.hasPacerSpikes);
  const hasPacedRhythm =
    !suppressMetrics &&
    !isVtach &&
    ((consensusQrs >= 120 && pacedLeads.length >= 3) || (consensusQrs < 120 && territory === 'none' && pacedLeads.length >= 4));
  const deltaLeads = valid.filter((l) => l.hasDeltaWave);
  const wpwShortPrWideLeads = valid.filter((l) => l.prMs > 0 && l.prMs <= 120 && l.qrsMs >= 118);
  const hasWpwPattern =
    !suppressMetrics &&
    !isVtach &&
    !hasPacedRhythm &&
    (deltaLeads.length >= 2 ||
      (consensusPr > 0 && consensusPr <= 120 && consensusQrs >= 110 && deltaLeads.length >= 1) ||
      (consensusRegular && consensusPr > 0 && consensusPr <= 115 && consensusQrs >= 120 && wpwShortPrWideLeads.length >= 5));
  const antQ = ['V1', 'V2', 'V3', 'V4'].filter((n) => byName.get(n)?.hasPathologicalQ);
  const infQ = ['II', 'III', 'aVF'].filter((n) => byName.get(n)?.hasPathologicalQ);
  const latQ = ['I', 'aVL', 'V5', 'V6'].filter((n) => byName.get(n)?.hasPathologicalQ);
  const suppressPseudoQ = suppressMetrics || lowResWarning || abstentionRecommended || isVtach || bundleBranch === 'lbbb' || hasWpwPattern || hasPacedRhythm;
  const oldMiTerritory = suppressPseudoQ
    ? ''
    : antQ.length >= 2
      ? `Anterior (${antQ.join(', ')})`
      : infQ.length >= 2
        ? `Inferior (${infQ.join(', ')})`
        : latQ.length >= 2
          ? `Lateral (${latQ.join(', ')})`
          : '';
  if (hasPacedRhythm) {
    bullets.push(`Pacemaker spikes detected across ${pacedLeads.length} leads — Ventricular / Dual-Chamber Paced Rhythm (use Modified Sgarbossa for ischemia).`);
  }
  if (hasWpwPattern) {
    bullets.push(`Short PR (~${consensusPr || '<120'} ms) with slurred QRS upstroke (Delta wave) in ${deltaLeads.map((l) => l.leadName).join(', ')} — WPW Pre-Excitation.`);
  }
  if (oldMiTerritory) {
    bullets.push(`Contiguous pathological Q-waves in ${oldMiTerritory} — favors Old / Prior Myocardial Infarction.`);
  }

  // 6. STRICT CLINICAL PRIORITY HIERARCHY & MUTUAL EXCLUSION LAYER
  let primaryConclusion = 'Normal Sinus Rhythm';
  let primaryConditionId = 'nsr';
  const consensusDifferentials: EcgDifferentialItem[] = [];
  const addDiff = (id: string, label: string, score: number, tier: EcgMatchTier, subtitle?: string) => {
    const existing = consensusDifferentials.find((d) => d.id === id && (!d.label || d.label === label));
    if (!existing) {
      consensusDifferentials.push({ id, score, tier, label, ...(subtitle ? { subtitle } : {}) });
    }
    if (!differentials.includes(label)) {
      differentials.push(label);
    }
  };

  if (isTorsades) {
    primaryConclusion = 'Polymorphic Undulating Rhythm — Rule Out Torsades';
    primaryConditionId = 'torsades';
    addDiff('torsades', 'Torsades de Pointes', 92, 'strong', 'Twisting polymorphic undulating complexes');
    addDiff('vfib', 'Ventricular Fibrillation', 54, 'consider', 'Chaotic ventricular rhythm without discrete QRS');
  } else if (isVfib) {
    primaryConclusion = 'Chaotic Undulating Rhythm — Rule Out V-Fib';
    primaryConditionId = 'vfib';
    addDiff('vfib', 'Ventricular Fibrillation', 92, 'strong', 'Disorganized chaotic oscillation');
    addDiff('torsades', 'Torsades de Pointes', 48, 'consider', 'Evaluate polymorphic spindle modulation');
  } else if (isVtach) {
    primaryConclusion = `Wide-Complex Tachycardia (~${consensusHr} bpm) — Rule Out VTach`;
    primaryConditionId = 'vtach';
    addDiff('vtach', 'Ventricular Tachycardia (VTach)', 88, 'strong', `Regular wide-complex tachycardia (~${consensusHr} bpm)`);
    addDiff('svt', 'SVT with Aberrancy', 52, 'consider', 'Alternative wide-complex tachycardia');
  } else if (isChb) {
    primaryConclusion = `Complete Heart Block (3rd-Degree AV Block • ~${consensusHr} bpm)`;
    primaryConditionId = 'av_block_3';
    bullets.push(`Severe regular bradycardia (~${consensusHr} bpm) with AV dissociation / variable PR — evaluate urgently for Complete Heart Block.`);
    addDiff('av_block_3', 'Complete Heart Block (3rd-Degree)', 88, 'strong', 'AV dissociation with escape rhythm');
    addDiff('sinus_brady', 'Severe Sinus / Junctional Bradycardia', 46, 'rule_out');
  } else if (isAfib) {
    primaryConclusion = bundleBranch !== 'none'
      ? `Atrial Fibrillation + ${bundleBranch.toUpperCase()} (~${consensusHr || '--'} bpm)`
      : `Atrial Fibrillation (~${consensusHr || '--'} bpm)`;
    primaryConditionId = 'afib';
    bullets.push(`Irregularly irregular R-R intervals (CV ${consensusRrCvPercent}%) with absent/inconsistent P-waves across leads.`);
    if (bundleBranch === 'lbbb' && sgarbossaPositive) {
      addDiff('stemi_anterior', 'Acute MI in LBBB (Modified Sgarbossa+)', 90, 'strong', 'Concordant ST shift or ST/|S| > 0.25 — evaluate urgently');
    }
    addDiff('afib', 'Atrial Fibrillation', 88, 'strong', 'Irregularly irregular R-R, absent discrete P-waves');
    if (bundleBranch === 'lbbb') addDiff('lbbb', 'Left Bundle Branch Block (LBBB)', 76, 'strong');
    else if (bundleBranch === 'rbbb') addDiff('rbbb', 'Right Bundle Branch Block (RBBB)', 76, 'strong');
    addDiff('aflutter', 'Atrial Flutter (Variable Block)', 42, 'rule_out');
  } else if (isAflutter) {
    primaryConclusion = `Atrial Flutter Pattern (Sawtooth F-Waves • ~${consensusHr || '--'} bpm)`;
    primaryConditionId = 'aflutter';
    bullets.push(`Periodic baseline flutter waves detected (index ${maxFlutter.toFixed(2)}).`);
    addDiff('aflutter', 'Atrial Flutter', 84, 'strong', 'Sawtooth atrial flutter baseline (~300/min)');
    addDiff('afib', 'Atrial Fibrillation', 44, 'rule_out');
  } else if (isMobitz1) {
    primaryConclusion = `Second-Degree AV Block — Mobitz I (Wenckebach • ~${consensusHr || '--'} bpm)`;
    primaryConditionId = 'av_block_2_mobitz1';
    bullets.push(`Group beating with consistent P-wave polarity and progressive PR lengthening (PR variance ~${Math.round(consensusPrVar)} ms).`);
    addDiff('av_block_2_mobitz1', '2nd-Degree AV Block (Mobitz I)', 86, 'strong', 'Progressive PR prolongation with dropped QRS');
    addDiff('av_block_2_mobitz2', '2nd-Degree AV Block (Mobitz II)', 44, 'rule_out');
  } else if (isMobitz2) {
    primaryConclusion = `Second-Degree AV Block — Mobitz II (~${consensusHr || '--'} bpm)`;
    primaryConditionId = 'av_block_2_mobitz2';
    bullets.push(`Constant PR intervals with intermittent dropped QRS complexes — high-grade AV block evaluation required.`);
    addDiff('av_block_2_mobitz2', '2nd-Degree AV Block (Mobitz II)', 84, 'strong', 'Fixed PR with abrupt dropped QRS');
    addDiff('av_block_2_mobitz1', '2nd-Degree AV Block (Mobitz I)', 44, 'rule_out');
  } else if (isSvt) {
    primaryConclusion = `Regular Narrow-Complex Tachycardia — SVT (~${consensusHr} bpm)`;
    primaryConditionId = 'svt';
    addDiff('svt', 'Supraventricular Tachycardia (SVT)', 82, 'strong', `Regular narrow tachycardia (~${consensusHr} bpm)`);
    addDiff('sinus_tachy', 'Sinus Tachycardia', 46, 'rule_out');
  } else if (hasPacedRhythm && !sgarbossaPositive) {
    primaryConclusion = `Pacemaker Rhythm (~${consensusHr || '--'} bpm • Paced Beats)`;
    primaryConditionId = 'lbbb';
    addDiff('lbbb', 'Ventricular / Dual-Chamber Paced Rhythm', 88, 'strong', 'Discrete pacing spikes preceding QRS');
    if (consensusHr < 60) addDiff('sinus_brady', 'Evaluate Pacemaker Capture / Sensing', 48, 'consider');
  } else if (hasWpwPattern) {
    primaryConclusion = 'Wolff-Parkinson-White (WPW) Pre-Excitation (Delta Wave)';
    primaryConditionId = 'wpw';
    addDiff('wpw', 'WPW Pre-Excitation (Short PR + Delta Wave)', 88, 'strong', 'Short PR with slurred QRS upstroke');
    addDiff('lbbb', 'Rule Out Ventricular Pre-Excitation Mimic', 44, 'rule_out');
  } else if (hasBrugadaType1) {
    primaryConclusion = 'Brugada Type 1 Pattern (Coved ST Elevation V1–V2)';
    primaryConditionId = 'stemi_anterior';
    addDiff('stemi_anterior', 'Brugada Type 1 Pattern (Coved V1–V2)', 86, 'strong', 'Coved ST elevation >=2 mm with inverted T in V1–V2');
    addDiff('rbbb', 'Rule Out Anterior STEMI / Incomplete RBBB', 48, 'consider');
  } else if (territory !== 'none') {
    if (bundleBranch === 'lbbb' && sgarbossaPositive) {
      primaryConclusion = 'LBBB + Positive Modified Sgarbossa (Suspect Acute MI)';
      primaryConditionId = 'stemi_anterior';
      addDiff('stemi_anterior', 'Acute MI in LBBB (Modified Sgarbossa+)', 88, 'strong', 'Concordant ST shift or ST/|S| > 0.25');
      addDiff('lbbb', 'Left Bundle Branch Block (LBBB)', 82, 'strong');
    } else if (territory === 'lm_3vd') {
      primaryConclusion = 'aVR ST Elevation + Diffuse Depression (LM / 3-Vessel Pattern)';
      primaryConditionId = 'stemi_anterior';
      addDiff('stemi_anterior', 'Left Main / 3-Vessel Ischemia', 86, 'strong', 'aVR elevation with diffuse ST depression');
    } else if (territory === 'anterolateral') {
      primaryConclusion = 'Anterolateral Territory ST Elevation (Proximal LAD)';
      primaryConditionId = 'stemi_anterior';
      addDiff('stemi_anterior', 'Anterolateral STEMI (Proximal LAD)', 86, 'strong', 'Contiguous ST elevation across anterior + lateral leads');
      if (infDepr.length === 0) addDiff('pericarditis', 'Acute Pericarditis', 42, 'rule_out');
    } else if (territory === 'anterior') {
      primaryConclusion = 'Anterior Territory ST Elevation (LAD)';
      primaryConditionId = 'stemi_anterior';
      addDiff('stemi_anterior', 'Anterior STEMI (LAD)', 86, 'strong', 'Contiguous anterior ST elevation');
      if (infDepr.length === 0) addDiff('pericarditis', 'Early Repolarization / Pericarditis', 42, 'rule_out');
    } else if (territory === 'inferior') {
      primaryConclusion = 'Inferior Territory ST Elevation (RCA/LCx)';
      primaryConditionId = 'stemi_inferior';
      addDiff('stemi_inferior', 'Inferior STEMI (RCA/LCx)', 86, 'strong', 'Contiguous ST elevation in II, III, aVF');
      if (latDepr.length === 0) addDiff('pericarditis', 'Acute Pericarditis', 40, 'rule_out');
    } else if (territory === 'lateral') {
      primaryConclusion = 'Lateral Territory ST Elevation (LCx)';
      primaryConditionId = 'stemi_anterior';
      addDiff('stemi_anterior', 'Acute Lateral STEMI (LCx)', 86, 'strong', `Contiguous ST elevation in ${latElev.join(', ')}`);
    } else if (territory === 'pericarditis') {
      primaryConclusion = 'Diffuse Concave ST Elevation (Pericarditis Pattern)';
      primaryConditionId = 'pericarditis';
      addDiff('pericarditis', 'Acute Pericarditis', 84, 'strong', 'Diffuse concave ST elevation without reciprocal depression');
      addDiff('nsr', 'Benign Early Repolarization', 48, 'consider');
    }
  } else if (bundleBranch === 'lbbb') {
    primaryConclusion = 'Left Bundle Branch Block (LBBB)';
    primaryConditionId = 'lbbb';
    addDiff('lbbb', 'Left Bundle Branch Block (LBBB)', 88, 'strong', `Global QRS ~${consensusQrs} ms with deep V1–V2 & discordant lateral T`);
    if (consensusPr > 205) addDiff('av_block_1', 'First-Degree AV Block', 56, 'consider');
  } else if (bundleBranch === 'rbbb') {
    primaryConclusion = 'Right Bundle Branch Block (RBBB)';
    primaryConditionId = 'rbbb';
    addDiff('rbbb', 'Right Bundle Branch Block (RBBB)', 86, 'strong', `Wide QRS ~${consensusQrs} ms with V1 rSR'`);
    if (consensusPr > 205) addDiff('av_block_1', 'First-Degree AV Block', 56, 'consider');
  } else if (bundleBranch === 'ivcd') {
    primaryConclusion = `Wide QRS / IVCD (~${consensusQrs} ms)`;
    primaryConditionId = 'nsr';
    addDiff('nsr', 'Intraventricular Conduction Delay (IVCD)', 72, 'strong', `QRS ~${consensusQrs} ms without classic LBBB/RBBB criteria`);
  } else if (hasPosteriorStemi) {
    primaryConclusion = 'Posterior STEMI Pattern (ST Depression V1–V3 — Check V7–V9)';
    primaryConditionId = 'stemi_inferior';
    addDiff('stemi_inferior', 'Posterior STEMI (V1–V3 Depression)', 86, 'strong', 'Horizontal ST depression V1–V3 — confirm with V7–V9');
    addDiff('stemi_anterior', 'Rule Out Anterior Subendocardial Ischemia', 50, 'consider');
  } else if (hasWellens) {
    primaryConclusion = 'Wellens Syndrome (Deep T-Wave Inversion V2–V3 • Proximal LAD)';
    primaryConditionId = 'stemi_anterior';
    addDiff('stemi_anterior', 'Wellens Syndrome (Critical Proximal LAD)', 86, 'strong', 'Deep symmetric T-wave inversion in V2–V3');
    addDiff('nsr', 'Post-Ischemic / Reperfusion T-Inversion', 46, 'consider');
  } else if (hasPeS1Q3T3) {
    primaryConclusion = `S1Q3T3 + Sinus Tachycardia (~${consensusHr} bpm) — Rule Out Acute PE`;
    primaryConditionId = 'sinus_tachy';
    addDiff('sinus_tachy', 'Acute Pulmonary Embolism (S1Q3T3 + Tachy)', 84, 'strong', 'Deep S in I, Q3T3 in III with tachycardia');
    addDiff('rbbb', 'Acute Right Ventricular Strain', 52, 'consider');
  } else if (oldMiTerritory && territory === 'none') {
    primaryConclusion = `Old / Prior Myocardial Infarction — ${oldMiTerritory}`;
    primaryConditionId = oldMiTerritory.startsWith('Inferior') ? 'stemi_inferior' : 'stemi_anterior';
    addDiff(primaryConditionId, `Prior / Old MI (${oldMiTerritory})`, 82, 'strong', 'Contiguous pathological Q-waves without acute ST elevation');
    addDiff('nsr', 'Chronic Q-Wave Scar Pattern', 52, 'consider');
  } else if (hasLvhPattern) {
    primaryConclusion = hasLvhWithStrain
      ? 'Left Ventricular Hypertrophy (LVH) with Strain Pattern'
      : axisQuadrant === 'lad'
        ? 'Left Ventricular Hypertrophy (LVH) + Left Axis Deviation'
        : 'Left Ventricular Hypertrophy (LVH) Pattern';
    primaryConditionId = 'nsr';
    if (!lvhSecondaryStMimic) {
      bullets.push(`LVH voltage criteria met (Sokolow-Lyon ~${round1(sokolowMm)} mm, Cornell ~${round1(cornellMm)} mm).`);
    }
    addDiff('nsr', primaryConclusion, 84, 'strong', `Sokolow-Lyon ~${round1(sokolowMm)} mm • Cornell ~${round1(cornellMm)} mm`);
    if (lvhSecondaryStMimic) addDiff('stemi_anterior', 'Rule Out Anterior STEMI (vs LVH Mimic)', 44, 'rule_out');
    if (consensusPr > 205) addDiff('av_block_1', 'First-Degree AV Block', 56, 'consider');
  } else if (hasPPulmonale || hasRvhPattern) {
    const isTachy = consensusHr > 100 && consensusRegular;
    const baseLabel = hasPPulmonale && hasRvhPattern
      ? 'P pulmonale / RVH Pattern'
      : hasPPulmonale
        ? `P pulmonale (RAE • P +${maxInfPAmp.toFixed(1)} mm)`
        : 'Right Ventricular Hypertrophy (RVH) + RAD';
    if (isTachy) {
      primaryConclusion = `Sinus Tachycardia (~${consensusHr} bpm) + ${baseLabel}`;
      primaryConditionId = 'sinus_tachy';
      addDiff('sinus_tachy', 'Sinus Tachycardia', 84, 'strong', `Regular sinus rhythm (~${consensusHr} bpm)`);
      addDiff('rbbb', baseLabel, 78, 'strong', 'Right atrial enlargement / right ventricular hypertrophy features');
    } else {
      primaryConclusion = hasPPulmonale && hasRvhPattern
        ? 'P pulmonale (RAE) + Right Axis Deviation / RVH Pattern'
        : hasPPulmonale
          ? `P pulmonale (Right Atrial Enlargement • P +${maxInfPAmp.toFixed(1)} mm)`
          : 'Right Ventricular Hypertrophy (RVH) + Right Axis Deviation';
      primaryConditionId = 'nsr';
      addDiff('nsr', primaryConclusion, 80, 'strong', 'Right-sided atrial / ventricular voltage pattern');
    }
    if (hasPPulmonale && !differentials.includes('P pulmonale (Right Atrial Enlargement)')) differentials.push('P pulmonale (Right Atrial Enlargement)');
    if (hasRvhPattern && !differentials.includes('Right Ventricular Hypertrophy (RVH)')) differentials.push('Right Ventricular Hypertrophy (RVH)');
  } else if (consensusPr > 205 && consensusRegular && globalP >= 0.55) {
    primaryConclusion = `First-Degree AV Block (PR ~${consensusPr} ms)`;
    primaryConditionId = 'av_block_1';
    addDiff('av_block_1', 'First-Degree AV Block', 84, 'strong', `Prolonged constant PR (~${consensusPr} ms)`);
  } else if (avgTR >= 0.64 && !hasPPulmonale && consensusQrs < 120) {
    primaryConclusion = 'Tall Peaked T-Waves — Evaluate Hyperkalemia';
    primaryConditionId = 'hyperkalemia';
    addDiff('hyperkalemia', 'Hyperkalemia (Peaked T-Waves)', 78, 'strong', 'Increased T/R amplitude ratio');
  } else if (consensusHr > 100 && consensusRegular) {
    primaryConclusion = `Sinus Tachycardia (~${consensusHr} bpm)`;
    primaryConditionId = 'sinus_tachy';
    addDiff('sinus_tachy', 'Sinus Tachycardia', 82, 'strong', `Regular sinus rhythm (~${consensusHr} bpm)`);
  } else if (!lowResWarning && consensusHr > 0 && consensusHr < 60 && consensusRegular) {
    primaryConclusion = `Sinus Bradycardia (~${consensusHr} bpm)`;
    primaryConditionId = 'sinus_brady';
    addDiff('sinus_brady', 'Sinus Bradycardia', 82, 'strong', `Regular sinus rhythm (~${consensusHr} bpm)`);
  } else {
    primaryConclusion = consensusHr > 0 ? `Normal Sinus Rhythm (~${consensusHr} bpm)` : 'Normal / Non-Ischemic Multi-Lead Consensus';
    primaryConditionId = 'nsr';
    addDiff('nsr', 'Normal Sinus Rhythm', 82, 'strong', 'Regular rhythm, normal axis, QRS & ST segments');
  }

  // Consensus ST (Single Source of Truth across Top KPI, Multi-Lead Synthesis & Description)
  let consensusStMm = 0;
  if (suppressMetrics) {
    consensusStMm = 0;
  } else if (territory === 'anterior' || territory === 'anterolateral') {
    const vals = [...antElev, ...latElev].map((n) => stOf(n));
    consensusStMm = vals.length > 0 ? round1(Math.max(...vals)) : 0;
  } else if (territory === 'inferior') {
    const vals = infElev.map((n) => stOf(n));
    consensusStMm = vals.length > 0 ? round1(Math.max(...vals)) : 0;
  } else if (territory === 'lateral') {
    const vals = latElev.map((n) => stOf(n));
    consensusStMm = vals.length > 0 ? round1(Math.max(...vals)) : 0;
  } else if (territory === 'lm_3vd') {
    consensusStMm = round1(stOf('aVR'));
  } else if (territory === 'pericarditis') {
    consensusStMm = round1(medianOf(allElev.map((l) => l.stDeviationMm)));
  } else if (bundleBranch === 'lbbb' && !sgarbossaPositive) {
    consensusStMm = 0;
  } else {
    const cleanSts = valid
      .filter((l) => !l.clippedEdge && l.leadName !== 'aVR' && Math.abs(l.stDeviationMm) < 6.0)
      .map((l) => l.stDeviationMm);
    consensusStMm = cleanSts.length > 0 ? round1(medianOf(cleanSts)) : 0;
  }

  if (consensusQtcF >= 480 && !suppressMetrics && !isVtach && !isAfib && bundleBranch === 'none') {
    bullets.push(`Prolonged QTcF (~${consensusQtcF} ms Fridericia) — review medications & electrolytes (risk for Torsades).`);
    addDiff('torsades', 'Long QT / Torsades Risk', 52, 'consider');
  }

  // 7. PHASE 1 CLINICAL FUSION GATE: PTB-XL 1D-ResNet TFLite (STRICTLY ADVISORY ON CONFLICT!)
  // NEVER map PTB-XL IMI/AMI/LMI/PMI/STTC directly to "Strong Match: Acute STEMI" unless physical
  // contiguous ST elevation confirms acute STEMI!
  if (!suppressMetrics && resnet1D?.available && resnet1D.probabilities) {
    const probs = resnet1D.probabilities;
    const isPhysICALLYConfirmed = (code: string): boolean => {
      switch (code) {
        case 'AMI':
          return territory === 'anterior' || territory === 'anterolateral';
        case 'IMI':
          return territory === 'inferior';
        case 'LMI':
          return territory === 'lateral' || territory === 'anterolateral';
        case 'PMI':
          return hasPosteriorStemi || territory === 'inferior';
        case 'STTC':
          return territory !== 'none' || hasPosteriorStemi || hasWellens;
        case 'CLBBB':
          return consensusQrs >= 120 && bundleBranch === 'lbbb';
        case 'CRBBB':
          return consensusQrs >= 120 && bundleBranch === 'rbbb';
        case 'AFIB':
          return !consensusRegular && globalP < 0.50;
        case 'AFLT':
          return !clearSinusP;
        case 'AVB':
          return consensusPr > 200 || isChb || isMobitz1 || isMobitz2;
        case 'WPW':
          return consensusPr > 0 && consensusPr < 125;
        case 'LVH':
          return bundleBranch !== 'lbbb' && (hasLvhPattern || sokolowMm >= 28 || cornellMm >= 20);
        case 'RVH':
          return bundleBranch !== 'lbbb' && (hasRvhPattern || axisQuadrant === 'rad');
        default:
          return false;
      }
    };
    const PTBXL_HUMAN: Record<string, { label: string; id: string; isChronicMi?: boolean }> = {
      AMI: { label: 'Prior/Acute Anterior MI (PTB-XL)', id: 'stemi_anterior', isChronicMi: true },
      IMI: { label: 'Prior/Acute Inferior MI (PTB-XL)', id: 'stemi_inferior', isChronicMi: true },
      LMI: { label: 'Prior/Acute Lateral MI (PTB-XL)', id: 'stemi_anterior', isChronicMi: true },
      PMI: { label: 'Posterior MI (PTB-XL)', id: 'stemi_inferior', isChronicMi: true },
      CLBBB: { label: 'Complete LBBB (PTB-XL)', id: 'lbbb' },
      CRBBB: { label: 'Complete RBBB (PTB-XL)', id: 'rbbb' },
      WPW: { label: 'WPW Pre-Excitation (PTB-XL)', id: 'wpw' },
      AFIB: { label: 'Atrial Fibrillation (PTB-XL)', id: 'afib' },
      AFLT: { label: 'Atrial Flutter (PTB-XL)', id: 'aflutter' },
      AVB: { label: 'AV Block (PTB-XL)', id: 'av_block_1' },
      LVH: { label: 'Left Ventricular Hypertrophy (PTB-XL)', id: 'nsr' },
      RVH: { label: 'Right Ventricular Hypertrophy (PTB-XL)', id: 'nsr' },
      STTC: { label: 'ST-T Repolarization Change (PTB-XL)', id: 'stemi_anterior', isChronicMi: true },
    };
    const highEntries = Object.entries(probs)
      .filter(([k, v]) => k !== 'NORM' && typeof v === 'number' && v >= 0.55)
      .sort((a, b) => b[1] - a[1]);
    if (highEntries.length > 0) {
      const corroborated = highEntries.filter(([code]) => isPhysICALLYConfirmed(code));
      const conflicted = highEntries.filter(([code]) => Boolean(PTBXL_HUMAN[code]) && !isPhysICALLYConfirmed(code));
      const summary = highEntries.slice(0, 3).map(([k, v]) => `${k} ${Math.round(v * 100)}%`).join(', ');
      if (conflicted.length > 0 && corroborated.length === 0) {
        bullets.push(`PTB-XL 1D-ResNet advisory (${resnet1D.inferenceMs ?? 0} ms): ${summary} — NOT confirmed by physical measurements; kept strictly advisory.`);
      } else {
        bullets.push(`PTB-XL ${resnet1D.ensembleActive ? "Dual-Model Ensemble" : "1D-ResNet"} (100 Hz • ${resnet1D.inferenceMs ?? 0} ms): ${summary}.`);
      }
      // Only add corroborated neural predictions to differentials (never elevate conflicted MI/CLBBB/CRBBB to strong match!)
      for (const [code, prob] of corroborated.slice(0, 2)) {
        const mapped = PTBXL_HUMAN[code];
        if (mapped && prob >= 0.72) {
          addDiff(
            mapped.id,
            mapped.label,
            Math.min(90, Math.round(prob * 95)),
            prob >= 0.80 ? 'strong' : 'consider',
            'Corroborated by physical measurements & PTB-XL 1D-ResNet'
          );
        }
      }
      // Surface Prior/Old MI corroboration ONLY when physical pathological Q-waves match
      if (oldMiTerritory && territory === 'none') {
        const infMatch = oldMiTerritory.startsWith('Inferior') && (probs.IMI ?? 0) >= 0.72;
        const antMatch = oldMiTerritory.startsWith('Anterior') && (probs.AMI ?? 0) >= 0.72;
        const latMatch = oldMiTerritory.startsWith('Lateral') && (probs.LMI ?? 0) >= 0.72;
        if (infMatch || antMatch || latMatch) {
          bullets.push(`PTB-XL 1D-ResNet corroborates chronic/old ${oldMiTerritory} MI Q-wave scar.`);
        }
      }
      // Allow PTB-XL override from generic NSR ONLY for physically corroborated non-MI pathologies
      const bestSafe = corroborated.find(
        ([code, prob]) => prob >= 0.82 && Boolean(PTBXL_HUMAN[code]) && !PTBXL_HUMAN[code].isChronicMi
      );
      if (primaryConditionId === 'nsr' && !hasLvhPattern && !hasPPulmonale && !hasRvhPattern && bestSafe) {
        const [topCode, topProb] = bestSafe;
        primaryConclusion = `${PTBXL_HUMAN[topCode].label} (${Math.round(topProb * 100)}%)`;
        primaryConditionId = PTBXL_HUMAN[topCode].id;
      }
    } else if ((probs.NORM ?? 0) >= 0.75) {
      bullets.push(`PTB-XL ${resnet1D.ensembleActive ? "Dual-Model Ensemble" : "1D-ResNet"} (100 Hz • ${resnet1D.inferenceMs ?? 0} ms): NORM ${Math.round((probs.NORM ?? 0) * 100)}%.`);
    }
  }

  if (bullets.length === 0) {
    bullets.push(
      suppressMetrics
        ? `Synthesized ${valid.length} digitized leads: urgent chaotic/polymorphic rhythm — interval KPIs suppressed.`
        : `Synthesized ${valid.length} digitized leads: HR ~${consensusHr || '--'} bpm, QRS ~${consensusQrs || '--'} ms.`
    );
  }

  if (severeAbstention && !isVfib && !isTorsades && !isVtach && !isChb) {
    bullets.push(`Abstention gate active (quality ${Math.round(avgQuality)}%, lowRes=${lowResWarning}) — recapture a clearer photo or switch to Single Strip & Crop before relying on timing/Q-wave calls.`);
    if (lowResWarning) {
      primaryConclusion = 'Low-Resolution / Uncalibrated ECG — Recapture or Crop Single Strip';
    }
  }

  return {
    consensusHr,
    consensusQrs,
    consensusQtcF,
    consensusPr,
    consensusStMm,
    consensusRegular,
    consensusRrCvPercent,
    axisLabel,
    axisQuadrant,
    bundleBranch,
    territory,
    sgarbossaPositive,
    lowResWarning,
    abstentionRecommended,
    ensembleActive: Boolean(resnet1D?.ensembleActive),
    suppressMetrics,
    primaryConclusion,
    primaryConditionId,
    differentials,
    consensusDifferentials: consensusDifferentials.slice(0, 3),
    bullets,
    resnet1D: resnet1D ?? null
  };
}
