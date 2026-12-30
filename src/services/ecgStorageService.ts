import {
  deleteLocalMediaRecord,
  getLocalMediaRecord,
  saveLocalMediaRecord
} from './mediaStorageService';
import {
  ECG_CONDITIONS,
  type EcgConditionId,
  type EcgLeadMorphologyOverride,
  type StandardLeadName
} from './ecgGeneratorService';

const VALID_ECG_CONDITION_IDS = new Set<string>(ECG_CONDITIONS.map((c) => c.id));

export interface SavedEcgCase {
  id: string;
  titleEn: string;
  titleAr: string;
  source: 'physiology_lab' | 'digitized_photo' | 'imported_json' | 'imported_xml' | 'custom';
  /** If linked to a procedural pattern, regenerates live interactive SVG */
  conditionId?: EcgConditionId;
  overrideHr?: number;
  /** If captured from an uploaded ECG strip image (inline or migrated to IndexedDB) */
  imageDataUrl?: string;
  /** IndexedDB media key for offloaded high-res ECG image (prevents localStorage 5MB overflow) */
  imageMediaKey?: string;
  /** Optional saved 7-step doctor reading breakdown (preserved in XML exports/imports) */
  sevenStepNotes?: Array<{
    stepNumber: number;
    titleEn: string;
    titleAr: string;
    summary: string;
    rationaleEn: string;
    rationaleAr: string;
  }>;
  digitizedSamplesMmY?: number[];
  digitizedWidthMm?: number;
  digitizedHeightMm?: number;
  digitizedLayout?: '12lead' | 'rhythm_ii';
  digitizedLeads?: Array<{ leadName: string; gridCol: number; gridRow: number; pathD: string }>;
  rPeaksMm?: number[];
  heartRateBpm?: number;
  prMs?: number;
  qrsMs?: number;
  qtcMs?: number;
  qtcFMs?: number;
  paperSpeedMmPerSec?: number;
  isRegular?: boolean;
  rrCvPercent?: number;
  axisLabel?: string;
  stDeviationMm?: number;
  /** Per-lead 12-lead morphology overrides + clinical findings (from Photo-to-12-Lead AI Twin) */
  perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
  differentialsEn?: string[];
  differentialsAr?: string[];
  managementEn?: string;
  managementAr?: string;
  explanationEn: string;
  explanationAr: string;
  highYieldEn?: string;
  highYieldAr: string;
  /** Manual review & Training Bank promotion workflow (imported/scanned cases stay quarantined until promoted) */
  verifiedByUser?: boolean;
  reviewedAt?: string;
  inTrainingBank?: boolean;
  bankTrackId?: string;
  bankTrackName?: string;
  createdAt: string;
}

export interface CustomEcgTrack {
  id: string;
  titleEn: string;
  shortLabel: string;
  createdAt: string;
}

export const ECG_CASES_STORAGE_KEY = 'umedt_ecg_case_bank_v1';
export const ECG_CASES_UPDATED_EVENT = 'umed:ecg-cases-updated';

/**
 * Built-in scientifically corrected Physiology Lab Starter Pack
 * (correcting tachycardia >100 / bradycardia <60 and LT 5th ICS V4–V6 placement).
 */
