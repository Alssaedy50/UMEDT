import type { EcgGeneratedStrip } from './ecgGeneratorService';
import { ECG_CONDITIONS } from './ecgGeneratorService';
import {
  analyzeSignalFromTrace,
  calibrateGlobalGrid2D,
  detectLayoutAndFooter,
  estimateAutoDeskewDeg,
  extractInkAndGridProfilesFromRgba,
  synthesize12LeadFindings,
  trackWaveformViterbi,
  type EcgLayoutDetection,
  type EcgMatchTier,
  type EcgMultiLeadSynthesis,
  EcgResNet1DPrediction,
  type EcgStShape
} from './ecgDspCore';

export type { EcgLayoutDetection, EcgMatchTier, EcgMultiLeadSynthesis, EcgStShape };
export { synthesize12LeadFindings };

export interface EcgImageAnalysisResult {
  ok: boolean;
  engine: 'kotlin_native' | 'web_canvas_offline';
  error?: string;
  widthMm: number;
  durationSec: number;
  paperSpeedMmPerSec: number;
  gridCalibrated?: boolean;
  openCvUsed?: boolean;
  clippedEdge?: boolean;
  grid2DLocked?: boolean;
  pxPerMm?: number;
  pxPerMmY?: number;
  detectedGainMmPerMv?: number;
  bandTopRatio: number;
  bandBottomRatio: number;
  cropLeftRatio?: number;
  cropRightRatio?: number;
  heartRateBpm: number;
  isRegular: boolean;
  rrCvPercent: number;
  pWaveRatio?: number;
  pAmpMm?: number;
  prMs?: number;
  prVarMs?: number;
  qrsMs: number;
  qrsNetMm?: number;
  qrsMaxPosMm?: number;
  qrsMinNegMm?: number;
  hasTerminalRPrime?: boolean;
  qtMs?: number;
  qtcMs?: number;
  qtcFMs?: number;
  tToRRatio?: number;
  tAmpMm?: number;
  stDeviationMm: number;
  stShape?: EcgStShape;
  flutterScore?: number;
  pvcCount?: number;
  pacCount?: number;
  pacerSpikeCount?: number;
  hasPacerSpikes?: boolean;
  hasDeltaWave?: boolean;
  hasPathologicalQ?: boolean;
  suppressMetrics?: boolean;
  signal100HzMv?: number[];
  rPeaksCount: number;
  rPeaksMm: number[];
  samplesMmY: number[];
  overlayNormX?: number[];
  overlayNormY?: number[];
  rPeakNormX?: number[];
  rPeakNormY?: number[];
  findingsAr: string[];
  findingsEn: string[];
  suspectedPatterns: string[];
  differentialScores?: Array<{ id: string; score: number; tier?: EcgMatchTier; label?: string; subtitle?: string }>;
  /** Honest signal/image quality (0-100), NOT diagnostic probability */
  signalQualityPercent?: number;
  confidencePercent: number;
}

export type EcgScanBandMode = 'auto' | 'top' | 'middle' | 'bottom';
export type EcgScanLayoutMode = 'single' | 'grid_4x3' | 'grid_4x3_rhythm' | 'grid_4x3_3rhythm' | 'grid_6x2' | 'grid_6x2_rhythm' | 'stacked_4_rows';
export type Ecg12LeadGridLayoutMode = Exclude<EcgScanLayoutMode, 'single'>;

export interface Ecg12LeadCellResult {
  leadName: string;
  gridCol: number;
  gridRow: number;
  topRatio: number;
  bottomRatio: number;
  leftRatio: number;
  rightRatio: number;
  analysis: EcgImageAnalysisResult;
}

export interface Ecg12LeadScanResult {
  ok: boolean;
  layoutMode: Ecg12LeadGridLayoutMode;
  leads: Ecg12LeadCellResult[];
  strip12Lead: EcgGeneratedStrip | null;
  primaryAnalysis: EcgImageAnalysisResult | null;
  primaryLeadName?: string;
  synthesis?: EcgMultiLeadSynthesis | null;
  globalPxPerMm?: number;
  globalPxPerMmY?: number;
  gridCalibrated?: boolean;
  grid2DLocked?: boolean;
  openCvUsed?: boolean;
  resnet1D?: EcgResNet1DPrediction | null;
}

interface UmedBridgeWithEcg {
  analyzeEcgImageOffline?: (
    base64Image: string,
    paperSpeedMmPerSec: number,
    stripDurationSec: number
  ) => string;
  analyzeEcgImageOfflineWithBand?: (
    base64Image: string,
    paperSpeedMmPerSec: number,
    stripDurationSec: number,
    bandMode: string
  ) => string;
  analyzeEcgImageOfflineWithCrop?: (
    base64Image: string,
    paperSpeedMmPerSec: number,
    stripDurationSec: number,
    bandMode: string,
    cropTopRatio: number,
    cropBottomRatio: number,
    cropLeftRatio: number,
    cropRightRatio: number
  ) => string;
  analyzeEcgImageOfflinePro?: (
    base64Image: string,
    paperSpeedMmPerSec: number,
    stripDurationSec: number,
    bandMode: string,
    cropTopRatio: number,
    cropBottomRatio: number,
    cropLeftRatio: number,
    cropRightRatio: number,
    rotationDeg: number
  ) => string;
  analyzeEcg12LeadGridOffline?: (
    base64Image: string,
    layoutMode: string,
    paperSpeedMmPerSec: number,
    cropTopRatio: number,
    cropBottomRatio: number,
    cropLeftRatio: number,
    cropRightRatio: number,
    rotationDeg: number
  ) => string;
  detectEcgLayoutOffline?: (base64Image: string) => string;
}

export const GRID_12_CELLS: ReadonlyArray<{ leadName: string; col: number; row: number }> = [
  { leadName: 'I', col: 0, row: 0 },
  { leadName: 'aVR', col: 1, row: 0 },
  { leadName: 'V1', col: 2, row: 0 },
  { leadName: 'V4', col: 3, row: 0 },
  { leadName: 'II', col: 0, row: 1 },
  { leadName: 'aVL', col: 1, row: 1 },
  { leadName: 'V2', col: 2, row: 1 },
  { leadName: 'V5', col: 3, row: 1 },
  { leadName: 'III', col: 0, row: 2 },
  { leadName: 'aVF', col: 1, row: 2 },
  { leadName: 'V3', col: 2, row: 2 },
  { leadName: 'V6', col: 3, row: 2 }
];

