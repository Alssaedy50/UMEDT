import { roundToTenthMm } from './ecgCanonicalStandardService';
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
  patientInfo?: string;
  uWaveNote?: string;
  /** Separate folder/pack grouping for imported files or syllabus bundles inside Imported tab */
  importGroupId?: string;
  importGroupName?: string;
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
    if (typeof e.stMm === 'number' && Number.isFinite(e.stMm)) item.stMm = roundToTenthMm(Math.max(-6, Math.min(8, e.stMm)));
    if (typeof e.tScale === 'number' && Number.isFinite(e.tScale)) item.tScale = e.tScale;
    if (typeof e.qDepthMm === 'number' && Number.isFinite(e.qDepthMm)) item.qDepthMm = roundToTenthMm(Math.max(0, Math.min(15, Math.abs(e.qDepthMm))));
    if (typeof e.rScale === 'number' && Number.isFinite(e.rScale)) item.rScale = e.rScale;
    if (typeof e.sScale === 'number' && Number.isFinite(e.sScale)) item.sScale = e.sScale;
    if (typeof e.pScale === 'number' && Number.isFinite(e.pScale)) {
      item.pScale = Math.max(-2.5, Math.min(3.0, e.pScale));
    }
    if (typeof e.pMm === 'number' && Number.isFinite(e.pMm)) {
      item.pMm = roundToTenthMm(Math.max(-6, Math.min(6, e.pMm)));
    }
    if (typeof e.rMm === 'number' && Number.isFinite(e.rMm)) {
      item.rMm = roundToTenthMm(Math.max(-35, Math.min(35, e.rMm)));
    }
    if (typeof e.sMm === 'number' && Number.isFinite(e.sMm)) {
      item.sMm = roundToTenthMm(Math.max(0, Math.min(35, Math.abs(e.sMm))));
    }
    if (typeof e.tMm === 'number' && Number.isFinite(e.tMm)) {
      item.tMm = roundToTenthMm(Math.max(-18, Math.min(22, e.tMm)));
    }
    if (typeof e.pNotched === 'boolean') item.pNotched = e.pNotched;
    if (typeof e.pacerSpike === 'boolean') item.pacerSpike = e.pacerSpike;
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