export const PHYSIOLOGY_LAB_STARTER_CASES: ReadonlyArray<SavedEcgCase> = [
  {
    id: 'physio-lab-01-nsr',
    titleEn: 'Normal Sinus Rhythm',
    titleAr: 'ملزمة الفسيولوجي #1 — النظم الجيبي الطبيعي',
    source: 'physiology_lab',
    conditionId: 'nsr',
    overrideHr: 75,
    heartRateBpm: 75,
    qrsMs: 88,
    explanationEn:
      'Description: Regular rhythm at 75 bpm (4 large boxes between R-R). Upright P wave precedes every narrow QRS; PR = 0.16 s (4 small boxes). Normal adult HR is 60–100 bpm.',
    explanationAr:
      'إيقاع جيبي منتظم بمعدل 75 نبضة/دقيقة (4 مربعات كبيرة بين R-R) مع موجة P طبيعية قبل كل QRS ومسافة PR طبيعية.',
    highYieldEn:
      'Normal adult HR is 60–100 bpm; Tachycardia > 100 bpm and Bradycardia < 60 bpm.',
    highYieldAr:
      'النطاق الطبيعي للنبض 60–100 نبضة/دقيقة؛ التسرع > 100 والبطء < 60 (تصحيح علمي للخطأ المطبعي في الملزمة).',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'physio-lab-02-tachy',
    titleEn: 'Sinus Tachycardia',
    titleAr: 'ملزمة الفسيولوجي #2 — تسرع القلب الجيبي',
    source: 'physiology_lab',
    conditionId: 'sinus_tachy',
    overrideHr: 125,
    heartRateBpm: 125,
    qrsMs: 86,
    explanationEn:
      'Description: Regular narrow-complex rhythm with R-R < 3 large boxes (HR ~125 bpm > 100 bpm) and upright sinus P wave before each QRS.',
    explanationAr:
      'تسرع جيبي منتظم بمعدل ~125 نبضة/دقيقة (أقل من 3 مربعات كبيرة بين موجتي R) مع بقاء موجة P قبل كل مركب.',
    highYieldEn:
      'Sinus tachycardia (HR > 100 bpm) is usually secondary — always treat the underlying cause (fever, hypovolemia, pain, anemia).',
    highYieldAr:
      'تسرع القلب الجيبي يعني HR > 100 نبضة/دقيقة؛ ابحث دائماً عن السبب (حمى، نقص سوائل، فقر دم، ألم).',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'physio-lab-03-brady',
    titleEn: 'Sinus Bradycardia',
    titleAr: 'ملزمة الفسيولوجي #3 — بطء القلب الجيبي',
    source: 'physiology_lab',
    conditionId: 'sinus_brady',
    overrideHr: 48,
    heartRateBpm: 48,
    qrsMs: 90,
    explanationEn:
      'Description: Regular rhythm with R-R > 5 large boxes (HR ~48 bpm < 60 bpm), normal upright P wave before every QRS, normal PR and QRS.',
    explanationAr:
      'بطء جيبي منتظم بمعدل ~48 نبضة/دقيقة (أكثر من 5 مربعات كبيرة بين R-R) مع موجة P وPR طبيعيتين.',
    highYieldEn:
      'Sinus bradycardia (HR < 60 bpm): observe asymptomatic athletes; treat symptomatic cases with IV Atropine 1 mg.',
    highYieldAr:
      'البطء الجيبي يعني HR < 60 نبضة/دقيقة؛ لا يحتاج علاجاً في الرياضيين بلا أعراض، ويُعالج بالأتربين عند وجود أعراض.',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'physio-lab-04-afib',
    titleEn: 'Atrial Fibrillation',
    titleAr: 'ملزمة الفسيولوجي #4 — الرجفان الأذيني',
    source: 'physiology_lab',
    conditionId: 'afib',
    overrideHr: 112,
    heartRateBpm: 112,
    qrsMs: 88,
    explanationEn:
      'Description: Irregularly irregular R-R intervals with absent P waves and fine fibrillatory f-waves on baseline.',
    explanationAr:
      'عدم انتظام مطلق في مسافات R-R مع غياب كامل لموجات P واهتزاز دقيق في خط الأساس.',
    highYieldEn:
      'Classic AFib hallmark: irregularly irregular R-R intervals with absent P waves and fibrillatory baseline.',
    highYieldAr:
      'العلامة الذهبية للرجفان الأذيني: عدم انتظام مطلق + غياب موجات P.',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'physio-lab-05-av1',
    titleEn: 'First-Degree AV Block',
    titleAr: 'ملزمة الفسيولوجي #5 — إحصار أذيني بطيني درجة أولى',
    source: 'physiology_lab',
    conditionId: 'av_block_1',
    overrideHr: 70,
    heartRateBpm: 70,
    qrsMs: 90,
    explanationEn:
      'Description: Fixed prolonged PR interval > 0.20 s (> 5 small boxes / 1 large box) with every P wave conducted to a QRS.',
    explanationAr:
      'تطاول ثابت في مسافة PR لأكثر من مربع كبير واحد (200 مللي ثانية) دون سقوط أي ضربة.',
    highYieldEn:
      'Upper normal PR limit is 0.20 s (1 large box / 200 ms); fixed prolongation with no dropped QRS = First-Degree AV Block.',
    highYieldAr:
      'الحد الأعلى الطبيعي لمسافة PR هو 0.20 ثانية (مربع كبير واحد)؛ أي تطاول ثابت فوقه = إحصار درجة أولى.',
    createdAt: '2026-01-01T00:00:00.000Z'
  },
  {
    id: 'physio-lab-06-stemi',
    titleEn: 'Acute Anterior STEMI',
    titleAr: 'ملزمة الفسيولوجي #6 — ارتفاع قطعة ST الحاد (STEMI)',
    source: 'physiology_lab',
    conditionId: 'stemi_anterior',
    overrideHr: 92,
    heartRateBpm: 92,
    qrsMs: 98,
    stDeviationMm: 3.4,
    explanationEn:
      'Description: Marked convex ST-segment elevation (>= 2 mm) above isoelectric baseline indicating acute transmural myocardial injury.',
    explanationAr:
      'ارتفاع محدب واضح في قطعة ST بمقدار >= 2 ملم يدل على احتشاء عضلي حاد يستدعي التدخل الفوري.',
    highYieldEn:
      'Precordial V4, V5, and V6 are all placed on the LEFT 5th intercostal space (LT 5th ICS); convex ST elevation >= 2 mm requires immediate reperfusion.',
    highYieldAr:
      'تذكّر الوضع الصحيح للأقطاب الصدرية V4 وV5 وV6: كلها على الجهة اليسرى في الفراغ الوربي الخامس (LT 5th ICS).',
    createdAt: '2026-01-01T00:00:00.000Z'
  }
];