export const GRID_6X2_CELLS: ReadonlyArray<{ leadName: string; col: number; row: number }> = [
  { leadName: 'I', col: 0, row: 0 },
  { leadName: 'V1', col: 1, row: 0 },
  { leadName: 'II', col: 0, row: 1 },
  { leadName: 'V2', col: 1, row: 1 },
  { leadName: 'III', col: 0, row: 2 },
  { leadName: 'V3', col: 1, row: 2 },
  { leadName: 'aVR', col: 0, row: 3 },
  { leadName: 'V4', col: 1, row: 3 },
  { leadName: 'aVL', col: 0, row: 4 },
  { leadName: 'V5', col: 1, row: 4 },
  { leadName: 'aVF', col: 0, row: 5 },
  { leadName: 'V6', col: 1, row: 5 }
];

export function getEcgGridLayoutSpec(mode: Ecg12LeadGridLayoutMode): {
  rowCount: number;
  colCount: number;
  cells: ReadonlyArray<{ leadName: string; col: number; row: number }>;
  rhythmRowIndex: number | null;
} {
  if (mode === 'grid_6x2') {
    return { rowCount: 6, colCount: 2, cells: GRID_6X2_CELLS, rhythmRowIndex: null };
  }
  if (mode === 'grid_6x2_rhythm') {
    return { rowCount: 7, colCount: 2, cells: GRID_6X2_CELLS, rhythmRowIndex: 6 };
  }
  if (mode === 'grid_4x3') {
    return { rowCount: 3, colCount: 4, cells: GRID_12_CELLS, rhythmRowIndex: null };
  }
  if (mode === 'grid_4x3_3rhythm') {
    return { rowCount: 6, colCount: 4, cells: GRID_12_CELLS, rhythmRowIndex: 4 };
  }
  if (mode === 'stacked_4_rows') {
    return { rowCount: 4, colCount: 1, cells: [], rhythmRowIndex: 3 };
  }
  return { rowCount: 4, colCount: 4, cells: GRID_12_CELLS, rhythmRowIndex: 3 };
}

function getBridge(): UmedBridgeWithEcg | undefined {
  if (typeof window === 'undefined') return undefined;
  return (window as unknown as { UMEDAndroidBridge?: UmedBridgeWithEcg }).UMEDAndroidBridge;
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load ECG image'));
    img.src = src;
  });
}

function renderRotatedCanvas(
  img: HTMLImageElement,
  rotationDeg: number,
  maxDim: number = 1100
): {
  canvas: HTMLCanvasElement;
  ctx: CanvasRenderingContext2D;
  origW: number;
  origH: number;
  fullW: number;
  fullH: number;
  safeRot: number;
  toOrigNorm: (rx: number, ry: number) => [number, number];
} {
  const scale = Math.max(img.naturalWidth, img.naturalHeight) > maxDim
    ? maxDim / Math.max(img.naturalWidth, img.naturalHeight)
    : 1;
  const origW = Math.max(40, Math.round(img.naturalWidth * scale));
  const origH = Math.max(40, Math.round(img.naturalHeight * scale));
  const safeRot = Math.max(-12, Math.min(12, rotationDeg || 0));
  const rad = (safeRot * Math.PI) / 180;
  const cosR = Math.cos(rad);
  const sinR = Math.sin(rad);

  const fullW = Math.abs(safeRot) >= 0.25
    ? Math.ceil(origW * Math.abs(cosR) + origH * Math.abs(sinR))
    : origW;
  const fullH = Math.abs(safeRot) >= 0.25
    ? Math.ceil(origW * Math.abs(sinR) + origH * Math.abs(cosR))
    : origH;

  const canvas = document.createElement('canvas');
  canvas.width = fullW;
  canvas.height = fullH;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('Canvas context unavailable');
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, fullW, fullH);
  ctx.translate(fullW * 0.5, fullH * 0.5);
  if (Math.abs(safeRot) >= 0.25) ctx.rotate(rad);
  ctx.drawImage(img, -origW * 0.5, -origH * 0.5, origW, origH);
  ctx.setTransform(1, 0, 0, 1, 0, 0);

  const toOrigNorm = (rx: number, ry: number): [number, number] => {
    if (Math.abs(safeRot) < 0.25) {
      return [
        Math.max(0, Math.min(1, rx / origW)),
        Math.max(0, Math.min(1, ry / origH))
      ];
    }
    const dx = rx - fullW * 0.5;
    const dy = ry - fullH * 0.5;
    const ox = origW * 0.5 + (dx * cosR + dy * sinR);
    const oy = origH * 0.5 + (-dx * sinR + dy * cosR);
    return [
      Math.max(0, Math.min(1, ox / origW)),
      Math.max(0, Math.min(1, oy / origH))
    ];
  };

  return { canvas, ctx, origW, origH, fullW, fullH, safeRot, toOrigNorm };
}

function buildOverlayCoords(
  smoothTraceY: number[],
  rPeaksCol: number[],
  xOff: number,
  yOff: number,
  w: number,
  toOrigNorm: (rx: number, ry: number) => [number, number]
) {
  const ovBins = Math.min(w, 360);
  const overlayNormX: number[] = [];
  const overlayNormY: number[] = [];
  for (let i = 0; i < ovBins; i += 1) {
    const bStart = Math.max(0, Math.min(w - 1, Math.floor((i * w) / ovBins)));
    const bEnd = Math.max(bStart, Math.min(w - 1, Math.floor(((i + 1) * w) / ovBins) - 1));
    let minK = bStart;
    let maxK = bStart;
    let minY = smoothTraceY[bStart];
    let maxY = smoothTraceY[bStart];
    for (let k = bStart; k <= bEnd; k += 1) {
      const yk = smoothTraceY[k];
      if (yk < minY) { minY = yk; minK = k; }
      if (yk > maxY) { maxY = yk; maxK = k; }
    }
    if (minK === maxK || Math.abs(maxY - minY) < 1.2) {
      const [nx, ny] = toOrigNorm(xOff + minK, yOff + smoothTraceY[minK]);
      overlayNormX.push(Number(nx.toFixed(4)));
      overlayNormY.push(Number(ny.toFixed(4)));
    } else {
      const k1 = Math.min(minK, maxK);
      const k2 = Math.max(minK, maxK);
      const [nx1, ny1] = toOrigNorm(xOff + k1, yOff + smoothTraceY[k1]);
      const [nx2, ny2] = toOrigNorm(xOff + k2, yOff + smoothTraceY[k2]);
      overlayNormX.push(Number(nx1.toFixed(4)), Number(nx2.toFixed(4)));
      overlayNormY.push(Number(ny1.toFixed(4)), Number(ny2.toFixed(4)));
    }
  }
  const rPeakNormX: number[] = [];
  const rPeakNormY: number[] = [];
  for (const pk of rPeaksCol) {
    const [nx, ny] = toOrigNorm(xOff + pk, yOff + smoothTraceY[pk]);
    rPeakNormX.push(Number(nx.toFixed(4)));
    rPeakNormY.push(Number(ny.toFixed(4)));
  }
  return { overlayNormX, overlayNormY, rPeakNormX, rPeakNormY };
}

