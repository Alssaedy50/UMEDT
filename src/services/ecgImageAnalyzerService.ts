import type { EcgGeneratedStrip } from './ecgGeneratorService';
import { ECG_CONDITIONS } from './ecgGeneratorService';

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
  bandTopRatio: number;
  bandBottomRatio: number;
  cropLeftRatio?: number;
  cropRightRatio?: number;
  heartRateBpm: number;
  isRegular: boolean;
  rrCvPercent: number;
  pWaveRatio?: number;
  prMs?: number;
  prVarMs?: number;
  qrsMs: number;
  qtMs?: number;
  qtcMs?: number;
  tToRRatio?: number;
  stDeviationMm: number;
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
  differentialScores?: Array<{ id: string; score: number }>;
  confidencePercent: number;
}

export type EcgScanBandMode = 'auto' | 'top' | 'middle' | 'bottom';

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
}

/**
 * Converts a digitized EcgImageAnalysisResult into an interactive EcgGeneratedStrip
 * ready for EcgInteractiveViewer (with standard ECG grid, pinch-zoom, and digital calipers).
 */
export function buildInteractiveStripFromAnalysis(
  analysis: EcgImageAnalysisResult
): EcgGeneratedStrip {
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
    const clampedSample = Math.max(-11.5, Math.min(14.5, samples[i]));
    const yMm = Math.max(2.0, Math.min(heightMmPerLead - 1.5, baselineMm - clampedSample));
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
      : 20;

  const clueStart = shiftedPeaks.length >= 2 ? Math.max(calOffsetMm + 2, shiftedPeaks[0] - 4) : 25;
  const clueEnd =
    shiftedPeaks.length >= 2
      ? Math.min(widthMm - 4, shiftedPeaks[1] + 4)
      : Math.min(widthMm - 4, clueStart + 25);

  return {
    seed: Date.now() % 999999,
    condition: matchedCondition,
    heartRateBpm: analysis.heartRateBpm || 75,
    prMs: analysis.prMs || 0,
    qrsMs: analysis.qrsMs || 90,
    rrMmAvg,
    durationSec: analysis.durationSec || 6,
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
 * 100% Offline ECG image digitizer & analyzer.
 * Uses Native Kotlin `NativeEcgEngine` on Android first for maximum speed & accuracy,
 * with a pure offline HTML5 Canvas fallback for web/PWA environments.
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
  const duration = options?.stripDurationSec ?? 6;
  const bandMode: EcgScanBandMode = options?.bandMode ?? 'auto';
  const cropTop = options?.cropTopRatio ?? -1;
  const cropBottom = options?.cropBottomRatio ?? -1;
  const cropLeft = options?.cropLeftRatio ?? -1;
  const cropRight = options?.cropRightRatio ?? -1;
  const rotationDeg = options?.rotationDeg ?? 0;

  // Yield 1 animation frame so the UI loading spinner paints smoothly before native processing
  await new Promise<void>((resolve) => setTimeout(resolve, 24));

  // 1. Prefer Native Kotlin Engine on Android (100% Offline)
  try {
    const bridge = (window as unknown as { UMEDAndroidBridge?: UmedBridgeWithEcg })
      .UMEDAndroidBridge;
    if (bridge && typeof bridge.analyzeEcgImageOfflinePro === 'function') {
      const raw = bridge.analyzeEcgImageOfflinePro(
        dataUrl,
        speed,
        duration,
        bandMode,
        cropTop,
        cropBottom,
        cropLeft,
        cropRight,
        rotationDeg
      );
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') {
          return parsed;
        }
      }
    } else if (bridge && typeof bridge.analyzeEcgImageOfflineWithCrop === 'function') {
      const raw = bridge.analyzeEcgImageOfflineWithCrop(
        dataUrl,
        speed,
        duration,
        bandMode,
        cropTop,
        cropBottom,
        cropLeft,
        cropRight
      );
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') {
          return parsed;
        }
      }
    } else if (bridge && typeof bridge.analyzeEcgImageOfflineWithBand === 'function') {
      const raw = bridge.analyzeEcgImageOfflineWithBand(dataUrl, speed, duration, bandMode);
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') {
          return parsed;
        }
      }
    } else if (bridge && typeof bridge.analyzeEcgImageOffline === 'function' && bandMode === 'auto') {
      const raw = bridge.analyzeEcgImageOffline(dataUrl, speed, duration);
      if (raw) {
        const parsed = JSON.parse(raw) as EcgImageAnalysisResult;
        if (parsed && typeof parsed.ok === 'boolean') {
          return parsed;
        }
      }
    }
  } catch {
    // Fall through to offline Canvas analyzer if native bridge throws
  }

  // 2. Pure Offline HTML5 Canvas Fallback (exact same signal pipeline)
  return analyzeEcgImageCanvasOffline(dataUrl, speed, duration, bandMode);
}