export function loadSavedEcgCases(): SavedEcgCase[] {
  try {
    const raw = localStorage.getItem(ECG_CASES_STORAGE_KEY);
    const stored: SavedEcgCase[] = raw ? JSON.parse(raw) : [];
    const validStored = Array.isArray(stored) ? stored.filter((c) => c && c.id && c.titleEn) : [];
    const storedIds = new Set(validStored.map((c) => c.id));
    const merged = [
      ...validStored,
      ...PHYSIOLOGY_LAB_STARTER_CASES.filter((s) => !storedIds.has(s.id))
    ];
    return merged;
  } catch {
    return [...PHYSIOLOGY_LAB_STARTER_CASES];
  }
}

export function saveEcgCases(cases: SavedEcgCase[]): void {
  try {
    localStorage.setItem(ECG_CASES_STORAGE_KEY, JSON.stringify(cases));
    window.dispatchEvent(new Event(ECG_CASES_UPDATED_EVENT));
  } catch {
    // Ignore storage quota errors gracefully
  }
}

export function upsertEcgCase(item: SavedEcgCase): SavedEcgCase[] {
  const existing = loadSavedEcgCases();
  const idx = existing.findIndex((c) => c.id === item.id);
  const next = idx >= 0 ? existing.map((c, i) => (i === idx ? item : c)) : [item, ...existing];
  saveEcgCases(next);
  return next;
}

export function deleteEcgCase(id: string): SavedEcgCase[] {
  const next = loadSavedEcgCases().filter((c) => c.id !== id);
  saveEcgCases(next);
  return next;
}

const STANDARD_LEAD_KEYS: StandardLeadName[] = [
  'I',
  'II',
  'III',
  'aVR',
  'aVL',
  'aVF',
  'V1',
  'V2',
  'V3',
  'V4',
  'V5',
  'V6',
  'Rhythm II'
];

function sanitizePerLeadMap(
  rawObj: unknown
): Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> | undefined {
  if (!rawObj || typeof rawObj !== 'object') return undefined;
  const src = rawObj as Record<string, unknown>;
  const out: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>> = {};
  let count = 0;

  for (const key of STANDARD_LEAD_KEYS) {
    const entry =
      src[key] ??
      src[key.toLowerCase()] ??
      src[key.toUpperCase()];
    if (!entry || typeof entry !== 'object') continue;
    const e = entry as Record<string, unknown>;
    const item: EcgLeadMorphologyOverride = {};
    if (typeof e.stMm === 'number' && Number.isFinite(e.stMm)) item.stMm = e.stMm;
    if (typeof e.tScale === 'number' && Number.isFinite(e.tScale)) item.tScale = e.tScale;
    if (typeof e.qDepthMm === 'number' && Number.isFinite(e.qDepthMm)) item.qDepthMm = e.qDepthMm;
    if (typeof e.rScale === 'number' && Number.isFinite(e.rScale)) item.rScale = e.rScale;
    if (typeof e.sScale === 'number' && Number.isFinite(e.sScale)) item.sScale = e.sScale;
    if (typeof e.pPresent === 'boolean') item.pPresent = e.pPresent;
    if (typeof e.abnormal === 'boolean') item.abnormal = e.abnormal;
    if (typeof e.findingEn === 'string' && e.findingEn.trim()) item.findingEn = e.findingEn.trim();
    if (typeof e.findingAr === 'string' && e.findingAr.trim()) item.findingAr = e.findingAr.trim();
    if (Object.keys(item).length > 0) {
      out[key] = item;
      count += 1;
    }
  }
  return count > 0 ? out : undefined;
}

