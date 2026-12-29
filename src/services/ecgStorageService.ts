import type { EcgConditionId } from './ecgGeneratorService';

export interface SavedEcgCase {
  id: string;
  titleEn: string;
  titleAr: string;
  source: 'physiology_lab' | 'digitized_photo' | 'imported_json' | 'custom';
  /** If linked to a procedural pattern, regenerates live interactive SVG */
  conditionId?: EcgConditionId;
  overrideHr?: number;
  /** If captured from an uploaded ECG strip image */
  imageDataUrl?: string;
  digitizedSamplesMmY?: number[];
  digitizedWidthMm?: number;
  rPeaksMm?: number[];
  heartRateBpm?: number;
  qrsMs?: number;
  stDeviationMm?: number;
  explanationEn: string;
  explanationAr: string;
  highYieldEn?: string;
  highYieldAr: string;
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

export function parseImportedEcgJson(rawJson: string): {
  cases: SavedEcgCase[];
  errors: string[];
} {
  const errors: string[] = [];
  const cases: SavedEcgCase[] = [];
  try {
    const cleaned = rawJson
      .trim()
      .replace(/^```(?:json)?/i, '')
      .replace(/```$/, '')
      .trim();
    const parsed = JSON.parse(cleaned);
    const list = Array.isArray(parsed)
      ? parsed
      : Array.isArray(parsed?.cases)
        ? parsed.cases
        : Array.isArray(parsed?.items)
          ? parsed.items
          : [parsed];

    list.forEach((raw: Record<string, unknown>, idx: number) => {
      const titleEn = String(raw?.titleEn || raw?.diagnosisEn || raw?.nameEn || '').trim();
      const titleAr = String(raw?.titleAr || raw?.diagnosisAr || raw?.nameAr || titleEn).trim();
      if (!titleEn) {
        errors.push(`Item #${idx + 1} is missing titleEn or diagnosisEn.`);
        return;
      }
      cases.push({
        id: String(raw?.id || `ecg-imp-${Date.now()}-${idx}`),
        titleEn,
        titleAr,
        source: 'imported_json',
        conditionId: raw?.conditionId ? (String(raw.conditionId) as EcgConditionId) : undefined,
        overrideHr: typeof raw?.heartRateBpm === 'number' ? raw.heartRateBpm : undefined,
        imageDataUrl: typeof raw?.imageDataUrl === 'string' ? raw.imageDataUrl : undefined,
        heartRateBpm: typeof raw?.heartRateBpm === 'number' ? raw.heartRateBpm : undefined,
        qrsMs: typeof raw?.qrsMs === 'number' ? raw.qrsMs : undefined,
        stDeviationMm: typeof raw?.stDeviationMm === 'number' ? raw.stDeviationMm : undefined,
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
  topic: string;
  count: number;
  difficulty: 'foundational' | 'clinical' | 'osce_hard';
}): string {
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
      "qrsMs": 92,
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