function loadHtmlImage(src: string): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => reject(new Error('Could not load ECG image'));
    img.src = src;
  });
}

async function analyzeEcgImageCanvasOffline(
  dataUrl: string,
  paperSpeedMmPerSec: number,
  stripDurationSec: number,
  bandMode: EcgScanBandMode = 'auto'
): Promise<EcgImageAnalysisResult> {
  try {
    const img = await loadHtmlImage(dataUrl);
    const maxW = 900;
    const scale = img.naturalWidth > maxW ? maxW / img.naturalWidth : 1;
    const w = Math.max(40, Math.round(img.naturalWidth * scale));
    const h = Math.max(40, Math.round(img.naturalHeight * scale));

    const canvas = document.createElement('canvas');
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext('2d');
    if (!ctx) {
      throw new Error('Canvas context unavailable');
    }
    ctx.drawImage(img, 0, 0, w, h);
    const pixels = ctx.getImageData(0, 0, w, h).data;

    const ink = new Float32Array(w * h);
    const rowEnergy = new Float32Array(h);

    for (let y = 0; y < h; y += 1) {
      const rowOff = y * w;
      let rSum = 0;
      for (let x = 0; x < w; x += 1) {
        const p = (rowOff + x) * 4;
        const r = pixels[p];
        const g = pixels[p + 1];
        const b = pixels[p + 2];
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        const isRedPinkGrid = r - g > 22 && r - b > 18 && lum > 82;
        const score = isRedPinkGrid
          ? 0
          : lum < 125
            ? (135 - lum) * 1.8
            : lum < 165 && Math.abs(r - g) < 16 && Math.abs(g - b) < 16
              ? (165 - lum) * 0.7
              : 0;
        ink[rowOff + x] = score;
        if (score > 30) rSum += score;
      }
      rowEnergy[y] = rSum;
    }

    let bandHeight = Math.max(24, Math.min(h, Math.round(h * 0.48)));
    let bestBandTop = Math.max(0, Math.floor((h - bandHeight) / 2));
    if (bandMode === 'top') {
      bandHeight = Math.max(20, Math.min(h, Math.round(h * 0.34)));
      bestBandTop = Math.max(0, Math.min(h - bandHeight, Math.round(h * 0.04)));
    } else if (bandMode === 'middle') {
      bandHeight = Math.max(20, Math.min(h, Math.round(h * 0.34)));
      bestBandTop = Math.max(0, Math.min(h - bandHeight, Math.round(h * 0.33)));
    } else if (bandMode === 'bottom') {
      bandHeight = Math.max(20, Math.min(h, Math.round(h * 0.34)));
      bestBandTop = Math.max(0, Math.min(h - bandHeight, Math.round(h * 0.64)));
    } else {
      let bestBandScore = -1;
      const stepY = Math.max(2, Math.floor(h / 60));
      for (let y0 = 0; y0 <= h - bandHeight; y0 += stepY) {
        let sum = 0;
        for (let yy = y0; yy < y0 + bandHeight; yy += 1) sum += rowEnergy[yy];
        const centerBias = 1 - 0.22 * Math.abs((y0 + bandHeight / 2) / h - 0.5);
        const weighted = sum * centerBias;
        if (weighted > bestBandScore) {
          bestBandScore = weighted;
          bestBandTop = y0;
        }
      }
    }
    const bandBottom = Math.min(h - 1, bestBandTop + bandHeight);

    const rawY = new Float32Array(w).fill(Number.NaN);
    let validCols = 0;
    for (let x = 0; x < w; x += 1) {
      let wSum = 0;
      let ySum = 0;
      for (let y = bestBandTop; y <= bandBottom; y += 1) {
        const s = ink[y * w + x];
        if (s > 32) {
          wSum += s;
          ySum += y * s;
        }
      }
      if (wSum > 40) {
        rawY[x] = ySum / wSum;
        validCols += 1;
      }
    }

    if (validCols < w * 0.12) {
      return {
        ok: false,
        engine: 'web_canvas_offline',
        error: 'No clear ECG waveform detected. Try a sharper photo or select Top/Mid/Bottom row.',
        widthMm: 150,
        durationSec: stripDurationSec,
        paperSpeedMmPerSec,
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
        confidencePercent: 0
      };
    }

    let firstValid = 0;
    while (firstValid < w && Number.isNaN(rawY[firstValid])) firstValid += 1;
    for (let x = 0; x < firstValid; x += 1) rawY[x] = rawY[firstValid];
    let lastValid = firstValid;
    for (let x = firstValid + 1; x < w; x += 1) {
      if (!Number.isNaN(rawY[x])) {
        if (x - lastValid > 1) {
          const yS = rawY[lastValid];
          const yE = rawY[x];
          const span = x - lastValid;
          for (let k = lastValid + 1; k < x; k += 1) {
            rawY[k] = yS + (yE - yS) * ((k - lastValid) / span);
          }
        }
        lastValid = x;
      }
    }
    for (let x = lastValid + 1; x < w; x += 1) rawY[x] = rawY[lastValid];

    const smoothY = new Float32Array(w);
    for (let x = 0; x < w; x += 1) {
      const a = Math.max(0, x - 1);
      const b = Math.min(w - 1, x + 1);
      smoothY[x] = (rawY[a] + 2 * rawY[x] + rawY[b]) / 4;
    }

    const winRadius = Math.max(12, Math.floor(w / 16));
    const baseline = new Float32Array(w);
    for (let x = 0; x < w; x += 1) {
      const s = Math.max(0, x - winRadius);
      const e = Math.min(w - 1, x + winRadius);
      const buf: number[] = [];
      for (let k = s; k <= e; k += 2) buf.push(smoothY[k]);
      buf.sort((a, b) => a - b);
      baseline[x] = buf[Math.floor(buf.length / 2)] || smoothY[x];
    }

    const signalPx = new Float32Array(w);
    for (let x = 0; x < w; x += 1) signalPx[x] = baseline[x] - smoothY[x];

    const widthMm = paperSpeedMmPerSec * stripDurationSec;
    const pxPerMm = w / widthMm;

    const diffSq = new Float32Array(w);
    for (let x = 1; x < w - 1; x += 1) {
      const d = signalPx[x + 1] - signalPx[x - 1];
      diffSq[x] = d * d;
    }
    const intWin = Math.max(3, Math.round(pxPerMm * 2.2));
    const integrated = new Float32Array(w);
    let runSum = 0;
    let maxInt = 0;
    let meanInt = 0;
    for (let x = 0; x < w; x += 1) {
      runSum += diffSq[x];
      if (x >= intWin) runSum -= diffSq[x - intWin];
      const v = runSum / intWin;
      integrated[x] = v;
      if (v > maxInt) maxInt = v;
      meanInt += v;
    }
    meanInt /= w;
    const threshold = meanInt + (maxInt - meanInt) * 0.24;

    const minPeakDistPx = Math.max(8, Math.round(pxPerMm * 5.5));
    const peakCols: number[] = [];
    for (let x = 4; x < w - 4; x += 1) {
      if (integrated[x] > threshold) {
        const s = Math.max(2, x - intWin);
        const e = Math.min(w - 3, x + intWin * 2);
        let bestX = x;
        let bestAmp = Math.abs(signalPx[x]);
        for (let k = s; k <= e; k += 1) {
          const amp = Math.abs(signalPx[k]);
          if (amp > bestAmp) {
            bestAmp = amp;
            bestX = k;
          }
        }
        if (peakCols.length === 0 || bestX - peakCols[peakCols.length - 1] >= minPeakDistPx) {
          peakCols.push(bestX);
        } else if (bestAmp > Math.abs(signalPx[peakCols[peakCols.length - 1]])) {
          peakCols[peakCols.length - 1] = bestX;
        }
        x = e;
      }
    }

    const rPeaksMm = peakCols.map((c) => Number((c / pxPerMm).toFixed(2)));
    const rrIntervals: number[] = [];
    for (let i = 1; i < rPeaksMm.length; i += 1) rrIntervals.push(rPeaksMm[i] - rPeaksMm[i - 1]);

    const sortedRr = [...rrIntervals].sort((a, b) => a - b);
    const medianRrMm = sortedRr.length ? sortedRr[Math.floor(sortedRr.length / 2)] : 20;
    const heartRateBpm =
      rrIntervals.length > 0 && medianRrMm > 2
        ? Math.max(25, Math.min(260, Math.round((paperSpeedMmPerSec * 60) / medianRrMm)))
        : 0;
    const rrMean = rrIntervals.length
      ? rrIntervals.reduce((a, b) => a + b, 0) / rrIntervals.length
      : 20;
    const rrStd =
      rrIntervals.length >= 2
        ? Math.sqrt(
            rrIntervals.reduce((acc, v) => acc + (v - rrMean) * (v - rrMean), 0) / rrIntervals.length
          )
        : 0;
    const rrCvPercent = rrMean > 0.1 ? Number(((rrStd / rrMean) * 100).toFixed(1)) : 0;
    const isRegular = rrCvPercent < 12.5;

    const qrsList: number[] = [];
    const stList: number[] = [];
    for (const pk of peakCols) {
      const peakVal = Math.abs(signalPx[pk]);
      if (peakVal < 3) continue;
      const halfAmp = peakVal * 0.35;
      let l = pk;
      while (l > Math.max(0, pk - Math.round(pxPerMm * 4)) && Math.abs(signalPx[l]) > halfAmp) l -= 1;
      let r = pk;
      while (r < Math.min(w - 1, pk + Math.round(pxPerMm * 4)) && Math.abs(signalPx[r]) > halfAmp) r += 1;
      const qrsMm = (r - l) / pxPerMm;
      qrsList.push(Math.max(55, Math.min(220, qrsMm * (1000 / paperSpeedMmPerSec))));
      const stIdx = Math.min(w - 1, r + Math.round(pxPerMm * 1.8));
      stList.push(signalPx[stIdx] / pxPerMm);
    }

    qrsList.sort((a, b) => a - b);
    stList.sort((a, b) => a - b);
    const qrsMs = qrsList.length ? Math.round(qrsList[Math.floor(qrsList.length / 2)]) : 90;
    const stDeviationMm = stList.length
      ? Number(stList[Math.floor(stList.length / 2)].toFixed(1))
      : 0;

    const findingsAr: string[] = [];
    const findingsEn: string[] = [];
    const suspectedPatterns: string[] = [];

    if (heartRateBpm > 100) {
      findingsAr.push(`تسرع في معدل النبض (~${heartRateBpm} نبضة/دقيقة).`);
      findingsEn.push(`Tachycardia (~${heartRateBpm} bpm).`);
    } else if (heartRateBpm > 0 && heartRateBpm < 60) {
      findingsAr.push(`بطء في معدل النبض (~${heartRateBpm} نبضة/دقيقة).`);
      findingsEn.push(`Bradycardia (~${heartRateBpm} bpm).`);
    } else if (heartRateBpm > 0) {
      findingsAr.push(`معدل نبض طبيعي (~${heartRateBpm} نبضة/دقيقة).`);
      findingsEn.push(`Normal heart rate (~${heartRateBpm} bpm).`);
    }

    if (rrIntervals.length >= 2) {
      findingsAr.push(
        isRegular
          ? `الإيقاع منتظم (تباين R-R = ${rrCvPercent}%).`
          : `عدم انتظام واضح في R-R (تباين ${rrCvPercent}%) — يشتبه برجفان أذيني.`
      );
      findingsEn.push(
        isRegular
          ? `Regular rhythm (R-R CV ${rrCvPercent}%).`
          : `Irregular R-R intervals (CV ${rrCvPercent}%) — consider AFib.`
      );
    }

    findingsAr.push(
      qrsMs >= 120
        ? `مركب QRS عريض (~${qrsMs} مللي ثانية).`
        : `مركب QRS ضيق (~${qrsMs} مللي ثانية).`
    );
    findingsEn.push(qrsMs >= 120 ? `Wide QRS (~${qrsMs} ms).` : `Narrow QRS (~${qrsMs} ms).`);

    if (stDeviationMm >= 1.5) {
      findingsAr.push(`ارتفاع قطعة ST (~+${stDeviationMm} ملم) — راقب احتمالية STEMI.`);
      findingsEn.push(`ST elevation (~+${stDeviationMm} mm) — evaluate for STEMI.`);
      suspectedPatterns.push('stemi_anterior');
    } else if (stDeviationMm <= -1.0) {
      findingsAr.push(`انخفاض قطعة ST (~${stDeviationMm} ملم).`);
      findingsEn.push(`ST depression (~${stDeviationMm} mm).`);
    }

    if (!isRegular && qrsMs < 120) suspectedPatterns.push('afib');
    else if (heartRateBpm >= 145 && qrsMs >= 125) suspectedPatterns.push('vtach');
    else if (heartRateBpm >= 150 && isRegular) suspectedPatterns.push('svt');
    else if (heartRateBpm > 100 && isRegular) suspectedPatterns.push('sinus_tachy');
    else if (heartRateBpm > 0 && heartRateBpm < 60 && isRegular) suspectedPatterns.push('sinus_brady');
    else if (heartRateBpm >= 60 && heartRateBpm <= 100 && isRegular) suspectedPatterns.push('nsr');

    const outSamples = 360;
    const samplesMmY: number[] = [];
    for (let i = 0; i < outSamples; i += 1) {
      const idx = Math.min(w - 1, Math.round((i / (outSamples - 1)) * (w - 1)));
      const mmVal = Math.max(-16, Math.min(18, signalPx[idx] / Math.max(1, pxPerMm)));
      samplesMmY.push(Number(mmVal.toFixed(2)));
    }

    return {
      ok: true,
      engine: 'web_canvas_offline',
      widthMm,
      durationSec: stripDurationSec,
      paperSpeedMmPerSec,
      bandTopRatio: bestBandTop / h,
      bandBottomRatio: bandBottom / h,
      heartRateBpm,
      isRegular,
      rrCvPercent,
      qrsMs,
      stDeviationMm,
      rPeaksCount: peakCols.length,
      rPeaksMm,
      samplesMmY,
      findingsAr,
      findingsEn,
      suspectedPatterns,
      confidencePercent: peakCols.length >= 4 ? 82 : 62
    };
  } catch (err) {
    return {
      ok: false,
      engine: 'web_canvas_offline',
      error: err instanceof Error ? err.message : 'فشل تحليل الصورة محلياً',
      widthMm: 150,
      durationSec: stripDurationSec,
      paperSpeedMmPerSec,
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
      confidencePercent: 0
    };
  }
}