export function parseImportedEcgJson(rawJson: string): {
  cases: SavedEcgCase[];
  errors: string[];
} {
  const errors: string[] = [];
  const cases: SavedEcgCase[] = [];
  try {
    let cleaned = rawJson
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, '')
      .trim();

    // Strip any leading/trailing AI chatter (e.g. "Worked for 18s", "Here is the JSON:")
    const firstBrace = cleaned.indexOf('{');
    const firstBracket = cleaned.indexOf('[');
    const startIdx =
      firstBrace === -1
        ? firstBracket
        : firstBracket === -1
          ? firstBrace
          : Math.min(firstBrace, firstBracket);
    const lastBrace = cleaned.lastIndexOf('}');
    const lastBracket = cleaned.lastIndexOf(']');
    const endIdx = Math.max(lastBrace, lastBracket);
    if (startIdx !== -1 && endIdx > startIdx) {
      cleaned = cleaned.slice(startIdx, endIdx + 1);
    }

    // Repair mobile AI copy-paste Markdown escapes (\[ \] \{ \} \_) and trailing commas
    const repaired = cleaned
      .replace(/\\([\[\]\{\}_*])/g, '$1')
      .replace(/,(\s*[}\]])/g, '$1');

    let parsed: any;
    try {
      parsed = JSON.parse(cleaned);
    } catch {
      parsed = JSON.parse(repaired);
    }
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.cases)
        ? parsed.cases
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [parsed];

    list.forEach((raw: Record<string, unknown>, idx: number) => {
      const titleEn = String(
        raw?.titleEn || raw?.finalDiagnosisEn || raw?.diagnosisEn || raw?.nameEn || ''
      ).trim();
      const titleAr = String(
        raw?.titleAr || raw?.finalDiagnosisAr || raw?.diagnosisAr || raw?.nameAr || titleEn
      ).trim();
      if (!titleEn) {
        errors.push(`Item #${idx + 1} is missing titleEn or finalDiagnosisEn.`);
        return;
      }
      const perLeadOverrides = sanitizePerLeadMap(raw?.perLead ?? raw?.perLeadOverrides ?? raw?.leads);
      const differentialsEn = Array.isArray(raw?.differentialsEn)
        ? raw.differentialsEn.map((d) => String(d).trim()).filter(Boolean)
        : undefined;
      const differentialsAr = Array.isArray(raw?.differentialsAr)
        ? raw.differentialsAr.map((d) => String(d).trim()).filter(Boolean)
        : undefined;

      const rawCondId = raw?.conditionId ? String(raw.conditionId).trim() : '';
      let validatedCondId: EcgConditionId | undefined = undefined;
      if (rawCondId) {
        if (VALID_ECG_CONDITION_IDS.has(rawCondId)) {
          validatedCondId = rawCondId as EcgConditionId;
        } else {
          errors.push(`Item #${idx + 1} has unknown conditionId "${rawCondId}" — imported without template override.`);
        }
      }

      cases.push({
        id: String(raw?.id || `ecg-imp-${Date.now()}-${idx}`),
        titleEn,
        titleAr,
        source: 'imported_json',
        conditionId: validatedCondId,
        overrideHr: typeof raw?.heartRateBpm === 'number' ? raw.heartRateBpm : undefined,
        imageDataUrl: typeof raw?.imageDataUrl === 'string' ? raw.imageDataUrl : undefined,
        heartRateBpm: typeof raw?.heartRateBpm === 'number' ? raw.heartRateBpm : undefined,
        prMs: typeof raw?.prMs === 'number' ? raw.prMs : undefined,
        qrsMs: typeof raw?.qrsMs === 'number' ? raw.qrsMs : undefined,
        qtcMs: typeof raw?.qtcMs === 'number' ? raw.qtcMs : undefined,
        qtcFMs: typeof raw?.qtcFMs === 'number' ? raw.qtcFMs : undefined,
        paperSpeedMmPerSec: typeof raw?.paperSpeedMmPerSec === 'number' ? raw.paperSpeedMmPerSec : undefined,
        isRegular: typeof raw?.isRegular === 'boolean' ? raw.isRegular : undefined,
        rrCvPercent: typeof raw?.rrCvPercent === 'number' ? raw.rrCvPercent : undefined,
        axisLabel: typeof raw?.axisLabel === 'string' ? raw.axisLabel.trim() : undefined,
        stDeviationMm: typeof raw?.stDeviationMm === 'number' ? raw.stDeviationMm : undefined,
        perLeadOverrides,
        differentialsEn,
        differentialsAr,
        managementEn: typeof raw?.managementEn === 'string' ? raw.managementEn.trim() : undefined,
        managementAr: typeof raw?.managementAr === 'string' ? raw.managementAr.trim() : undefined,
        explanationEn: String(raw?.explanationEn || raw?.description || ''),
        explanationAr: String(raw?.explanationAr || ''),
        highYieldEn: String(raw?.highYieldEn || raw?.highYield || ''),
        highYieldAr: String(raw?.highYieldAr || raw?.highYield || ''),
        createdAt: new Date().toISOString()
      });
    });
  } catch (err) {
    errors.push(err instanceof Error ? err.message : 'Invalid JSON format');
  }
  return { cases, errors };
}