function makeErrorResult(error: string, speed: number, duration: number, engine: 'kotlin_native' | 'web_canvas_offline'): EcgImageAnalysisResult {
  return {
    ok: false,
    engine,
    error,
    widthMm: speed * duration,
    durationSec: duration,
    paperSpeedMmPerSec: speed,
    bandTopRatio: 0.25,
    bandBottomRatio: 0.75,
    heartRateBpm: 0,
    isRegular: true,
    rrCvPercent: 0,
    qrsMs: 0,
    stDeviationMm: 0,
    rPeaksCount: 0,
    rPeaksMm: [],
    samplesMmY: [],
    findingsAr: [],
    findingsEn: [],
    suspectedPatterns: [],
    signalQualityPercent: 0,
    confidencePercent: 0
  };
}

function findAutoBand(rowEnergy: Float32Array, h: number, bandMode: EcgScanBandMode, aspect: number): [number, number] {
  const frac = aspect >= 2.6 ? 0.56 : aspect >= 1.8 ? 0.30 : 0.23;
  const bandH = Math.max(24, Math.min(h, Math.round(h * frac)));
  let sMin = Math.round(h * 0.06);
  let sMax = Math.max(sMin, Math.round(h * 0.94) - bandH);
  if (bandMode === 'top') {
    sMin = Math.round(h * 0.02);
    sMax = Math.max(sMin, Math.round(h * 0.38) - bandH);
  } else if (bandMode === 'middle') {
    sMin = Math.round(h * 0.28);
    sMax = Math.max(sMin, Math.round(h * 0.72) - bandH);
  } else if (bandMode === 'bottom') {
    sMin = Math.round(h * 0.58);
    sMax = Math.max(sMin, h - bandH);
  }
  const rWin = Math.max(2, Math.floor(bandH / 10));
  const smooth = new Float32Array(h);
  for (let y = 0; y < h; y += 1) {
    let sum = 0;
    let cnt = 0;
    for (let yy = Math.max(0, y - rWin); yy <= Math.min(h - 1, y + rWin); yy += 1) {
      sum += rowEnergy[yy];
      cnt += 1;
    }
    smooth[y] = sum / Math.max(1, cnt);
  }
  let candTop = Math.max(0, Math.min(h - bandH, Math.floor((sMin + sMax) / 2)));
  let bestScore = -1;
  const stepY = Math.max(1, Math.floor(h / 120));
  for (let y0 = Math.max(0, Math.min(h - bandH, sMin)); y0 <= Math.max(0, Math.min(h - bandH, sMax)); y0 += stepY) {
    const mid = y0 + bandH / 2;
    let core = 0;
    let edge = 0;
    for (let yy = y0; yy < y0 + bandH; yy += 1) {
      if (Math.abs(yy - mid) / Math.max(1, bandH / 2) < 0.62) core += smooth[yy];
      else edge += smooth[yy];
    }
    const sc = core - edge * 0.35;
    if (sc > bestScore) { bestScore = sc; candTop = y0; }
  }
  const maxExp = Math.max(8, Math.round(bandH * 0.28));
  let expTop = candTop;
  let minTop = smooth[expTop];
  for (let st = 1; st <= maxExp; st += 1) {
    const yy = candTop - st;
    if (yy <= 2 || smooth[yy] > minTop * 1.65 + 60) break;
    if (smooth[yy] < minTop) minTop = smooth[yy];
    expTop = yy;
  }
  const rawBot = Math.min(h - 1, candTop + bandH - 1);
  let expBot = rawBot;
  let minBot = smooth[expBot];
  for (let st = 1; st <= maxExp; st += 1) {
    const yy = rawBot + st;
    if (yy >= h - 3 || smooth[yy] > minBot * 1.65 + 60) break;
    if (smooth[yy] < minBot) minBot = smooth[yy];
    expBot = yy;
  }
  return [expTop, expBot];
}

/**
 * Auto-detects 12-Lead + Rhythm II (4 rows) vs 12-Lead (3 rows) vs Single Strip
 * and excludes printed bottom footer boxes from default Pre-Scan crop.
 */
export async function detectImageLayoutPreset(dataUrl: string): Promise<EcgLayoutDetection | null> {
  try {
    const bridge = getBridge();
    if (bridge && typeof bridge.detectEcgLayoutOffline === 'function') {
      const raw = bridge.detectEcgLayoutOffline(dataUrl);
      if (raw) {
        const parsed = JSON.parse(raw) as EcgLayoutDetection & { ok?: boolean };
        if (parsed && parsed.ok) return parsed;
      }
    }
  } catch {
    // Fall through to web canvas layout detector
  }
  try {
    const img = await loadHtmlImage(dataUrl);
    const { ctx, fullW, fullH } = renderRotatedCanvas(img, 0, 480);
    const rgba = ctx.getImageData(0, 0, fullW, fullH).data;
    const ext = extractInkAndGridProfilesFromRgba(rgba, fullW, fullH);
    return detectLayoutAndFooter(ext.rowEnergy, fullW, fullH);
  } catch {
    return null;
  }
}

/**
 * Converts a digitized EcgImageAnalysisResult into an interactive EcgGeneratedStrip
 * honoring true paperSpeedMmPerSec.
 */
