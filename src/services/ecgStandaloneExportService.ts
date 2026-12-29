import { generateEcgStrip, type StandardLeadName } from './ecgGeneratorService';
import {
  buildEcgGuidedSessionFromBankCase,
  type EcgGuidedStep
} from './ecgGuidedCoachService';
import {
  resolveEcgCaseImageDataUrlAsync,
  type SavedEcgCase
} from './ecgStorageService';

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
      layout: '12lead',
      overrideHr: c.overrideHr || c.heartRateBpm,
      overridePrMs: c.prMs,
      overrideQrsMs: c.qrsMs,
      overrideAxisLabel: c.axisLabel,
      perLeadOverrides: c.perLeadOverrides,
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

  const perLeadSummary: Array<{ lead: string; abnormal: boolean; text: string }> = [];
  if (c.perLeadOverrides) {
    const order: StandardLeadName[] = [
      'I', 'II', 'III', 'aVR', 'aVL', 'aVF', 'V1', 'V2', 'V3', 'V4', 'V5', 'V6'
    ];
    for (const ln of order) {
      const ov = c.perLeadOverrides[ln];
      if (!ov) continue;
      const parts: string[] = [];
      if (typeof ov.stMm === 'number') parts.push(`ST ${ov.stMm >= 0 ? '+' : ''}${ov.stMm}mm`);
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

  return `<!DOCTYPE html>
<html lang="ar" dir="rtl" data-paper="pink">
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
    font-family: system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif;
    background: var(--bg);
    color: var(--text);
    line-height: 1.55;
    -webkit-tap-highlight-color: transparent;
  }
  .topbar {
    position: sticky;
    top: 0;
    z-index: 40;
    background: rgba(15, 23, 42, 0.96);
    backdrop-filter: blur(10px);
    border-bottom: 1px solid var(--border);
    padding: 0.55rem 0.75rem;
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 0.5rem;
  }
  .brand-wrap { display: flex; align-items: center; gap: 0.45rem; min-width: 0; }
  .brand-dot {
    width: 28px; height: 28px; border-radius: 9px;
    background: var(--rose-soft); color: var(--rose);
    display: inline-flex; align-items: center; justify-content: center;
    font-weight: 900; font-size: 0.85rem; flex-shrink: 0;
  }
  .brand { font-size: 0.86rem; font-weight: 900; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
  .top-actions { display: flex; align-items: center; gap: 0.35rem; flex-shrink: 0; }
  .pill-btn {
    height: 30px; padding: 0 0.6rem; border-radius: 9px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    font-size: 0.72rem; font-weight: 800; cursor: pointer;
    display: inline-flex; align-items: center; gap: 0.28rem; white-space: nowrap;
  }
  .pill-btn.active { background: var(--rose); border-color: var(--rose); color: #fff; }
  .pill-btn.emerald.active { background: var(--accent); border-color: var(--accent); color: #052e16; }
  .wrap { max-width: 920px; margin: 0 auto; padding: 0.7rem 0.6rem 2.5rem; }
  .mode-tabs {
    display: grid; grid-template-columns: repeat(3, 1fr); gap: 0.35rem;
    background: var(--surface); border: 1px solid var(--border);
    padding: 0.3rem; border-radius: 13px; margin-bottom: 0.7rem;
  }
  .mode-tab {
    border: 0; border-radius: 9px; padding: 0.48rem 0.4rem;
    background: transparent; color: var(--muted);
    font-size: 0.75rem; font-weight: 800; cursor: pointer;
  }
  .mode-tab.active { background: var(--accent); color: #052e16; }
  .card {
    background: var(--surface); border: 1px solid var(--border);
    border-radius: 16px; padding: 0.8rem; margin-bottom: 0.7rem;
  }
  .ecg-shell {
    border-radius: 14px; overflow: hidden; border: 1px solid var(--border);
    margin-bottom: 0.7rem; background: #fff5f7;
  }
  html[data-paper="dark"] .ecg-shell { background: #0c0608; border-color: #4c0519; }
  .cal-bar {
    display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap;
    gap: 0.4rem; padding: 0.42rem 0.65rem;
    background: #1e293b; color: #e2e8f0; font-family: ui-monospace, monospace;
    font-size: 0.7rem; font-weight: 700;
  }
  .cal-val { color: #38bdf8; font-weight: 900; }
  .ecg-viewport { overflow-x: auto; -webkit-overflow-scrolling: touch; }
  .ecg-svg-wrap { min-width: 100%; transform-origin: top left; }
  svg.ecg-svg { width: 100%; height: auto; display: block; cursor: crosshair; }
  img.ecg-photo { width: 100%; max-height: 460px; object-fit: contain; display: block; background: #020617; }
  .kpi-grid {
    display: grid; grid-template-columns: repeat(auto-fit, minmax(95px, 1fr));
    gap: 0.4rem; margin-bottom: 0.7rem;
  }
  .kpi-tile {
    background: var(--surface-2); border: 1px solid var(--border);
    border-radius: 11px; padding: 0.48rem 0.55rem; text-align: center;
  }
  .kpi-lbl { font-size: 0.65rem; font-weight: 800; color: var(--muted); text-transform: uppercase; }
  .kpi-val { font-size: 0.88rem; font-weight: 900; color: var(--text); font-family: ui-monospace, monospace; margin-top: 0.1rem; }
  .step-dots { display: flex; gap: 0.3rem; flex-wrap: wrap; margin-bottom: 0.65rem; }
  .step-dot {
    flex: 1; min-width: 34px; height: 28px; border-radius: 8px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--muted);
    font-size: 0.72rem; font-weight: 900; cursor: pointer;
  }
  .step-dot.cur { border-color: var(--sky); color: var(--sky); background: rgba(56,189,248,0.12); }
  .step-dot.ok { border-color: var(--accent); color: var(--accent); background: var(--accent-soft); }
  .step-dot.bad { border-color: var(--rose); color: var(--rose); background: var(--rose-soft); }
  .step-head { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-bottom: 0.4rem; }
  .step-title { font-size: 0.92rem; font-weight: 900; }
  .lead-tag {
    font-size: 0.68rem; font-weight: 800; padding: 0.15rem 0.5rem; border-radius: 999px;
    background: rgba(56,189,248,0.14); color: var(--sky); white-space: nowrap;
  }
  .rule-box {
    background: rgba(56, 189, 248, 0.08); border: 1px solid rgba(56, 189, 248, 0.28);
    border-radius: 11px; padding: 0.55rem 0.7rem; margin: 0.45rem 0 0.6rem; font-size: 0.78rem;
  }
  .opts { display: flex; flex-direction: column; gap: 0.4rem; margin: 0.5rem 0; }
  .opt-btn {
    width: 100%; text-align: start; padding: 0.6rem 0.75rem; border-radius: 11px;
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    font-size: 0.8rem; font-weight: 700; cursor: pointer;
  }
  .opt-btn.picked { border-color: var(--sky); background: rgba(56,189,248,0.14); }
  .opt-btn.correct { border-color: var(--accent); background: var(--accent-soft); color: #6ee7b7; }
  .opt-btn.wrong { border-color: var(--rose); background: var(--rose-soft); color: #fda4af; }
  .rationale {
    background: rgba(16, 185, 129, 0.09); border: 1px solid rgba(16, 185, 129, 0.35);
    border-radius: 11px; padding: 0.6rem 0.75rem; margin-top: 0.55rem; font-size: 0.8rem;
  }
  .hy-box {
    background: var(--amber-soft); border: 1px solid rgba(245, 158, 11, 0.45);
    color: #fde68a; border-radius: 12px; padding: 0.65rem 0.75rem; margin-top: 0.6rem; font-size: 0.8rem;
  }
  .lead-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(165px, 1fr)); gap: 0.4rem; margin-top: 0.55rem; }
  .lead-item { background: var(--surface-2); border: 1px solid var(--border); border-radius: 9px; padding: 0.45rem 0.6rem; font-size: 0.74rem; }
  .lead-item.abn { border-color: var(--rose); background: var(--rose-soft); }
  .report-list { margin: 0.4rem 0 0; padding: 0 1.1rem; font-size: 0.8rem; }
  .report-list li { margin-bottom: 0.25rem; }
  .nav-row { display: flex; align-items: center; justify-content: space-between; gap: 0.5rem; margin-top: 0.7rem; }
  .btn {
    border: 1px solid var(--border); background: var(--surface-2); color: var(--text);
    border-radius: 11px; padding: 0.52rem 0.9rem; font-size: 0.78rem; font-weight: 800; cursor: pointer;
  }
  .btn-primary { background: var(--accent); border-color: var(--accent); color: #052e16; }
  .btn:disabled { opacity: 0.4; cursor: not-allowed; }
</style>
</head>
<body>
  <header class="topbar">
    <div class="brand-wrap">
      <span class="brand-dot">♥</span>
      <div class="brand" id="hdrTitle" dir="auto">${escapeHtml(deckTitle)}</div>
    </div>
    <div class="top-actions">
      ${isSingle ? '' : `<span class="pill-btn" id="caseCounter">1 / ${prepared.length}</span>`}
      <button type="button" class="pill-btn" id="paperBtn" onclick="togglePaper()">🩺 ورق طبي</button>
      <button type="button" class="pill-btn" id="zoomBtn" onclick="cycleZoom()">🔍 1x</button>
    </div>
  </header>

  <main class="wrap">
    <div class="mode-tabs">
      <button type="button" class="mode-tab active" id="tab-guided" onclick="setMode('guided')">تدريب 7 خطوات</button>
      <button type="button" class="mode-tab" id="tab-exam" onclick="setMode('exam')">اختبار OSCE</button>
      <button type="button" class="mode-tab" id="tab-report" onclick="setMode('report')">التقرير الكامل</button>
    </div>
    <div id="stage"></div>
  </main>

<script>
var CASES = ${safeJson};
var caseIdx = 0;
var mode = 'guided';
var stepIdx = 0;
var paperMode = 'pink';
var mediaView = 'auto';
var zoomLevel = 1;
var pinA = 30, pinB = 50;
var stepAnswers = {};
var stepRevealed = {};
var examSubmitted = false;

function esc(v) {
  return String(v == null ? '' : v)
    .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
}

function togglePaper() {
  paperMode = paperMode === 'pink' ? 'dark' : 'pink';
  document.documentElement.setAttribute('data-paper', paperMode);
  var btn = document.getElementById('paperBtn');
  if (btn) btn.textContent = paperMode === 'pink' ? '🩺 ورق طبي' : '🖥 شاشة داكنة';
  render();
}

function cycleZoom() {
  zoomLevel = zoomLevel === 1 ? 1.5 : zoomLevel === 1.5 ? 2.2 : 1;
  var btn = document.getElementById('zoomBtn');
  if (btn) btn.textContent = '🔍 ' + zoomLevel + 'x';
  render();
}

function setMode(m) {
  mode = m;
  ['guided', 'exam', 'report'].forEach(function(k) {
    var el = document.getElementById('tab-' + k);
    if (el) el.className = 'mode-tab' + (k === m ? ' active' : '');
  });
  render();
}

function resetCaseState() {
  stepIdx = 0;
  mediaView = 'auto';
  stepAnswers = {};
  stepRevealed = {};
  examSubmitted = false;
  pinA = 30;
  pinB = 50;
}

function pickStepOption(sNum, optId) {
  var c = CASES[caseIdx];
  var key = c.id + ':' + sNum;
  stepAnswers[key] = optId;
  if (mode === 'guided') stepRevealed[key] = true;
  render();
}

function revealStep(sNum) {
  var c = CASES[caseIdx];
  stepRevealed[c.id + ':' + sNum] = true;
  render();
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
  var bpm = distRaw > 1.5 ? Math.round((60 * speed) / distRaw) : 0;

  var switcher = '';
  if (hasSvg && hasImg) {
    switcher = '<div style="display:flex;gap:0.35rem;margin-bottom:0.45rem;">' +
      '<button type="button" class="pill-btn emerald' + (activeView === 'svg' ? ' active' : '') + '" onclick="mediaView=\\'svg\\';render()">📈 التخطيط الرقمي (12-Lead)</button>' +
      '<button type="button" class="pill-btn emerald' + (activeView === 'photo' ? ' active' : '') + '" onclick="mediaView=\\'photo\\';render()">🖼 الصورة الأصلية</button>' +
    '</div>';
  }

  if (activeView === 'photo' && hasImg) {
    return switcher + '<div class="ecg-shell"><img class="ecg-photo" src="' + esc(c.imageDataUrl) + '" alt="ECG Photo" /></div>';
  }
  if (!hasSvg) return '';

  var isPink = paperMode === 'pink';
  var gridSmall = isPink ? '#fbcfe8' : '#4c0519';
  var gridLarge = isPink ? '#f43f5e' : '#881337';
  var traceColor = isPink ? '#0f172a' : '#34d399';
  var labelColor = isPink ? '#be123c' : '#fda4af';

  var maxRow = 0;
  for (var i = 0; i < c.leads.length; i++) {
    if (c.leads[i].gridRow > maxRow) maxRow = c.leads[i].gridRow;
  }
  var numRows = c.layout === '12lead' ? Math.max(1, maxRow + 1) : 1;
  var rowH = c.heightMm / numRows;
  var colW = (c.widthMm - 10) / 4;

  var paths = c.leads.map(function(l) {
    var lx = l.gridCol === -1 ? 11.5 : 11.5 + l.gridCol * colW;
    var ly = l.gridRow * rowH + 4.4;
    return '<path d="' + esc(l.pathD) + '" fill="none" stroke="' + traceColor + '" stroke-width="0.44" stroke-linecap="round" stroke-linejoin="round"/>' +
      '<text x="' + lx.toFixed(1) + '" y="' + ly.toFixed(1) + '" text-anchor="start" direction="ltr" fill="' + labelColor + '" font-size="3.1" font-family="monospace" font-weight="800">' + esc(l.leadName) + '</text>';
  }).join('');

  var svgWidthPct = Math.round(zoomLevel * 100);
  return switcher +
    '<div class="ecg-shell">' +
      '<div class="cal-bar" dir="ltr">' +
        '<span>' + speed + ' mm/s • 10 mm/mV • انقر على الورقة لتحريك المسطرة</span>' +
        '<span class="cal-val">Δ ' + distMm + ' mm | ' + ms + ' ms | ' + (bpm ? bpm + ' bpm' : '--') + '</span>' +
      '</div>' +
      '<div class="ecg-viewport">' +
        '<div class="ecg-svg-wrap" style="width:' + svgWidthPct + '%;">' +
          '<svg id="ecgSvg" class="ecg-svg" dir="ltr" viewBox="0 0 ' + c.widthMm + ' ' + c.heightMm + '">' +
            '<defs>' +
              '<pattern id="gs" width="1" height="1" patternUnits="userSpaceOnUse"><path d="M 1 0 L 0 0 0 1" fill="none" stroke="' + gridSmall + '" stroke-width="0.1"/></pattern>' +
              '<pattern id="gl" width="5" height="5" patternUnits="userSpaceOnUse"><rect width="5" height="5" fill="url(#gs)"/><path d="M 5 0 L 0 0 0 5" fill="none" stroke="' + gridLarge + '" stroke-width="0.2"/></pattern>' +
            '</defs>' +
            '<rect x="0" y="0" width="' + c.widthMm + '" height="' + c.heightMm + '" fill="url(#gl)"/>' +
            paths +
            '<line x1="' + pinA + '" y1="0" x2="' + pinA + '" y2="' + c.heightMm + '" stroke="#0284c7" stroke-width="0.55" stroke-dasharray="1.4,0.8"/>' +
            '<line x1="' + pinB + '" y1="0" x2="' + pinB + '" y2="' + c.heightMm + '" stroke="#0284c7" stroke-width="0.55" stroke-dasharray="1.4,0.8"/>' +
          '</svg>' +
        '</div>' +
      '</div>' +
    '</div>';
}

function renderKpis(c, hideDiagnosis) {
  var tiles = [];
  if (c.hr) tiles.push({ lbl: 'HR', val: c.hr + ' bpm' });
  if (c.pr) tiles.push({ lbl: 'PR', val: c.pr + ' ms' });
  if (c.qrs) tiles.push({ lbl: 'QRS', val: c.qrs + ' ms' });
  if (c.qtcF) tiles.push({ lbl: 'QTcF', val: c.qtcF + ' ms' });
  else if (c.qtcB) tiles.push({ lbl: 'QTc', val: c.qtcB + ' ms' });
  if (c.axis) tiles.push({ lbl: 'Axis', val: c.axis });
  if (c.stMm !== null && c.stMm !== undefined) tiles.push({ lbl: 'ST', val: (c.stMm >= 0 ? '+' : '') + c.stMm + ' mm' });
  if (!tiles.length || hideDiagnosis) return '';
  return '<div class="kpi-grid" dir="ltr">' + tiles.map(function(t) {
    return '<div class="kpi-tile"><div class="kpi-lbl">' + esc(t.lbl) + '</div><div class="kpi-val">' + esc(t.val) + '</div></div>';
  }).join('') + '</div>';
}

function renderStepCard(c) {
  var steps = c.steps || [];
  if (!steps.length) return '';
  var s = steps[Math.min(stepIdx, steps.length - 1)];
  var key = c.id + ':' + s.stepNumber;
  var pickedId = stepAnswers[key] || '';
  var isRev = mode === 'guided' ? Boolean(stepRevealed[key]) : examSubmitted;

  var dotsHtml = '<div class="step-dots">' + steps.map(function(st, i) {
    var sk = c.id + ':' + st.stepNumber;
    var pId = stepAnswers[sk];
    var rev = mode === 'guided' ? Boolean(stepRevealed[sk]) : examSubmitted;
    var cls = 'step-dot' + (i === stepIdx ? ' cur' : '');
    if (rev && pId && st.options && st.options.length) {
      var match = st.options.filter(function(o) { return o.id === pId; })[0];
      cls += match && match.isCorrect ? ' ok' : ' bad';
    } else if (rev) {
      cls += ' ok';
    }
    return '<button type="button" class="' + cls + '" onclick="stepIdx=' + i + ';render()">' + st.stepNumber + '</button>';
  }).join('') + '</div>';

  var optsHtml = '';
  if (s.options && s.options.length) {
    optsHtml = '<div class="opts">' + s.options.map(function(o) {
      var cls = 'opt-btn';
      if (isRev) {
        if (o.isCorrect) cls += ' correct';
        else if (pickedId === o.id) cls += ' wrong';
      } else if (pickedId === o.id) {
        cls += ' picked';
      }
      return '<button type="button" dir="auto" class="' + cls + '" onclick="pickStepOption(' + s.stepNumber + ',\\'' + esc(o.id) + '\\')">' +
        '<div>' + esc(o.label) + '</div>' +
        (o.detail ? '<div style="font-size:0.72rem;opacity:0.78;margin-top:0.12rem;">' + esc(o.detail) + '</div>' : '') +
      '</button>';
    }).join('') + '</div>';
  } else if (!isRev && mode === 'guided') {
    optsHtml = '<div style="margin:0.55rem 0;"><button type="button" class="btn btn-primary" onclick="revealStep(' + s.stepNumber + ')">إظهار نتيجة الخطوة</button></div>';
  }

  var rationaleHtml = '';
  if (isRev) {
    rationaleHtml = '<div class="rationale">' +
      '<div style="font-weight:900;color:#6ee7b7;margin-bottom:0.25rem;" dir="auto">✓ ' + esc(s.correctSummary) + '</div>' +
      (s.rationaleEn ? '<div dir="ltr" style="font-size:0.78rem;margin-bottom:0.2rem;">' + esc(s.rationaleEn) + '</div>' : '') +
      (s.rationaleAr ? '<div dir="rtl" style="font-size:0.78rem;color:#cbd5e1;">' + esc(s.rationaleAr) + '</div>' : '') +
    '</div>';
  }

  var examFooter = '';
  if (mode === 'exam') {
    if (!examSubmitted) {
      examFooter = '<div style="margin-top:0.65rem;text-align:center;"><button type="button" class="btn btn-primary" onclick="examSubmitted=true;render()">تصحيح اختبار الـ 7 خطوات</button></div>';
    } else {
      var gradedSteps = steps.filter(function(st) { return st.options && st.options.length; });
      var ok = 0;
      gradedSteps.forEach(function(st) {
        var p = stepAnswers[c.id + ':' + st.stepNumber];
        var m = st.options.filter(function(o) { return o.id === p; })[0];
        if (m && m.isCorrect) ok++;
      });
      var pct = gradedSteps.length ? Math.round((ok / gradedSteps.length) * 100) : 100;
      examFooter = '<div class="hy-box" style="text-align:center;"><strong>نتيجة اختبار OSCE: ' + pct + '% (' + ok + ' / ' + gradedSteps.length + ')</strong> — التشخيص: ' + esc(c.titleEn) + '</div>';
    }
  }

  return '<div class="card">' +
    dotsHtml +
    '<div class="step-head">' +
      '<div class="step-title">الخطوة ' + s.stepNumber + ': ' + esc(s.titleAr) + ' <span style="font-size:0.74rem;color:var(--muted);">(' + esc(s.titleEn) + ')</span></div>' +
      '<span class="lead-tag" dir="ltr">' + esc(s.lookAtLeads) + '</span>' +
    '</div>' +
    '<div dir="auto" style="font-size:0.84rem;font-weight:800;margin-bottom:0.3rem;">' + esc(s.questionEn) + '</div>' +
    (mode === 'guided' ? '<div class="rule-box"><div dir="rtl" style="font-weight:700;color:#bae6fd;">قاعدة الدكتور: ' + esc(s.doctorRuleAr) + '</div><div dir="ltr" style="font-size:0.73rem;color:var(--muted);margin-top:0.15rem;">' + esc(s.doctorRuleEn) + '</div></div>' : '') +
    optsHtml +
    rationaleHtml +
    examFooter +
    '<div class="nav-row">' +
      '<button type="button" class="btn" ' + (stepIdx <= 0 ? 'disabled' : '') + ' onclick="stepIdx--;render()">الخطوة السابقة</button>' +
      '<span style="font-size:0.74rem;color:var(--muted);font-weight:800;">' + (stepIdx + 1) + ' / ' + steps.length + '</span>' +
      '<button type="button" class="btn btn-primary" ' + (stepIdx >= steps.length - 1 ? 'disabled' : '') + ' onclick="stepIdx++;render()">الخطوة التالية</button>' +
    '</div>' +
  '</div>';
}

function renderFullReport(c) {
  var diffHtml = (c.differentials && c.differentials.length)
    ? '<div style="margin-top:0.55rem;font-size:0.78rem;color:#fde68a;"><strong>التشخيصات التفريقية:</strong> ' + c.differentials.map(esc).join(' • ') + '</div>'
    : '';
  var mgmtHtml = c.management
    ? '<div style="margin-top:0.5rem;font-size:0.78rem;color:#bae6fd;"><strong>التعامل السريري (Management):</strong> ' + esc(c.management) + '</div>'
    : '';
  var leadsHtml = (c.perLeadSummary && c.perLeadSummary.length)
    ? '<div class="lead-grid" dir="ltr">' + c.perLeadSummary.map(function(pl) {
        return '<div class="lead-item' + (pl.abnormal ? ' abn' : '') + '"><strong>' + esc(pl.lead) + ':</strong> ' + esc(pl.text) + '</div>';
      }).join('') + '</div>'
    : '';
  var structuredHtml = (c.structuredReportLines && c.structuredReportLines.length)
    ? '<ul class="report-list" dir="ltr">' + c.structuredReportLines.map(function(line) { return '<li>' + esc(line) + '</li>'; }).join('') + '</ul>'
    : '';
  var stepsSummaryHtml = (c.steps && c.steps.length)
    ? '<div style="margin-top:0.65rem;border-top:1px solid var(--border);padding-top:0.55rem;">' +
        '<div style="font-size:0.78rem;font-weight:900;color:var(--sky);margin-bottom:0.35rem;">ملخص خطوات الدكتور الـ 7:</div>' +
        c.steps.map(function(st) {
          return '<div style="font-size:0.76rem;margin-bottom:0.25rem;"><strong>' + st.stepNumber + '. ' + esc(st.titleAr) + ':</strong> <span dir="auto">' + esc(st.correctSummary) + '</span></div>';
        }).join('') +
      '</div>'
    : '';

  return '<div class="card">' +
    '<div style="font-size:1rem;font-weight:900;color:#6ee7b7;margin-bottom:0.45rem;" dir="auto">' + esc(c.titleEn) + (c.titleAr && c.titleAr !== c.titleEn ? ' — ' + esc(c.titleAr) : '') + '</div>' +
    renderKpis(c, false) +
    (c.explanationEn ? '<div dir="ltr" style="font-size:0.8rem;margin-bottom:0.35rem;">' + esc(c.explanationEn) + '</div>' : '') +
    (c.explanationAr ? '<div dir="rtl" style="font-size:0.8rem;color:#cbd5e1;margin-bottom:0.35rem;">' + esc(c.explanationAr) + '</div>' : '') +
    structuredHtml +
    diffHtml +
    mgmtHtml +
    leadsHtml +
    stepsSummaryHtml +
    ((c.highYieldAr || c.highYieldEn) ? '<div class="hy-box"><strong>★ نقطة امتحانية (High-Yield):</strong> ' + esc(c.highYieldAr || c.highYieldEn) + '</div>' : '') +
  '</div>';
}

function render() {
  var c = CASES[caseIdx];
  if (!c) return;
  var ctr = document.getElementById('caseCounter');
  if (ctr) ctr.textContent = (caseIdx + 1) + ' / ' + CASES.length;
  var hdr = document.getElementById('hdrTitle');
  if (hdr) hdr.textContent = (mode === 'exam' && !examSubmitted) ? 'OSCE Blind ECG' : (c.titleEn || c.titleAr || '${escapeHtml(deckTitle)}');

  var bodyHtml = renderEcgMedia(c);
  if (mode === 'report') {
    bodyHtml += renderFullReport(c);
  } else {
    bodyHtml += renderKpis(c, mode === 'exam' && !examSubmitted);
    bodyHtml += renderStepCard(c);
  }

  if (CASES.length > 1) {
    bodyHtml += '<div class="nav-row">' +
      '<button type="button" class="btn" ' + (caseIdx <= 0 ? 'disabled' : '') + ' onclick="caseIdx--;resetCaseState();render()">الحالة السابقة</button>' +
      '<span style="font-size:0.75rem;color:var(--muted);font-weight:800;">حالة ' + (caseIdx + 1) + ' من ' + CASES.length + '</span>' +
      '<button type="button" class="btn btn-primary" ' + (caseIdx >= CASES.length - 1 ? 'disabled' : '') + ' onclick="caseIdx++;resetCaseState();render()">الحالة التالية</button>' +
    '</div>';
  }

  document.getElementById('stage').innerHTML = bodyHtml;

  var svg = document.getElementById('ecgSvg');
  if (svg) {
    svg.onclick = function(ev) {
      var rect = svg.getBoundingClientRect();
      var xMm = ((ev.clientX - rect.left) / rect.width) * c.widthMm;
      if (Math.abs(xMm - pinA) < Math.abs(xMm - pinB)) pinA = xMm; else pinB = xMm;
      render();
    };
  }
}

render();
</script>
</body>
</html>`;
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