export function buildEcgAiPrompt(options: {
  mode?: 'topic_pack' | 'photo_twin';
  topic: string;
  count: number;
  difficulty: 'foundational' | 'clinical' | 'osce_hard';
  detailLevel?: 'standard' | 'consultant';
}): string {
  if (options.mode === 'photo_twin') {
    const imgCount = Math.max(1, options.count || 1);
    const depthNote =
      options.detailLevel === 'consultant'
        ? 'Consultant Cardiology depth: analyze every single lead (I, II, III, aVR, aVL, aVF, V1–V6) thoroughly, including subtle reciprocal changes, R-wave progression, Q-waves, T-wave polarity, axis, differentials, and immediate clinical management.'
        : 'Focused Clinical depth: accurately report all abnormal leads, primary intervals, final diagnosis, differentials, and key high-yield pearl.';
    const noteLine = options.topic.trim()
      ? `Clinical Context / User Focus: "${options.topic.trim()}"`
      : 'Clinical Context: Systematic 12-Lead ECG interpretation.';

    return `You are a board-certified Consultant Cardiologist & Clinical Electrocardiographer.
I am attaching ${imgCount} real 12-Lead ECG image(s) right below this prompt.
${noteLine}
Depth: ${depthNote}

TASK:
Perform a rigorous, medically accurate reading of EACH attached ECG image (${imgCount} total) and generate a single valid JSON object for direct import into the UMEDT 12-Lead Interactive ECG Simulator.
Do NOT merge images or invent raw pixel arrays — instead, express the exact clinical morphology of every lead (I, II, III, aVR, aVL, aVF, V1, V2, V3, V4, V5, V6) using the parametric perLead fields below so UMEDT reconstructs a faithful interactive 12-Lead ECG with per-lead findings and final diagnosis.

Return ONLY valid JSON matching this exact schema (no markdown commentary outside JSON):
{
  "cases": [
    {
      "id": "ecg-photo-twin-1",
      "titleEn": "Exact Final ECG Diagnosis in English",
      "titleAr": "التشخيص النهائي الدقيق بالعربية",
      "conditionId": "closest base engine from: nsr, sinus_tachy, sinus_brady, sinus_arrhythmia, afib, aflutter, svt, pac, vtach, vfib, torsades, pvc, av_block_1, av_block_2_mobitz1, av_block_2_mobitz2, av_block_3, rbbb, lbbb, wpw, stemi_anterior, stemi_inferior, pericarditis, hyperkalemia, hypokalemia",
      "heartRateBpm": 88,
      "prMs": 160,
      "qrsMs": 92,
      "qtcMs": 420,
      "axisLabel": "Normal Axis (+45 deg)",
      "stDeviationMm": 0,
      "perLead": {
        "I":   { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal morphology", "findingAr": "شكل طبيعي" },
        "II":  { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Upright sinus P wave", "findingAr": "موجة P جيبية طبيعية" },
        "III": { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "aVR": { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Expected negative polarity", "findingAr": "قطبية سالبة طبيعية" },
        "aVL": { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "aVF": { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V1":  { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal rS complex", "findingAr": "مركب rS طبيعي" },
        "V2":  { "stMm": 3.5, "tScale": 1.5, "qDepthMm": 0, "rScale": 0.4, "sScale": 1.0, "abnormal": true, "findingEn": "Convex ST elevation +3.5 mm with poor R progression", "findingAr": "ارتفاع ST محدّب +3.5 مم مع ضعف تدرّج موجة R" },
        "V3":  { "stMm": 3.0, "tScale": 1.4, "qDepthMm": 0, "rScale": 0.5, "sScale": 1.0, "abnormal": true, "findingEn": "Convex ST elevation +3.0 mm", "findingAr": "ارتفاع ST محدّب +3.0 مم" },
        "V4":  { "stMm": 2.0, "tScale": 1.2, "qDepthMm": 0, "rScale": 0.7, "sScale": 1.0, "abnormal": true, "findingEn": "ST elevation +2.0 mm", "findingAr": "ارتفاع ST بمقدار +2.0 مم" },
        "V5":  { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V6":  { "stMm": 0, "tScale": 1.0, "qDepthMm": 0, "rScale": 1.0, "sScale": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" }
      },
      "differentialsEn": ["Primary differential 1", "Primary differential 2"],
      "differentialsAr": ["التشخيص التفريقي الأول", "التشخيص التفريقي الثاني"],
      "explanationEn": "Systematic reading: 1. Rate & Rhythm 2. Axis 3. Intervals (PR/QRS/QTc) 4. Territorial ST-T & QRS changes 5. Final conclusion.",
      "explanationAr": "قراءة منهجية كاملة: 1. المعدل والإيقاع 2. المحور 3. الفترات 4. تغيرات الليدات المصابة والمقابلة 5. الخلاصة التشخيصية.",
      "managementAr": "أهم خطوة تدبير سريري فوري بالعربية.",
      "highYieldAr": "معلومة امتحانية ذهبية مركزة في سطر واحد بالعربية."
    }
  ]
}

Strict Medical & Parameter Rules:
- Produce exactly ${imgCount} item(s) in "cases" matching the order of attached images.
- stMm: ST deviation in mm (+ elevation, - depression, 0 isoelectric).
- tScale: 1.0 = normal upright T, -1.0 = inverted T, -1.5 = deep symmetric T inversion, 1.8 = hyperacute/peaked T, 0.2 = flattened T.
- qDepthMm: 0 if no pathologic Q wave, or positive mm depth (e.g. 2.5) if pathologic Q wave is present.
- rScale & sScale: 1.0 = normal height/depth; use <0.5 for poor R progression or low voltage, >1.5 for LVH/tall R or deep S.
- Mark "abnormal": true ONLY on leads that actually show a real abnormality in the attached ECG image.
- Never guess or fabricate findings not visible in the image; if a lead is cut off or unreadable, note that honestly in its findingEn/findingAr.`;
  }

  return `You are a senior Cardiology & Clinical Physiology educator.
Generate ${options.count} high-yield ECG training cases for the topic: "${options.topic || 'Core Clinical ECG & Arrhythmias'}" (Difficulty: ${options.difficulty}).

Return ONLY a valid JSON object matching this exact schema (no markdown commentary outside JSON):
{
  "cases": [
    {
      "id": "ecg-case-1",
      "titleEn": "Exact ECG Diagnosis in English",
      "titleAr": "التشخيص الدقيق بالعربية",
      "conditionId": "one of: nsr, sinus_tachy, sinus_brady, sinus_arrhythmia, afib, aflutter, svt, pac, vtach, vfib, torsades, pvc, av_block_1, av_block_2_mobitz1, av_block_2_mobitz2, av_block_3, rbbb, lbbb, wpw, stemi_anterior, stemi_inferior, pericarditis, hyperkalemia, hypokalemia",
      "heartRateBpm": 88,
      "prMs": 160,
      "qrsMs": 92,
      "qtcMs": 410,
      "axisLabel": "Normal Axis",
      "stDeviationMm": 0,
      "explanationEn": "Description: 1. Rate & regularity 2. P wave & PR 3. QRS & ST-T morphology 4. Management",
      "explanationAr": "شرح منظم ومختصر بالعربية يوضح سبب التشخيص وأهم علامات التخطيط.",
      "highYieldAr": "معلومة امتحانية ذهبية مركزة في سطر واحد بالعربية."
    }
  ]
}

Rules:
- Every heartRateBpm, qrsMs, and stDeviationMm must be medically accurate for the chosen conditionId.
- Normal HR is 60–100 bpm (Tachycardia > 100, Bradycardia < 60).
- Precordial leads V4–V6 are placed on the LEFT 5th intercostal space.`;
}


