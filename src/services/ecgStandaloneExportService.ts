import { generateEcgStrip, resolveEffectivePerLeadOverrides, type StandardLeadName } from './ecgGeneratorService';
import {
  buildEcgGuidedSessionFromBankCase,
  type EcgGuidedStep
} from './ecgGuidedCoachService';
import {
  resolveEcgCaseImageDataUrlAsync,
  type SavedEcgCase
} from './ecgStorageService';
import { getPublicExportAttributionFooter, injectPublicExportNoticeIntoHtml } from './exportNoticeService';

function escapeHtml(str: string): string {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

interface ExportedStepPayload {
  stepNumber: number;
  titleEn: string;
  titleAr: string;
  lookAtLeads: string;
  needsCalipers: boolean;
  questionEn: string;
  doctorRuleEn: string;
  doctorRuleAr: string;
  options: Array<{ id: string; label: string; detail?: string; isCorrect: boolean }>;
  correctSummary: string;
  rationaleEn: string;
  rationaleAr: string;
}

function mapGuidedStep(s: EcgGuidedStep): ExportedStepPayload {
  return {
    stepNumber: s.stepNumber,
    titleEn: s.titleEn,
    titleAr: s.titleAr,
    lookAtLeads: s.lookAtLeads,
    needsCalipers: s.needsCalipers,
    questionEn: s.questionEn,
    doctorRuleEn: s.doctorRuleEn,
    doctorRuleAr: s.doctorRuleAr,
    options: s.options.map((o) => ({
      id: o.id,
      label: o.label,
      detail: o.detail || '',
      isCorrect: Boolean(o.isCorrect)
    })),
    correctSummary: s.correctSummary,
    rationaleEn: s.rationaleEn,
    rationaleAr: s.rationaleAr
  };
}

function buildFallbackStepsFromCase(c: SavedEcgCase): ExportedStepPayload[] {
  if (Array.isArray(c.sevenStepNotes) && c.sevenStepNotes.length > 0) {
    return c.sevenStepNotes.map((n) => ({
      stepNumber: n.stepNumber,
      titleEn: n.titleEn,
      titleAr: n.titleAr,
      lookAtLeads: 'II / 12-Lead',
      needsCalipers: n.stepNumber === 2 || n.stepNumber === 3 || n.stepNumber === 5,
      questionEn: `Verify Step ${n.stepNumber}: ${n.titleEn}`,
      doctorRuleEn: n.summary,
      doctorRuleAr: n.rationaleAr || n.summary,
      options: [],
      correctSummary: n.summary,
      rationaleEn: n.rationaleEn,
      rationaleAr: n.rationaleAr
    }));
  }

  const speed = c.paperSpeedMmPerSec || 25;
  const hr = c.heartRateBpm || c.overrideHr || 0;
  const rhythmTxt =
    c.isRegular === true
      ? 'Regular R-R intervals'
      : c.isRegular === false
        ? 'Irregular R-R intervals'
        : 'Evaluate R-R regularity on Lead II';
  const axisTxt = c.axisLabel || 'Assess Lead I & aVF polarity';
  const prTxt = c.prMs ? `PR ${c.prMs} ms` : 'Check P wave before every QRS (PR 120–200 ms)';
  const qrsTxt = c.qrsMs ? `QRS ${c.qrsMs} ms (${c.qrsMs >= 120 ? 'Wide' : 'Narrow'})` : 'Assess QRS width (<120 ms normal)';
  const qtTxt = c.qtcFMs
    ? `QTcF ${c.qtcFMs} ms`
    : c.qtcMs
      ? `QTc ${c.qtcMs} ms`
      : 'Check ST segment & T wave morphology';
  const stTxt =
    typeof c.stDeviationMm === 'number'
      ? ` • ST ${c.stDeviationMm >= 0 ? '+' : ''}${c.stDeviationMm} mm`
      : '';

  return [
    {
      stepNumber: 1,
      titleEn: 'Calibration & Quality',
      titleAr: 'المعايرة وجودة التخطيط',
      lookAtLeads: 'All Leads',
      needsCalipers: false,
      questionEn: 'Verify paper speed and voltage standardization.',
      doctorRuleEn: `Standard ECG: ${speed} mm/s, 10 mm/mV (1 large box = 0.20 s, 1 small box = 0.04 s).`,
      doctorRuleAr: `المعايرة القياسية: ${speed} مم/ث و 10 مم/ملي فولت (المربع الكبير = 0.20 ثانية).`,
      options: [],
      correctSummary: `${speed} mm/s • 10 mm/mV`,
      rationaleEn: `Standard calibration confirmed at ${speed} mm/s.`,
      rationaleAr: `تم التأكد من سرعة الورق القياسية ${speed} مم/ث.`
    },
    {
      stepNumber: 2,
      titleEn: 'Heart Rate',
      titleAr: 'معدل ضربات القلب',
      lookAtLeads: 'Lead II Rhythm Strip',
      needsCalipers: true,
      questionEn: 'Measure ventricular heart rate using the R-R interval.',
      doctorRuleEn: 'Regular: 300 / large boxes (or 1500 / small boxes). Normal adult HR: 60–100 bpm.',
      doctorRuleAr: 'في الإيقاع المنتظم: 300 ÷ عدد المربعات الكبيرة. الطبيعي للبالغين: 60–100 نبضة/دقيقة.',
      options: [],
      correctSummary: hr ? `${hr} bpm` : 'Measure with digital calipers',
      rationaleEn: hr ? `Measured ventricular rate is ${hr} bpm.` : 'Use the digital calipers above to measure R-R.',
      rationaleAr: hr ? `معدل النبض المقاس هو ${hr} نبضة/دقيقة.` : 'استخدم المسطرة الرقمية في الأعلى لقياس مسافة R-R.'
    },
    {
      stepNumber: 3,
      titleEn: 'Rhythm Regularity',
      titleAr: 'انتظام الإيقاع',
      lookAtLeads: 'Lead II',
      needsCalipers: true,
      questionEn: 'Determine whether R-R intervals are regular or irregular.',
      doctorRuleEn: 'Compare consecutive R-R intervals with calipers; variation > 120 ms indicates irregularity.',
      doctorRuleAr: 'قارن مسافات R-R المتتالية بالمسطرة الرقمية لتحديد الانتظام.',
      options: [],
      correctSummary: rhythmTxt,
      rationaleEn: rhythmTxt,
      rationaleAr: c.isRegular === true ? 'الإيقاع منتظم.' : c.isRegular === false ? 'الإيقاع غير منتظم.' : 'افحص انتظام مسافات R-R في Lead II.'
    },
    {
      stepNumber: 4,
      titleEn: 'P Wave & PR Interval',
      titleAr: 'موجة P وفترة PR',
      lookAtLeads: 'Lead II, V1',
      needsCalipers: true,
      questionEn: 'Check P wave presence, polarity, and PR interval (120–200 ms).',
      doctorRuleEn: 'Normal sinus P is upright in I, II, aVF and inverted in aVR; normal PR is 3–5 small boxes.',
      doctorRuleAr: 'موجة P الجيبية موجبة في I و II و aVF، وفترة PR الطبيعية 3–5 مربعات صغيرة (120–200 ms).',
      options: [],
      correctSummary: prTxt,
      rationaleEn: prTxt,
      rationaleAr: prTxt
    },
    {
      stepNumber: 5,
      titleEn: 'QRS Complex & Axis',
      titleAr: 'مركب QRS والمحور الكهربائي',
      lookAtLeads: 'I, aVF, V1–V6',
      needsCalipers: true,
      questionEn: 'Assess QRS duration and mean electrical axis.',
      doctorRuleEn: 'Normal QRS < 120 ms (< 3 small boxes); normal axis is positive in Lead I & aVF (-30° to +90°).',
      doctorRuleAr: 'مركب QRS الطبيعي ضيق (< 120 ms)، والمحور الطبيعي موجب في I و aVF.',
      options: [],
      correctSummary: `${qrsTxt} • ${axisTxt}`,
      rationaleEn: `${qrsTxt}. Axis: ${axisTxt}.`,
      rationaleAr: `${qrsTxt} — المحور: ${axisTxt}.`
    },
    {
      stepNumber: 6,
      titleEn: 'ST Segment, T Wave & QTc',
      titleAr: 'قطعة ST وموجة T و QTc',
      lookAtLeads: 'All 12 Leads',
      needsCalipers: true,
      questionEn: 'Screen all contiguous lead territories for ST shift, T inversion, or QTc prolongation.',
      doctorRuleEn: 'Check J-point against TP baseline; QTcF normal < 450 ms (male) / < 460 ms (female).',
      doctorRuleAr: 'قارن نقطة J بخط الأساس TP، وتأكد من استقرار QTcF ضمن النطاق الطبيعي.',
      options: [],
      correctSummary: `${qtTxt}${stTxt}`,
      rationaleEn: `${qtTxt}${stTxt}.`,
      rationaleAr: `${qtTxt}${stTxt}.`
    },
    {
      stepNumber: 7,
      titleEn: 'Final Diagnosis & Clinical Synthesis',
      titleAr: 'التشخيص النهائي والربط السريري',
      lookAtLeads: '12-Lead Synthesis',
      needsCalipers: false,
      questionEn: 'Integrate all findings into a definitive ECG diagnosis.',
      doctorRuleEn: 'Synthesize rate, rhythm, axis, intervals, and localized lead changes together.',
      doctorRuleAr: 'ادمج جميع القراءات السابقة للوصول إلى التشخيص النهائي الدقيق.',
      options: [],
      correctSummary: c.titleEn || c.titleAr || 'ECG Diagnosis',
      rationaleEn: c.explanationEn || c.titleEn || '',
      rationaleAr: c.explanationAr || c.titleAr || ''
    }
  ];
}

function prepareCasePayload(
  c: SavedEcgCase,
  idx: number,
  resolvedImageDataUrl?: string | null
) {
  const speed = c.paperSpeedMmPerSec || 25;
  let widthMm = 160;
  let heightMm = 36;
  let layout: '12lead' | 'rhythm_ii' = 'rhythm_ii';
  let leads: Array<{ leadName: string; gridCol: number; gridRow: number; pathD: string }> = [];

  const guidedSession = buildEcgGuidedSessionFromBankCase(c);

  if (Array.isArray(c.digitizedLeads) && c.digitizedLeads.length > 0) {
    layout = c.digitizedLayout || (c.digitizedLeads.length >= 4 ? '12lead' : 'rhythm_ii');
    widthMm = c.digitizedWidthMm || 260;
    heightMm = c.digitizedHeightMm || (c.digitizedLeads.some((l) => l.gridCol === -1) ? 112 : 84);
    leads = c.digitizedLeads.map((l) => ({
      leadName: l.leadName,
      gridCol: l.gridCol,
      gridRow: l.gridRow,
      pathD: l.pathD
    }));
  } else if (guidedSession?.strip) {
    layout = guidedSession.strip.layout;
    widthMm = guidedSession.strip.widthMm;
    heightMm = guidedSession.strip.heightMm;
    leads = guidedSession.strip.leads.map((l) => ({
      leadName: l.leadName,
      gridCol: l.gridCol,
      gridRow: l.gridRow,
      pathD: l.pathD
    }));
  } else if (c.conditionId) {
    const strip = generateEcgStrip(c.conditionId, {
      layout: c.digitizedLayout === 'rhythm_ii' ? 'rhythm_ii' : '12lead',
      overrideHr: c.overrideHr || c.heartRateBpm,
      overridePrMs: c.prMs,
      overrideQrsMs: c.qrsMs,
      overrideAxisLabel: c.axisLabel,
      perLeadOverrides: resolveEffectivePerLeadOverrides(c),
      seed: 1000 + idx * 77
    });
    layout = strip.layout;
    widthMm = strip.widthMm;
    heightMm = strip.heightMm;
    leads = strip.leads.map((l) => ({
      leadName: l.leadName,
      gridCol: l.gridCol,
      gridRow: l.gridRow,
      pathD: l.pathD
    }));
  } else if (c.digitizedSamplesMmY && c.digitizedSamplesMmY.length > 10) {
    const w = c.digitizedWidthMm || 150;
    widthMm = w + 10;
    heightMm = 36;
    const base = 20;
    const segs = [`M 0 ${base} L 2 ${base} L 2 10 L 7 10 L 7 ${base} L 10 ${base}`];
    const n = c.digitizedSamplesMmY.length;
    for (let i = 0; i < n; i += 1) {
      const x = 10 + (i / (n - 1)) * w;
      const y = base - Math.max(-13.5, Math.min(16.5, c.digitizedSamplesMmY[i]));
      segs.push(`L ${x.toFixed(2)} ${y.toFixed(2)}`);
    }
    leads = [{ leadName: 'Lead II (Digitized)', gridCol: -1, gridRow: 0, pathD: segs.join(' ') }];
  }

  const effectiveOverrides = resolveEffectivePerLeadOverrides(c);
  const perLeadSummary: Array<{ lead: string; abnormal: boolean; text: string }> = [];
  if (effectiveOverrides) {
    const order: StandardLeadName[] = [
      'I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'
    ];
    for (const ln of order) {
      const ov = effectiveOverrides[ln];
      if (!ov) continue;
      const parts: string[] = [];
      const mmParts: string[] = [];
      if (typeof ov.pMm === 'number') mmParts.push(`P ${ov.pMm >= 0 ? '+' : ''}${ov.pMm}mm`);
      if (typeof ov.rMm === 'number') mmParts.push(`R ${ov.rMm}mm`);
      if (typeof ov.sMm === 'number' && ov.sMm > 0) mmParts.push(`S -${ov.sMm}mm`);
      if (typeof ov.qDepthMm === 'number' && ov.qDepthMm > 0) mmParts.push(`Q -${ov.qDepthMm}mm`);
      if (typeof ov.stMm === 'number') mmParts.push(`ST ${ov.stMm >= 0 ? '+' : ''}${ov.stMm}mm`);
      if (typeof ov.tMm === 'number') mmParts.push(`T ${ov.tMm >= 0 ? '+' : ''}${ov.tMm}mm`);
      if (mmParts.length > 0) parts.push(mmParts.join(' · '));
      if (ov.findingAr) parts.push(ov.findingAr);
      else if (ov.findingEn) parts.push(ov.findingEn);
      perLeadSummary.push({ lead: ln, abnormal: Boolean(ov.abnormal), text: parts.join(' • ') });
    }
  }

  const rawImg = resolvedImageDataUrl || c.imageDataUrl || '';
  const safeImg = /^data:image\/(png|jpeg|jpg|webp|gif);base64,/i.test(rawImg) ? rawImg : '';

  const steps: ExportedStepPayload[] = guidedSession
    ? guidedSession.steps.map(mapGuidedStep)
    : buildFallbackStepsFromCase(c);

  const structuredReportLines = guidedSession?.structuredReportLines || [];
  const highYieldEn = guidedSession?.highYieldPearlEn || c.highYieldEn || '';
  const highYieldAr = guidedSession?.highYieldPearlAr || c.highYieldAr || '';

  return {
    id: c.id,
    patientInfo: guidedSession?.patientInfo || guidedSession?.strip?.patientDemographic?.label || '',
    titleEn: c.titleEn || '',
    titleAr: c.titleAr || '',
    source: c.source,
    hr: c.heartRateBpm || c.overrideHr || 0,
    pr: c.prMs || 0,
    qrs: c.qrsMs || 0,
    qtcF: c.qtcFMs || 0,
    qtcB: c.qtcMs || 0,
    stMm: typeof c.stDeviationMm === 'number' ? c.stDeviationMm : null,
    isRegular: typeof c.isRegular === 'boolean' ? c.isRegular : null,
    axis: c.axisLabel || '',
    speed,
    layout,
    imageDataUrl: safeImg,
    leads,
    rPeaksMm:
      (guidedSession?.strip?.leads?.find((l) => l.leadName === 'Rhythm II' || l.gridCol === -1)?.rPeaksMm ||
        c.rPeaksMm ||
        []).map((v) => Number(v.toFixed(2))),
    widthMm,
    heightMm,
    perLeadSummary,
    differentials: c.differentialsEn || c.differentialsAr || [],
    management: c.managementAr || c.managementEn || '',
    explanationEn: c.explanationEn || '',
    explanationAr: c.explanationAr || '',
    highYieldEn,
    highYieldAr,
    structuredReportLines,
    steps
  };
}

function renderStandaloneEcgHtmlDocument(
  prepared: ReturnType<typeof prepareCasePayload>[],
  deckTitle: string
): string {
  const safeJson = JSON.stringify(prepared)
    .replace(/</g, '\\u003c')
    .replace(/>/g, '\\u003e')
    .replace(/\u2028/g, '\\u2028')
    .replace(/\u2029/g, '\\u2029');

  const isSingle = prepared.length === 1;

  const rawHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr" data-paper="hospital">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width, initial-scale=1.0, maximum-scale=5.0, viewport-fit=cover" />
<title>${escapeHtml(deckTitle)} — UMEDT ECG</title>
<style>
  :root {
    --bg: #070b14;
    --surface: #0f172a;
    --surface-2: #172033;
    --border: #1e293b;
    --text: #f1f5f9;
    --muted: #94a3b8;
    --accent: #10b981;
    --accent-soft: rgba(16, 185, 129, 0.14);
    --rose: #f43f5e;
    --rose-soft: rgba(244, 63, 94, 0.14);
    --amber: #f59e0b;
    --amber-soft: rgba(245, 158, 11, 0.15);
    --sky: #38bdf8;
  }
  * { box-sizing: border-box; }
  body {
    margin: 0;
    font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.45;
    -webkit-tap-highlight-color: transparent;
  }
  .topbar {
    position: sticky; top: 0; z-index: 40;
    background: rgba(15, 23, 42, 0.96); backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
    padding: 0.45rem 0.7rem;
    display: flex; flex-direction: column; gap: 0.38rem;
  }
  .topbar-row1 { display: flex; align-items: center; justify-content: space-between; gap: 0.45rem; min-width: 0; }
  .brand-wrap { display: flex; align-items: center; gap: 0.45rem; min-width: 0; flex: 1; }
  .brand-dot {
    width: 24px; height: 24px; border-radius: 7px;
    background: var(--rose-soft); color: var(--rose);
    display: inline-flex; align-items: center; justify-content: center;
    font-weight: 900; font-size: 0.75rem; flex-shrink: 0;
  }
  .brand { font-size: 0.84rem; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .scope-badge {
    font-size: 0.66rem; font-weight: 800; padding: 0.16rem 0.48rem; border-radius: 999px;
    background: rgba(16,185,129,0.16); color: #6ee7b7; border: 1px solid rgba(16,185,129,0.35);
    white-space: nowrap; flex-shrink: 0;
  }
  .top-actions { display: flex; align-items: center; gap: 0.3rem; flex-wrap: wrap; }
  .zoom-group { display: inline-flex; align-items: center; border: 1px solid var(--border); border-radius: 8px; overflow: hidden; background: var(--surface-2); }
  .zoom-group button { border: 0; background: transparent; color: var(--text); height: 26px; padding: 0 0.42rem; font-size: 0.7rem; font-weight: 800; cursor: pointer; }
  .zoom-group button:hover { background: rgba(148,163,184,0.15); }
  .pill-btn {
    height: 28px; padding: 0 0.52rem; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    font-size: 0.7rem; font-weight: 800; cursor: pointer;
    display: inline-flex; align-items: center; gap: 0.25rem; white-space: nowrap;
  }
  .pill-btn.active { background: var(--rose); border-color: var(--rose); color: #fff; }
  .pill-btn.emerald.active { background: var(--accent); border-color: var(--accent); color: #052e16; }
  .wrap { max-width: 920px; margin: 0 auto; padding: 0.65rem 0.6rem 2.5rem; }
  .mode-tabs {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.3rem;
    background: var(--surface); border: 1px solid var(--border);
    padding: 0.25rem; border-radius: 12px; margin-bottom: 0.6rem;
  }
  .mode-tab {
    border: 0; border-radius: 8px; padding: 0.44rem 0.35rem;
    background: transparent; color: var(--muted);
    font-size: 0.74rem; font-weight: 800; cursor: pointer;
  }
  .mode-tab.active { background: var(--accent); color: #052e16; }
  .mode-tab.learn-active { background: var(--sky); color: #082f49; }
  .mode-tab.exam-active { background: var(--rose); color: #fff; }
  .rationale-box {
    margin-top: 0.45rem; padding: 0.5rem 0.65rem; border-radius: 10px;
    background: var(--surface-2); border: 1px solid var(--border);
    font-size: 0.74rem; color: #cbd5e1; line-height: 1.45;
  }
  .learn-step {
    padding: 0.6rem 0.7rem; border-radius: 12px; background: var(--surface-2);
    border: 1px solid var(--border); margin-bottom: 0.45rem;
  }
  .learn-step-head {
    display: flex; align-items: center; justify-content: space-between; flex-wrap: wrap; gap: 0.35rem;
    margin-bottom: 0.25rem;
  }
  .learn-badge {
    display: inline-flex; align-items: center; justify-content: center;
    width: 22px; height: 22px; border-radius: 7px;
    background: rgba(56,189,248,0.16); color: var(--sky);
    font-family: ui-monospace, monospace; font-size: 0.72rem; font-weight: 900; flex-shrink: 0;
  }
  .learn-lead {
    font-family: ui-monospace, monospace; font-size: 0.64rem; font-weight: 800; white-space: nowrap; flex-shrink: 0;
    color: var(--sky); background: rgba(56,189,248,0.12); padding: 0.14rem 0.45rem; border-radius: 6px;
  }
  .learn-ans { font-size: 0.78rem; font-weight: 900; color: #6ee7b7; margin-top: 0.2rem; }
  .ecg-shell {
    border-radius: 14px; overflow: hidden; border: 1px solid #fda4af;
    margin-bottom: 0.6rem; background: #fff7f5;
  }
  html[data-paper="monitor"] .ecg-shell { background: #120b0d; border-color: #4c0519; }
  .cal-bar {
    display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
    gap: 0.4rem; padding: 0.48rem 0.68rem;
    background: #1e293b; color: #f1f5f9; font-family: system-ui, -apple-system, 'Segoe UI', sans-serif;
    font-size: 0.74rem; font-weight: 700; line-height: 1.35;
  }
  .cal-val { color: #38bdf8; font-weight: 900; }
  .ecg-footer {
    display: flex; justify-content: space-between; align-items: center; gap: 0.5rem;
    padding: 0.28rem 0.6rem; background: #fff1ee; border-top: 1px solid #fecdd3;
    color: #475569; font-family: ui-monospace, monospace; font-size: 0.6rem; font-weight: 700;
    white-space: nowrap; overflow: hidden;
  }
  .ecg-footer span { overflow: hidden; text-overflow: ellipsis; }
  /* Fullscreen Landscape Viewer */
  .fs-overlay {
    position: fixed; inset: 0; z-index: 90; background: #020617;
    display: flex; flex-direction: column; overflow: hidden;
  }
  .fs-stage {
    position: fixed; inset: 0; display: flex; flex-direction: column;
    background: #fff7f5; overflow: hidden;
  }
  html[data-paper="monitor"] .fs-stage { background: #120b0d; }
  @media (orientation: portrait) {
    .fs-stage {
      top: 50%; left: 50%; width: 100vh; height: 100vw;
      width: 100dvh; height: 100dvw;
      transform: translate(-50%, -50%) rotate(90deg);
    }
  }
  .fs-bar {
    display: flex; align-items: center; justify-content: space-between; gap: 0.35rem;
    padding: 0.35rem 0.6rem; background: rgba(15, 23, 42, 0.96);
    border-bottom: 1px solid var(--border); color: #e2e8f0;
    font-family: ui-monospace, monospace; font-size: 0.66rem; font-weight: 700; flex-shrink: 0;
  }
  .fs-body {
    flex: 1; min-height: 0; overflow: auto; -webkit-overflow-scrolling: touch;
    padding-bottom: max(0.75rem, env(safe-area-inset-bottom, 0px));
    padding-left: env(safe-area-inset-left, 0px);
    padding-right: env(safe-area-inset-right, 0px);
    display: flex; align-items: flex-start; justify-content: flex-start;
  }
  .fs-svg-wrap { min-width: 100%; display: block; margin: auto 0; }
  .fs-svg-wrap.fit-screen { height: 100%; display: flex; align-items: center; }
  .fs-svg-wrap.fit-screen svg { width: 100%; height: auto; max-height: 100%; display: block; }
  .fs-svg-wrap.zoomed svg { width: 100%; height: auto; max-height: none; display: block; }
  .fs-photo { width: 100%; height: 100%; object-fit: contain; display: block; background: #020617; }
  .ecg-viewport { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .ecg-svg-wrap { min-width: 100%; transform-origin: top left; }
  svg.ecg-svg { width: 100%; height: auto; display: block; cursor: crosshair; }
  img.ecg-photo { width: 100%; max-height: 460px; object-fit: contain; display: block; background: #020617; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 15px; padding: 0.8rem; margin-bottom: 0.65rem;
  }
  .progress-track { height: 4px; border-radius: 99px; background: var(--surface-2); overflow: hidden; margin-bottom: 0.5rem; }
  .progress-fill { height: 100%; background: var(--accent); transition: width 0.25s ease; }
  .progress-fill.exam { background: var(--rose); }
  .step-dots { display: flex; gap: 0.25rem; margin-bottom: 0.65rem; }
  .step-dot {
    flex: 1; height: 28px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--muted);
    font-family: ui-monospace, monospace; font-size: 0.72rem; font-weight: 900; cursor: pointer;
  }
  .step-dot.cur { border-color: var(--accent); background: var(--accent); color: #052e16; }
  .step-dot.cur-exam { border-color: var(--rose); background: var(--rose); color: #fff; }
  .step-dot.ok { border-color: rgba(16,185,129,0.4); color: #6ee7b7; background: var(--accent-soft); }
  .step-dot.bad { border-color: rgba(244,63,94,0.4); color: #fda4af; background: var(--rose-soft); }
  .step-dot.picked { border-color: rgba(56,189,248,0.4); color: var(--sky); background: rgba(56,189,248,0.12); }
  .q-row { display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.65rem; }
  .q-text { font-size: 0.86rem; font-weight: 900; color: var(--text); }
  .q-ar { font-size: 0.76rem; font-weight: 700; color: var(--muted); margin-top: 0.15rem; }
  .hint-box {
    background: rgba(245, 158, 11, 0.1); border: 1px solid rgba(245, 158, 11, 0.32);
    border-radius: 10px; padding: 0.5rem 0.65rem; margin-bottom: 0.6rem; font-size: 0.74rem; color: #fde68a;
  }
  .select-trigger {
    width: 100%; min-height: 44px; padding: 0.6rem 0.8rem; border-radius: 11px;
    border: 1px solid #334155; background: var(--surface-2); color: var(--text);
    font-size: 0.8rem; font-weight: 800; cursor: pointer;
    display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; text-align: left;
  }
  .select-trigger.picked { border-color: var(--sky); background: rgba(56,189,248,0.12); }
  .select-trigger.correct { border-color: var(--accent); background: var(--accent-soft); color: #6ee7b7; }
  .select-trigger.wrong { border-color: var(--rose); background: var(--rose-soft); color: #fda4af; }
  .correct-line {
    margin-top: 0.5rem; padding: 0.45rem 0.65rem; border-radius: 10px;
    background: var(--accent-soft); border: 1px solid rgba(16,185,129,0.32);
    font-size: 0.75rem; font-weight: 800; color: #6ee7b7;
  }
  .nav-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.75rem; padding-top: 0.6rem; border-top: 1px solid var(--border); }
  .btn {
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    border-radius: 10px; padding: 0.5rem 0.85rem; font-size: 0.76rem; font-weight: 800; cursor: pointer;
  }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #052e16; }
  .btn-rose { background: var(--rose); border-color: var(--rose); color: #fff; }
  .btn:disabled { opacity: 0.38; cursor: not-allowed; }
  .report-box {
    background: #020617; border: 1px solid var(--border); border-radius: 12px;
    padding: 0.7rem; font-family: ui-monospace, monospace; font-size: 0.72rem; line-height: 1.55;
  }
  .report-head { display: flex; justify-content: space-between; align-items: center; margin-bottom: 0.45rem; }
  .report-diag { margin-top: 0.35rem; padding-top: 0.35rem; border-top: 1px solid var(--border); color: #6ee7b7; font-weight: 900; }
  .missed-item {
    margin-top: 0.45rem; padding: 0.5rem 0.65rem; border-radius: 10px;
    background: var(--rose-soft); border: 1px solid rgba(244,63,94,0.3); font-size: 0.74rem;
  }
  /* Pop-up Modal Picker */
  .modal-backdrop {
    position: fixed; inset: 0; z-index: 60; background: rgba(2, 6, 23, 0.72);
    backdrop-filter: blur(4px); display: flex; align-items: flex-end; justify-content: center; padding: 0.75rem;
  }
  @media (min-width: 640px) { .modal-backdrop { align-items: center; } }
  .modal-sheet {
    width: 100%; max-width: 460px; background: var(--surface); border: 1px solid #334155;
    border-radius: 16px; overflow: hidden; box-shadow: 0 24px 48px rgba(0,0,0,0.5);
  }
  .modal-head {
    padding: 0.75rem 0.9rem; border-bottom: 1px solid var(--border);
    display: flex; align-items: flex-start; justify-content: space-between; gap: 0.5rem;
  }
  .modal-opts { padding: 0.6rem; display: flex; flex-direction: column; gap: 0.4rem; max-height: 65vh; overflow-y: auto; }
  .opt-btn {
    width: 100%; text-align: left; padding: 0.72rem 0.85rem; border-radius: 11px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    font-size: 0.78rem; font-weight: 800; cursor: pointer;
  }
  .opt-btn.picked { border-color: var(--sky); background: rgba(56,189,248,0.16); color: #e0f2fe; }
</style>
</head>
<body>
  <header class="topbar">
    <div class="topbar-row1">
      <div class="brand-wrap">
        <span class="brand-dot">♥</span>
        <div class="brand" id="hdrTitle" dir="auto">${escapeHtml(deckTitle)}</div>
      </div>
      <span class="scope-badge" id="caseCounter">${isSingle ? 'Single Case' : `Case 1 / ${prepared.length}`}</span>
    </div>
    <div class="top-actions">
      <button type="button" class="pill-btn" id="fsBtn" onclick="toggleFullscreen()">⛶ Full</button>
      <button type="button" class="pill-btn" id="hdBtn" onclick="downloadHdPng()">⬇ HD</button>
      <button type="button" class="pill-btn" id="langBtn" onclick="toggleLang()">EN</button>
      <button type="button" class="pill-btn" id="paperBtn" onclick="togglePaper()">Paper</button>
      <span class="zoom-group">
        <button type="button" onclick="adjustZoom(-0.25)" aria-label="Zoom Out">−</button>
        <button type="button" id="zoomBtn" onclick="resetZoom()">100%</button>
        <button type="button" onclick="adjustZoom(0.25)" aria-label="Zoom In">+</button>
      </span>
    </div>
  </header>

  <main class="wrap">
    <div class="mode-tabs">
      <button type="button" class="mode-tab" id="tab-learn" onclick="setMode('learn')">Learn</button>
      <button type="button" class="mode-tab active" id="tab-guided" onclick="setMode('guided')">Train</button>
      <button type="button" class="mode-tab" id="tab-exam" onclick="setMode('exam')">Exam</button>
    </div>
    <div id="stage"></div>
  </main>
  <div id="modalRoot"></div>

<script>
var CASES = ${safeJson};
var caseIdx = 0;
var mode = 'guided';
var stepIdx = 0;
var paperMode = 'hospital';
var hideHr = false;
var showArabic = false;
var showHint = false;
var pickerOpen = false;
var mediaView = 'auto';
var zoomLevel = 1;
var fullscreenMode = false;
var focusedLeadIdx = -1;
var calipersOn = false;
var pinA = 30, pinB = 50;
var stepAnswers = {};
var examSubmitted = false;

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function toggleLang() {
  showArabic = !showArabic;
  var btn = document.getElementById('langBtn');
  if (btn) btn.textContent = showArabic ? 'EN+AR' : 'EN';
  render();
}

function togglePaper() {
  captureScrollState();
  paperMode = paperMode === 'hospital' ? 'monitor' : 'hospital';
  document.documentElement.setAttribute('data-paper', paperMode);
  var btn = document.getElementById('paperBtn');
  if (btn) btn.textContent = paperMode === 'hospital' ? 'Paper' : 'Monitor';
  render();
  restoreScrollState();
}

var savedScroll = { x: 0, y: 0, fsX: 0, fsY: 0 };
function captureScrollState() {
  var vp = document.querySelector('.ecg-viewport');
  if (vp) { savedScroll.x = vp.scrollLeft; savedScroll.y = vp.scrollTop; }
  var fb = document.querySelector('.fs-body');
  if (fb) { savedScroll.fsX = fb.scrollLeft; savedScroll.fsY = fb.scrollTop; }
}
function restoreScrollState() {
  var vp = document.querySelector('.ecg-viewport');
  if (vp) { vp.scrollLeft = savedScroll.x; vp.scrollTop = savedScroll.y; }
  var fb = document.querySelector('.fs-body');
  if (fb) { fb.scrollLeft = savedScroll.fsX; fb.scrollTop = savedScroll.fsY; }
}
function syncZoomLabel() {
  var btn = document.getElementById('zoomBtn');
  if (btn) btn.textContent = Math.round(zoomLevel * 100) + '%';
}
function adjustZoom(delta) {
  captureScrollState();
  zoomLevel = Math.max(1, Math.min(2.5, Math.round((zoomLevel + delta) * 100) / 100));
  syncZoomLabel();
  render();
  restoreScrollState();
}
function resetZoom() {
  captureScrollState();
  zoomLevel = 1;
  syncZoomLabel();
  render();
}
function cycleZoom() {
  adjustZoom(zoomLevel >= 2.25 ? -(zoomLevel - 1) : 0.5);
}

function toggleFullscreen() {
  fullscreenMode = !fullscreenMode;
  try {
    if (fullscreenMode) {
      if (document.documentElement.requestFullscreen) document.documentElement.requestFullscreen().catch(function(){});
      if (screen.orientation && screen.orientation.lock) screen.orientation.lock('landscape').catch(function(){});
    } else {
      if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(function(){});
      if (screen.orientation && screen.orientation.unlock) screen.orientation.unlock();
    }
  } catch (e) {}
  render();
}

document.addEventListener('keydown', function(e) {
  if (e.key === 'Escape' && fullscreenMode) {
    fullscreenMode = false;
    render();
  }
});

function truncateWordSafe(txt, maxLen) {
  var t = String(txt || '').trim();
  if (t.length <= maxLen) return t;
  return t.slice(0, maxLen - 1).replace(/\\s+\\S*$/, '') + '…';
}

function maskSpoilerInfo(txt, titleEn) {
  var raw = String(txt || '').trim();
  if (!raw) return 'Blinded Exam Case';
  if (/\b(stemi|nstemi|afib|aflutter|atrial\s+fib|atrial\s+flutter|lbbb|rbbb|wpw|wolff|vtach|vfib|ventricular\s+(?:tach|fib)|torsades|hyperkalemia|hypokalemia|pericarditis|mobitz|wenckebach|av\s+block|heart\s+block|brugada|wellens|pacemaker|asystole|svt|pvc|pac|lvh|rvh|long\s+qt|sinus\s+brady|sinus\s+tachy|nsr)\b/i.test(raw)) {
    return 'Blinded Exam Case — Interpret from 12-Lead Tracing';
  }
  var tc = String(titleEn || '').trim().toLowerCase();
  if (tc.length >= 4 && raw.toLowerCase().indexOf(tc) >= 0) return 'Blinded Exam Case — Interpret from 12-Lead Tracing';
  return raw;
}

function getDisplayPatientInfo(c) {
  if (!c) return '';
  if (mode === 'exam' && !examSubmitted) return maskSpoilerInfo(c.patientInfo, c.titleEn);
  return c.patientInfo || '';
}

function setMode(m) {
  hideHr = (m === 'exam');
  mode = m;
  stepIdx = 0;
  stepAnswers = {};
  showHint = false;
  pickerOpen = false;
  examSubmitted = false;
  ['learn', 'guided', 'exam'].forEach(function(k) {
    var el = document.getElementById('tab-' + k);
    if (!el) return;
    var activeCls = m === 'exam' ? ' exam-active' : m === 'learn' ? ' learn-active' : ' active';
    el.className = 'mode-tab' + (k === m ? activeCls : '');
  });
  render();
}

function resetCaseState() {
  stepIdx = 0;
  mediaView = 'auto';
  focusedLeadIdx = -1;
  calipersOn = false;
  showHint = false;
  pickerOpen = false;
  stepAnswers = {};
  examSubmitted = false;
  pinA = 30;
  pinB = 50;
}

function pickStepOption(sNum, optId) {
  var c = CASES[caseIdx];
  stepAnswers[c.id + ':' + sNum] = optId;
  pickerOpen = false;
  render();
}

function downloadHdPng() {
  var c = CASES[caseIdx];
  if (!c || !c.leads || !c.leads.length) return;
  var headerMm = 11, footerMm = 6;
  var totalW = c.widthMm, totalH = c.heightMm + headerMm + footerMm;
  var pxPerMm = c.layout === '12lead' ? 14 : 18;
  var cw = Math.round(totalW * pxPerMm), ch = Math.round(totalH * pxPerMm);
  var speed = Number(c.speed) || 25;
  var maxRow = 0, maxCol = -1, hasFullRow = false;
  for (var i = 0; i < c.leads.length; i++) {
    if (c.leads[i].gridRow > maxRow) maxRow = c.leads[i].gridRow;
    if (c.leads[i].gridCol >= 0 && c.leads[i].gridCol > maxCol) maxCol = c.leads[i].gridCol;
    if (c.leads[i].gridCol === -1) hasFullRow = true;
  }
  var numRows = c.layout === '12lead' ? Math.max(1, maxRow + 1) : 1;
  var numCols = c.layout === '12lead' ? (maxCol >= 0 ? maxCol + 1 : 4) : 1;
  var rowH = c.heightMm / numRows;
  var colW = (c.widthMm - 10) / numCols;

  var ticks = '';
  if (c.layout === '12lead' && numCols > 1) {
    var leadRows = hasFullRow ? Math.max(1, numRows - 1) : numRows;
    for (var col = 1; col < numCols; col++) {
      var x = 10 + col * colW;
      for (var r = 0; r < leadRows; r++) {
        var yTop = headerMm + r * rowH + 1.2;
        ticks += '<line x1="' + x.toFixed(2) + '" y1="' + yTop.toFixed(2) + '" x2="' + x.toFixed(2) + '" y2="' + (yTop + 3.4).toFixed(2) + '" stroke="#64748b" stroke-width="0.34" stroke-linecap="round"/>';
      }
    }
  }

  var leadsSvg = c.leads.map(function(l) {
    var lx = l.gridCol <= 0 ? 11.5 : 10 + l.gridCol * colW + 1.5;
    var ly = l.gridRow * rowH + 4.3;
    return '<path d="' + esc(l.pathD) + '" fill="none" stroke="#0b0f14" stroke-width="0.46" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="' + lx.toFixed(2) + '" y="' + ly.toFixed(2) + '" font-size="3.3" font-family="ui-monospace, monospace" font-weight="800" fill="#111827" paint-order="stroke" stroke="#fff7f5" stroke-width="1.3" stroke-linejoin="round">' + esc(l.leadName) + '</text>';
  }).join('');

  var svgStr = '<?xml version="1.0" encoding="UTF-8"?><svg xmlns="http://www.w3.org/2000/svg" width="' + cw + '" height="' + ch + '" viewBox="0 0 ' + totalW + ' ' + totalH + '">' +
    '<defs><pattern id="es" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="#eab0b5" stroke-width="0.13"/></pattern>' +
    '<pattern id="el" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#es)"/><path d="M 5 0 L 0 0 0 5" fill="none" stroke="#de6b73" stroke-width="0.24"/></pattern></defs>' +
    '<rect x="0" y="0" width="' + totalW + '" height="' + totalH + '" fill="#fff7f5"/>' +
    '<rect x="0" y="' + headerMm + '" width="' + totalW + '" height="' + c.heightMm + '" fill="url(#el)"/>' +
    '<line x1="0" y1="' + headerMm + '" x2="' + totalW + '" y2="' + headerMm + '" stroke="#d95b63" stroke-width="0.3"/>' +
    '<line x1="0" y1="' + (headerMm + c.heightMm) + '" x2="' + totalW + '" y2="' + (headerMm + c.heightMm) + '" stroke="#d95b63" stroke-width="0.3"/>' +
    '<text x="3" y="4.5" font-size="3.0" font-family="ui-monospace, monospace" font-weight="800" fill="#111827">UMEDT CLINICAL 12-LEAD ECG' + (getDisplayPatientInfo(c) ? '  |  ' + esc(truncateWordSafe(getDisplayPatientInfo(c), 78)) : '') + '</text>' +
    '<text x="' + (totalW - 3).toFixed(1) + '" y="4.5" text-anchor="end" font-size="2.7" font-family="ui-monospace, monospace" font-weight="700" fill="#111827">' + (hideHr ? 'HR: --- (Exam)' : (c.hr ? 'HR: ' + c.hr + ' bpm' : '')) + '</text>' +
    '<text x="3" y="8.4" font-size="2.5" font-family="ui-monospace, monospace" font-weight="600" fill="#374151">' + speed + ' mm/s • 10 mm/mV • 0.05–150 Hz • AC 50 Hz</text>' +
    '<g transform="translate(0,' + headerMm + ')">' + leadsSvg + '</g>' + ticks +
    '<text x="3" y="' + (totalH - 2).toFixed(1) + '" font-size="2.2" font-family="ui-monospace, monospace" font-weight="600" fill="#4b5563">${escapeHtml(getPublicExportAttributionFooter()).replace(/'/g, '\\\'')} • ' + speed + ' mm/s • 10 mm/mV (5 mm = ' + (speed === 50 ? '0.10' : '0.20') + ' s) • 300 DPI</text>' +
    '</svg>';

  var blob = new Blob([svgStr], { type: 'image/svg+xml;charset=utf-8' });
  var url = URL.createObjectURL(blob);
  var img = new Image();
  img.onload = function() {
    var canvas = document.createElement('canvas');
    canvas.width = cw; canvas.height = ch;
    var ctx = canvas.getContext('2d');
    ctx.fillStyle = '#fff7f5';
    ctx.fillRect(0, 0, cw, ch);
    ctx.drawImage(img, 0, 0, cw, ch);
    URL.revokeObjectURL(url);
    var a = document.createElement('a');
    a.href = canvas.toDataURL('image/png');
    a.download = 'UMEDT-ECG-HD.png';
    a.click();
  };
  img.src = url;
}

function copyReportText() {
  var c = CASES[caseIdx];
  if (!c) return;
  var txt = ['CVS 12-Point ECG Report — ' + (c.titleEn || 'ECG')].concat(c.structuredReportLines || []).join('\\n');
  if (navigator.clipboard && navigator.clipboard.writeText) {
    navigator.clipboard.writeText(txt);
  }
}

function getActiveViewBox(c) {
  var maxRow = 0, maxCol = -1;
  for (var i = 0; i < c.leads.length; i++) {
    if (c.leads[i].gridRow > maxRow) maxRow = c.leads[i].gridRow;
    if (c.leads[i].gridCol >= 0 && c.leads[i].gridCol > maxCol) maxCol = c.leads[i].gridCol;
  }
  var numRows = c.layout === '12lead' ? Math.max(1, maxRow + 1) : 1;
  var numCols = c.layout === '12lead' ? (maxCol >= 0 ? maxCol + 1 : 4) : 1;
  var rowH = c.heightMm / numRows;
  var colW = (c.widthMm - 10) / numCols;
  if (focusedLeadIdx >= 0 && focusedLeadIdx < c.leads.length && c.layout === '12lead') {
    var fl = c.leads[focusedLeadIdx];
    var x = fl.gridCol <= 0 ? 0 : 10 + fl.gridCol * colW;
    var w = fl.gridCol === -1 ? c.widthMm : (fl.gridCol === 0 ? 10 + colW : colW);
    return { x: x, y: fl.gridRow * rowH, w: w, h: rowH, numRows: numRows, rowH: rowH, colW: colW };
  }
  return { x: 0, y: 0, w: c.widthMm, h: c.heightMm, numRows: numRows, rowH: rowH, colW: colW };
}

function buildEcgSvgMarkup(c, svgId, patPrefix) {
  var isHosp = paperMode === 'hospital';
  var bgFill = isHosp ? '#fff7f5' : '#120b0d';
  var gridSmall = isHosp ? '#f3b8bc' : '#4c0519';
  var gridLarge = isHosp ? '#de6b73' : '#881337';
  var traceColor = isHosp ? '#0b0f14' : '#34d399';
  var labelColor = isHosp ? '#111827' : '#fecdd3';
  var haloColor = isHosp ? '#fff7f5' : '#120b0d';

  var vb = getActiveViewBox(c);
  var numRows = vb.numRows, rowH = vb.rowH, colW = vb.colW;
  var isFocused = focusedLeadIdx >= 0 && focusedLeadIdx < c.leads.length && c.layout === '12lead';

  var ticks = '';
  if (c.layout === '12lead') {
    [1, 2, 3].forEach(function(col) {
      var x = 10 + col * colW;
      for (var r = 0; r < Math.min(3, numRows); r++) {
        var yTop = r * rowH + 1.2;
        ticks += '<line x1="' + x.toFixed(2) + '" y1="' + yTop.toFixed(2) + '" x2="' + x.toFixed(2) + '" y2="' + (yTop + 3.4).toFixed(2) + '" stroke="' + (isHosp ? '#64748b' : '#fda4af') + '" stroke-width="0.34" stroke-linecap="round"/>';
      }
    });
    if (numRows >= 4) {
      ticks += '<line x1="0" y1="' + (rowH * 3).toFixed(2) + '" x2="' + c.widthMm + '" y2="' + (rowH * 3).toFixed(2) + '" stroke="' + (isHosp ? '#d95b63' : '#9f1239') + '" stroke-width="0.28"/>';
    }
  }

  var paths = c.leads.map(function(l, idx) {
    var lx = l.gridCol <= 0 ? 11.5 : 10 + l.gridCol * colW + 1.5;
    var ly = l.gridRow * rowH + 4.3;
    var cellX = l.gridCol <= 0 ? 0 : 10 + l.gridCol * colW;
    var cellW = l.gridCol === -1 ? c.widthMm : (l.gridCol === 0 ? 10 + colW : colW);
    var tapRect = (!calipersOn && !isFocused && c.layout === '12lead')
      ? '<rect x="' + cellX.toFixed(2) + '" y="' + (l.gridRow * rowH).toFixed(2) + '" width="' + cellW.toFixed(2) + '" height="' + rowH.toFixed(2) + '" fill="transparent" style="cursor:pointer;" onclick="event.stopPropagation();focusedLeadIdx=' + idx + ';render()"/>'
      : '';
    return tapRect +
      '<path d="' + esc(l.pathD) + '" fill="none" stroke="' + traceColor + '" stroke-width="' + (isFocused ? '0.35' : '0.46') + '" stroke-linecap="round" stroke-linejoin="round" style="pointer-events:none;"/>' +
      '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" fill="' + labelColor + '" font-size="' + (isFocused ? '2.5' : '3.3') + '" font-family="ui-monospace, monospace" font-weight="800" paint-order="stroke" stroke="' + haloColor + '" stroke-width="1.2" stroke-linejoin="round" style="pointer-events:none;">' + esc(l.leadName) + '</text>';
  }).join('');

  var calLines = calipersOn
    ? '<line x1="' + pinA + '" y1="0" x2="' + pinA + '" y2="' + c.heightMm + '" stroke="#0284c7" stroke-width="0.55" stroke-dasharray="1.4,0.8"/>' +
      '<line x1="' + pinB + '" y1="0" x2="' + pinB + '" y2="' + c.heightMm + '" stroke="#0284c7" stroke-width="0.55" stroke-dasharray="1.4,0.8"/>'
    : '';

  return '<svg id="' + svgId + '" class="ecg-svg" viewBox="' + vb.x.toFixed(2) + ' ' + vb.y.toFixed(2) + ' ' + vb.w.toFixed(2) + ' ' + vb.h.toFixed(2) + '">' +
    '<defs>' +
      '<pattern id="' + patPrefix + 's" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="' + gridSmall + '" stroke-width="0.11"/></pattern>' +
      '<pattern id="' + patPrefix + 'l" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#' + patPrefix + 's)"/><path d="M 5 0 L 0 0 0 5" fill="none" stroke="' + gridLarge + '" stroke-width="0.24"/></pattern>' +
    '</defs>' +
    '<rect x="0" y="0" width="' + c.widthMm + '" height="' + c.heightMm + '" fill="' + bgFill + '"/>' +
    '<rect x="0" y="0" width="' + c.widthMm + '" height="' + c.heightMm + '" fill="url(#' + patPrefix + 'l)"/>' +
    ticks + paths + calLines +
  '</svg>';
}

function formatCaliperRate(c, distRaw, ms, speed) {
  var minX = Math.min(pinA, pinB), maxX = Math.max(pinA, pinB);
  var peaks = (c && Array.isArray(c.rPeaksMm)) ? c.rPeaksMm.filter(function(rx) { return rx >= minX - 1.0 && rx <= maxX + 1.0; }) : [];
  if (ms > 2000 || peaks.length >= 3) {
    if (peaks.length >= 2) {
      var spanMm = peaks[peaks.length - 1] - peaks[0];
      var meanRrMs = spanMm > 1.5 ? (spanMm / (peaks.length - 1)) * (1000 / speed) : (ms / peaks.length);
      var wBpm = meanRrMs > 0 ? Math.round(60000 / meanRrMs) : 0;
      return wBpm > 0 ? (peaks.length + ' R • ' + wBpm + ' bpm') : (peaks.length + ' R');
    }
    return (ms / 1000).toFixed(1) + 's window';
  }
  var singleBpm = distRaw > 1.5 ? Math.round((60 * speed) / distRaw) : 0;
  return singleBpm > 0 ? (singleBpm + ' bpm') : '--';
}

function renderEcgMedia(c) {
  var hasSvg = c.leads && c.leads.length > 0;
  var hasImg = Boolean(c.imageDataUrl);
  var activeView = mediaView === 'auto' ? (hasSvg ? 'svg' : 'photo') : mediaView;
  if (activeView === 'svg' && !hasSvg && hasImg) activeView = 'photo';
  if (activeView === 'photo' && !hasImg && hasSvg) activeView = 'svg';

  var speed = Number(c.speed) || 25;
  var distRaw = Math.abs(pinB - pinA);
  var distMm = distRaw.toFixed(1);
  var ms = Math.round(distRaw * (1000 / speed));
  var bpmLabel = formatCaliperRate(c, distRaw, ms, speed);

  var switcher = '';
  if (hasSvg && hasImg) {
    switcher = '<div style="display:flex;gap:0.35rem;margin-bottom:0.45rem;">' +
      '<button type="button" class="pill-btn emerald' + (activeView === 'svg' ? ' active' : '') + '" onclick="mediaView=\\'svg\\';render()">12-Lead Digital</button>' +
      '<button type="button" class="pill-btn emerald' + (activeView === 'photo' ? ' active' : '') + '" onclick="mediaView=\\'photo\\';render()">Original Photo</button>' +
    '</div>';
  }

  if (activeView === 'photo' && hasImg) {
    return switcher +
      '<div class="ecg-shell">' +
        '<div class="cal-bar">' +
          '<span>' + (getDisplayPatientInfo(c) ? esc(getDisplayPatientInfo(c)) : 'Original ECG Photo') + '</span>' +
        '</div>' +
        '<img class="ecg-photo" style="cursor:zoom-in;" onclick="toggleFullscreen()" src="' + esc(c.imageDataUrl) + '" alt="ECG Photo" />' +
      '</div>';
  }
  if (!hasSvg) return '';

  var isHosp = paperMode === 'hospital';
  var isFocused = focusedLeadIdx >= 0 && focusedLeadIdx < c.leads.length && c.layout === '12lead';
  var svgWidthPct = Math.round(zoomLevel * 100);
  return switcher +
    '<div class="ecg-shell">' +
      '<div class="cal-bar">' +
        '<span>' + (getDisplayPatientInfo(c) ? esc(getDisplayPatientInfo(c)) : (speed + ' mm/s • 10 mm/mV')) + '</span>' +
        '<span style="display:inline-flex;align-items:center;gap:0.3rem;flex-wrap:wrap;">' +
          (isFocused ? '<button type="button" class="pill-btn emerald active" style="height:22px;font-size:0.62rem;" onclick="focusedLeadIdx=-1;render()">← 12-Lead</button>' : '') +
          '<button type="button" class="pill-btn" style="height:22px;font-size:0.62rem;" onclick="hideHr=!hideHr;render()">' + (hideHr ? 'HR: ---' : (c.hr ? 'HR: ' + c.hr + ' bpm' : 'HR')) + '</button>' +
          '<button type="button" class="pill-btn' + (calipersOn ? ' active' : '') + '" style="height:22px;font-size:0.62rem;" onclick="calipersOn=!calipersOn;render()">Calipers</button>' +
          (calipersOn ? '<span class="cal-val">' + distMm + ' mm | ' + ms + ' ms' + (hideHr ? '' : ' | ' + bpmLabel) + '</span>' : '') +
        '</span>' +
      '</div>' +
      '<div class="ecg-viewport">' +
        '<div class="ecg-svg-wrap" style="width:' + svgWidthPct + '%;">' +
          buildEcgSvgMarkup(c, 'ecgSvg', 'g') +
        '</div>' +
      '</div>' +
      (isHosp ? '<div class="ecg-footer"><span>' + speed + ' mm/s • 10 mm/mV • 0.05–150 Hz</span><span>' + (isFocused ? esc(c.leads[focusedLeadIdx].leadName) : (c.layout === '12lead' ? '4x3 + II' : 'Lead II')) + '</span></div>' : '') +
    '</div>';
}

function renderFullscreenOverlay(c) {
  if (!fullscreenMode || !c) return '';
  var hasSvg = c.leads && c.leads.length > 0;
  var hasImg = Boolean(c.imageDataUrl);
  var activeView = mediaView === 'auto' ? (hasSvg ? 'svg' : 'photo') : mediaView;
  if (activeView === 'svg' && !hasSvg && hasImg) activeView = 'photo';
  if (activeView === 'photo' && !hasImg && hasSvg) activeView = 'svg';
  var speed = Number(c.speed) || 25;
  var distRaw = Math.abs(pinB - pinA);
  var distMm = distRaw.toFixed(1);
  var ms = Math.round(distRaw * (1000 / speed));
  var bpmLabel = formatCaliperRate(c, distRaw, ms, speed);
  var isFocused = focusedLeadIdx >= 0 && focusedLeadIdx < c.leads.length && c.layout === '12lead';
  var svgWidthPct = Math.round(zoomLevel * 100);

  var bodyContent = (activeView === 'photo' && hasImg)
    ? '<img class="fs-photo" src="' + esc(c.imageDataUrl) + '" alt="ECG Fullscreen" />'
    : '<div class="fs-svg-wrap ' + (zoomLevel > 1 ? 'zoomed' : 'fit-screen') + '" style="width:' + svgWidthPct + '%;">' + buildEcgSvgMarkup(c, 'ecgSvgFs', 'fs') + '</div>';

  return '<div class="fs-overlay">' +
    '<div class="fs-stage">' +
      '<div class="fs-bar">' +
        '<span style="overflow:hidden;text-overflow:ellipsis;white-space:nowrap;">' + esc(getDisplayPatientInfo(c) || (mode === 'exam' && !examSubmitted ? 'ECG Exam' : (c.titleEn || '12-Lead ECG'))) + '</span>' +
        '<span style="display:inline-flex;align-items:center;gap:0.3rem;flex-shrink:0;">' +
          (isFocused ? '<button type="button" class="pill-btn emerald active" style="height:24px;font-size:0.64rem;" onclick="focusedLeadIdx=-1;render()">← 12-Lead</button>' : '') +
          (activeView === 'svg' ? '<button type="button" class="pill-btn' + (calipersOn ? ' active' : '') + '" style="height:24px;font-size:0.64rem;" onclick="calipersOn=!calipersOn;render()">Calipers</button>' : '') +
          (calipersOn && activeView === 'svg' ? '<span class="cal-val">' + distMm + 'mm | ' + ms + 'ms' + (hideHr ? '' : ' | ' + bpmLabel) + '</span>' : '') +
          '<button type="button" class="pill-btn" style="height:24px;font-size:0.64rem;" onclick="togglePaper()">' + (paperMode === 'hospital' ? 'Paper' : 'Monitor') + '</button>' +
          '<span class="zoom-group"><button type="button" onclick="adjustZoom(-0.25)">−</button><button type="button" onclick="resetZoom()">' + Math.round(zoomLevel * 100) + '%</button><button type="button" onclick="adjustZoom(0.25)">+</button></span>' +
          '<button type="button" class="pill-btn" style="height:24px;font-size:0.64rem;" onclick="downloadHdPng()">⬇ HD</button>' +
          '<button type="button" class="pill-btn active" style="height:24px;font-size:0.64rem;" onclick="toggleFullscreen()">✕</button>' +
        '</span>' +
      '</div>' +
      '<div class="fs-body">' + bodyContent + '</div>' +
    '</div>' +
  '</div>';
}

function renderReportBlock(c) {
  var lines = (c.structuredReportLines && c.structuredReportLines.length)
    ? c.structuredReportLines
    : ['1. Patient Info: Not provided', '2. Calibration: 10 mm/mV', '3. Speed: ' + (c.speed || 25) + ' mm/s', '# Diagnosis: ' + (c.titleEn || 'ECG')];
  return '<div class="report-box">' +
    '<div class="report-head"><span style="color:#34d399;font-weight:900;">CVS 12-Point Report</span><button type="button" class="pill-btn" onclick="copyReportText()">Copy</button></div>' +
    lines.map(function(l) {
      var isDiag = l.indexOf('# Diagnosis') === 0;
      return '<div class="' + (isDiag ? 'report-diag' : '') + '">' + esc(l) + '</div>';
    }).join('') +
  '</div>';
}

function renderStepCard(c) {
  var steps = c.steps || [];
  if (!steps.length) return '';
  if (examSubmitted) {
    var ok = 0;
    var missedHtml = '';
    steps.forEach(function(st) {
      var pid = stepAnswers[c.id + ':' + st.stepNumber];
      var match = (st.options || []).filter(function(o) { return o.id === pid; })[0];
      var corr = (st.options || []).filter(function(o) { return o.isCorrect; })[0];
      if (match && match.isCorrect) ok++;
      else if (corr) {
        missedHtml += '<div class="missed-item"><div style="font-weight:900;color:#fda4af;">' + esc(st.questionEn) + '</div><div style="margin-top:0.15rem;color:#e2e8f0;font-weight:700;">' + esc(corr.label) + '</div></div>';
      }
    });
    var pct = Math.round((ok / steps.length) * 100);
    return '<div class="card">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.6rem;">' +
        '<div><div style="font-size:0.95rem;font-weight:900;">' + ok + ' / ' + steps.length + ' (' + pct + '%)</div><div style="font-size:0.74rem;color:var(--muted);font-weight:700;">' + esc(c.titleEn) + '</div></div>' +
        '<button type="button" class="btn btn-primary" onclick="resetCaseState();render()">Retry</button>' +
      '</div>' +
      renderReportBlock(c) + missedHtml +
    '</div>';
  }

  var s = steps[Math.min(stepIdx, steps.length - 1)];
  var key = c.id + ':' + s.stepNumber;
  var pickedId = stepAnswers[key] || '';
  var pickedOpt = (s.options || []).filter(function(o) { return o.id === pickedId; })[0] || null;
  var correctOpt = (s.options || []).filter(function(o) { return o.isCorrect; })[0] || null;
  var lockedGuided = mode === 'guided' && Boolean(pickedOpt);
  var pctBar = Math.round(((stepIdx + 1) / steps.length) * 100);

  var dotsHtml = '<div class="step-dots">' + steps.map(function(st, i) {
    var pid = stepAnswers[c.id + ':' + st.stepNumber];
    var cls = 'step-dot';
    if (i === stepIdx) cls += (mode === 'exam' ? ' cur-exam' : ' cur');
    else if (pid) {
      if (mode === 'guided') {
        var m = (st.options || []).filter(function(o) { return o.id === pid; })[0];
        cls += (m && m.isCorrect ? ' ok' : ' bad');
      } else cls += ' picked';
    }
    return '<button type="button" class="' + cls + '" onclick="stepIdx=' + i + ';showHint=false;pickerOpen=false;render()">' + st.stepNumber + '</button>';
  }).join('') + '</div>';

  var trigCls = 'select-trigger';
  if (lockedGuided) trigCls += (pickedOpt.isCorrect ? ' correct' : ' wrong');
  else if (pickedOpt) trigCls += ' picked';

  var answeredAll = steps.every(function(st) { return !st.options || !st.options.length || Boolean(stepAnswers[c.id + ':' + st.stepNumber]); });

  return '<div class="card">' +
    '<div class="progress-track"><div class="progress-fill' + (mode === 'exam' ? ' exam' : '') + '" style="width:' + pctBar + '%"></div></div>' +
    dotsHtml +
    '<div class="q-row">' +
      '<div>' +
        '<div class="q-text">' + esc(s.questionEn) + '</div>' +
        (showArabic && s.titleAr ? '<div class="q-ar" dir="rtl">' + esc(s.titleAr) + '</div>' : '') +
      '</div>' +
      (mode === 'guided' ? '<button type="button" class="pill-btn" onclick="showHint=!showHint;render()">Hint</button>' : '') +
    '</div>' +
    (mode === 'guided' && showHint ? '<div class="hint-box"><div>' + esc(s.doctorRuleEn) + '</div>' + (showArabic && s.doctorRuleAr ? '<div dir="rtl" style="margin-top:0.2rem;">' + esc(s.doctorRuleAr) + '</div>' : '') + '</div>' : '') +
    '<button type="button" class="' + trigCls + '" ' + (lockedGuided ? 'disabled' : '') + ' onclick="pickerOpen=true;render()">' +
      '<span>' + esc(pickedOpt ? pickedOpt.label : (showArabic ? 'Select answer... / اختر الإجابة...' : 'Select answer...')) + '</span>' +
      '<span>▾</span>' +
    '</button>' +
    (lockedGuided && !pickedOpt.isCorrect && correctOpt ? '<div class="correct-line">Correct: ' + esc(correctOpt.label) + '</div>' : '') +
    (lockedGuided && (s.rationaleEn || s.doctorRuleEn)
      ? '<div class="rationale-box"><div>' + esc(s.rationaleEn || s.doctorRuleEn) + '</div>' + (showArabic && (s.rationaleAr || s.doctorRuleAr) ? '<div dir="rtl" style="margin-top:0.2rem;color:#94a3b8;">' + esc(s.rationaleAr || s.doctorRuleAr) + '</div>' : '') + '</div>'
      : '') +
    '<div class="nav-row">' +
      '<button type="button" class="btn" ' + (stepIdx <= 0 ? 'disabled' : '') + ' onclick="stepIdx--;showHint=false;render()">Prev</button>' +
      '<span style="font-size:0.72rem;color:var(--muted);font-family:ui-monospace,monospace;font-weight:800;">' + (stepIdx + 1) + ' / ' + steps.length + '</span>' +
      (stepIdx < steps.length - 1
        ? '<button type="button" class="btn btn-primary" ' + (mode === 'guided' && !pickedOpt ? 'disabled' : '') + ' onclick="stepIdx++;showHint=false;render()">Next</button>'
        : '<button type="button" class="btn btn-rose" ' + (!answeredAll ? 'disabled' : '') + ' onclick="examSubmitted=true;render()">Finish</button>') +
    '</div>' +
  '</div>';
}

function renderPickerModal(c) {
  if (!pickerOpen || examSubmitted || mode === 'learn') return '';
  var s = (c.steps || [])[Math.min(stepIdx, (c.steps || []).length - 1)];
  if (!s || !s.options || !s.options.length) return '';
  var pickedId = stepAnswers[c.id + ':' + s.stepNumber] || '';
  return '<div class="modal-backdrop" onclick="pickerOpen=false;render()">' +
    '<div class="modal-sheet" onclick="event.stopPropagation()">' +
      '<div class="modal-head">' +
        '<div><div class="q-text" style="font-size:0.8rem;">' + esc(s.questionEn) + '</div>' +
        (showArabic && s.titleAr ? '<div class="q-ar" dir="rtl">' + esc(s.titleAr) + '</div>' : '') + '</div>' +
        '<button type="button" class="pill-btn" onclick="pickerOpen=false;render()">✕</button>' +
      '</div>' +
      '<div class="modal-opts">' +
        s.options.map(function(o) {
          return '<button type="button" class="opt-btn' + (pickedId === o.id ? ' picked' : '') + '" onclick="pickStepOption(' + s.stepNumber + ',\\'' + esc(o.id) + '\\')">' + esc(o.label) + '</button>';
        }).join('') +
      '</div>' +
    '</div>' +
  '</div>';
}

function render() {
  var c = CASES[caseIdx];
  if (!c) return;
  var ctr = document.getElementById('caseCounter');
  if (ctr) ctr.textContent = CASES.length === 1 ? 'Single Case' : ('Case ' + (caseIdx + 1) + ' / ' + CASES.length);
  var hdr = document.getElementById('hdrTitle');
  if (hdr) hdr.textContent = (mode === 'exam' && !examSubmitted) ? 'ECG Exam' : (c.titleEn || '${escapeHtml(deckTitle)}');

  var bodyHtml = renderEcgMedia(c);
  if (mode === 'learn') {
    var learnSteps = (c.steps || []).map(function(st) {
      return '<div class="learn-step">' +
        '<div class="learn-step-head">' +
          '<div style="display:flex;align-items:center;gap:0.45rem;">' +
            '<span class="learn-badge">' + st.stepNumber + '</span>' +
            '<span style="font-size:0.8rem;font-weight:900;">' + esc(st.titleEn) + '</span>' +
          '</div>' +
          (st.lookAtLeads ? '<span class="learn-lead">' + esc(st.lookAtLeads) + '</span>' : '') +
        '</div>' +
        (showArabic && st.titleAr ? '<div class="q-ar" dir="rtl">' + esc(st.titleAr) + '</div>' : '') +
        '<div class="learn-ans">' + esc(st.correctSummary) + '</div>' +
        (st.rationaleEn || st.doctorRuleEn ? '<div style="font-size:0.74rem;color:#cbd5e1;margin-top:0.2rem;">' + esc(st.rationaleEn || st.doctorRuleEn) + '</div>' : '') +
        (showArabic && (st.rationaleAr || st.doctorRuleAr) ? '<div dir="rtl" style="font-size:0.72rem;color:#94a3b8;margin-top:0.15rem;">' + esc(st.rationaleAr || st.doctorRuleAr) + '</div>' : '') +
      '</div>';
    }).join('');
    bodyHtml += '<div class="card">' +
      '<div style="display:flex;justify-content:space-between;align-items:center;margin-bottom:0.55rem;">' +
        '<div style="font-size:0.84rem;font-weight:900;color:var(--sky);">Ordered 7-Step Clinical Walkthrough</div>' +
        '<button type="button" class="btn btn-primary" onclick="setMode(\\'guided\\')">Practice Now</button>' +
      '</div>' +
      learnSteps +
      renderReportBlock(c) +
    '</div>';
  } else {
    bodyHtml += renderStepCard(c);
  }

  if (CASES.length > 1) {
    bodyHtml += '<div class="nav-row" style="border-top:0;padding-top:0;">' +
      '<button type="button" class="btn" ' + (caseIdx <= 0 ? 'disabled' : '') + ' onclick="caseIdx--;resetCaseState();render()">Prev Case</button>' +
      '<span style="font-size:0.74rem;color:var(--muted);font-weight:800;">Case ' + (caseIdx + 1) + ' / ' + CASES.length + '</span>' +
      '<button type="button" class="btn btn-primary" ' + (caseIdx >= CASES.length - 1 ? 'disabled' : '') + ' onclick="caseIdx++;resetCaseState();render()">Next Case</button>' +
    '</div>';
  }

  document.getElementById('stage').innerHTML = bodyHtml;
  document.getElementById('modalRoot').innerHTML = renderPickerModal(c) + renderFullscreenOverlay(c);

  ['ecgSvg', 'ecgSvgFs'].forEach(function(svgId) {
    var svg = document.getElementById(svgId);
    if (!svg || !calipersOn) return;
    svg.onclick = function(ev) {
      var vb = getActiveViewBox(c);
      var rect = svg.getBoundingClientRect();
      var isPortraitFs = svgId === 'ecgSvgFs' && window.innerHeight > window.innerWidth;
      var frac = isPortraitFs
        ? (ev.clientY - rect.top) / rect.height
        : (ev.clientX - rect.left) / rect.width;
      var xMm = vb.x + Math.max(0, Math.min(1, frac)) * vb.w;
      if (Math.abs(xMm - pinA) < Math.abs(xMm - pinB)) pinA = xMm; else pinB = xMm;
      render();
    };
  });
}

render();
</script>
</body>
</html>`;
  return injectPublicExportNoticeIntoHtml(rawHtml, 'ecg');
}

/**
 * Synchronous export (backward-compatible) — embeds 12-Lead SVG, 7-Step Doctor Coach,
 * digital calipers, Pink/Dark paper toggle, OSCE Exam mode, and Full Clinical Report.
 */
export function buildStandaloneEcgHtml(
  cases: SavedEcgCase[],
  deckTitle = 'UMEDT ECG Studio'
): string {
  const prepared = cases.map((c, idx) => prepareCasePayload(c, idx, c.imageDataUrl));
  return renderStandaloneEcgHtmlDocument(prepared, deckTitle);
}

/**
 * Async full-fidelity export — also resolves any IndexedDB-offloaded ECG photos
 * so every single case (or full bank) exports 100% self-contained with its original photo,
 * 12-lead digital trace, 7-step doctor coach, calipers, and clinical report.
 */
export async function buildStandaloneEcgHtmlAsync(
  cases: SavedEcgCase[],
  deckTitle = 'UMEDT ECG Studio'
): Promise<string> {
  const prepared = await Promise.all(
    cases.map(async (c, idx) => {
      const resolvedImg = await resolveEcgCaseImageDataUrlAsync(c);
      return prepareCasePayload(c, idx, resolvedImg);
    })
  );
  return renderStandaloneEcgHtmlDocument(prepared, deckTitle);
}

/**
 * Convenience helper to export a single complete ECG case as an interactive standalone HTML file.
 */
export async function buildSingleEcgCaseHtmlAsync(targetCase: SavedEcgCase): Promise<string> {
  const title = targetCase.titleEn || targetCase.titleAr || 'UMEDT ECG Case';
  return buildStandaloneEcgHtmlAsync([targetCase], title);
}
