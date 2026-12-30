import {
  ECG_CONDITIONS,
  type EcgConditionId,
  type EcgLeadMorphologyOverride,
  type StandardLeadName
} from './ecgGeneratorService';
import { buildEcgGuidedSessionFromBankCase } from './ecgGuidedCoachService';
import type { SavedEcgCase } from './ecgStorageService';
import { loadPublicExportNoticeConfig } from './exportNoticeService';

const VALID_COND_IDS = new Set<string>(ECG_CONDITIONS.map((c) => c.id));

function escapeXml(value: string): string {
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function unescapeXml(value: string): string {
  return value
    .replace(/&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&gt;/g, '>')
    .replace(/&lt;/g, '<')
    .replace(/&amp;/g, '&');
}

function wrapCdata(value: string): string {
  // Safely escape any occurrence of ]]> inside CDATA
  return `<![CDATA[${value.replace(/\]\]>/g, ']]]]><![CDATA[>')}]]>`;
}

export interface EcgXmlSevenStepItem {
  stepNumber: number;
  titleEn: string;
  titleAr: string;
  summary: string;
  rationaleEn: string;
  rationaleAr: string;
}

export function synthesizeSevenStepsForSavedCase(savedCase: SavedEcgCase): EcgXmlSevenStepItem[] {
  if (savedCase.sevenStepNotes && savedCase.sevenStepNotes.length >= 7) {
    return savedCase.sevenStepNotes;
  }

  if (savedCase.conditionId && VALID_COND_IDS.has(savedCase.conditionId)) {
    const session = buildEcgGuidedSessionFromBankCase(savedCase);
    if (session) {
      return session.steps.map((st) => ({
        stepNumber: st.stepNumber,
        titleEn: st.titleEn,
        titleAr: st.titleAr,
        summary: st.correctSummary,
        rationaleEn: st.rationaleEn,
        rationaleAr: st.rationaleAr
      }));
    }
  }

  const speed = savedCase.paperSpeedMmPerSec ?? 25;
  const is50 = speed === 50;
  const smallBoxRule = is50 ? '3000/mm or 600/large box' : '1500/mm or 300/large box';
  const smallBoxNum = is50 ? '3000' : '1500';
  const hr = savedCase.heartRateBpm ?? 0;
  const isChaoticTitle = /vfib|ventricular\s+fibrillation|torsades|polymorphic\s+vt/i.test(`${savedCase.titleEn || ''} ${savedCase.conditionId || ''}`);
  const isIrregTitle = isChaoticTitle || /afib|atrial\s+fibrillation|irregular|multifocal|wenckebach/i.test(`${savedCase.titleEn || ''} ${savedCase.conditionId || ''}`);
  const regular = savedCase.isRegular != null ? savedCase.isRegular : !isIrregTitle;
  const pr = savedCase.prMs ?? 0;
  const qrs = savedCase.qrsMs ?? 0;
  const qtc = savedCase.qtcFMs ?? savedCase.qtcMs ?? 0;
  const axis = savedCase.axisLabel || 'Assess Lead I & aVF';
  const st = savedCase.stDeviationMm ?? 0;

  return [
    {
      stepNumber: 1,
      titleEn: 'Calibration & Technical Check',
      titleAr: 'المعايرة وفحص الأقطاب',
      summary: `${speed} mm/s paper speed, 10 mm/mV calibration`,
      rationaleEn: `Recorded at ${speed} mm/s. Confirm standard 10 mm/mV calibration pulse and negative aVR.`,
      rationaleAr: `سرعة الورقة ${speed} ملم/ثانية مع التأكد من المعايرة القياسية 10 ملم/مللي فولت وسلبية aVR.`
    },
    {
      stepNumber: 2,
      titleEn: 'Heart Rate & Formula',
      titleAr: 'حساب معدل القلب والمعادلة',
      summary: isChaoticTitle ? 'Unmeasurable / Chaotic (defibrillate immediately)' : (hr > 0 ? `~${hr} bpm (${regular ? smallBoxRule : '6-second rule'})` : 'Measure R-R on Rhythm II'),
      rationaleEn: hr > 0
        ? `Ventricular rate is ~${hr} bpm (${hr < 60 ? 'Bradycardia' : hr > 100 ? 'Tachycardia' : 'Normal 60–100 bpm'}).`
        : `Use ${smallBoxNum} ÷ small boxes for regular rhythms (${speed} mm/s) or beats in 6 seconds × 10 for irregular rhythms.`,
      rationaleAr: hr > 0
        ? `معدل النبض البطيني ≈ ${hr} نبضة/دقيقة.`
        : `احسب المعدل بقاعدة ${smallBoxNum} ÷ المربعات الصغيرة للمنتظم (${speed} ملم/ثانية)، أو قاعدة 6 ثوانٍ × 10 لغير المنتظم.`
    },
    {
      stepNumber: 3,
      titleEn: 'Rhythm & Regularity',
      titleAr: 'النظم والانتظام',
      summary: regular ? 'Regular R-R intervals' : 'Irregular R-R intervals',
      rationaleEn: regular
        ? 'R-R intervals are consistent across the rhythm strip.'
        : 'R-R intervals vary across the rhythm strip; evaluate for AFib, ectopy, or AV block.',
      rationaleAr: regular
        ? 'المسافات R-R منتظمة على شريط الإيقاع.'
        : 'المسافات R-R غير منتظمة؛ افحص وجود رجفان أذيني أو نبضات هاجرة أو إحصار.'
    },
    {
      stepNumber: 4,
      titleEn: 'P Wave & PR Interval',
      titleAr: 'الموجة P ومسافة PR',
      summary: pr > 0 ? `PR interval ≈ ${pr} ms` : 'Evaluate P-wave presence & PR (120–200 ms)',
      rationaleEn: pr > 0
        ? `Measured PR interval is ${pr} ms (normal 120–200 ms).`
        : 'Check Lead II for upright P waves preceding every QRS with a 1:1 relationship.',
      rationaleAr: pr > 0
        ? `مسافة PR المقاسة ≈ ${pr} مللي ثانية (الطبيعي 120–200 مللي ثانية).`
        : 'تفحص وجود موجة P موجبة في المسرى II قبل كل مركب QRS.'
    },
    {
      stepNumber: 5,
      titleEn: 'QRS Width & Electrical Axis',
      titleAr: 'عرض QRS والمحور الكهربائي',
      summary: `${qrs > 0 ? `QRS ≈ ${qrs} ms (${qrs >= 120 ? 'Wide' : 'Narrow'})` : 'Assess QRS width'} • ${axis}`,
      rationaleEn: `QRS duration ${qrs > 0 ? `${qrs} ms` : 'to be verified (< 120 ms normal)'}; electrical axis: ${axis}.`,
      rationaleAr: `عرض مركب QRS ${qrs > 0 ? `${qrs} مللي ثانية` : '(الطبيعي أقل من 120 مللي ثانية)'}، والمحور الكهربائي: ${axis}.`
    },
    {
      stepNumber: 6,
      titleEn: 'ST Segment, T Wave & QT',
      titleAr: 'قطعة ST وموجة T ومسافة QT',
      summary: `ST deviation ≈ ${st >= 0 ? `+${st.toFixed(1)}` : st.toFixed(1)} mm${qtc > 0 ? ` • QTc ≈ ${qtc} ms` : ''}`,
      rationaleEn: 'Compare the J-point against the TP baseline across contiguous anatomical territories and inspect T-wave morphology.',
      rationaleAr: 'قارن نقطة J بخط الأساس عبر المساري المتجاورة وتفحص شكل موجة T ومسافة QTc.'
    },
    {
      stepNumber: 7,
      titleEn: 'Final Clinical Diagnosis',
      titleAr: 'التشخيص النهائي وصياغة التقرير',
      summary: savedCase.titleEn,
      rationaleEn: savedCase.explanationEn || savedCase.titleEn,
      rationaleAr: savedCase.explanationAr || savedCase.titleAr || savedCase.titleEn
    }
  ];
}

/**
 * Builds a single self-contained XML file holding the complete ECG image (Base64),
 * waveform/measurements, per-lead findings, and full 7-step doctor reading breakdown.
 */
export function buildEcgCaseXml(
  savedCase: SavedEcgCase,
  resolvedImageDataUrl?: string
): string {
  const imageData = resolvedImageDataUrl || savedCase.imageDataUrl || '';
  const steps = synthesizeSevenStepsForSavedCase(savedCase);
  const pubNotice = loadPublicExportNoticeConfig();

  const lines: string[] = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    `<umedtEcgCase version="1.0" exportedAt="${escapeXml(new Date().toISOString())}">`,
    '  <metadata>',
    `    <id>${escapeXml(savedCase.id)}</id>`,
    `    <titleEn>${wrapCdata(savedCase.titleEn || '')}</titleEn>`,
    `    <titleAr>${wrapCdata(savedCase.titleAr || '')}</titleAr>`,
    `    <source>${escapeXml(savedCase.source)}</source>`,
    savedCase.conditionId ? `    <conditionId>${escapeXml(savedCase.conditionId)}</conditionId>` : '',
    savedCase.overrideHr != null ? `    <overrideHr>${savedCase.overrideHr}</overrideHr>` : '',
    `    <createdAt>${escapeXml(savedCase.createdAt || new Date().toISOString())}</createdAt>`,
    `    <educationalNotice>${wrapCdata(pubNotice.disclaimerEn)}</educationalNotice>`,
    `    <educationalNoticeAr>${wrapCdata(pubNotice.disclaimerAr)}</educationalNoticeAr>`,
    `    <attribution>${wrapCdata(pubNotice.attributionLine)}</attribution>`,
    '  </metadata>',
    '  <measurements>',
    savedCase.paperSpeedMmPerSec != null ? `    <paperSpeedMmPerSec>${savedCase.paperSpeedMmPerSec}</paperSpeedMmPerSec>` : '    <paperSpeedMmPerSec>25</paperSpeedMmPerSec>',
    savedCase.heartRateBpm != null ? `    <heartRateBpm>${savedCase.heartRateBpm}</heartRateBpm>` : '',
    savedCase.isRegular != null ? `    <isRegular>${savedCase.isRegular ? 'true' : 'false'}</isRegular>` : '',
    savedCase.rrCvPercent != null ? `    <rrCvPercent>${savedCase.rrCvPercent}</rrCvPercent>` : '',
    savedCase.prMs != null ? `    <prMs>${savedCase.prMs}</prMs>` : '',
    savedCase.qrsMs != null ? `    <qrsMs>${savedCase.qrsMs}</qrsMs>` : '',
    savedCase.qtcMs != null ? `    <qtcMs>${savedCase.qtcMs}</qtcMs>` : '',
    savedCase.qtcFMs != null ? `    <qtcFMs>${savedCase.qtcFMs}</qtcFMs>` : '',
    savedCase.axisLabel ? `    <axisLabel>${wrapCdata(savedCase.axisLabel)}</axisLabel>` : '',
    savedCase.stDeviationMm != null ? `    <stDeviationMm>${savedCase.stDeviationMm}</stDeviationMm>` : '',
    '  </measurements>',
    '  <media>',
    imageData ? `    <imageDataUrl>${wrapCdata(imageData)}</imageDataUrl>` : '    <imageDataUrl/>',
    savedCase.digitizedWidthMm != null ? `    <digitizedWidthMm>${savedCase.digitizedWidthMm}</digitizedWidthMm>` : '',
    savedCase.digitizedHeightMm != null ? `    <digitizedHeightMm>${savedCase.digitizedHeightMm}</digitizedHeightMm>` : '',
    savedCase.digitizedLayout ? `    <digitizedLayout>${escapeXml(savedCase.digitizedLayout)}</digitizedLayout>` : '',
    savedCase.rPeaksMm?.length ? `    <rPeaksMm>${savedCase.rPeaksMm.join(',')}</rPeaksMm>` : '',
    savedCase.digitizedSamplesMmY?.length
      ? `    <digitizedSamplesMmY>${savedCase.digitizedSamplesMmY.map((n) => Number(n.toFixed(3))).join(',')}</digitizedSamplesMmY>`
      : '',
    savedCase.digitizedLeads?.length
      ? `    <digitizedLeadsJson>${wrapCdata(JSON.stringify(savedCase.digitizedLeads))}</digitizedLeadsJson>`
      : '',
    savedCase.perLeadOverrides
      ? `    <perLeadOverridesJson>${wrapCdata(JSON.stringify(savedCase.perLeadOverrides))}</perLeadOverridesJson>`
      : '',
    '  </media>',
    '  <sevenStepGuide>',
    ...steps.flatMap((st) => [
      `    <step number="${st.stepNumber}">`,
      `      <titleEn>${wrapCdata(st.titleEn)}</titleEn>`,
      `      <titleAr>${wrapCdata(st.titleAr)}</titleAr>`,
      `      <summary>${wrapCdata(st.summary)}</summary>`,
      `      <rationaleEn>${wrapCdata(st.rationaleEn)}</rationaleEn>`,
      `      <rationaleAr>${wrapCdata(st.rationaleAr)}</rationaleAr>`,
      '    </step>'
    ]),
    '  </sevenStepGuide>',
    '  <clinicalNotes>',
    `    <explanationEn>${wrapCdata(savedCase.explanationEn || '')}</explanationEn>`,
    `    <explanationAr>${wrapCdata(savedCase.explanationAr || '')}</explanationAr>`,
    savedCase.highYieldEn ? `    <highYieldEn>${wrapCdata(savedCase.highYieldEn)}</highYieldEn>` : '',
    `    <highYieldAr>${wrapCdata(savedCase.highYieldAr || '')}</highYieldAr>`,
    savedCase.differentialsEn?.length
      ? `    <differentialsEn>${savedCase.differentialsEn.map((d) => `<item>${wrapCdata(d)}</item>`).join('')}</differentialsEn>`
      : '',
    savedCase.differentialsAr?.length
      ? `    <differentialsAr>${savedCase.differentialsAr.map((d) => `<item>${wrapCdata(d)}</item>`).join('')}</differentialsAr>`
      : '',
    savedCase.managementEn ? `    <managementEn>${wrapCdata(savedCase.managementEn)}</managementEn>` : '',
    savedCase.managementAr ? `    <managementAr>${wrapCdata(savedCase.managementAr)}</managementAr>` : '',
    '  </clinicalNotes>',
    '</umedtEcgCase>'
  ];

  return lines.filter(Boolean).join('\n');
}