/**
 * Offloads heavy Base64 ECG photos to IndexedDB (via mediaStorageService) so
 * localStorage never hits its 5–10 MB quota when importing many ECG cases.
 */
export async function saveEcgCaseWithMediaAsync(item: SavedEcgCase): Promise<SavedEcgCase[]> {
  let toStore: SavedEcgCase = { ...item };
  if (toStore.imageDataUrl && toStore.imageDataUrl.startsWith('data:image/')) {
    const mediaKey = toStore.imageMediaKey || `ecg_img_${toStore.id}`;
    try {
      const mimeMatch = toStore.imageDataUrl.match(/^data:([^;]+);base64,/i);
      const mimeType = mimeMatch ? mimeMatch[1] : 'image/jpeg';
      const approxBytes = Math.round((toStore.imageDataUrl.length * 3) / 4);
      const saved = await saveLocalMediaRecord({
        id: mediaKey,
        topicId: 'ecg_case_bank',
        mediaType: 'image',
        fileName: `${toStore.titleEn || toStore.id}.jpg`,
        mimeType,
        sizeBytes: approxBytes,
        dataUrl: toStore.imageDataUrl,
        createdAt: toStore.createdAt || new Date().toISOString()
      });
      if (saved.success) {
        toStore = {
          ...toStore,
          imageMediaKey: mediaKey,
          imageDataUrl: undefined
        };
      }
    } catch {
      // Fallback: keep inline imageDataUrl if IndexedDB is unavailable
    }
  }
  return upsertEcgCase(toStore);
}

