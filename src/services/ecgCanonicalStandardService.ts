import type { EcgDspSignalOutput } from './ecgDspCore';
import type {
  EcgGeneratedStrip,
  EcgLeadMorphologyOverride,
  StandardLeadName
} from './ecgGeneratorService';

/**
 * UMEDT Canonical ECG Standard (v1.0 — 0.1 mm Precision Engine)
 * Single source of truth for all ECG cases (Built-in, Top 100 Atlas, Bank, Imported JSON, and Scanned Photos):
 * - Horizontal drawing resolution: exact 0.10 mm step (4 ms @ 25 mm/s = 250 Hz; 2 ms @ 50 mm/s = 500 Hz)
 * - Vertical wave amplitude precision: 0.1 mm (0.01 mV at standard 10 mm/mV gain)
 * - Objective fingerprint extraction directly from rendered 0.1 mm SVG paths to assist clinical verification
 */
export const ECG_CANONICAL_STANDARD_VERSION = 'UMEDT-ECG-0.1MM-v1';
export const ECG_CANONICAL_RESOLUTION_MM = 0.1;

export interface CanonicalLeadFingerprint {
  leadName: string;
  maxPosMm: number;
  maxNegMm: number;
  peakToPeakMm: number;
  stMm: number;
}

export interface CanonicalEcgFingerprint {
  standardVersion: string;
  resolutionMm: number;
  paperSpeedMmPerSec: number;
  samplingStepMs: number;
  leads: Record<string, CanonicalLeadFingerprint>;
  sokolowLyonMm: number;
  limbLowVoltage: boolean;
  maxStElevMm: number;
  maxStElevLead?: string;
  maxStDepMm: number;
  maxStDepLead?: string;
  diagnosticHighlightsEn: string[];
}

export function roundToTenthMm(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const r = Math.round(value * 10) / 10;
  return Object.is(r, -0) ? 0 : r;
}

export function computeCanonicalStepMs(paperSpeedMmPerSec: number): number {
  const speed = paperSpeedMmPerSec === 50 ? 50 : 25;
  // 0.10 mm = stepMs * speed / 1000 => stepMs = 100 / speed (4 ms @ 25 mm/s, 2 ms @ 50 mm/s)
  return Math.max(2, Math.round(100 / speed));
}

export function normalizeLeadOverrideToTenthMm(
  ov: EcgLeadMorphologyOverride
): EcgLeadMorphologyOverride {
  const out: EcgLeadMorphologyOverride = { ...ov };
  if (typeof out.pMm === 'number' && Number.isFinite(out.pMm)) {
    out.pMm = roundToTenthMm(Math.max(-6, Math.min(6, out.pMm)));
  }
  if (typeof out.qDepthMm === 'number' && Number.isFinite(out.qDepthMm)) {
    out.qDepthMm = roundToTenthMm(Math.max(0, Math.min(15, Math.abs(out.qDepthMm))));
  }
  if (typeof out.rMm === 'number' && Number.isFinite(out.rMm)) {
    out.rMm = roundToTenthMm(Math.max(-35, Math.min(35, out.rMm)));
  }
  if (typeof out.sMm === 'number' && Number.isFinite(out.sMm)) {
    out.sMm = roundToTenthMm(Math.max(0, Math.min(35, Math.abs(out.sMm))));
  }
  if (typeof out.stMm === 'number' && Number.isFinite(out.stMm)) {
    out.stMm = roundToTenthMm(Math.max(-6, Math.min(8, out.stMm)));
  }
  if (typeof out.tMm === 'number' && Number.isFinite(out.tMm)) {
    out.tMm = roundToTenthMm(Math.max(-18, Math.min(22, out.tMm)));
  }
  return out;
}

/**
 * Converts scanned 12-lead OpenCV/DSP cell measurements into the unified 0.1 mm canonical per-lead map
 * so scanned cases render and verify at the exact same 0.1 mm fidelity as AI-imported cases.
 */
export interface CanonicalDspCellAnalysis {
  ok: boolean;
  stDeviationMm: number;
  qrsMs: number;
  hasPathologicalQ?: boolean;
  clippedEdge?: boolean;
  findingsEn: string[];
  suppressMetrics?: boolean;
  pAmpMm?: number;
  qrsMaxPosMm?: number;
  qrsMinNegMm?: number;
  tAmpMm?: number;
}

export function buildCanonicalPerLeadFromDspCells(
  cells: ReadonlyArray<{ leadName: string; analysis: CanonicalDspCellAnalysis }>
): Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> | undefined {
  const map: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> = {};
  let count = 0;

  for (const cell of cells) {
    const a = cell.analysis;
    if (!a || !a.ok) continue;
    const ln = cell.leadName as StandardLeadName;
    const st = roundToTenthMm(a.stDeviationMm);
    const isAbn =
      Math.abs(st) >= 1.2 ||
      a.qrsMs >= 120 ||
      Boolean(a.hasPathologicalQ) ||
      Boolean(a.clippedEdge);

    const ov: EcgLeadMorphologyOverride = {
      stMm: st,
      abnormal: isAbn,
      findingEn: a.findingsEn.join(' ')
    };

    if (!a.suppressMetrics) {
      if (typeof a.pAmpMm === 'number' && Number.isFinite(a.pAmpMm)) {
        ov.pMm = roundToTenthMm(a.pAmpMm);
      }
      if (typeof a.qrsMaxPosMm === 'number' && Number.isFinite(a.qrsMaxPosMm)) {
        ov.rMm = roundToTenthMm(Math.max(0, a.qrsMaxPosMm));
      }
      if (typeof a.qrsMinNegMm === 'number' && Number.isFinite(a.qrsMinNegMm)) {
        ov.sMm = roundToTenthMm(Math.abs(Math.min(0, a.qrsMinNegMm)));
      }
      if (typeof a.tAmpMm === 'number' && Number.isFinite(a.tAmpMm)) {
        ov.tMm = roundToTenthMm(a.tAmpMm);
      }
      if (a.hasPathologicalQ) {
        ov.qDepthMm = roundToTenthMm(Math.max(2.0, Math.min(6.0, Math.abs(a.qrsMinNegMm ?? 2.5) * 0.45)));
      }
    }

    map[ln] = normalizeLeadOverrideToTenthMm(ov);
    count += 1;
  }

  return count > 0 ? map : undefined;
}