export function parseImportedEcgJson(
  rawJson: string,
  fallbackPackName?: string
): {
  cases: SavedEcgCase[];
  errors: string[];
  packName?: string;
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
    const detectedPackName = String(
      (!Array.isArray(parsed) && (parsed?.packName || parsed?.folderName || parsed?.syllabusName || parsed?.collectionName)) ||
        fallbackPackName ||
        ''
    ).trim();

    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.cases)
        ? parsed.cases
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [parsed];

    const sharedGroupName = detectedPackName || (list.length >= 2 ? `Imported Pack (${list.length})` : '');
    const sharedGroupId = sharedGroupName ? `pack-${Date.now()}` : undefined;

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

      const rawSteps = Array.isArray(raw?.sevenStepNotes) ? raw.sevenStepNotes : undefined;
      const sevenStepNotes = rawSteps
        ? rawSteps
            .map((st: any, sIdx: number) => ({
              stepNumber: Number(st?.stepNumber) || sIdx + 1,
              titleEn: String(st?.titleEn || `Step ${sIdx + 1}`).trim(),
              titleAr: String(st?.titleAr || st?.titleEn || '').trim(),
              summary: String(st?.summary || '').trim(),
              rationaleEn: String(st?.rationaleEn || st?.summary || '').trim(),
              rationaleAr: String(st?.rationaleAr || '').trim()
            }))
            .filter((st) => st.summary || st.rationaleEn)
        : undefined;

      const caseGroupName = String(raw?.importGroupName || sharedGroupName || '').trim() || undefined;
      const caseGroupId = String(raw?.importGroupId || (caseGroupName ? sharedGroupId : '') || '').trim() || undefined;
      const rawLayoutStr = String(raw?.layout || raw?.digitizedLayout || '').trim().toLowerCase();
      const digitizedLayout: '12lead' | 'rhythm_ii' | undefined =
        rawLayoutStr === 'rhythm_ii' || rawLayoutStr === 'single' || rawLayoutStr === 'single_lead' || rawLayoutStr === 'strip'
          ? 'rhythm_ii'
          : rawLayoutStr === '12lead' || rawLayoutStr === '12-lead'
            ? '12lead'
            : undefined;

      cases.push({
        id: String(raw?.id || `ecg-imp-${Date.now()}-${idx}`),
        titleEn,
        titleAr,
        source: 'imported_json',
        conditionId: validatedCondId,
        digitizedLayout,
        overrideHr: typeof raw?.heartRateBpm === 'number' ? raw.heartRateBpm : undefined,
        imageDataUrl: typeof raw?.imageDataUrl === 'string' ? raw.imageDataUrl : undefined,
        patientInfo: typeof raw?.patientInfo === 'string' ? raw.patientInfo.trim() : undefined,
        uWaveNote: typeof raw?.uWaveNote === 'string'
          ? raw.uWaveNote.trim()
          : typeof raw?.uWave === 'string'
            ? raw.uWave.trim()
            : undefined,
        sevenStepNotes: sevenStepNotes && sevenStepNotes.length > 0 ? sevenStepNotes : undefined,
        importGroupId: caseGroupId,
        importGroupName: caseGroupName,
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
  return { cases, errors, packName: cases[0]?.importGroupName };
}

export function buildEcgCaseJsonExport(cases: SavedEcgCase[], packName?: string): string {
  const payload = {
    packName: packName || (cases.length === 1 ? cases[0].titleEn : `UMEDT ECG Pack (${cases.length})`),
    exportedAt: new Date().toISOString(),
    cases: cases.map((c) => ({
      id: c.id,
      titleEn: c.titleEn,
      titleAr: c.titleAr,
      conditionId: c.conditionId,
      patientInfo: c.patientInfo,
      heartRateBpm: c.heartRateBpm || c.overrideHr,
      prMs: c.prMs,
      qrsMs: c.qrsMs,
      qtcMs: c.qtcMs,
      qtcFMs: c.qtcFMs,
      paperSpeedMmPerSec: c.paperSpeedMmPerSec || 25,
      isRegular: c.isRegular,
      axisLabel: c.axisLabel,
      stDeviationMm: c.stDeviationMm,
      uWaveNote: c.uWaveNote,
      perLead: c.perLeadOverrides,
      sevenStepNotes: c.sevenStepNotes,
      differentialsEn: c.differentialsEn,
      differentialsAr: c.differentialsAr,
      managementEn: c.managementEn,
      managementAr: c.managementAr,
      explanationEn: c.explanationEn,
      explanationAr: c.explanationAr,
      highYieldEn: c.highYieldEn,
      highYieldAr: c.highYieldAr
    }))
  };
  return JSON.stringify(payload, null, 2);
}

export function buildEcgAiPrompt(options: {
  source?: 'auto' | 'photos' | 'syllabus';
  count?: 'all' | number;
  detailLevel?: 'standard' | 'consultant';
  notes?: string;
  // Backward-compatible optional fields
  mode?: 'topic_pack' | 'photo_twin';
  topic?: string;
  difficulty?: 'foundational' | 'clinical' | 'osce_hard';
}): string {
  const source: 'auto' | 'photos' | 'syllabus' =
    options.source || (options.mode === 'photo_twin' ? 'photos' : options.mode === 'topic_pack' ? 'syllabus' : 'auto');
  const countVal = options.count ?? 'all';
  const countText =
    countVal === 'all'
      ? 'Extract and generate ALL ECG cases found in the attached photos/syllabus/notes without omitting any diagnosis or sub-cause (if there are more than 20 cases, tell me and output them cleanly in numbered batches of 15 so the JSON never truncates).'
      : `Generate exactly ${Math.max(1, Number(countVal) || 1)} ECG case(s).`;

  const sourceDirective =
    source === 'photos'
      ? 'INPUT SOURCE: Attached real 12-Lead ECG image(s). Read every visible lead (I, II, III, aVR, aVL, aVF, V1–V6) accurately without guessing unseen findings.'
      : source === 'syllabus'
        ? 'INPUT SOURCE: Attached lecture manual, syllabus, whiteboard notes, or diagnosis list. Cover every diagnosis, sub-cause, and clinical distinction mentioned in the material.'
        : 'INPUT SOURCE: Auto-detect from what I attach below (ECG photos, syllabus/PDF manual, whiteboard photos, or text list). If ECG photos are attached, reconstruct their exact 12-lead morphology; if a syllabus/manual is attached, cover all diagnoses and sub-causes systematically.';

  const depthDirective =
    options.detailLevel === 'consultant'
      ? 'DEPTH: Consultant Cardiology — full 12-lead perLead morphology, subtle reciprocal changes, differentials, immediate management, and high-yield exam pearls.'
      : 'DEPTH: Clear Clinical & OSCE — accurate intervals, key abnormal leads, concise 7-step teaching breakdown, and exam-ready pearls.';

  const customNotes = (options.notes || options.topic || '').trim();
  const notesLine = customNotes ? `CUSTOM NOTES / FOCUS: "${customNotes}"` : 'CUSTOM NOTES / FOCUS: Standard 12-Lead systematic CVS practical reading.';

  return `You are a board-certified Consultant Cardiologist & Clinical Electrocardiography Educator.
${sourceDirective}
${countText}
${depthDirective}
${notesLine}

TASK:
Return ONLY ONE valid JSON object (no markdown commentary outside JSON) for direct import into UMEDT ECG Lab.
Every imported case will power Learn (ordered 7-step walkthrough), Train (interactive step-by-step practice with rationale), Exam (blind OSCE), and the 12-Point CVS Practical Report.

Exact JSON Schema:
{
  "packName": "Short folder name for this file/syllabus (e.g. Dr. Tahani CVS Practical)",
  "cases": [
    {
      "id": "ecg-case-1",
      "titleEn": "Exact Final ECG Diagnosis in English",
      "titleAr": "التشخيص النهائي الدقيق بالعربية",
      "patientInfo": "Age, Sex, Key Clinical Vignette (or Not provided)",
      "conditionId": "closest base engine from: nsr, sinus_tachy, sinus_brady, sinus_arrhythmia, afib, aflutter, svt, pac, vtach, vfib, torsades, pvc, av_block_1, av_block_2_mobitz1, av_block_2_mobitz2, av_block_3, rbbb, lbbb, wpw, stemi_anterior, stemi_inferior, pericarditis, hyperkalemia, hypokalemia",
      "heartRateBpm": 75,
      "prMs": 160,
      "qrsMs": 88,
      "qtcMs": 410,
      "qtcFMs": 410,
      "paperSpeedMmPerSec": 25,
      "isRegular": true,
      "axisLabel": "Normal Axis (-30 to +90 deg)",
      "stDeviationMm": 0,
      "layout": "12lead",
      "uWaveNote": "Absent (normal) — or Present in V2-V4 (Hypokalemia / Hypomagnesemia / Bradycardia)",
      "perLead": {
        "I":   { "pMm": 1.0, "qDepthMm": 0.5, "rMm": 8.0, "sMm": 1.0, "stMm": 0, "tMm": 2.5, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "II":  { "pMm": 1.5, "qDepthMm": 1.0, "rMm": 11.0, "sMm": 1.5, "stMm": 0, "tMm": 3.0, "abnormal": false, "findingEn": "Upright sinus P", "findingAr": "موجة P طبيعية" },
        "III": { "pMm": 0.5, "qDepthMm": 0.5, "rMm": 4.0, "sMm": 1.0, "stMm": 0, "tMm": 1.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "aVR": { "pMm": -1.2, "qDepthMm": 0, "rMm": 0.5, "sMm": 9.5, "stMm": 0, "tMm": -2.5, "abnormal": false, "findingEn": "Expected negative", "findingAr": "سلبي طبيعي" },
        "aVL": { "pMm": 0.4, "qDepthMm": 0, "rMm": 3.0, "sMm": 0.5, "stMm": 0, "tMm": 0.8, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "aVF": { "pMm": 1.0, "qDepthMm": 0.5, "rMm": 7.5, "sMm": 1.0, "stMm": 0, "tMm": 2.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V1":  { "pMm": 0.6, "qDepthMm": 0, "rMm": 2.0, "sMm": 10.0, "stMm": 0, "tMm": -0.5, "abnormal": false, "findingEn": "Normal rS", "findingAr": "طبيعي" },
        "V2":  { "pMm": 0.7, "qDepthMm": 0, "rMm": 4.5, "sMm": 11.0, "stMm": 0, "tMm": 2.5, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V3":  { "pMm": 0.8, "qDepthMm": 0, "rMm": 9.0, "sMm": 8.0, "stMm": 0, "tMm": 3.5, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V4":  { "pMm": 1.0, "qDepthMm": 0.5, "rMm": 13.0, "sMm": 3.5, "stMm": 0, "tMm": 3.5, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V5":  { "pMm": 1.0, "qDepthMm": 0.5, "rMm": 13.5, "sMm": 1.5, "stMm": 0, "tMm": 3.0, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" },
        "V6":  { "pMm": 1.0, "qDepthMm": 0.5, "rMm": 11.0, "sMm": 0.5, "stMm": 0, "tMm": 2.5, "abnormal": false, "findingEn": "Normal", "findingAr": "طبيعي" }
      },
      "sevenStepNotes": [
        { "stepNumber": 1, "titleEn": "Calibration & Speed", "titleAr": "المعايرة والسرعة", "summary": "Good calibration (10 mm/mV, 25 mm/s)", "rationaleEn": "Standard 10 mm pulse and 25 mm/s paper speed.", "rationaleAr": "معايرة قياسية 10 مم/ملي فولت وسرعة 25 مم/ث." },
        { "stepNumber": 2, "titleEn": "Heart Rate", "titleAr": "معدل النبض", "summary": "75 bpm (Normal 60-100)", "rationaleEn": "300 / 4 large boxes = 75 bpm.", "rationaleAr": "300 ÷ 4 مربعات كبيرة = 75 نبضة/دقيقة." },
        { "stepNumber": 3, "titleEn": "Rhythm Regularity", "titleAr": "انتظام الإيقاع", "summary": "Regular R-R intervals", "rationaleEn": "Constant R-R spacing across Lead II rhythm strip.", "rationaleAr": "مسافات R-R متساوية على شريط Lead II." },
        { "stepNumber": 4, "titleEn": "P Wave & PR Interval", "titleAr": "موجة P وفترة PR", "summary": "Normal upright P • PR 160 ms", "rationaleEn": "One upright P before every QRS in II with normal PR (120-200 ms).", "rationaleAr": "موجة P طبيعية قبل كل QRS وفترة PR طبيعية." },
        { "stepNumber": 5, "titleEn": "QRS & Electrical Axis", "titleAr": "مركب QRS والمحور", "summary": "Narrow QRS (88 ms) • Normal Axis", "rationaleEn": "QRS < 120 ms; positive in Lead I and aVF.", "rationaleAr": "مركب QRS ضيق والمحور طبيعي." },
        { "stepNumber": 6, "titleEn": "ST Segment, T & U Wave", "titleAr": "قطعة ST وموجة T و U", "summary": "Isoelectric ST • Normal T • No U wave", "rationaleEn": "No ST shift, normal upright T waves, absent U wave.", "rationaleAr": "لا يوجد ارتفاع أو انخفاض في ST ولا توجد موجة U." },
        { "stepNumber": 7, "titleEn": "Final Diagnosis", "titleAr": "التشخيص النهائي", "summary": "Exact Final Diagnosis + Key Sub-causes", "rationaleEn": "Concise 1-2 sentence synthesis linking ECG signs to diagnosis and causes.", "rationaleAr": "خلاصة مركزة تربط العلامات بالتشخيص والأسباب." }
      ],
      "differentialsEn": ["Differential 1", "Differential 2"],
      "differentialsAr": ["التفريقي الأول", "التفريقي الثاني"],
      "explanationEn": "Concise systematic synthesis including sub-causes.",
      "explanationAr": "شرح منظم ومختصر يتضمن الأسباب الفرعية.",
      "managementAr": "أهم خطوة تدبير سريري فوري بالعربية.",
      "highYieldEn": "One-line exam pearl in English.",
      "highYieldAr": "معلومة امتحانية ذهبية في سطر واحد بالعربية."
    }
  ]
}

Strict Medical Rules:
- Normal adult HR is 60-100 bpm (Bradycardia < 60, Tachycardia > 100); heartRateBpm must match the diagnosis.
- Provide qtcFMs (Fridericia QTc = QT / RR^(1/3)) and paperSpeedMmPerSec (25 or 50 mm/s).
- EXACT 0.1 mm PHOTO-TO-SIMULATION STANDARD (1 small box = 1.0 mm at 10 mm/mV; measure to 0.1 mm precision e.g. 3.5, 11.5, -0.8): Measure ACTUAL wave heights directly from the attached ECG photo for EACH lead instead of copying defaults:
  * pMm: signed P-wave height in mm (+ upright, - inverted e.g. aVR, 0 absent)
  * qDepthMm: Q-wave depth in mm (0 if absent, >0 downward)
  * rMm: R-wave height in mm (0 if QS complex, + upward; capture low limb voltage vs tall precordials accurately)
  * sMm: S-wave depth in mm (0 if absent, >0 downward — e.g. deep S in V2-V4 or dominant negative QRS in aVR)
  * stMm: signed ST shift at J-point in mm (+ elevation, - depression, 0 isoelectric)
  * tMm: signed T-wave height in mm (+ upright, - inverted e.g. aVR or strain, ~0.3 if flattened)
- Always include all 7 items in sevenStepNotes so Learn, Train, and Exam modes display complete step-by-step explanations.`;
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