export async function resolveEcgCaseImageDataUrlAsync(
  item: SavedEcgCase
): Promise<string | undefined> {
  if (item.imageDataUrl && item.imageDataUrl.trim()) {
    return item.imageDataUrl;
  }
  if (!item.imageMediaKey) return undefined;
  try {
    const rec = await getLocalMediaRecord(item.imageMediaKey);
    return rec?.dataUrl || undefined;
  } catch {
    return undefined;
  }
}

export async function deleteEcgCaseWithMediaAsync(id: string): Promise<SavedEcgCase[]> {
  const existing = loadSavedEcgCases().find((c) => c.id === id);
  const next = deleteEcgCase(id);
  if (existing?.imageMediaKey) {
    try {
      await deleteLocalMediaRecord(existing.imageMediaKey);
    } catch {
      // ignore cleanup errors
    }
  }
  return next;
}

export const ECG_CUSTOM_TRACKS_KEY = 'umedt_ecg_custom_tracks_v1';

export function loadCustomEcgTracks(): CustomEcgTrack[] {
  try {
    const raw = window.localStorage.getItem(ECG_CUSTOM_TRACKS_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed.filter((t) => t && typeof t.id === 'string' && typeof t.titleEn === 'string');
  } catch {
    return [];
  }
}

export function addCustomEcgTrack(titleEn: string): CustomEcgTrack {
  const clean = titleEn.trim();
  const existing = loadCustomEcgTracks();
  const dup = existing.find((t) => t.titleEn.toLowerCase() === clean.toLowerCase());
  if (dup) return dup;
  const slug = clean.toLowerCase().replace(/[^a-z0-9\u0600-\u06ff]+/g, '_').replace(/^_|_$/g, '').slice(0, 24) || 'custom';
  const created: CustomEcgTrack = {
    id: `custom_${slug}_${Date.now().toString(36)}`,
    titleEn: clean,
    shortLabel: clean.slice(0, 14),
    createdAt: new Date().toISOString()
  };
  const next = [...existing, created];
  try {
    window.localStorage.setItem(ECG_CUSTOM_TRACKS_KEY, JSON.stringify(next));
  } catch {
    // ignore storage quota errors
  }
  return created;
}

export function updateEcgCaseReviewAndBank(
  id: string,
  patch: {
    verifiedByUser?: boolean;
    reviewedAt?: string;
    inTrainingBank?: boolean;
    bankTrackId?: string;
    bankTrackName?: string;
  }
): SavedEcgCase[] {
  const all = loadSavedEcgCases();
  const target = all.find((c) => c.id === id);
  if (!target) return all;
  const updated: SavedEcgCase = {
    ...target,
    ...patch
  };
  return upsertEcgCase(updated);
}