function extractTagTextRegex(block: string, tag: string): string {
  const re = new RegExp(`<${tag}(?:\\s[^>]*)?>([\\s\\S]*?)<\\/${tag}>`, 'i');
  const m = block.match(re);
  if (!m) return '';
  const inner = m[1].trim();
  const cdata = inner.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
  if (cdata) {
    return cdata[1].replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>');
  }
  return unescapeXml(inner);
}

function parseSingleCaseXmlBlock(block: string, idx: number): SavedEcgCase | null {
  const num = (tag: string): number | undefined => {
    const raw = extractTagTextRegex(block, tag);
    if (!raw) return undefined;
    const n = Number(raw);
    return Number.isFinite(n) ? n : undefined;
  };

  const titleEn = extractTagTextRegex(block, 'titleEn').trim();
  const titleAr = extractTagTextRegex(block, 'titleAr').trim();
  if (!titleEn && !titleAr) return null;

  const rawCond = extractTagTextRegex(block, 'conditionId').trim();
  const conditionId = VALID_COND_IDS.has(rawCond) ? (rawCond as EcgConditionId) : undefined;

  const imageDataUrl = extractTagTextRegex(block, 'imageDataUrl').trim() || undefined;
  const rPeaksRaw = extractTagTextRegex(block, 'rPeaksMm').trim();
  const rPeaksMm = rPeaksRaw
    ? rPeaksRaw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
    : undefined;

  const samplesRaw = extractTagTextRegex(block, 'digitizedSamplesMmY').trim();
  const digitizedSamplesMmY = samplesRaw
    ? samplesRaw.split(',').map((s) => Number(s.trim())).filter((n) => Number.isFinite(n))
    : undefined;

  let perLeadOverrides: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> | undefined;
  const overridesRaw = extractTagTextRegex(block, 'perLeadOverridesJson').trim();
  if (overridesRaw) {
    try {
      perLeadOverrides = JSON.parse(overridesRaw);
    } catch {
      perLeadOverrides = undefined;
    }
  }

  let digitizedLeads: SavedEcgCase['digitizedLeads'];
  const leadsRaw = extractTagTextRegex(block, 'digitizedLeadsJson').trim();
  if (leadsRaw) {
    try {
      const parsedLeads = JSON.parse(leadsRaw);
      if (Array.isArray(parsedLeads) && parsedLeads.length > 0) {
        digitizedLeads = parsedLeads.filter(
          (l: any) => l && typeof l.leadName === 'string' && typeof l.pathD === 'string'
        );
      }
    } catch {
      digitizedLeads = undefined;
    }
  }

  const rawLayout = extractTagTextRegex(block, 'digitizedLayout').trim();
  const digitizedLayout: '12lead' | 'rhythm_ii' | undefined =
    rawLayout === '12lead' || rawLayout === 'rhythm_ii' ? rawLayout : undefined;

  // Parse 7-step guide notes
  const stepRegex = /<step\s+number="(\d+)"[^>]*>([\s\S]*?)<\/step>/gi;
  const sevenStepNotes: EcgXmlSevenStepItem[] = [];
  let sm: RegExpExecArray | null;
  while ((sm = stepRegex.exec(block)) !== null) {
    const stepNumber = Number(sm[1]);
    const body = sm[2];
    sevenStepNotes.push({
      stepNumber,
      titleEn: extractTagTextRegex(body, 'titleEn'),
      titleAr: extractTagTextRegex(body, 'titleAr'),
      summary: extractTagTextRegex(body, 'summary'),
      rationaleEn: extractTagTextRegex(body, 'rationaleEn'),
      rationaleAr: extractTagTextRegex(body, 'rationaleAr')
    });
  }

  const parseItems = (parentTag: string): string[] | undefined => {
    const parent = extractTagTextRegex(block, parentTag);
    if (!parent) return undefined;
    const items: string[] = [];
    const itemRe = /<item>([\s\S]*?)<\/item>/gi;
    let im: RegExpExecArray | null;
    while ((im = itemRe.exec(parent)) !== null) {
      const inner = im[1].trim();
      const cd = inner.match(/^<!\[CDATA\[([\s\S]*?)\]\]>$/);
      const val = cd ? cd[1].replace(/\]\]\]\]><!\[CDATA\[>/g, ']]>') : unescapeXml(inner);
      if (val.trim()) items.push(val.trim());
    }
    return items.length > 0 ? items : undefined;
  };

  const isRegRaw = extractTagTextRegex(block, 'isRegular').trim().toLowerCase();
  const isRegular = isRegRaw === 'true' ? true : isRegRaw === 'false' ? false : undefined;

  const origId = extractTagTextRegex(block, 'id').trim();

  return {
    id: origId && !origId.startsWith('physio-lab-') ? origId : `ecg-xml-${Date.now()}-${idx}`,
    titleEn: titleEn || titleAr,
    titleAr: titleAr || titleEn,
    source: 'imported_xml',
    conditionId,
    overrideHr: num('overrideHr'),
    imageDataUrl,
    digitizedWidthMm: num('digitizedWidthMm'),
    digitizedHeightMm: num('digitizedHeightMm'),
    digitizedLayout,
    digitizedLeads,
    rPeaksMm,
    digitizedSamplesMmY,
    paperSpeedMmPerSec: num('paperSpeedMmPerSec'),
    heartRateBpm: num('heartRateBpm'),
    isRegular,
    rrCvPercent: num('rrCvPercent'),
    prMs: num('prMs'),
    qrsMs: num('qrsMs'),
    qtcMs: num('qtcMs'),
    qtcFMs: num('qtcFMs'),
    axisLabel: extractTagTextRegex(block, 'axisLabel').trim() || undefined,
    stDeviationMm: num('stDeviationMm'),
    perLeadOverrides,
    sevenStepNotes: sevenStepNotes.length > 0 ? sevenStepNotes : undefined,
    differentialsEn: parseItems('differentialsEn'),
    differentialsAr: parseItems('differentialsAr'),
    managementEn: extractTagTextRegex(block, 'managementEn').trim() || undefined,
    managementAr: extractTagTextRegex(block, 'managementAr').trim() || undefined,
    explanationEn: extractTagTextRegex(block, 'explanationEn').trim(),
    explanationAr: extractTagTextRegex(block, 'explanationAr').trim(),
    highYieldEn: extractTagTextRegex(block, 'highYieldEn').trim() || undefined,
    highYieldAr: extractTagTextRegex(block, 'highYieldAr').trim(),
    createdAt: extractTagTextRegex(block, 'createdAt').trim() || new Date().toISOString()
  };
}

export function parseEcgCaseXml(rawXml: string): { cases: SavedEcgCase[]; errors: string[] } {
  const trimmed = (rawXml || '').trim();
  if (!trimmed || !trimmed.includes('<umedtEcgCase')) {
    return {
      cases: [],
      errors: ['Invalid ECG XML file: missing <umedtEcgCase> root element.']
    };
  }

  const caseBlocks = trimmed.match(/<umedtEcgCase\b[\s\S]*?<\/umedtEcgCase>/gi) || [];
  const cases: SavedEcgCase[] = [];
  const errors: string[] = [];

  caseBlocks.forEach((block, idx) => {
    const parsed = parseSingleCaseXmlBlock(block, idx);
    if (parsed) {
      cases.push(parsed);
    } else {
      errors.push(`ECG XML item #${idx + 1} is missing a valid title.`);
    }
  });

  if (cases.length === 0 && errors.length === 0) {
    errors.push('No valid ECG cases found in XML.');
  }

  return { cases, errors };
}