export type EcgScanLayoutMode = 'single' | 'grid_4x3' | 'grid_4x3_rhythm';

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
  layoutMode: 'grid_4x3' | 'grid_4x3_rhythm';
  leads: Ecg12LeadCellResult[];
  strip12Lead: EcgGeneratedStrip | null;
  primaryAnalysis: EcgImageAnalysisResult | null;
}

const GRID_12_CELLS: ReadonlyArray<{ leadName: string; col: number; row: number }> = [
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

export function build12LeadStripFromGridScan(
  cells: Ecg12LeadCellResult[],
  primary: EcgImageAnalysisResult | null
): EcgGeneratedStrip | null {
  const validCells = cells.filter((c) => c.analysis.ok && c.analysis.samplesMmY.length > 4);
  if (validCells.length === 0) return null;

  const calOffsetMm = 10;
  const colWidthMm = 62.5; // 2.5s @ 25 mm/s
  const widthMm = calOffsetMm + colWidthMm * 4;
  const rowHeightMm = 28;
  const hasRhythm = validCells.some((c) => c.gridCol === -1);
  const heightMm = rowHeightMm * (hasRhythm ? 4 : 3);

  const leads = validCells.map((cell) => {
    const isFull = cell.gridCol === -1;
    const rowTopMm = cell.gridRow * rowHeightMm;
    const baselineMm = rowTopMm + rowHeightMm * 0.62;
    const xOriginMm = isFull ? calOffsetMm : calOffsetMm + cell.gridCol * colWidthMm;
    const spanMm = isFull ? colWidthMm * 4 : colWidthMm;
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
      const clamped = Math.max(-10.5, Math.min(13.5, samples[i]));
      const yMm = Math.max(rowTopMm + 3.5, Math.min(rowTopMm + rowHeightMm - 1.5, baselineMm - clamped));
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

  const primaryCondId = primary?.suspectedPatterns?.[0] || 'nsr';
  const matchedCondition =
    ECG_CONDITIONS.find((c) => c.id === primaryCondId) || ECG_CONDITIONS[0];

  return {
    seed: Date.now() % 999999,
    condition: matchedCondition,
    heartRateBpm: primary?.heartRateBpm || 75,
    prMs: primary?.prMs || 0,
    qrsMs: primary?.qrsMs || 90,
    rrMmAvg: primary?.heartRateBpm ? Number(((60 / primary.heartRateBpm) * 25).toFixed(2)) : 20,
    durationSec: 10,
    widthMm,
    heightMm,
    layout: '12lead',
    leads,
    clueRangeMm: [28, 75]
  };
}

/**
 * Slices a user-cropped 12-Lead ECG image box into all 12 standard lead cells
 * (4x3 or 4x3 + Rhythm II) and runs the offline OpenCV/Kotlin digitizer on each lead independently.
 */
export async function analyzeEcg12LeadGridOffline(
  dataUrl: string,
  options: {
    layoutMode: 'grid_4x3' | 'grid_4x3_rhythm';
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

  const totalH = bottom - top;
  const totalW = right - left;
  const rowCount = options.layoutMode === 'grid_4x3_rhythm' ? 4 : 3;
  const rowH = totalH / rowCount;
  const colW = totalW / 4;

  const results: Ecg12LeadCellResult[] = [];

  for (const cell of GRID_12_CELLS) {
    const cTop = top + cell.row * rowH;
    const cBot = top + (cell.row + 1) * rowH;
    const cLeft = left + cell.col * colW;
    const cRight = left + (cell.col + 1) * colW;
    const res = await analyzeEcgImageOffline(dataUrl, {
      paperSpeedMmPerSec: speed,
      stripDurationSec: 2.5,
      bandMode: 'auto',
      cropTopRatio: cTop,
      cropBottomRatio: cBot,
      cropLeftRatio: cLeft,
      cropRightRatio: cRight,
      rotationDeg: rot
    });
    results.push({
      leadName: cell.leadName,
      gridCol: cell.col,
      gridRow: cell.row,
      topRatio: cTop,
      bottomRatio: cBot,
      leftRatio: cLeft,
      rightRatio: cRight,
      analysis: res
    });
  }

  if (options.layoutMode === 'grid_4x3_rhythm') {
    const rTop = top + 3 * rowH;
    const rBot = bottom;
    const res = await analyzeEcgImageOffline(dataUrl, {
      paperSpeedMmPerSec: speed,
      stripDurationSec: 10.0,
      bandMode: 'auto',
      cropTopRatio: rTop,
      cropBottomRatio: rBot,
      cropLeftRatio: left,
      cropRightRatio: right,
      rotationDeg: rot
    });
    results.push({
      leadName: 'Rhythm II',
      gridCol: -1,
      gridRow: 3,
      topRatio: rTop,
      bottomRatio: rBot,
      leftRatio: left,
      rightRatio: right,
      analysis: res
    });
  }

  const valid = results.filter((r) => r.analysis.ok);
  const rhythmCell = results.find((r) => r.leadName === 'Rhythm II' && r.analysis.ok);
  const lead2Cell = results.find((r) => r.leadName === 'II' && r.analysis.ok);
  const primaryAnalysis =
    rhythmCell?.analysis ||
    lead2Cell?.analysis ||
    valid.sort((a, b) => b.analysis.confidencePercent - a.analysis.confidencePercent)[0]?.analysis ||
    null;

  return {
    ok: valid.length > 0,
    layoutMode: options.layoutMode,
    leads: results,
    strip12Lead: build12LeadStripFromGridScan(results, primaryAnalysis),
    primaryAnalysis
  };
}