export function buildInteractiveStripFromAnalysis(
  analysis: EcgImageAnalysisResult
): EcgGeneratedStrip {
  const speed = analysis.paperSpeedMmPerSec || 25;
  const baselineMm = 20;
  const heightMmPerLead = 36;
  const calOffsetMm = 10;
  const widthMm = calOffsetMm + analysis.widthMm;
  const samples = analysis.samplesMmY || [];

  const segs: string[] = [
    `M 0 ${baselineMm} L 2 ${baselineMm} L 2 ${baselineMm - 10} L 7 ${baselineMm - 10} L 7 ${baselineMm} L ${calOffsetMm} ${baselineMm}`
  ];

  const n = Math.max(2, samples.length);
  for (let i = 0; i < samples.length; i += 1) {
    const xMm = calOffsetMm + (i / (n - 1)) * analysis.widthMm;
    const clampedSample = Math.max(-13.5, Math.min(16.5, samples[i]));
    const yMm = Math.max(1.5, Math.min(heightMmPerLead - 1.5, baselineMm - clampedSample));
    segs.push(`L ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
  }

  const shiftedPeaks = (analysis.rPeaksMm || []).map((p) => Number((calOffsetMm + p).toFixed(2)));
  const primaryCondId = analysis.suspectedPatterns?.[0] || 'nsr';
  const matchedCondition =
    ECG_CONDITIONS.find((c) => c.id === primaryCondId) || ECG_CONDITIONS[0];

  const rrMmAvg =
    shiftedPeaks.length >= 2
      ? Number(
          (
            (shiftedPeaks[shiftedPeaks.length - 1] - shiftedPeaks[0]) /
            (shiftedPeaks.length - 1)
          ).toFixed(2)
        )
      : Number(((60 / Math.max(30, analysis.heartRateBpm || 75)) * speed).toFixed(2));

  const clueStart = shiftedPeaks.length >= 2 ? Math.max(calOffsetMm + 2, shiftedPeaks[0] - 4) : 25;
  const clueEnd =
    shiftedPeaks.length >= 2
      ? Math.min(widthMm - 4, shiftedPeaks[1] + 4)
      : Math.min(widthMm - 4, clueStart + 25);

  return {
    seed: Date.now() % 999999,
    condition: matchedCondition,
    heartRateBpm: analysis.heartRateBpm || 0,
    prMs: analysis.prMs || 0,
    qrsMs: analysis.qrsMs || 0,
    rrMmAvg,
    durationSec: analysis.durationSec || 6,
    paperSpeedMmPerSec: speed,
    widthMm,
    heightMm: heightMmPerLead,
    layout: 'rhythm_ii',
    leads: [
      {
        leadName: 'Digitized Trace',
        gridCol: -1,
        gridRow: 0,
        pathD: segs.join(' '),
        rPeaksMm: shiftedPeaks
      }
    ],
    clueRangeMm: [Number(clueStart.toFixed(1)), Number(clueEnd.toFixed(1))]
  };
}

/**
 * 100% Offline single-lead ECG digitizer & analyzer (Native Kotlin OpenCV + shared DSP core parity on Web/PWA).
 */
export async function analyzeEcgImageOffline(
  dataUrl: string,
  options?: {
    paperSpeedMmPerSec?: number;
    stripDurationSec?: number;
    bandMode?: EcgScanBandMode;
    cropTopRatio?: number;
    cropBottomRatio?: number;
    cropLeftRatio?: number;
    cropRightRatio?: number;
    rotationDeg?: number;
  }
): Promise<EcgImageAnalysisResult> {
  const speed = options?.paperSpeedMmPerSec ?? 25;
  const duration = options?.stripDurationSec ?? 10;
  const bandMode: EcgScanBandMode = options?.bandMode ?? 'auto';
  const cropTop = options?.cropTopRatio ?? -1;
  const cropBottom = options?.cropBottomRatio ?? -1;
  const cropLeft = options?.cropLeftRatio ?? -1;
  const cropRight = options?.cropRightRatio ?? -1;
  const rotationDeg = options?.rotationDeg ?? 0;

  await new Promise<void>((resolve) => setTimeout(resolve, 16));

  try {
    const bridge = getBridge();
    if (bridge && typeof bridge.analyzeEcgImageOfflinePro === 'function') {
      const raw = bridge.analyzeEcgImageOfflinePro(
        dataUrl, speed, duration, bandMode, cropTop, cropBottom, cropLeft, cropRight, rotationDeg
      );
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') return parsed;
      }
    } else if (bridge && typeof bridge.analyzeEcgImageOfflineWithCrop === 'function') {
      const raw = bridge.analyzeEcgImageOfflineWithCrop(
        dataUrl, speed, duration, bandMode, cropTop, cropBottom, cropLeft, cropRight
      );
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') return parsed;
      }
    }
  } catch {
    // Fall through to pure-TS Canvas + ecgDspCore analyzer
  }

  return analyzeEcgImageCanvasOffline(dataUrl, speed, duration, bandMode, cropTop, cropBottom, cropLeft, cropRight, rotationDeg);
}

async function analyzeEcgImageCanvasOffline(
  dataUrl: string,
  paperSpeedMmPerSec: number,
  stripDurationSec: number,
  bandMode: EcgScanBandMode,
  cropTopRatio: number,
  cropBottomRatio: number,
  cropLeftRatio: number,
  cropRightRatio: number,
  rotationDeg: number
): Promise<EcgImageAnalysisResult> {
  try {
    const img = await loadHtmlImage(dataUrl);
    let frame = renderRotatedCanvas(img, rotationDeg, 1000);
    let ext = extractInkAndGridProfilesFromRgba(frame.ctx.getImageData(0, 0, frame.fullW, frame.fullH).data, frame.fullW, frame.fullH);

    if (Math.abs(rotationDeg) < 0.25) {
      const autoDeg = estimateAutoDeskewDeg(ext.ink, frame.fullW, frame.fullH);
      if (Math.abs(autoDeg) >= 0.5) {
        frame = renderRotatedCanvas(img, autoDeg, 1000);
        ext = extractInkAndGridProfilesFromRgba(frame.ctx.getImageData(0, 0, frame.fullW, frame.fullH).data, frame.fullW, frame.fullH);
      }
    }

    const { fullW, fullH } = frame;
    const hasCropX = cropLeftRatio >= 0 && cropRightRatio <= 1 && cropRightRatio - cropLeftRatio >= 0.12;
    const xStart = hasCropX ? Math.max(0, Math.min(fullW - 20, Math.round(fullW * cropLeftRatio))) : 0;
    const xEnd = hasCropX ? Math.max(xStart + 20, Math.min(fullW, Math.round(fullW * cropRightRatio))) : fullW;
    const w = xEnd - xStart;

    const hasCropY = cropTopRatio >= 0 && cropBottomRatio <= 1 && cropBottomRatio - cropTopRatio >= 0.08;
    const [bandTop, bandBot] = hasCropY
      ? [
          Math.max(0, Math.min(fullH - 14, Math.round(fullH * cropTopRatio))),
          Math.min(fullH - 1, Math.max(Math.round(fullH * cropTopRatio) + 12, Math.round(fullH * cropBottomRatio)))
        ]
      : findAutoBand(ext.rowEnergy, fullH, bandMode, w / Math.max(1, fullH));

    const isFullSheet = !hasCropX || w >= fullW * 0.78;
    const grid = calibrateGlobalGrid2D(
      ext.gridColProfile,
      ext.gridRowProfile,
      fullW,
      fullH,
      paperSpeedMmPerSec,
      isFullSheet ? stripDurationSec : Math.max(4, Math.min(12, stripDurationSec * (fullW / Math.max(1, w)))),
      (fullW / Math.max(1, fullH)) >= 1.1 && (fullW / Math.max(1, fullH)) <= 2.1 && hasCropY && (bandBot - bandTop) < fullH * 0.40
    );

    const subH = bandBot - bandTop + 1;
    const subInk = new Float32Array(w * subH);
    for (let y = 0; y < subH; y += 1) {
      subInk.set(ext.ink.subarray((bandTop + y) * fullW + xStart, (bandTop + y) * fullW + xEnd), y * w);
    }

    const trace = trackWaveformViterbi(subInk, w, subH, 0, subH - 1, grid.pxPerMmX, grid.pxPerMmY, true);
    const out = analyzeSignalFromTrace({
      rawY: trace.rawY,
      upperEnvY: trace.upperEnvY,
      lowerEnvY: trace.lowerEnvY,
      bandTop: 0,
      bandBottom: subH - 1,
      pxPerMmX: grid.pxPerMmX,
      pxPerMmY: grid.pxPerMmY,
      paperSpeedMmPerSec,
      gridCalibrated: grid.gridCalibrated,
      grid2DLocked: grid.grid2DLocked,
      clippedEdge: trace.clippedEdge,
      activeCols: trace.activeCols
    });

    if (!out.ok) {
      return makeErrorResult(out.error || 'No clear ECG waveform detected.', paperSpeedMmPerSec, stripDurationSec, 'web_canvas_offline');
    }

    const ov = buildOverlayCoords(out.smoothTraceY, out.rPeaksCol, xStart, bandTop, w, frame.toOrigNorm);
    return {
      ok: true,
      engine: 'web_canvas_offline',
      widthMm: out.widthMm,
      durationSec: out.durationSec,
      paperSpeedMmPerSec: out.paperSpeedMmPerSec,
      gridCalibrated: out.gridCalibrated,
      openCvUsed: false,
      clippedEdge: out.clippedEdge,
      grid2DLocked: out.grid2DLocked,
      pxPerMm: out.pxPerMm,
      pxPerMmY: out.pxPerMmY,
      detectedGainMmPerMv: out.detectedGainMmPerMv,
      bandTopRatio: bandTop / fullH,
      bandBottomRatio: bandBot / fullH,
      cropLeftRatio: xStart / fullW,
      cropRightRatio: xEnd / fullW,
      heartRateBpm: out.heartRateBpm,
      isRegular: out.isRegular,
      rrCvPercent: out.rrCvPercent,
      pWaveRatio: out.pWaveRatio,
      pAmpMm: out.pAmpMm,
      prMs: out.prMs,
      prVarMs: out.prVarMs,
      qrsMs: out.qrsMs,
      qrsNetMm: out.qrsNetMm,
      qrsMaxPosMm: out.qrsMaxPosMm,
      qrsMinNegMm: out.qrsMinNegMm,
      hasTerminalRPrime: out.hasTerminalRPrime,
      qtMs: out.qtMs,
      qtcMs: out.qtcMs,
      qtcFMs: out.qtcFMs,
      tToRRatio: out.tToRRatio,
      tAmpMm: out.tAmpMm,
      stDeviationMm: out.stDeviationMm,
      stShape: out.stShape,
      flutterScore: out.flutterScore,
      pvcCount: out.pvcCount,
      pacCount: out.pacCount,
      pacerSpikeCount: out.pacerSpikeCount,
      hasPacerSpikes: out.hasPacerSpikes,
      hasDeltaWave: out.hasDeltaWave,
      hasPathologicalQ: out.hasPathologicalQ,
      suppressMetrics: out.suppressMetrics,
      signal100HzMv: out.signal100HzMv,
      rPeaksCount: out.rPeaksCount,
      rPeaksMm: out.rPeaksMm,
      samplesMmY: out.samplesMmY,
      overlayNormX: ov.overlayNormX,
      overlayNormY: ov.overlayNormY,
      rPeakNormX: ov.rPeakNormX,
      rPeakNormY: ov.rPeakNormY,
      findingsAr: out.findingsAr,
      findingsEn: out.findingsEn,
      suspectedPatterns: out.suspectedPatterns,
      differentialScores: out.differentialScores,
      signalQualityPercent: out.signalQualityPercent,
      confidencePercent: out.signalQualityPercent
    };
  } catch (err) {
    return makeErrorResult(err instanceof Error ? err.message : 'Offline analysis failed', paperSpeedMmPerSec, stripDurationSec, 'web_canvas_offline');
  }
}

export function build12LeadStripFromGridScan(
  cells: Ecg12LeadCellResult[],
  primary: EcgImageAnalysisResult | null,
  paperSpeedMmPerSec: number = 25,
  synthesis?: EcgMultiLeadSynthesis | null
): EcgGeneratedStrip | null {
  const validCells = cells.filter((c) => c.analysis.ok && c.analysis.samplesMmY.length > 4);
  if (validCells.length === 0) return null;

  const speed = paperSpeedMmPerSec || primary?.paperSpeedMmPerSec || 25;
  const calOffsetMm = 10;
  const maxCol = validCells.reduce((mx, c) => (c.gridCol >= 0 ? Math.max(mx, c.gridCol) : mx), -1);
  const numCols = maxCol >= 0 ? maxCol + 1 : 4;
  const maxRow = validCells.reduce((mx, c) => Math.max(mx, c.gridRow), 0);
  const numRows = Math.max(1, maxRow + 1);
  const defaultCellMm = (10 / Math.max(1, numCols)) * speed;
  // Honor actual average cell width in mm scaled to the real column count (2 cols for 6x2, 4 cols for 4x3)
  const stdCells = validCells.filter((c) => c.gridCol >= 0 && c.analysis.widthMm > 15);
  const minCellMm = numCols <= 2 ? 90 : 45;
  const maxCellMm = numCols <= 2 ? 160 : 130;
  const avgCellMm = stdCells.length > 0
    ? Math.max(minCellMm, Math.min(maxCellMm, stdCells.reduce((s, c) => s + c.analysis.widthMm, 0) / stdCells.length))
    : defaultCellMm;
  const colWidthMm = Number(avgCellMm.toFixed(1));
  const widthMm = calOffsetMm + colWidthMm * numCols;
  const rowHeightMm = 28;
  const heightMm = rowHeightMm * numRows;

  const leads = validCells.map((cell) => {
    const isFull = cell.gridCol === -1;
    const rowTopMm = cell.gridRow * rowHeightMm;
    const baselineMm = rowTopMm + rowHeightMm * 0.62;
    const xOriginMm = isFull ? calOffsetMm : calOffsetMm + cell.gridCol * colWidthMm;
    const spanMm = isFull ? colWidthMm * numCols : colWidthMm;
    const samples = cell.analysis.samplesMmY;
    const n = Math.max(2, samples.length);

    const segs: string[] = [];
    if (isFull || cell.gridCol === 0) {
      segs.push(
        `M 0 ${baselineMm.toFixed(2)} L 2 ${baselineMm.toFixed(2)} L 2 ${(baselineMm - 10).toFixed(2)} L 7 ${(baselineMm - 10).toFixed(2)} L 7 ${baselineMm.toFixed(2)} L ${calOffsetMm} ${baselineMm.toFixed(2)}`
      );
    }

    let started = isFull || cell.gridCol === 0;
    for (let i = 0; i < samples.length; i += 1) {
      const xMm = xOriginMm + (i / (n - 1)) * spanMm;
      const clamped = Math.max(-11.5, Math.min(14.5, samples[i]));
      const yMm = Math.max(rowTopMm + 3.0, Math.min(rowTopMm + rowHeightMm - 1.5, baselineMm - clamped));
      if (!started) {
        segs.push(`M ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
        started = true;
      } else {
        segs.push(`L ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
      }
    }

    const rPeaksMm = (cell.analysis.rPeaksMm || [])
      .map((p) => {
        const frac = cell.analysis.widthMm > 1 ? p / cell.analysis.widthMm : 0;
        return Number((xOriginMm + frac * spanMm).toFixed(2));
      })
      .filter((x) => x > xOriginMm && x < xOriginMm + spanMm);

    return {
      leadName: cell.leadName,
      gridCol: cell.gridCol,
      gridRow: cell.gridRow,
      pathD: segs.join(' '),
      rPeaksMm
    };
  });

  const primaryCondId = synthesis?.primaryConditionId || primary?.suspectedPatterns?.[0] || 'nsr';
  const matchedCondition =
    ECG_CONDITIONS.find((c) => c.id === primaryCondId) || ECG_CONDITIONS[0];
  const hr = synthesis?.consensusHr || primary?.heartRateBpm || 0;

  return {
    seed: Date.now() % 999999,
    condition: matchedCondition,
    heartRateBpm: hr,
    prMs: synthesis?.consensusPr || primary?.prMs || 0,
    qrsMs: synthesis?.consensusQrs || primary?.qrsMs || 0,
    rrMmAvg: hr > 0 ? Number(((60 / hr) * speed).toFixed(2)) : 20,
    durationSec: Number(((colWidthMm * numCols) / speed).toFixed(1)),
    paperSpeedMmPerSec: speed,
    widthMm,
    heightMm,
    layout: '12lead',
    leads,
    clueRangeMm: [28, 75]
  };
}

/**
 * Single-pass Batch 12-Lead Grid Scanner:
 * Decodes, EXIF-orients, deskews, preprocesses & locks global 2D comb-filter grid pitch ONCE,
 * then extracts all 12-13 leads sharing the exact same millimeter scale + runs multi-lead synthesis!
 */
export async function analyzeEcg12LeadGridOffline(
  dataUrl: string,
  options: {
    layoutMode: Ecg12LeadGridLayoutMode;
    paperSpeedMmPerSec?: number;
    cropTopRatio: number;
    cropBottomRatio: number;
    cropLeftRatio: number;
    cropRightRatio: number;
    rotationDeg?: number;
  }
): Promise<Ecg12LeadScanResult> {
  const speed = options.paperSpeedMmPerSec ?? 25;
  const rot = options.rotationDeg ?? 0;
  const top = Math.max(0, Math.min(0.85, options.cropTopRatio));
  const bottom = Math.max(top + 0.15, Math.min(1, options.cropBottomRatio));
  const left = Math.max(0, Math.min(0.85, options.cropLeftRatio));
  const right = Math.max(left + 0.15, Math.min(1, options.cropRightRatio));

  await new Promise<void>((resolve) => setTimeout(resolve, 16));

  // 1. Prefer Native Kotlin OpenCV Single-Pass Batch Scanner
  try {
    const bridge = getBridge();
    if (bridge && typeof bridge.analyzeEcg12LeadGridOffline === 'function') {
      const raw = bridge.analyzeEcg12LeadGridOffline(dataUrl, options.layoutMode, speed, top, bottom, left, right, rot);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          ok: boolean;
          layoutMode: Ecg12LeadGridLayoutMode;
          leads: Ecg12LeadCellResult[];
          globalPxPerMm?: number;
          globalPxPerMmY?: number;
          gridCalibrated?: boolean;
          grid2DLocked?: boolean;
          openCvUsed?: boolean;
          resnet1D?: EcgResNet1DPrediction;
        };
        if (parsed && Array.isArray(parsed.leads)) {
          return finalize12LeadResult(parsed.leads, parsed.layoutMode || options.layoutMode, speed, parsed);
        }
      }
    }
  } catch {
    // Fall through to pure-TS Canvas single-pass batch scanner
  }

  // 2. Pure-TS Single-Pass Batch Canvas + ecgDspCore Scanner (full parity!)
  try {
    const img = await loadHtmlImage(dataUrl);
    let frame = renderRotatedCanvas(img, rot, 1100);
    let ext = extractInkAndGridProfilesFromRgba(frame.ctx.getImageData(0, 0, frame.fullW, frame.fullH).data, frame.fullW, frame.fullH);

    if (Math.abs(rot) < 0.25) {
      const autoDeg = estimateAutoDeskewDeg(ext.ink, frame.fullW, frame.fullH);
      if (Math.abs(autoDeg) >= 0.5) {
        frame = renderRotatedCanvas(img, autoDeg, 1100);
        ext = extractInkAndGridProfilesFromRgba(frame.ctx.getImageData(0, 0, frame.fullW, frame.fullH).data, frame.fullW, frame.fullH);
      }
    }

    const { fullW, fullH } = frame;
    const grid = calibrateGlobalGrid2D(
      ext.gridColProfile,
      ext.gridRowProfile,
      fullW,
      fullH,
      speed,
      10 / Math.max(1, speed / 25),
      true
    );

    const layoutSpec = getEcgGridLayoutSpec(options.layoutMode);
    const rowCount = layoutSpec.rowCount;
    const rowH = (bottom - top) / rowCount;
    const colW = (right - left) / Math.max(1, layoutSpec.colCount);
    const cells: Ecg12LeadCellResult[] = [];

    const scanCell = (leadName: string, col: number, row: number, cTop: number, cBot: number, cLeft: number, cRight: number) => {
      // Trim 1.2% outer paper border shadow to prevent Viterbi vertical edge spikes
      const effLeft = cLeft <= 0.03 ? Math.min(cRight - 0.05, cLeft + 0.012) : cLeft;
      const effRight = cRight >= 0.97 ? Math.max(effLeft + 0.05, cRight - 0.012) : cRight;
      const x0 = Math.max(0, Math.min(fullW - 16, Math.round(fullW * effLeft)));
      const x1 = Math.max(x0 + 16, Math.min(fullW, Math.round(fullW * effRight)));
      const y0 = Math.max(0, Math.min(fullH - 12, Math.round(fullH * cTop)));
      const y1 = Math.max(y0 + 12, Math.min(fullH, Math.round(fullH * cBot)));
      const cw = x1 - x0;
      const ch = y1 - y0;
      const subInk = new Float32Array(cw * ch);
      for (let yy = 0; yy < ch; yy += 1) {
        subInk.set(ext.ink.subarray((y0 + yy) * fullW + x0, (y0 + yy) * fullW + x1), yy * cw);
      }
      const trace = trackWaveformViterbi(subInk, cw, ch, 0, ch - 1, grid.pxPerMmX, grid.pxPerMmY, true);
      const out = analyzeSignalFromTrace({
        rawY: trace.rawY,
        upperEnvY: trace.upperEnvY,
        lowerEnvY: trace.lowerEnvY,
        bandTop: 0,
        bandBottom: ch - 1,
        pxPerMmX: grid.pxPerMmX,
        pxPerMmY: grid.pxPerMmY,
        paperSpeedMmPerSec: speed,
        gridCalibrated: grid.gridCalibrated,
        grid2DLocked: grid.grid2DLocked,
        clippedEdge: trace.clippedEdge,
        activeCols: trace.activeCols,
        leadNameHint: leadName
      });
      const ov = out.ok
        ? buildOverlayCoords(out.smoothTraceY, out.rPeaksCol, x0, y0, cw, frame.toOrigNorm)
        : { overlayNormX: [], overlayNormY: [], rPeakNormX: [], rPeakNormY: [] };

      const analysis: EcgImageAnalysisResult = out.ok
        ? {
            ok: true,
            engine: 'web_canvas_offline',
            widthMm: out.widthMm,
            durationSec: out.durationSec,
            paperSpeedMmPerSec: out.paperSpeedMmPerSec,
            gridCalibrated: out.gridCalibrated,
            openCvUsed: false,
            clippedEdge: out.clippedEdge,
            grid2DLocked: out.grid2DLocked,
            pxPerMm: out.pxPerMm,
            pxPerMmY: out.pxPerMmY,
            detectedGainMmPerMv: out.detectedGainMmPerMv,
            bandTopRatio: cTop,
            bandBottomRatio: cBot,
            cropLeftRatio: cLeft,
            cropRightRatio: cRight,
            heartRateBpm: out.heartRateBpm,
            isRegular: out.isRegular,
            rrCvPercent: out.rrCvPercent,
            pWaveRatio: out.pWaveRatio,
            pAmpMm: out.pAmpMm,
            prMs: out.prMs,
            prVarMs: out.prVarMs,
            qrsMs: out.qrsMs,
            qrsNetMm: out.qrsNetMm,
            qrsMaxPosMm: out.qrsMaxPosMm,
            qrsMinNegMm: out.qrsMinNegMm,
            hasTerminalRPrime: out.hasTerminalRPrime,
            qtMs: out.qtMs,
            qtcMs: out.qtcMs,
            qtcFMs: out.qtcFMs,
            tToRRatio: out.tToRRatio,
            tAmpMm: out.tAmpMm,
            stDeviationMm: out.stDeviationMm,
            stShape: out.stShape,
            flutterScore: out.flutterScore,
            pvcCount: out.pvcCount,
            pacCount: out.pacCount,
            pacerSpikeCount: out.pacerSpikeCount,
            hasPacerSpikes: out.hasPacerSpikes,
            hasDeltaWave: out.hasDeltaWave,
            hasPathologicalQ: out.hasPathologicalQ,
            suppressMetrics: out.suppressMetrics,
            signal100HzMv: out.signal100HzMv,
            rPeaksCount: out.rPeaksCount,
            rPeaksMm: out.rPeaksMm,
            samplesMmY: out.samplesMmY,
            overlayNormX: ov.overlayNormX,
            overlayNormY: ov.overlayNormY,
            rPeakNormX: ov.rPeakNormX,
            rPeakNormY: ov.rPeakNormY,
            findingsAr: out.findingsAr,
            findingsEn: out.findingsEn,
            suspectedPatterns: out.suspectedPatterns,
            differentialScores: out.differentialScores,
            signalQualityPercent: out.signalQualityPercent,
            confidencePercent: out.signalQualityPercent
          }
        : makeErrorResult(out.error || 'Lead extraction failed', speed, 2.5, 'web_canvas_offline');

      cells.push({
        leadName,
        gridCol: col,
        gridRow: row,
        topRatio: cTop,
        bottomRatio: cBot,
        leftRatio: cLeft,
        rightRatio: cRight,
        analysis
      });
    };

    const rowBandEnergy = (cTop: number, cBot: number): number => {
      const y0 = Math.max(0, Math.min(fullH - 2, Math.round(fullH * cTop)));
      const y1 = Math.max(y0 + 1, Math.min(fullH, Math.round(fullH * cBot)));
      const x0 = Math.max(0, Math.min(fullW - 2, Math.round(fullW * left)));
      const x1 = Math.max(x0 + 1, Math.min(fullW, Math.round(fullW * right)));
      let sum = 0;
      let cnt = 0;
      for (let yy = y0; yy < y1; yy += 2) {
        const off = yy * fullW;
        for (let xx = x0; xx < x1; xx += 2) {
          sum += ext.ink[off + xx];
          cnt += 1;
        }
      }
      return cnt > 0 ? sum / cnt : 0;
    };

    if (options.layoutMode === 'stacked_4_rows') {
      const stackedNames = ['V1', 'V2', 'V3', 'Rhythm II'];
      for (let rIdx = 0; rIdx < 4; rIdx += 1) {
        scanCell(
          stackedNames[rIdx],
          -1,
          rIdx,
          top + rIdx * rowH,
          rIdx === 3 ? bottom : top + (rIdx + 1) * rowH,
          left,
          right
        );
      }
    } else if (options.layoutMode === 'grid_6x2' || options.layoutMode === 'grid_6x2_rhythm') {
      for (const c of GRID_6X2_CELLS) {
        scanCell(c.leadName, c.col, c.row, top + c.row * rowH, top + (c.row + 1) * rowH, left + c.col * colW, left + (c.col + 1) * colW);
      }
      if (options.layoutMode === 'grid_6x2_rhythm') {
        const topEnergies = [0, 1, 2, 3, 4, 5].map((r) => rowBandEnergy(top + r * rowH, top + (r + 1) * rowH)).sort((a, b) => a - b);
        const medTopEnergy = topEnergies[2] ?? 0;
        const r6Energy = rowBandEnergy(top + 6 * rowH, bottom);
        if (medTopEnergy <= 1e-4 || r6Energy >= medTopEnergy * 0.14) {
          scanCell('Rhythm II', -1, 6, top + 6 * rowH, bottom, left, right);
        }
      }
    } else {
      for (const c of GRID_12_CELLS) {
        scanCell(c.leadName, c.col, c.row, top + c.row * rowH, top + (c.row + 1) * rowH, left + c.col * colW, left + (c.col + 1) * colW);
      }
      if (options.layoutMode === 'grid_4x3_rhythm') {
        const topEnergies = [0, 1, 2].map((r) => rowBandEnergy(top + r * rowH, top + (r + 1) * rowH)).sort((a, b) => a - b);
        const medTopEnergy = topEnergies[1] ?? 0;
        const r3Energy = rowBandEnergy(top + 3 * rowH, bottom);
        // Phantom Row 3 guard: only scan Rhythm II when Row 3 contains real waveform ink (>= 14% of median lead-row energy).
        if (medTopEnergy <= 1e-4 || r3Energy >= medTopEnergy * 0.14) {
          scanCell('Rhythm II', -1, 3, top + 3 * rowH, bottom, left, right);
        }
      } else if (options.layoutMode === 'grid_4x3_3rhythm') {
        // 6-row sheet (3 lead rows + 3 rhythm strips e.g. V1, II, V5): choose the middle rhythm strip (row 4) as Rhythm II!
        const topEnergies = [0, 1, 2].map((r) => rowBandEnergy(top + r * rowH, top + (r + 1) * rowH)).sort((a, b) => a - b);
        const medTopEnergy = topEnergies[1] ?? 0;
        const r4Energy = rowBandEnergy(top + 4 * rowH, top + 5 * rowH);
        if (medTopEnergy <= 1e-4 || r4Energy >= medTopEnergy * 0.14) {
          scanCell('Rhythm II', -1, 3, top + 4 * rowH, top + 5 * rowH, left, right);
        }
      }
    }

    return finalize12LeadResult(cells, options.layoutMode, speed, {
      globalPxPerMm: Number(grid.pxPerMmX.toFixed(2)),
      globalPxPerMmY: Number(grid.pxPerMmY.toFixed(2)),
      gridCalibrated: grid.gridCalibrated,
      grid2DLocked: grid.grid2DLocked,
      openCvUsed: false
    });
  } catch {
    return {
      ok: false,
      layoutMode: options.layoutMode,
      leads: [],
      strip12Lead: null,
      primaryAnalysis: null
    };
  }
}

function finalize12LeadResult(
  leads: Ecg12LeadCellResult[],
  layoutMode: Ecg12LeadGridLayoutMode,
  speed: number,
  meta: {
    globalPxPerMm?: number;
    globalPxPerMmY?: number;
    gridCalibrated?: boolean;
    grid2DLocked?: boolean;
    openCvUsed?: boolean;
    resnet1D?: EcgResNet1DPrediction | null;
  }
): Ecg12LeadScanResult {
  const valid = leads.filter((r) => r.analysis.ok);
  const rhythmCell = leads.find((r) => r.leadName === 'Rhythm II' && r.analysis.ok);
  const lead2Cell = leads.find((r) => r.leadName === 'II' && r.analysis.ok);
  const bestCell =
    rhythmCell ||
    lead2Cell ||
    [...valid].sort((a, b) => (b.analysis.signalQualityPercent ?? b.analysis.confidencePercent) - (a.analysis.signalQualityPercent ?? a.analysis.confidencePercent))[0] ||
    null;

  const synthesis = valid.length > 0
    ? synthesize12LeadFindings(
        leads.map((c) => ({
          leadName: c.leadName,
          ok: c.analysis.ok,
          heartRateBpm: c.analysis.heartRateBpm,
          isRegular: c.analysis.isRegular,
          rrCvPercent: c.analysis.rrCvPercent,
          pWaveRatio: c.analysis.pWaveRatio ?? 0,
          pAmpMm: c.analysis.pAmpMm ?? 0,
          prMs: c.analysis.prMs ?? 0,
          prVarMs: c.analysis.prVarMs,
          qrsMs: c.analysis.qrsMs,
          qrsNetMm: c.analysis.qrsNetMm,
          qrsMaxPosMm: c.analysis.qrsMaxPosMm,
          qrsMinNegMm: c.analysis.qrsMinNegMm,
          hasTerminalRPrime: c.analysis.hasTerminalRPrime,
          rPeaksCount: c.analysis.rPeaksCount,
          pxPerMm: c.analysis.pxPerMm || meta.globalPxPerMm,
          gridCalibrated: c.analysis.gridCalibrated ?? meta.gridCalibrated,
          qtcFMs: c.analysis.qtcFMs,
          qtcMs: c.analysis.qtcMs,
          stDeviationMm: c.analysis.stDeviationMm,
          stShape: c.analysis.stShape,
          tToRRatio: c.analysis.tToRRatio,
          tAmpMm: c.analysis.tAmpMm,
          flutterScore: c.analysis.flutterScore,
          pvcCount: c.analysis.pvcCount,
          pacCount: c.analysis.pacCount,
          pacerSpikeCount: c.analysis.pacerSpikeCount,
          hasPacerSpikes: c.analysis.hasPacerSpikes,
          hasDeltaWave: c.analysis.hasDeltaWave,
          hasPathologicalQ: c.analysis.hasPathologicalQ,
          suspectedPatterns: c.analysis.suspectedPatterns,
          clippedEdge: c.analysis.clippedEdge,
          signalQualityPercent: c.analysis.signalQualityPercent
        })),
        meta.resnet1D ?? null
      )
    : null;

  return {
    ok: valid.length > 0,
    layoutMode,
    leads,
    strip12Lead: build12LeadStripFromGridScan(leads, bestCell?.analysis || null, speed, synthesis),
    primaryAnalysis: bestCell?.analysis || null,
    primaryLeadName: bestCell?.leadName,
    synthesis,
    globalPxPerMm: meta.globalPxPerMm,
    globalPxPerMmY: meta.globalPxPerMmY,
    gridCalibrated: meta.gridCalibrated,
    grid2DLocked: meta.grid2DLocked,
    openCvUsed: meta.openCvUsed,
    resnet1D: meta.resnet1D ?? null
  };
}