function measureSvgPathTenthMm(pathD: string): { maxPosMm: number; maxNegMm: number } {
  const ys: number[] = [];
  const regex = /[ML]\s*([\d.-]+)\s+([\d.-]+)/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(pathD)) !== null) {
    const x = Number(match[1]);
    const y = Number(match[2]);
    // Skip left 10 mm calibration pulse (x <= 12 mm)
    if (Number.isFinite(x) && Number.isFinite(y) && x > 12) {
      ys.push(y);
    }
  }
  if (ys.length < 10) return { maxPosMm: 0, maxNegMm: 0 };
  const sorted = [...ys].sort((a, b) => a - b);
  const baseline = sorted[Math.floor(sorted.length / 2)];
  const minY = sorted[0];
  const maxY = sorted[sorted.length - 1];
  return {
    maxPosMm: roundToTenthMm(Math.max(0, baseline - minY)),
    maxNegMm: roundToTenthMm(Math.max(0, maxY - baseline))
  };
}

/**
 * Extracts an objective 0.1 mm canonical fingerprint directly from any generated 12-lead/single-lead ECG strip.
 * Used across Atlas, Bank, Built-in, Imported, and Scanned cases to support diagnostic verification.
 */
export function extractCanonicalFingerprintFromStrip(
  strip: EcgGeneratedStrip,
  overrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>
): CanonicalEcgFingerprint {
  const paperSpeed = strip.paperSpeedMmPerSec === 50 ? 50 : 25;
  const samplingStepMs = computeCanonicalStepMs(paperSpeed);
  const leads: Record<string, CanonicalLeadFingerprint> = {};

  let maxStElevMm = 0;
  let maxStElevLead: string | undefined;
  let maxStDepMm = 0;
  let maxStDepLead: string | undefined;

  for (const tr of strip.leads) {
    const m = measureSvgPathTenthMm(tr.pathD);
    const ov = overrides?.[tr.leadName as StandardLeadName];
    const stMm = typeof ov?.stMm === 'number' && Number.isFinite(ov.stMm) ? roundToTenthMm(ov.stMm) : 0;

    leads[tr.leadName] = {
      leadName: tr.leadName,
      maxPosMm: m.maxPosMm,
      maxNegMm: m.maxNegMm,
      peakToPeakMm: roundToTenthMm(m.maxPosMm + m.maxNegMm),
      stMm
    };

    if (tr.leadName !== 'Rhythm II') {
      if (stMm > maxStElevMm) {
        maxStElevMm = stMm;
        maxStElevLead = tr.leadName;
      }
      if (stMm < maxStDepMm) {
        maxStDepMm = stMm;
        maxStDepLead = tr.leadName;
      }
    }
  }

  const sV1 = leads['V1']?.maxNegMm ?? 0;
  const rV5 = leads['V5']?.maxPosMm ?? 0;
  const rV6 = leads['V6']?.maxPosMm ?? 0;
  const sokolowLyonMm = roundToTenthMm(sV1 + Math.max(rV5, rV6));

  const limbNames = ['I', 'II', 'III', 'aVR', 'aVL', 'aVF'];
  const presentLimbs = limbNames.map((n) => leads[n]).filter(Boolean);
  const limbLowVoltage =
    presentLimbs.length === 6 && presentLimbs.every((l) => l.peakToPeakMm > 0 && l.peakToPeakMm < 5.0);

  const diagnosticHighlightsEn: string[] = [];
  if (sokolowLyonMm >= 35.0) {
    diagnosticHighlightsEn.push(`Sokolow-Lyon ${sokolowLyonMm} mm (>= 35.0 mm LVH voltage)`);
  }
  if (limbLowVoltage) {
    diagnosticHighlightsEn.push('Low limb QRS voltage (< 5.0 mm across all 6 limb leads)');
  }
  if (maxStElevMm >= 1.0 && maxStElevLead) {
    diagnosticHighlightsEn.push(`Peak ST elevation +${maxStElevMm} mm in ${maxStElevLead}`);
  }
  if (maxStDepMm <= -1.0 && maxStDepLead) {
    diagnosticHighlightsEn.push(`Peak ST depression ${maxStDepMm} mm in ${maxStDepLead}`);
  }

  return {
    standardVersion: ECG_CANONICAL_STANDARD_VERSION,
    resolutionMm: ECG_CANONICAL_RESOLUTION_MM,
    paperSpeedMmPerSec: paperSpeed,
    samplingStepMs,
    leads,
    sokolowLyonMm,
    limbLowVoltage,
    maxStElevMm,
    maxStElevLead,
    maxStDepMm,
    maxStDepLead,
    diagnosticHighlightsEn
  };
}
