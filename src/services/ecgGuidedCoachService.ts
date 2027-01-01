import { extractCanonicalFingerprintFromStrip } from './ecgCanonicalStandardService';
import {
  ECG_CONDITIONS,
  generateEcgStrip,
  resolveEffectivePerLeadOverrides,
  type EcgConditionDefinition,
  type EcgConditionId,
  type EcgGeneratedStrip,
  type EcgLeadMorphologyOverride,
  type StandardLeadName
} from './ecgGeneratorService';
import type { SavedEcgCase } from './ecgStorageService';
import type { Top100EcgCase } from '../data/ecgTop100Atlas';

export type EcgCoachMode = 'learn' | 'guided' | 'exam';

export type EcgStepKey =
  | 'calibration'
  | 'rate'
  | 'rhythm'
  | 'p_pr'
  | 'qrs_axis'
  | 'st_t_qt'
  | 'diagnosis';

export interface EcgStepOption {
  id: string;
  label: string;
  detail?: string;
  isCorrect: boolean;
}

export interface EcgGuidedStep {
  stepNumber: number;
  key: EcgStepKey;
  titleEn: string;
  titleAr: string;
  lookAtLeads: string;
  needsCalipers: boolean;
  questionEn: string;
  doctorRuleEn: string;
  doctorRuleAr: string;
  options: EcgStepOption[];
  correctSummary: string;
  rationaleEn: string;
  rationaleAr: string;
}

export interface EcgGuidedSession {
  id: string;
  strip: EcgGeneratedStrip;
  sourceLabel: string;
  patientInfo?: string;
  atlasCaseId?: string;
  atlasTitleEn?: string;
  actionTag?: string;
  steps: EcgGuidedStep[];
  structuredReportLines: string[];
  highYieldPearlEn: string;
  highYieldPearlAr: string;
}

function deterministicShuffle<T>(items: T[], seed: number): T[] {
  const arr = [...items];
  let s = Math.abs(Math.floor(seed)) || 1337;
  for (let i = arr.length - 1; i > 0; i--) {
    s = (s * 1664525 + 1013904223) % 4294967296;
    const j = s % (i + 1);
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}


const EXAM_SPOILER_REGEX = /\b(stemi|nstemi|afib|aflutter|atrial\s+fib|atrial\s+flutter|lbbb|rbbb|wpw|wolff|vtach|vfib|ventricular\s+(?:tach|fib)|torsades|hyperkalemia|hypokalemia|pericarditis|mobitz|wenckebach|av\s+block|heart\s+block|brugada|wellens|pacemaker|asystole|svt|pvc|pac|lvh|rvh|long\s+qt|sinus\s+brady|sinus\s+tachy|nsr)\b/i;

export function maskSpoilerPatientInfo(patientInfo?: string, titleEn?: string): string {
  const raw = (patientInfo || '').trim();
  if (!raw) return 'Blinded Exam Case — Interpret from 12-Lead Tracing';
  if (EXAM_SPOILER_REGEX.test(raw)) {
    return 'Blinded Exam Case — Interpret from 12-Lead Tracing';
  }
  const titleCore = (titleEn || '').trim().toLowerCase();
  if (titleCore.length >= 4 && raw.toLowerCase().includes(titleCore)) {
    return 'Blinded Exam Case — Interpret from 12-Lead Tracing';
  }
  return raw;
}

function classifyHrCategory(hr: number, condId: EcgConditionId): {
  label: string;
  rangeNote: string;
} {
  if (condId === 'vfib' || condId === 'torsades') {
    return {
      label: 'Unmeasurable / Chaotic (> 250 bpm)',
      rangeNote: 'No discernible QRS complexes to count'
    };
  }
  if (hr < 60) {
    return { label: 'Bradycardia (< 60 bpm)', rangeNote: 'Slow ventricular rate' };
  }
  if (hr <= 100) {
    return { label: 'Normal Rate (60–100 bpm)', rangeNote: 'Physiological adult resting range' };
  }
  return { label: 'Tachycardia (> 100 bpm)', rangeNote: 'Elevated ventricular rate' };
}

function buildStep1Calibration(strip: EcgGeneratedStrip): EcgGuidedStep {
  const speed = strip.paperSpeedMmPerSec ?? 25;
  const isStandard = speed === 25;
  const correctLabel = isStandard
    ? 'Standard 25 mm/s & 10 mm/mV (1 small box = 0.04 s; aVR negative)'
    : `Non-standard ${speed} mm/s paper speed (adjust rate formula accordingly)`;

  const options: EcgStepOption[] = deterministicShuffle(
    [
      {
        id: 'cal-std',
        label: 'Standard 25 mm/s & 10 mm/mV (1 small box = 0.04 s; aVR negative)',
        detail: '2 large boxes calibration pulse = 1.0 mV; normal limb lead placement',
        isCorrect: isStandard
      },
      {
        id: 'cal-50',
        label: 'Double speed 50 mm/s & 10 mm/mV (1 small box = 0.02 s)',
        detail: 'Waves appear twice as wide; standard 300/RR would halve the true HR',
        isCorrect: speed === 50
      },
      {
        id: 'cal-half-gain',
        label: 'Half-gain calibration 25 mm/s & 5 mm/mV (1 large box = 1.0 mV)',
        detail: 'Amplitudes appear halved — must double voltage measurements',
        isCorrect: false
      },
      {
        id: 'cal-lead-reversal',
        label: 'LA–RA Limb Lead Reversal (positive P & QRS in aVR, inverted in Lead I)',
        detail: 'Technical artifact requiring repeat ECG before interpretation',
        isCorrect: false
      }
    ],
    strip.seed + 11
  );

  return {
    stepNumber: 1,
    key: 'calibration',
    titleEn: 'Calibration & Technical Check',
    titleAr: '1. ما حالة المعايرة وسرعة الورق؟',
    lookAtLeads: 'Calibration Pulse & aVR',
    needsCalipers: false,
    questionEn: '1. What is the calibration & paper speed?',
    doctorRuleEn:
      'Always verify 25 mm/s (1 small box = 0.04 s, 1 large box = 0.20 s), 10 mm/mV (2 large boxes tall), and negative P/QRS in aVR before reading any wave.',
    doctorRuleAr:
      'تحقق دائماً من سرعة الورقة (25 ملم/ثانية) والمعايرة (10 ملم/مللي فولت = مربعين كبيرين) وسلبية aVR قبل قراءة أي موجة.',
    options,
    correctSummary: correctLabel,
    rationaleEn: isStandard
      ? 'This 12-lead ECG is recorded at standard hospital calibration (25 mm/s, 10 mm/mV) with proper lead placement (aVR predominantly negative). Every 1 mm horizontally = 40 ms (0.04 s) and 5 mm (1 large box) = 200 ms (0.20 s).'
      : `This 12-lead ECG is recorded at double paper speed (${speed} mm/s, 10 mm/mV). Every 1 mm horizontally = 20 ms (0.02 s) and 5 mm (1 large box) = 100 ms (0.10 s) — use 3000 ÷ mm (or 600 ÷ large boxes) for regular HR.`,
    rationaleAr: isStandard
      ? 'التخطيط مضبوط على المعايرة القياسية (25 ملم/ثانية و10 ملم/مللي فولت) مع توصيل صحيح للأقطاب. كل مربع صغير أفقياً = 40 مللي ثانية، والمربع الكبير = 200 مللي ثانية.'
      : `التخطيط مسجّل بسرعة مضاعفة (${speed} ملم/ثانية و10 ملم/مللي فولت). كل مربع صغير أفقياً = 20 مللي ثانية والمربع الكبير = 100 مللي ثانية — استخدم قاعدة 3000 ÷ المربعات الصغيرة.`
  };
}

function buildStep2Rate(strip: EcgGeneratedStrip): EcgGuidedStep {
  const cond = strip.condition;
  const hr = strip.heartRateBpm;
  const cat = classifyHrCategory(hr, cond.id);
  const largeBoxes = Number((strip.rrMmAvg / 5).toFixed(1));
  const isIrregular = !cond.regular;

  const speed = strip.paperSpeedMmPerSec ?? 25;
  const is50 = speed === 50;
  const smallNum = is50 ? 3000 : 1500;
  const largeNum = is50 ? 600 : 300;
  const sixSecBoxes = is50 ? 60 : 30;

  if (cond.id === 'vfib' || cond.id === 'torsades') {
    const options: EcgStepOption[] = deterministicShuffle(
      [
        {
          id: 'rate-vfib',
          label: 'Unmeasurable — Chaotic baseline (> 250/min, no QRS)',
          detail: 'Do not apply 300/R-R rule when no organized QRS exists',
          isCorrect: true
        },
        {
          id: 'rate-reg-norm',
          label: 'Regular ~75 bpm using 300 ÷ 4 large boxes',
          detail: 'Requires organized, regularly spaced R waves',
          isCorrect: false
        },
        {
          id: 'rate-irreg-80',
          label: 'Irregular ~80 bpm using 6-second strip × 10',
          detail: 'Used for organized irregular rhythms such as AFib',
          isCorrect: false
        },
        {
          id: 'rate-brady',
          label: 'Bradycardia ~40 bpm using 1500 ÷ small boxes',
          detail: 'Used for slow regular rhythms such as complete heart block',
          isCorrect: false
        }
      ],
      strip.seed + 23
    );

    return {
      stepNumber: 2,
      key: 'rate',
      titleEn: 'Heart Rate & Formula',
      titleAr: '2. ما معدل نبض القلب؟',
      lookAtLeads: 'Rhythm II Strip',
      needsCalipers: false,
      questionEn: '2. What is the heart rate?',
      doctorRuleEn:
        'Regular rhythm → 1500 ÷ small boxes (or 300 ÷ large boxes). Irregular rhythm → Count QRS in 6 seconds (30 large boxes) × 10. Chaotic VFib → Unmeasurable.',
      doctorRuleAr:
        'للنظم المنتظم: 1500 ÷ المربعات الصغيرة (أو 300 ÷ الكبيرة). لغير المنتظم: عدد النبضات في 6 ثوانٍ × 10. وفي الرجفان البطيني لا يمكن القياس لغياب QRS.',
      options,
      correctSummary: cond.id === 'torsades' ? 'Unmeasurable — Polymorphic twisting ventricular rhythm (Torsades)' : 'Unmeasurable — Chaotic fibrillatory waves (VFib)',
      rationaleEn:
        'Ventricular fibrillation produces completely chaotic, disorganized electrical oscillations with zero identifiable QRS complexes, making a ventricular rate unmeasurable — immediate defibrillation is required.',
      rationaleAr:
        'الرجفان البطيني يعطي تذبذباً عشوائياً بلا مركبات QRS واضحة، لذلك لا يُقاس له معدل نبض منتظم ويُعد حالة طارئة تستوجب الصدمة الكهربائية الفورية.'
    };
  }

  const validMethodLabel = isIrregular
    ? `~${hr} bpm — ${cat.label} (6-sec rule: beats × 10)`
    : `~${hr} bpm — ${cat.label} (${smallNum} ÷ ${strip.rrMmAvg} mm or ${largeNum} ÷ ${largeBoxes} large boxes)`;

  // Build 3 medically distinct, non-overlapping distractors (testing BOTH math AND formula rule!)
  const wrongFormulaSameHr = isIrregular
    ? `~${hr} bpm — single R-R formula (${largeNum} ÷ large boxes)`
    : `~${hr} bpm — 6-second irregular strip estimate (beats × 10)`;

  const altHr1 = hr < 60 ? hr + 35 : hr > 110 ? Math.max(55, hr - 45) : hr + 42;
  const altCat1 = classifyHrCategory(altHr1, cond.id);
  const altHr2 = hr < 65 ? Math.max(28, hr - 18) : Math.max(42, hr - 32);
  const altCat2 = classifyHrCategory(altHr2, cond.id);

  const options: EcgStepOption[] = deterministicShuffle(
    [
      {
        id: 'rate-correct',
        label: validMethodLabel,
        detail: isIrregular
          ? 'Irregular R-R requires averaging over 6–10 seconds (30 large boxes × 10)'
          : `Measured R-R ≈ ${strip.rrMmAvg} mm (${largeBoxes} large boxes)`,
        isCorrect: true
      },
      {
        id: 'rate-wrong-formula',
        label: wrongFormulaSameHr,
        detail: isIrregular
          ? 'A single R-R interval fluctuates beat-to-beat and gives a false rate'
          : 'Regular rhythms should be calculated precisely with 1500/mm or 300/large boxes',
        isCorrect: false
      },
      {
        id: 'rate-alt-1',
        label: `~${altHr1} bpm — ${altCat1.label}`,
        detail: 'Does not match the R-R spacing on the Rhythm II grid',
        isCorrect: false
      },
      {
        id: 'rate-alt-2',
        label: `~${altHr2} bpm — ${altCat2.label}`,
        detail: 'Does not match the R-R spacing on the Rhythm II grid',
        isCorrect: false
      }
    ],
    strip.seed + 29
  );

  return {
    stepNumber: 2,
    key: 'rate',
    titleEn: 'Heart Rate & Formula',
    titleAr: '2. ما معدل نبض القلب؟',
    lookAtLeads: 'Rhythm II (Use Calipers)',
    needsCalipers: true,
    questionEn: '2. What is the heart rate?',
    doctorRuleEn:
      `Regular rhythm (${speed} mm/s): ${smallNum} ÷ small boxes (mm) or ${largeNum} ÷ large boxes between R-R. Irregular rhythm: Count QRS complexes in 6 seconds (${sixSecBoxes} large boxes) × 10. Normal adult HR = 60–100 bpm.`,
    doctorRuleAr:
      'للنظم المنتظم: اقسم 1500 على المربعات الصغيرة (أو 300 على الكبيرة) بين قمتي R. لغير المنتظم: احسب عدد مركبات QRS في 6 ثوانٍ (30 مربعاً كبيراً) × 10. الطبيعي 60–100.',
    options,
    correctSummary: validMethodLabel,
    rationaleEn: isIrregular
      ? `Because R-R intervals vary across the strip, a single R-R formula is unreliable. Counting complexes over 6 seconds (30 large boxes) × 10 yields an average ventricular rate of ~${hr} bpm (${cat.label}).`
      : `The R-R interval is constant at ~${strip.rrMmAvg} mm (${largeBoxes} large boxes) at ${speed} mm/s. Applying ${smallNum} ÷ ${strip.rrMmAvg} (or ${largeNum} ÷ ${largeBoxes}) gives ~${hr} bpm (${cat.label}).`,
    rationaleAr: isIrregular
      ? `بما أن المسافات بين R-R غير ثابتة، فإن قاعدة 300 تعطي رقماً مضللاً؛ لذا نستخدم قاعدة 6 ثوانٍ (عدد النبضات في 30 مربعاً كبيراً × 10) ليعطي متوسطاً ≈ ${hr} نبضة/دقيقة.`
      : `المسافة R-R ثابتة وتساوي ≈ ${strip.rrMmAvg} ملم (${largeBoxes} مربع كبير) عند سرعة ${speed} ملم/ثانية، وبقسمة ${smallNum} ÷ ${strip.rrMmAvg} ينتج ≈ ${hr} نبضة/دقيقة.`
  };
}

function buildStep3Rhythm(strip: EcgGeneratedStrip): EcgGuidedStep {
  const id = strip.condition.id;
  let correctKey: 'reg_sinus' | 'reg_nonsinus' | 'irreg_irreg' | 'reg_irreg_ectopy' | 'chaotic';

  if (id === 'vfib' || id === 'torsades') {
    correctKey = 'chaotic';
  } else if (id === 'afib') {
    correctKey = 'irreg_irreg';
  } else if (
    id === 'sinus_arrhythmia' ||
    id === 'pac' ||
    id === 'pvc' ||
    id === 'av_block_2_mobitz1' ||
    id === 'av_block_2_mobitz2'
  ) {
    correctKey = 'reg_irreg_ectopy';
  } else if (id === 'aflutter' || id === 'svt' || id === 'vtach' || id === 'av_block_3') {
    correctKey = 'reg_nonsinus';
  } else {
    correctKey = 'reg_sinus';
  }

  const allOptions: Array<{ key: typeof correctKey; label: string; detail: string }> = [
    {
      key: 'reg_sinus',
      label: 'Regular Sinus Rhythm (constant R-R, sinus P before every QRS)',
      detail: 'Includes NSR, Sinus Tachy/Brady, 1st° AV Block, BBB, WPW, STEMI, Pericarditis, Electrolytes'
    },
    {
      key: 'reg_nonsinus',
      label: 'Regular Non-Sinus / Escape Rhythm (constant R-R without normal 1:1 sinus conduction)',
      detail: 'Includes Atrial Flutter (fixed ratio), SVT, Monomorphic VT, or Complete AV Block escape'
    },
    {
      key: 'irreg_irreg',
      label: 'Irregularly Irregular Rhythm (no repeating R-R pattern, chaotic atrial activity)',
      detail: 'Hallmark of Atrial Fibrillation (AFib)'
    },
    {
      key: 'reg_irreg_ectopy',
      label: 'Regularly Irregular / Interrupted Rhythm (grouped beats, dropped beats, or ectopic beats)',
      detail: 'Seen in Mobitz I/II AV block, PAC/PVC ectopy, or Respiratory Sinus Arrhythmia'
    },
    {
      key: 'chaotic',
      label: 'Chaotic / Polymorphic Ventricular Rhythm (no stable baseline or regular R-R)',
      detail: 'Life-threatening VFib or Torsades de Pointes'
    }
  ];

  // Always pick the correct option + 3 most relevant distractors
  const correctObj = allOptions.find((o) => o.key === correctKey)!;
  const distractorObjs = allOptions.filter((o) => o.key !== correctKey).slice(0, 3);
  const options: EcgStepOption[] = deterministicShuffle(
    [correctObj, ...distractorObjs].map((o) => ({
      id: `rhythm-${o.key}`,
      label: o.label,
      detail: o.detail,
      isCorrect: o.key === correctKey
    })),
    strip.seed + 37
  );

  const rationaleMap: Record<typeof correctKey, { en: string; ar: string }> = {
    reg_sinus: {
      en: 'R-R intervals march out evenly on Rhythm II and each QRS is preceded by a consistent upright sinus P wave in Lead II.',
      ar: 'المسافات R-R منتظمة تماماً في شريط Rhythm II، وكل مركب QRS تسبقه موجة P جيبية موجبة.'
    },
    reg_nonsinus: {
      en: 'Ventricular R-R spacing is regular, but normal 1:1 sinus P-to-QRS conduction is absent (flutter waves, reentry SVT, monomorphic VT, or independent ventricular escape in 3rd° block).',
      ar: 'المسافة بين مركبات QRS منتظمة، لكن التوصيل الجيبي الطبيعي 1:1 غائب (رفرفة أذينية، تسرع فوق بطيني، تسرع بطيني، أو نظم هروب في الإحصار الكامل).'
    },
    irreg_irreg: {
      en: 'R-R intervals vary unpredictably with no repeating pattern and no discrete P waves — diagnostic of an irregularly irregular rhythm (Atrial Fibrillation).',
      ar: 'المسافات R-R غير منتظمة إطلاقاً بلا أي نمط متكرر وبلا موجات P واضحة — وهي السمة المميزة للرجفان الأذيني.'
    },
    reg_irreg_ectopy: {
      en: 'The underlying rhythm is interrupted by patterned pauses, dropped beats (AV block), premature ectopic beats (PAC/PVC), or phasic respiratory variation.',
      ar: 'النظم الأساسي تتخلله وقفات منتظمة أو نبضات ساقطة (إحصار أذيني بطيني) أو نبضات هاجرة مبكرة أو تغير تنفسي.'
    },
    chaotic: {
      en: 'There is no organized supraventricular rhythm; ventricular depolarization is completely chaotic or twisting around the isoelectric axis.',
      ar: 'لا يوجد نظم منتظم، بل نشاط بطيني فوضوي بالكامل أو ملتف حول المحور الكهربائي.'
    }
  };

  return {
    stepNumber: 3,
    key: 'rhythm',
    titleEn: 'Rhythm & Regularity',
    titleAr: '3. ما نوع النظم وانتظامه؟',
    lookAtLeads: 'Rhythm II Strip',
    needsCalipers: true,
    questionEn: '3. What is the rhythm?',
    doctorRuleEn:
      'March out consecutive R-R intervals along Rhythm II: Regular vs. Regularly Irregular (pauses/ectopy/Wenckebach) vs. Irregularly Irregular (AFib). Then ask: is it sinus?',
    doctorRuleAr:
      'قارن المسافات R-R المتتالية على شريط Rhythm II: هل هي منتظمة؟ أم غير منتظمة بنمط (نبضات ساقطة/هاجرة)؟ أم غير منتظمة تماماً (رجفان أذيني)؟',
    options,
    correctSummary: correctObj.label,
    rationaleEn: rationaleMap[correctKey].en,
    rationaleAr: rationaleMap[correctKey].ar
  };
}

function buildStep4PWaveAndPr(strip: EcgGeneratedStrip): EcgGuidedStep {
  const cond = strip.condition;
  const id = cond.id;
  const prMs = strip.prMs;

  let correctKey:
    | 'normal_p_pr'
    | 'prolonged_pr'
    | 'wenckebach'
    | 'mobitz2_dropped'
    | 'av_dissociation'
    | 'short_pr_delta'
    | 'absent_p_afib_flutter'
    | 'absent_p_tachy_vent';

  if (id === 'av_block_1') {
    correctKey = 'prolonged_pr';
  } else if (id === 'av_block_2_mobitz1') {
    correctKey = 'wenckebach';
  } else if (id === 'av_block_2_mobitz2') {
    correctKey = 'mobitz2_dropped';
  } else if (id === 'av_block_3') {
    correctKey = 'av_dissociation';
  } else if (id === 'wpw') {
    correctKey = 'short_pr_delta';
  } else if (id === 'afib' || id === 'aflutter') {
    correctKey = 'absent_p_afib_flutter';
  } else if (!cond.pWavePresent) {
    correctKey = 'absent_p_tachy_vent';
  } else if (prMs > 200) {
    correctKey = 'prolonged_pr';
  } else if (prMs > 0 && prMs < 120) {
    correctKey = 'short_pr_delta';
  } else {
    correctKey = 'normal_p_pr';
  }

  const catalog: Record<
    typeof correctKey,
    { label: string; detail: string; en: string; ar: string }
  > = {
    normal_p_pr: {
      label: `Upright P wave before every QRS • Normal PR (${prMs || 160} ms = 3–5 small boxes)`,
      detail: 'Normal 1:1 AV conduction (120–200 ms)',
      en: `Upright sinus P waves precede each QRS in Lead II with a constant physiological PR interval of ${prMs || 160} ms (normal = 120–200 ms, or 3–5 small boxes).`,
      ar: `توجد موجة P جيبية موجبة قبل كل QRS ومسافة PR ثابتة وطبيعية (${prMs || 160} مللي ثانية، والطبيعي 120–200 مللي ثانية أي 3 إلى 5 مربعات صغيرة).`
    },
    prolonged_pr: {
      label: prMs > 200 ? `Constant prolonged PR > 200 ms (${prMs} ms, > 5 small boxes) with 1:1 conduction` : 'Constant prolonged PR > 200 ms (> 5 small boxes) with 1:1 conduction',
      detail: 'Every P wave is conducted, no dropped beats (1st-degree AV block)',
      en: `Each P wave is followed by a QRS, but the PR interval is constantly prolonged at ${prMs} ms (> 200 ms / > 5 small boxes) — classic First-Degree AV Block.`,
      ar: `كل موجة P متبوعة بـ QRS ولكن مسافة PR ممتدة بشكل ثابت (${prMs} مللي ثانية، أكثر من 5 مربعات صغيرة) — وهو إحصار أذيني بطيني من الدرجة الأولى.`
    },
    wenckebach: {
      label: 'Progressively lengthening PR interval until a QRS is dropped (Wenckebach)',
      detail: 'Classic Mobitz Type I 2nd-degree AV block with grouped beating',
      en: 'PR lengthens beat by beat until a P wave fails to conduct a QRS, then the cycle resets with a shorter PR (Mobitz I / Wenckebach).',
      ar: 'تستطيل مسافة PR تدريجياً من نبضة لأخرى حتى تسقط نبضة QRS بعد موجة P، ثم تعود الدورة للبدء (موبتس النوع الأول / فنكيباخ).'
    },
    mobitz2_dropped: {
      label: 'Constant PR interval on conducted beats with sudden dropped QRS complexes',
      detail: 'High-risk Mobitz Type II 2nd-degree AV block',
      en: `PR remains fixed (${prMs} ms) before every conducted QRS, followed abruptly by non-conducted P waves — diagnostic of Mobitz Type II AV block.`,
      ar: `تبقى مسافة PR ثابتة (${prMs} مللي ثانية) ثم تسقط مركبات QRS فجأة بعد موجات P دون استطالة مسبقة (موبتس النوع الثاني).`
    },
    av_dissociation: {
      label: 'Complete AV dissociation — independent P waves marching through regular QRS',
      detail: 'Atrial rate > ventricular escape rate; PR varies randomly (3rd° AV block)',
      en: 'P waves march out at their own faster atrial rate completely independent of the slow, regular ventricular escape rhythm — Complete (3rd-Degree) AV Block.',
      ar: 'انفصال أذيني بطيني كامل؛ موجات P تسير بمعدلها الخاص دون أي علاقة بمركبات QRS البطيئة والمنتظمة (إحصار من الدرجة الثالثة).'
    },
    short_pr_delta: {
      label: prMs > 0 && prMs < 120 ? `Short PR < 120 ms (${prMs} ms) with slurred QRS upstroke (Delta wave)` : 'Short PR < 120 ms (< 3 small boxes) with slurred QRS upstroke (Delta wave)',
      detail: 'Ventricular pre-excitation via accessory pathway (WPW)',
      en: `PR is abnormally short (${prMs} ms < 120 ms / < 3 small boxes) because impulses bypass the AV node via the Bundle of Kent, producing a slurred Delta wave.`,
      ar: `مسافة PR قصيرة جداً (${prMs} مللي ثانية، أقل من 3 مربعات صغيرة) مع صعود مائل في بداية QRS (موجة دلتا) بسبب التوصيل الإضافي في متلازمة WPW.`
    },
    absent_p_afib_flutter: {
      label:
        id === 'aflutter'
          ? 'No normal P waves — Sawtooth atrial flutter waves (~300/min in II, III, aVF)'
          : 'Absent P waves — Chaotic fibrillatory (f) waves on the baseline',
      detail: 'PR interval is not measurable',
      en:
        id === 'aflutter'
          ? 'Normal P waves are replaced by uniform "sawtooth" flutter (F) waves best seen in inferior leads II, III, and aVF at ~300/min.'
          : 'Discrete P waves are completely absent and replaced by irregular low-amplitude fibrillatory (f) waves.',
      ar:
        id === 'aflutter'
          ? 'تغيب موجات P الطبيعية وتحل محلها موجات رفرفة بشكل أسنان المنشار في II و III و aVF بمعدل ~300/دقيقة.'
          : 'تغيب موجات P تماماً وتستبدل بتموجات رجفانية دقيقة وغير منتظمة على خط الأساس.'
    },
    absent_p_tachy_vent: {
      label: 'No preceding sinus P waves visible (buried, retrograde, or ventricular origin)',
      detail: 'PR interval cannot be measured',
      en: 'Normal sinus P waves are absent or obscured by rapid ventricular/reentry complexes, so no physiological PR interval can be measured.',
      ar: 'لا تظهر موجات P جيبية سابقة لمركب QRS (إما مخفية بسبب السرعة الفائقة أو لأن المنشأ بطيني).'
    }
  };

  const distractorPool: Array<typeof correctKey> = (
    [
      'normal_p_pr',
      'prolonged_pr',
      'wenckebach',
      'av_dissociation',
      'short_pr_delta',
      'absent_p_afib_flutter',
      'mobitz2_dropped',
      'absent_p_tachy_vent'
    ] as Array<typeof correctKey>
  ).filter((k) => k !== correctKey);

  const pickedKeys = [correctKey, ...deterministicShuffle(distractorPool, strip.seed + 41).slice(0, 3)];
  const options: EcgStepOption[] = deterministicShuffle(
    pickedKeys.map((k) => ({
      id: `ppr-${k}`,
      label: catalog[k].label,
      detail: catalog[k].detail,
      isCorrect: k === correctKey
    })),
    strip.seed + 43
  );

  return {
    stepNumber: 4,
    key: 'p_pr',
    titleEn: 'P Wave & PR Interval',
    titleAr: '4. ما حالة الموجة P وفترة PR؟',
    lookAtLeads: 'Lead II & V1',
    needsCalipers: true,
    questionEn: '4. What are the P wave & PR interval?',
    doctorRuleEn:
      'Ask 3 questions in Lead II: (1) Are P waves present and upright? (2) Is every P followed by a QRS (1:1)? (3) Is PR 120–200 ms (3–5 small boxes)?',
    doctorRuleAr:
      'اسأل 3 أسئلة في المسرى II: هل توجد موجة P موجبة؟ هل كل P متبوعة بـ QRS؟ وهل مسافة PR بين 3 و5 مربعات صغيرة (120–200 مللي ثانية)؟',
    options,
    correctSummary: catalog[correctKey].label,
    rationaleEn: catalog[correctKey].en,
    rationaleAr: catalog[correctKey].ar
  };
}

function buildStep5QrsAndAxis(strip: EcgGeneratedStrip): EcgGuidedStep {
  const cond = strip.condition;
  const qrsMs = strip.qrsMs;
  const isWide = qrsMs >= 120 || cond.id === 'rbbb' || cond.id === 'lbbb' || cond.id === 'vtach' || cond.id === 'vfib' || cond.id === 'torsades' || cond.id === 'wpw';

  let correctKey:
    | 'narrow_normal'
    | 'wide_rbbb'
    | 'wide_lbbb'
    | 'wide_vent_extreme'
    | 'wide_wpw'
    | 'narrow_with_pvc'
    | 'wide_hyperk'
    | 'wide_infranodal';

  if (cond.id === 'rbbb') {
    correctKey = 'wide_rbbb';
  } else if (cond.id === 'lbbb') {
    correctKey = 'wide_lbbb';
  } else if (cond.id === 'wpw') {
    correctKey = 'wide_wpw';
  } else if (cond.id === 'pvc') {
    correctKey = 'narrow_with_pvc';
  } else if (cond.id === 'hyperkalemia' && qrsMs >= 120) {
    correctKey = 'wide_hyperk';
  } else if (cond.id === 'av_block_2_mobitz2' && qrsMs >= 120) {
    correctKey = 'wide_infranodal';
  } else if (isWide) {
    correctKey = 'wide_vent_extreme';
  } else {
    correctKey = 'narrow_normal';
  }

  const catalog: Record<
    typeof correctKey,
    { label: string; detail: string; en: string; ar: string }
  > = {
    narrow_normal: {
      label: qrsMs > 0 && qrsMs < 120 ? `Narrow QRS (${qrsMs} ms < 120 ms) • ${cond.axisLabelEn}` : `Narrow QRS (< 120 ms) • ${cond.axisLabelEn}`,
      detail: 'Normal His–Purkinje conduction (< 3 small boxes); Lead I (+) & aVF (+)',
      en: `QRS duration is narrow at ${qrsMs} ms (< 120 ms / < 3 small boxes), confirming supraventricular conduction via the normal His–Purkinje system, with ${cond.axisLabelEn} (Lead I positive, aVF positive).`,
      ar: `مركب QRS ضيق (${qrsMs} مللي ثانية، أقل من 3 مربعات صغيرة) مما يؤكد التوصيل السريع الطبيعي عبر حزمة هيس، مع محور كهربائي: ${cond.axisLabelEn}.`
    },
    wide_rbbb: {
      label: qrsMs >= 120 ? `Wide QRS (${qrsMs} ms ≥ 120 ms) • RSR' ("M-shaped") in V1 & wide slurred S in V6` : `Wide QRS (≥ 120 ms) • RSR' ("M-shaped") in V1 & wide slurred S in V6`,
      detail: `Right Bundle Branch Block pattern • ${cond.axisLabelEn}`,
      en: `QRS is widened to ${qrsMs} ms (≥ 3 small boxes) with the hallmark RBBB morphology: triphasic RSR' ("rabbit ears") in V1 and a deep, wide slurred S wave in lateral leads I and V6.`,
      ar: `مركب QRS واسع (${qrsMs} مللي ثانية ≥ 3 مربعات صغيرة) مع الشكل المميز لإحصار الحزمة اليمنى: موجة RSR' في V1 وموجة S عريضة في I و V6.`
    },
    wide_lbbb: {
      label: qrsMs >= 120 ? `Wide QRS (${qrsMs} ms ≥ 120 ms) • Broad notched R in I/V6, deep S in V1 & Left Axis` : 'Wide QRS (≥ 120 ms) • Broad notched R in I/V6, deep S in V1 & Left Axis',
      detail: 'Left Bundle Branch Block ("WiLLiaM") • Left Axis Deviation',
      en: `QRS is widened to ${qrsMs} ms with dominant deep QS/rS in V1, broad monophasic/notched R in I and V6 (no septal Q), and Left Axis Deviation (Lead I positive, aVF negative).`,
      ar: `مركب QRS واسع (${qrsMs} مللي ثانية) مع موجة S عميقة في V1 وموجة R عريضة مشطورة في I و V6 وانحراف المحور لليسار.`
    },
    wide_wpw: {
      label: qrsMs >= 120 ? `Widened QRS (${qrsMs} ms ≥ 120 ms) due to slurred initial Delta wave` : 'Widened QRS (≥ 120 ms) due to slurred initial Delta wave',
      detail: `Pre-excitation widening • ${cond.axisLabelEn}`,
      en: `QRS is widened to ${qrsMs} ms specifically because of the slurred initial upstroke (Delta wave) caused by early ventricular activation over an accessory pathway.`,
      ar: `اتساع مركب QRS (${qrsMs} مللي ثانية) ناتج تحديداً عن الصعود البطيء في بدايته (موجة دلتا) بسبب التنبيه المبكر عبر المسار الإضافي.`
    },
    narrow_with_pvc: {
      label: qrsMs > 0 && qrsMs < 120 ? `Narrow sinus QRS (${qrsMs} ms) interrupted by premature wide bizarre QRS (> 120 ms)` : 'Narrow sinus QRS (< 120 ms) interrupted by premature wide bizarre QRS (> 120 ms)',
      detail: 'Normal baseline axis with discordant ST-T on premature ventricular beats',
      en: `Baseline sinus beats have a narrow QRS (${qrsMs} ms) and Normal Axis, interrupted intermittently by wide, premature, bizarre ventricular complexes (PVCs) without preceding P waves.`,
      ar: `النبضات الجيبية الأساسية ذات QRS ضيق (${qrsMs} مللي ثانية) وتتخللها نبضات بطينية هاجرة مبكرة واسعة وشاذة الشكل بلا موجة P.`
    },
    wide_vent_extreme: {
      label: qrsMs >= 120 ? `Wide / Disorganized Ventricular QRS (${qrsMs} ms ≥ 120 ms) • ${cond.axisLabelEn}` : `Wide / Disorganized Ventricular QRS (≥ 120 ms or Chaotic) • ${cond.axisLabelEn}`,
      detail: 'Ventricular origin bypassing rapid His–Purkinje conduction',
      en: `Depolarization originates in the ventricular myocardium rather than the His–Purkinje system, producing wide/abnormal complexes (${qrsMs > 0 ? `${qrsMs} ms` : 'chaotic'}) and ${cond.axisLabelEn}.`,
      ar: `إزالة الاستقطاب تنشأ مباشرة من عضلة البطين خارج نظام التوصيل السريع، مما ينتج مركبات واسعة أو شاذة مع ${cond.axisLabelEn}.`
    },
    wide_hyperk: {
      label: `Widened QRS (${qrsMs} ms ≥ 120 ms) • Diffuse metabolic intraventricular conduction delay (Hyperkalemia)`,
      detail: 'Progressive QRS widening warns of impending sine-wave arrest',
      en: `Hyperkalemia slows global myocardial sodium-channel conduction, widening the QRS to ${qrsMs} ms across all leads without a classic focal bundle branch morphology.`,
      ar: `فرط البوتاسيوم يبطئ التوصيل الكهربائي العام في عضلة القلب فيوسّع مركب QRS (${qrsMs} مللي ثانية) كعلامة إنذار مبكرة.`
    },
    wide_infranodal: {
      label: `Wide QRS (${qrsMs} ms ≥ 120 ms) • Infranodal His–Purkinje conduction delay (Mobitz II)`,
      detail: 'Distal conduction system disease carrying high risk of progression to complete heart block',
      en: `Conducted beats show a wide QRS (${qrsMs} ms) reflecting infranodal His–Purkinje block typical of Mobitz Type II second-degree AV block.`,
      ar: `النبضات الموصّلة تظهر QRS واسعاً (${qrsMs} مللي ثانية) مما يعكس إحصاراً تحت عقدي (His-Purkinje) مميزاً لإحصار موبتس النوع الثاني.`
    }
  };

  const distractorPool: Array<typeof correctKey> = (
    [
      'narrow_normal',
      'wide_rbbb',
      'wide_lbbb',
      'wide_vent_extreme',
      'wide_wpw',
      'narrow_with_pvc'
    ] as Array<typeof correctKey>
  ).filter((k) => k !== correctKey);

  const pickedKeys = [correctKey, ...deterministicShuffle(distractorPool, strip.seed + 53).slice(0, 3)];
  const options: EcgStepOption[] = deterministicShuffle(
    pickedKeys.map((k) => ({
      id: `qrs-${k}`,
      label: catalog[k].label,
      detail: catalog[k].detail,
      isCorrect: k === correctKey
    })),
    strip.seed + 59
  );

  return {
    stepNumber: 5,
    key: 'qrs_axis',
    titleEn: 'QRS Complex, Voltage & Axis',
    titleAr: '5. ما عرض QRS والمحور الكهربائي؟',
    lookAtLeads: 'Lead I, aVF, V1 & V6',
    needsCalipers: true,
    questionEn: '5. What are the QRS complex & electrical axis?',
    doctorRuleEn:
      'Normal QRS < 120 ms (< 3 small boxes). Axis quick-check: I(+) & aVF(+) = Normal; I(+) & aVF(−) = Left Axis; I(−) & aVF(+) = Right Axis. If wide QRS, check V1 & V6 for RBBB vs LBBB vs VT.',
    doctorRuleAr:
      'مركب QRS الطبيعي أقل من 3 مربعات صغيرة (< 120 مللي ثانية). للمحور انظر I و aVF: كلاهما موجب = طبيعي، I موجب و aVF سالب = انحراف أيسر، I سالب و aVF موجب = انحراف أيمن.',
    options,
    correctSummary: catalog[correctKey].label,
    rationaleEn: catalog[correctKey].en,
    rationaleAr: catalog[correctKey].ar
  };
}

function buildStep6StTAndQt(strip: EcgGeneratedStrip): EcgGuidedStep {
  const cond = strip.condition;
  const id = cond.id;

  let correctKey:
    | 'st_anterior'
    | 'st_inferior'
    | 'st_pericarditis'
    | 'peaked_t_hyperk'
    | 'flat_t_u_hypok'
    | 'discordant_bbb_vt'
    | 'prolonged_qtc_torsades'
    | 'baseline_normal';

  if (id === 'torsades') {
    correctKey = 'prolonged_qtc_torsades';
  } else if (id === 'stemi_anterior') {
    correctKey = 'st_anterior';
  } else if (id === 'stemi_inferior') {
    correctKey = 'st_inferior';
  } else if (id === 'pericarditis') {
    correctKey = 'st_pericarditis';
  } else if (id === 'hyperkalemia') {
    correctKey = 'peaked_t_hyperk';
  } else if (id === 'hypokalemia') {
    correctKey = 'flat_t_u_hypok';
  } else if (id === 'rbbb' || id === 'lbbb' || id === 'vtach') {
    correctKey = 'discordant_bbb_vt';
  } else {
    correctKey = 'baseline_normal';
  }

  const catalog: Record<
    typeof correctKey,
    { label: string; detail: string; en: string; ar: string }
  > = {
    st_anterior: {
      label: 'Convex ST elevation in V1–V4 (Anterior / LAD) + reciprocal inferior depression',
      detail: 'Localized acute transmural anterior myocardial injury',
      en: 'Convex ("tombstone") ST elevation > 2 mm is localized to precordial leads V1–V4 (LAD territory) with reciprocal ST depression in inferior leads II, III, and aVF.',
      ar: 'ارتفاع محدّب في قطعة ST في المساري الأمامية V1–V4 (الشريان النازل الأمامي LAD) مع انخفاض عكسي في المساري السفلية II و III و aVF.'
    },
    st_inferior: {
      label: 'ST elevation in II, III, aVF (Inferior / RCA) + reciprocal depression in I & aVL',
      detail: 'Localized acute inferior STEMI territory',
      en: 'ST elevation ≥ 1 mm is localized to contiguous inferior leads II, III, and aVF (most commonly RCA occlusion), accompanied by reciprocal ST depression in high lateral leads I and aVL.',
      ar: 'ارتفاع قطعة ST في المساري السفلية المتجاورة II و III و aVF (غالباً الشريان التاجي الأيمن RCA) مع انخفاض عكسي في I و aVL.'
    },
    st_pericarditis: {
      label: 'Diffuse concave ("saddle-shaped") ST elevation + PR depression (no reciprocal change)',
      detail: 'Widespread across multiple territories except aVR (PR elevation in aVR)',
      en: 'Unlike STEMI, ST elevation is concave upward and diffuse across limb and precordial leads (crossing arterial territories) with PR-segment depression and no reciprocal ST depression (except aVR).',
      ar: 'ارتفاع مقعّر منتشر في معظم المساري لا يتقيد بشريان واحد، مصحوب بانخفاض قطعة PR ودون تغيرات عكسية (باستثناء aVR).'
    },
    peaked_t_hyperk: {
      label: 'Tall, narrow-based, symmetrical "tented" T waves (Hyperkalemia)',
      detail: 'Earliest classic ECG hallmark of elevated serum K+',
      en: 'Diffuse tall, narrow-based, symmetric peaked T waves (most prominent in precordial leads) are the classic hallmark of Hyperkalemia; always check QRS widening for impending sine-wave arrest.',
      ar: 'موجات T طويلة وحادة ومتناظرة وضيقة القاعدة في معظم المساري — وهي العلامة الكلاسيكية المبكرة لفرط بوتاسيوم الدم.'
    },
    flat_t_u_hypok: {
      label: 'ST depression, flattened/inverted T waves, prominent U waves & prolonged QU',
      detail: 'Classic electrolyte repolarization triad of Hypokalemia',
      en: 'Hypokalemia delays ventricular repolarization, producing mild ST depression, flattened T waves, and prominent positive U waves after the T wave (mimicking prolonged QT).',
      ar: 'نقص البوتاسيوم يسبب انخفاضاً خفيفاً في ST وتسطحاً في موجة T وظهور موجة U بارزة بعدها مع استطالة ظاهرية في QT.'
    },
    discordant_bbb_vt: {
      label: 'Secondary discordant ST-T changes (opposite direction to terminal QRS)',
      detail: 'Expected repolarization shift in Bundle Branch Block or Ventricular Tachycardia',
      en: 'When ventricular depolarization is abnormal (RBBB, LBBB, or VT), repolarization reverses accordingly, producing "appropriate discordance" where ST-T points opposite to the main/terminal QRS deflection.',
      ar: 'تغيرات ثانوية متعاكسة في ST-T (باتجاه معاكس لمركب QRS)، وهي متوقعة في إحصار الحزم والتسرع البطيني.'
    },
    prolonged_qtc_torsades: {
      label: 'Markedly prolonged QTc (> 500 ms) triggering polymorphic twisting QRS (Torsades)',
      detail: 'QTc prolongation is the primary substrate for Torsades de Pointes — treat with IV MgSO4',
      en: 'Torsades de Pointes arises from delayed ventricular repolarization (prolonged QTc > 500 ms) with R-on-T premature beats twisting around the isoelectric baseline.',
      ar: 'تورساد دي بوانت ينتج عن استطالة شديدة في فترة QTc (> 500 مللي ثانية) مع التفاف محوري لمركبات QRS حول خط الأساس.'
    },
    baseline_normal: {
      label: 'Isoelectric ST segment at J-point • Upright normal T waves • Normal QTc',
      detail: 'No acute ischemic ST-T elevation/depression or electrolyte T-wave distortion',
      en: 'The ST segment sits flat on the isoelectric baseline across the 12 leads with normal asymmetric upright T waves (inverted only in aVR/V1) and no acute injury pattern.',
      ar: 'قطعة ST مستقرة على خط الأساس في المساري الـ 12 مع موجات T طبيعية دون علامات إقفار حاد أو اضطراب شوارد.'
    }
  };

  const distractorPool: Array<typeof correctKey> = (
    [
      'baseline_normal',
      'st_anterior',
      'st_inferior',
      'st_pericarditis',
      'peaked_t_hyperk',
      'flat_t_u_hypok',
      'discordant_bbb_vt'
    ] as Array<typeof correctKey>
  ).filter((k) => k !== correctKey);

  const pickedKeys = [correctKey, ...deterministicShuffle(distractorPool, strip.seed + 67).slice(0, 3)];
  const options: EcgStepOption[] = deterministicShuffle(
    pickedKeys.map((k) => ({
      id: `stt-${k}`,
      label: catalog[k].label,
      detail: catalog[k].detail,
      isCorrect: k === correctKey
    })),
    strip.seed + 71
  );

  return {
    stepNumber: 6,
    key: 'st_t_qt',
    titleEn: 'ST Segment, T Wave, QT & U-Wave',
    titleAr: '6. ما حالة قطعة ST وموجة T وموجة U؟',
    lookAtLeads: 'V1–V6, II, III, aVF, I, aVL',
    needsCalipers: false,
    questionEn: '6. What are the ST segment, T wave & U wave?',
    doctorRuleEn:
      'Compare the J-point to the TP baseline in contiguous leads: Anterior (V1–V4 = LAD), Inferior (II/III/aVF = RCA), Lateral (I/aVL/V5–V6 = LCx). Check reciprocal depression vs. diffuse concave pericarditis vs. peaked/flat T waves.',
    doctorRuleAr:
      'قارن نقطة J بخط الأساس TP في المساري المتجاورة (أمامية V1-V4، سفلية II/III/aVF، جانبية I/aVL/V5-V6)، وتفحص التغيرات العكسية وشكل موجة T.',
    options,
    correctSummary: catalog[correctKey].label,
    rationaleEn: catalog[correctKey].en,
    rationaleAr: catalog[correctKey].ar
  };
}

function buildStep7Diagnosis(strip: EcgGeneratedStrip): EcgGuidedStep {
  const target = strip.condition;

  let distractors: EcgConditionDefinition[] = [];
  if (target.differentialPairIds?.length) {
    distractors = target.differentialPairIds
      .map((id) => ECG_CONDITIONS.find((c) => c.id === id))
      .filter((c): c is EcgConditionDefinition => Boolean(c && c.id !== target.id));
  }
  const sameCat = ECG_CONDITIONS.filter(
    (c) =>
      c.id !== target.id &&
      c.category === target.category &&
      !distractors.some((d) => d.id === c.id)
  );
  const others = ECG_CONDITIONS.filter(
    (c) => c.id !== target.id && !distractors.some((d) => d.id === c.id) && !sameCat.some((s) => s.id === c.id)
  );

  const pickedDistractors = [
    ...distractors,
    ...deterministicShuffle(sameCat, strip.seed + 79),
    ...deterministicShuffle(others, strip.seed + 83)
  ].slice(0, 3);

  const options: EcgStepOption[] = deterministicShuffle(
    [
      {
        id: `dx-${target.id}`,
        label: target.nameEn,
        detail: target.subtitleEn,
        isCorrect: true
      },
      ...pickedDistractors.map((d) => ({
        id: `dx-${d.id}`,
        label: d.nameEn,
        detail: d.subtitleEn,
        isCorrect: false
      }))
    ],
    strip.seed + 89
  );

  const findingsSummary = target.keyFindingsEn.map((f, idx) => `${idx + 1}. ${f}`).join(' ');

  return {
    stepNumber: 7,
    key: 'diagnosis',
    titleEn: 'Final Clinical Diagnosis',
    titleAr: '7. ما التشخيص النهائي؟',
    lookAtLeads: 'All 12 Leads Integrated',
    needsCalipers: false,
    questionEn: '7. What is the final diagnosis?',
    doctorRuleEn:
      'Combine Rate + Rhythm + P/PR + QRS/Axis + ST-T into one cohesive clinical impression. Never jump to the diagnosis before verifying all 6 steps.',
    doctorRuleAr:
      'ادمج نتائج الخطوات الست السابقة (المعدل + النظم + P/PR + QRS/المحور + ST-T) للوصول إلى التشخيص السريري النهائي وصياغة التقرير الطبي.',
    options,
    correctSummary: target.nameEn,
    rationaleEn: `${target.nameEn}: ${findingsSummary}`,
    rationaleAr: `التشخيص النهائي هو ${target.nameEn} استناداً إلى تكامل قراءة الخطوات الست السابقة.`
  };
}

export function buildEcgGuidedSession(
  conditionId?: EcgConditionId,
  options?: {
    overrideHr?: number;
    overridePrMs?: number;
    overrideQrsMs?: number;
    overrideAxisLabel?: string;
    overrideQtcMs?: number;
    pacerSpike?: boolean;
    multifocalP?: boolean;
    perLeadOverrides?: Partial<Record<StandardLeadName, EcgLeadMorphologyOverride>>;
    sourceLabel?: string;
    seed?: number;
    patientInfo?: string;
    atlasCaseId?: string;
    atlasTitleEn?: string;
    actionTag?: string;
    paperSpeedMmPerSec?: 25 | 50;
    layout?: '12lead' | 'rhythm_ii';
  }
): EcgGuidedSession {
  const targetCond =
    (conditionId ? ECG_CONDITIONS.find((c) => c.id === conditionId) : null) ||
    ECG_CONDITIONS[Math.floor(Math.random() * ECG_CONDITIONS.length)] ||
    ECG_CONDITIONS[0];

  const strip = generateEcgStrip(targetCond.id, {
    layout: options?.layout || '12lead',
    paperSpeedMmPerSec: options?.paperSpeedMmPerSec,
    overrideHr: options?.overrideHr,
    overridePrMs: options?.overridePrMs,
    overrideQrsMs: options?.overrideQrsMs,
    overrideAxisLabel: options?.overrideAxisLabel,
    overrideQtcMs: options?.overrideQtcMs,
    pacerSpike: options?.pacerSpike,
    multifocalP: options?.multifocalP,
    perLeadOverrides: options?.perLeadOverrides,
    seed: options?.seed
  });

  const steps: EcgGuidedStep[] = [
    buildStep1Calibration(strip),
    buildStep2Rate(strip),
    buildStep3Rhythm(strip),
    buildStep4PWaveAndPr(strip),
    buildStep5QrsAndAxis(strip),
    buildStep6StTAndQt(strip),
    buildStep7Diagnosis(strip)
  ];

  const speed = strip.paperSpeedMmPerSec ?? 25;
  const prSummary =
    strip.prMs <= 0
      ? 'Not measurable (absent/dissociated P waves)'
      : strip.prMs < 120
        ? `Short / Narrow (${strip.prMs} ms — < 120 ms)`
        : strip.prMs > 200
          ? `Prolonged / Wide (${strip.prMs} ms — > 200 ms)`
          : `Normal (${strip.prMs} ms)`;
  const ovMap = options?.perLeadOverrides;
  const ovEntries = ovMap
    ? (Object.entries(ovMap) as Array<[StandardLeadName, EcgLeadMorphologyOverride]>).filter(([, v]) => Boolean(v))
    : [];

  const hasNotchedP = ovEntries.some(([, v]) => Boolean(v.pNotched));
  const peakedPLeads = ovEntries
    .filter(([ln, v]) => (ln === 'II' || ln === 'III' || ln === 'aVF') && typeof v.pScale === 'number' && v.pScale >= 1.6)
    .map(([ln]) => ln);
  const invertedInfPLeads = ovEntries
    .filter(([ln, v]) => (ln === 'II' || ln === 'III' || ln === 'aVF') && typeof v.pScale === 'number' && v.pScale <= -0.3)
    .map(([ln]) => ln);
  const isLeadReversalOv =
    typeof ovMap?.I?.pScale === 'number' && ovMap.I.pScale <= -0.5 &&
    typeof ovMap?.aVR?.pScale === 'number' && ovMap.aVR.pScale <= -0.5;
  const absentPOv = ovMap?.II?.pPresent === false;

  const pWaveSummary = hasNotchedP
    ? 'Broad, notched (M-shaped) P wave (> 120 ms) in Lead II & deep terminal negative P in V1 — P-Mitrale (LAE)'
    : peakedPLeads.length > 0
      ? `Tall, peaked P wave (> 2.5 mm) in ${peakedPLeads.join(', ')} — P-Pulmonale (RAE)`
      : isLeadReversalOv
        ? 'Inverted P wave in Lead I with upright P in aVR (Lead Reversal / Dextrocardia)'
        : invertedInfPLeads.length > 0
          ? `Inverted (retrograde) P wave in ${invertedInfPLeads.join(', ')}`
          : absentPOv
            ? 'Absent discrete P waves'
            : targetCond.id === 'afib' || targetCond.id === 'vfib' || targetCond.id === 'vtach' || targetCond.id === 'torsades'
              ? 'Absent discrete P waves'
              : targetCond.id === 'aflutter'
                ? 'Sawtooth flutter (F) waves (~300/min)'
                : targetCond.id === 'av_block_3'
                  ? 'Present, independent of QRS (AV dissociation)'
                  : 'Present, upright in Lead II';

  const qWaveLeads = ovEntries.filter(([, v]) => typeof v.qDepthMm === 'number' && v.qDepthMm >= 2.0).map(([ln]) => ln);
  const limbLeadSet = new Set(['I', 'II', 'III', 'aVR', 'aVL', 'aVF']);
  const highVoltLeads = ovEntries
    .filter(
      ([, v]) =>
        (typeof v.rMm === 'number' && Math.abs(v.rMm) >= 20) ||
        (typeof v.sMm === 'number' && Math.abs(v.sMm) >= 20) ||
        (typeof v.rScale === 'number' && v.rScale >= 1.45) ||
        (typeof v.sScale === 'number' && v.sScale >= 1.45)
    )
    .map(([ln]) => ln);
  const lowVoltCount = ovEntries.filter(([ln, v]) => {
    if (typeof v.rMm === 'number') {
      const totalAmp = Math.abs(v.rMm) + Math.abs(v.sMm ?? 0);
      return limbLeadSet.has(ln) ? totalAmp > 0 && totalAmp < 5.0 : totalAmp > 0 && totalAmp < 10.0;
    }
    return typeof v.rScale === 'number' && v.rScale > 0 && v.rScale <= 0.55;
  }).length;
  const hasPacerOv = ovEntries.some(([, v]) => Boolean(v.pacerSpike));
  const baseQrsSummary =
    targetCond.id === 'vfib' || targetCond.id === 'torsades'
      ? 'Chaotic / polymorphic — no discrete QRS'
      : strip.qrsMs >= 120
        ? `Wide (${strip.qrsMs} ms — >= 120 ms)`
        : `Normal / Narrow (${strip.qrsMs} ms)`;
  const canonicalFp = extractCanonicalFingerprintFromStrip(strip, ovMap);
  const qrsNotes: string[] = [];
  if (hasPacerOv) qrsNotes.push('Pacing spikes present');
  if (qWaveLeads.length > 0) qrsNotes.push(`Pathological Q waves in ${qWaveLeads.join(', ')}`);
  if (canonicalFp.sokolowLyonMm >= 35.0) {
    qrsNotes.push(`LVH voltage (Sokolow-Lyon ${canonicalFp.sokolowLyonMm} mm)`);
  } else if (highVoltLeads.length > 0) {
    qrsNotes.push(`Increased QRS voltage in ${highVoltLeads.join(', ')}`);
  } else if (canonicalFp.limbLowVoltage || lowVoltCount >= 3) {
    qrsNotes.push('Low QRS voltage');
  }
  const qrsSummary = qrsNotes.length > 0 ? `${baseQrsSummary} — ${qrsNotes.join('; ')}` : baseQrsSummary;

  const axisSummary =
    options?.overrideAxisLabel ||
    targetCond.axisLabelEn ||
    (targetCond.id === 'lbbb' ? 'Left Axis Deviation (-30° to -90°)' : 'Normal Axis (-30° to +90°)');

  const stElevLeads = ovEntries.filter(([, v]) => typeof v.stMm === 'number' && v.stMm >= 0.8).map(([ln]) => ln);
  const stDepLeads = ovEntries.filter(([, v]) => typeof v.stMm === 'number' && v.stMm <= -0.8).map(([ln]) => ln);
  const ovStParts: string[] = [];
  if (stElevLeads.length > 0) ovStParts.push(`ST elevation in ${stElevLeads.join(', ')}`);
  if (stDepLeads.length > 0) ovStParts.push(`ST depression in ${stDepLeads.join(', ')}`);

  const stSummary =
    targetCond.id === 'stemi_anterior'
      ? 'Convex ST elevation in V1–V4 (reciprocal inferior depression)'
      : targetCond.id === 'stemi_inferior'
        ? 'Convex ST elevation in II, III, aVF (reciprocal I/aVL depression)'
        : targetCond.id === 'pericarditis'
          ? 'Diffuse concave ST elevation across multiple leads (PR depression)'
          : targetCond.id === 'hypokalemia'
            ? 'Mild ST depression with T-wave flattening'
            : ovStParts.length > 0
              ? ovStParts.join('; ')
              : 'Isoelectric (Normal)';

  const tInvLeads = ovEntries
    .filter(([ln, v]) => {
      if (ln === 'aVR') return false; // Negative T in aVR is normal physiological polarity
      if (typeof v.tMm === 'number') {
        return ln === 'V1' ? v.tMm <= -1.5 : v.tMm <= -0.5;
      }
      return typeof v.tScale === 'number' && v.tScale <= -0.3;
    })
    .map(([ln]) => ln);
  const tTallLeads = ovEntries
    .filter(([ln, v]) => {
      if (typeof v.tMm === 'number') {
        return limbLeadSet.has(ln) ? v.tMm >= 6.0 : v.tMm >= 10.0;
      }
      return typeof v.tScale === 'number' && v.tScale >= 1.7;
    })
    .map(([ln]) => ln);
  const ovTParts: string[] = [];
  if (tInvLeads.length > 0) ovTParts.push(`T-wave inversion in ${tInvLeads.join(', ')}`);
  if (tTallLeads.length > 0) ovTParts.push(`Tall / prominent T waves in ${tTallLeads.join(', ')}`);

  const tSummary =
    targetCond.id === 'hyperkalemia'
      ? 'Tall, narrow, symmetrically peaked ("tented") T waves'
      : targetCond.id === 'hypokalemia'
        ? 'Flattened / inverted T waves'
        : targetCond.id === 'lbbb' || targetCond.id === 'rbbb'
          ? 'Appropriate discordant T-wave inversion'
          : ovTParts.length > 0
            ? ovTParts.join('; ')
            : 'Normal upright concordant T waves';
  const uSummary =
    targetCond.id === 'hypokalemia'
      ? 'Present (Prominent U waves in V2–V4 — Hypokalemia)'
      : 'Absent (Normal)';

  // Professor's exact 12-Point CVS Practical Exam Report + # Diagnosis
  const structuredReportLines = [
    `1. Patient Info: ${options?.patientInfo || 'Verify Name, Age, Gender & Date on ECG header'}`,
    `2. Calibration: Good Calibration (10 mm/mV = 2 large boxes; aVR negative)`,
    `3. Speed: ${speed} mm/s (1 small box = ${speed === 50 ? '0.02' : '0.04'} s)`,
    `4. Rhythm: ${targetCond.regular ? 'Regular R-R intervals' : 'Irregular R-R intervals'} — ${steps[2].correctSummary}`,
    `5. Heart Rate: ${targetCond.id === 'vfib' || targetCond.id === 'torsades' ? 'Unmeasurable (Chaotic)' : `~${strip.heartRateBpm} bpm`} (${targetCond.regular ? (speed === 50 ? '600 / Large Squares' : '300 / Large Squares') : '6-second strip × 10'})`,
    `6. Axis: ${axisSummary}`,
    `7. P Wave: ${pWaveSummary}`,
    `8. P-R Interval: ${prSummary}`,
    `9. QRS Complex: ${qrsSummary}`,
    `10. ST Segment: ${stSummary}`,
    `11. T Wave: ${tSummary}`,
    `12. U Wave: ${uSummary}`,
    `# Diagnosis: ${options?.atlasTitleEn || targetCond.nameEn}`
  ];

  return {
    id: `coach-${options?.atlasCaseId || targetCond.id}-${strip.seed}-${Date.now()}`,
    strip,
    sourceLabel: options?.sourceLabel || '24-Pattern Clinical Engine',
    patientInfo: options?.patientInfo,
    atlasCaseId: options?.atlasCaseId,
    atlasTitleEn: options?.atlasTitleEn,
    actionTag: options?.actionTag,
    steps,
    structuredReportLines,
    highYieldPearlEn: targetCond.highYieldEn,
    highYieldPearlAr: `ملاحظة امتحانية: ${targetCond.nameEn} — راجع التقرير الـ 12 نقطة بدقة قبل حسم التشخيص.`
  };
}

export function buildEcgGuidedSessionFromAtlasCase(atlasCase: Top100EcgCase): EcgGuidedSession {
  const session = buildEcgGuidedSession(atlasCase.conditionId, {
    seed: atlasCase.seed,
    sourceLabel: `Top 100 • ${atlasCase.id}`,
    patientInfo: atlasCase.patientInfo,
    atlasCaseId: atlasCase.id,
    atlasTitleEn: atlasCase.titleEn,
    actionTag: atlasCase.actionTag,
    paperSpeedMmPerSec: atlasCase.paperSpeedMmPerSec,
    overrideHr: atlasCase.overrideHr,
    overridePrMs: atlasCase.overridePrMs,
    overrideQrsMs: atlasCase.overrideQrsMs,
    overrideAxisLabel: atlasCase.overrideAxisLabel,
    overrideQtcMs: atlasCase.overrideQtcMs,
    pacerSpike: atlasCase.pacerSpike,
    multifocalP: atlasCase.multifocalP,
    perLeadOverrides: atlasCase.perLeadOverrides
  });
  return {
    ...session,
    highYieldPearlEn: atlasCase.clinicalPearlEn,
    highYieldPearlAr: atlasCase.clinicalPearlAr
  };
}

function applyCustomSevenStepNotes(
  steps: EcgGuidedStep[],
  notes?: SavedEcgCase['sevenStepNotes']
): EcgGuidedStep[] {
  if (!Array.isArray(notes) || notes.length === 0) return steps;
  const byStep = new Map(notes.map((n) => [n.stepNumber, n]));
  return steps.map((st) => {
    const custom = byStep.get(st.stepNumber);
    if (!custom) return st;
    return {
      ...st,
      correctSummary: custom.summary || st.correctSummary,
      rationaleEn: custom.rationaleEn || st.rationaleEn,
      rationaleAr: custom.rationaleAr || st.rationaleAr
    };
  });
}

function applySavedCaseReportOverrides(
  lines: string[],
  savedCase: SavedEcgCase
): string[] {
  const notes = savedCase.sevenStepNotes || [];
  const step4Summary = notes.find((n) => n.stepNumber === 4)?.summary?.trim();
  const step5Summary = notes.find((n) => n.stepNumber === 5)?.summary?.trim();
  const step6Summary = notes.find((n) => n.stepNumber === 6)?.summary?.trim();
  const isGenericBase = !savedCase.conditionId || savedCase.conditionId === 'nsr';

  return lines.map((line) => {
    if (savedCase.patientInfo && line.startsWith('1. Patient Info:')) {
      return `1. Patient Info: ${savedCase.patientInfo}`;
    }
    if (savedCase.axisLabel && line.startsWith('6. Axis:')) {
      return `6. Axis: ${savedCase.axisLabel}`;
    }
    if (
      line.startsWith('7. P Wave:') &&
      step4Summary &&
      isGenericBase &&
      (line.endsWith('Present, upright in Lead II') || line.endsWith('Present'))
    ) {
      return `7. P Wave: ${step4Summary}`;
    }
    if (
      line.startsWith('9. QRS Complex:') &&
      step5Summary &&
      isGenericBase &&
      /normal\s*\/\s*narrow/i.test(line) &&
      !/normal|narrow/i.test(step5Summary)
    ) {
      return `9. QRS Complex: ${step5Summary}`;
    }
    if (
      line.startsWith('10. ST Segment:') &&
      step6Summary &&
      isGenericBase &&
      /isoelectric\s*\(normal\)/i.test(line) &&
      /st\s*(elevation|depression|cov|scoop|sag|strain|brugada)/i.test(step6Summary)
    ) {
      return `10. ST Segment: ${step6Summary}`;
    }
    if (
      line.startsWith('11. T Wave:') &&
      step6Summary &&
      isGenericBase &&
      /normal upright concordant/i.test(line) &&
      /t[\s-]*wave|peaked|tented|invert|flatten|wellens|biphasic/i.test(step6Summary)
    ) {
      return `11. T Wave: ${step6Summary}`;
    }
    if (savedCase.uWaveNote && line.startsWith('12. U Wave:')) {
      return `12. U Wave: ${savedCase.uWaveNote}`;
    }
    return line;
  });
}

export function buildEcgGuidedSessionFromBankCase(savedCase: SavedEcgCase): EcgGuidedSession {
  const effectiveOverrides = resolveEffectivePerLeadOverrides(savedCase);
  if (savedCase.conditionId) {
    const session = buildEcgGuidedSession(savedCase.conditionId, {
      overrideHr: savedCase.overrideHr || savedCase.heartRateBpm,
      overridePrMs: typeof savedCase.prMs === 'number' && savedCase.prMs > 0 ? savedCase.prMs : undefined,
      overrideQrsMs: typeof savedCase.qrsMs === 'number' && savedCase.qrsMs > 0 ? savedCase.qrsMs : undefined,
      overrideAxisLabel: savedCase.axisLabel,
      perLeadOverrides: effectiveOverrides,
      patientInfo: savedCase.patientInfo,
      atlasTitleEn: savedCase.titleEn,
      paperSpeedMmPerSec: savedCase.paperSpeedMmPerSec === 50 ? 50 : 25,
      layout: savedCase.digitizedLayout === 'rhythm_ii' ? 'rhythm_ii' : '12lead',
      sourceLabel: savedCase.inTrainingBank
        ? `Bank • ${savedCase.titleEn}`
        : `Imported • ${savedCase.titleEn}`
    });
    const patchedSteps = applyCustomSevenStepNotes(session.steps, savedCase.sevenStepNotes);
    const patchedReport = applySavedCaseReportOverrides(session.structuredReportLines, savedCase);
    return {
      ...session,
      atlasTitleEn: savedCase.titleEn || session.atlasTitleEn,
      patientInfo: savedCase.patientInfo || session.patientInfo,
      steps: patchedSteps,
      structuredReportLines: patchedReport,
      highYieldPearlEn: savedCase.highYieldEn || session.highYieldPearlEn,
      highYieldPearlAr: savedCase.highYieldAr || session.highYieldPearlAr
    };
  }

  // Universal 7-Step Session Builder for ANY scanned photo or imported ECG case without a built-in conditionId
  const speed = savedCase.paperSpeedMmPerSec === 50 ? 50 : 25;
  const hr = savedCase.overrideHr != null ? savedCase.overrideHr : (savedCase.heartRateBpm != null ? savedCase.heartRateBpm : 75);
  const pr = typeof savedCase.prMs === 'number' ? savedCase.prMs : 160;
  const qrs = typeof savedCase.qrsMs === 'number' ? savedCase.qrsMs : 88;
  const qtc = typeof savedCase.qtcFMs === 'number' ? savedCase.qtcFMs : (typeof savedCase.qtcMs === 'number' ? savedCase.qtcMs : 410);
  const bankSeed = Array.from(savedCase.id || 'bank').reduce((acc, ch) => (acc * 31 + ch.charCodeAt(0)) % 999983, 1337);
  const st = typeof savedCase.stDeviationMm === 'number' ? savedCase.stDeviationMm : 0;
  const isReg = savedCase.isRegular !== false;
  const axisTxt = savedCase.axisLabel || 'Normal Axis (-30° to +90°)';
  const diagLabel = savedCase.titleEn || savedCase.titleAr || 'Imported ECG Case';

  const baseStrip = generateEcgStrip('nsr', {
    layout: savedCase.digitizedLayout === 'rhythm_ii' ? 'rhythm_ii' : '12lead',
    paperSpeedMmPerSec: speed,
    overrideHr: hr > 0 ? hr : 75,
    overridePrMs: pr > 0 ? pr : 160,
    overrideQrsMs: qrs > 0 ? qrs : 88,
    overrideAxisLabel: axisTxt,
    perLeadOverrides: effectiveOverrides
  });

  const strip: EcgGeneratedStrip =
    Array.isArray(savedCase.digitizedLeads) && savedCase.digitizedLeads.length > 0
      ? {
          ...baseStrip,
          heartRateBpm: hr,
          prMs: pr,
          qrsMs: qrs,
          paperSpeedMmPerSec: speed,
          layout: savedCase.digitizedLayout || (savedCase.digitizedLeads.length >= 4 ? '12lead' : 'rhythm_ii'),
          widthMm: savedCase.digitizedWidthMm || baseStrip.widthMm,
          heightMm: savedCase.digitizedHeightMm || baseStrip.heightMm,
          leads: savedCase.digitizedLeads.map((l) => ({
            leadName: l.leadName,
            gridCol: l.gridCol,
            gridRow: l.gridRow,
            pathD: l.pathD,
            rPeaksMm: []
          }))
        }
      : { ...baseStrip, heartRateBpm: hr, prMs: pr, qrsMs: qrs, paperSpeedMmPerSec: speed };

  const hrBand = hr <= 0 ? 'Unmeasurable / Chaotic' : hr < 60 ? 'Bradycardia (< 60 bpm)' : hr > 100 ? 'Tachycardia (> 100 bpm)' : 'Normal (60–100 bpm)';
  const prBand = pr <= 0 ? 'Not measurable (Absent/Dissociated P waves)' : pr > 200 ? `Prolonged PR (~${pr} ms)` : pr < 120 ? `Short PR (~${pr} ms)` : `Normal PR (~${pr} ms)`;
  const qrsBand = qrs <= 0 ? 'Unmeasurable / Chaotic QRS' : qrs >= 120 ? `Wide QRS (~${qrs} ms)` : `Narrow QRS (~${qrs} ms)`;
  const qtcLabel = qtc <= 0 ? 'QTcF unmeasurable' : `QTcF ~${qtc} ms`;
  const stBand =
    st >= 1.0
      ? `ST Elevation (+${st.toFixed(1)} mm)`
      : st <= -1.0
        ? `ST Depression (${st.toFixed(1)} mm)`
        : 'Isoelectric ST segment';

  const distractors = [
    'Normal Sinus Rhythm (NSR)',
    'Atrial Fibrillation (AFib)',
    'Acute Inferior STEMI',
    'Complete Left Bundle Branch Block (LBBB)'
  ].filter((d) => d.toLowerCase() !== diagLabel.toLowerCase()).slice(0, 3);

  const steps: EcgGuidedStep[] = [
    {
      stepNumber: 1,
      key: 'calibration',
      titleEn: 'Calibration & Speed',
      titleAr: '1. ما حالة المعايرة وسرعة الورق؟',
      lookAtLeads: 'Calibration Box',
      needsCalipers: false,
      questionEn: '1. What is the calibration & paper speed?',
      doctorRuleEn: `Standard ECG paper runs at ${speed} mm/s with 10 mm/mV calibration box (10 mm tall × 5 mm wide).`,
      doctorRuleAr: `المعايرة القياسية: سرعة ${speed} مم/ث ومربع معايرة 10 مم/ملي فولت.`,
      options: [
        { id: 'c_ok', label: `Good calibration (10 mm/mV • ${speed} mm/s)`, isCorrect: true },
        { id: 'c_half', label: 'Half-standard gain (5 mm/mV • 25 mm/s)', isCorrect: false },
        { id: 'c_double', label: `Double speed (${speed === 25 ? 50 : 25} mm/s • 10 mm/mV)`, isCorrect: false },
        { id: 'c_rev', label: 'Limb lead reversal artifact', isCorrect: false }
      ],
      correctSummary: `Good calibration • ${speed} mm/s • 10 mm/mV`,
      rationaleEn: `Paper speed is ${speed} mm/s with standard 10 mm/mV amplitude calibration.`,
      rationaleAr: `سرعة الورق ${speed} مم/ث والمعايرة 10 مم/ملي فولت.`
    },
    {
      stepNumber: 2,
      key: 'rate',
      titleEn: 'Heart Rate',
      titleAr: '2. ما معدل نبض القلب؟',
      lookAtLeads: 'Rhythm II',
      needsCalipers: true,
      questionEn: '2. What is the heart rate?',
      doctorRuleEn: 'Regular rhythm: 300 / large boxes (1500 / small boxes). Irregular: beats in 6s × 10.',
      doctorRuleAr: 'المنتظم: 300 ÷ المربعات الكبيرة. غير المنتظم: عدد النبضات في 6 ثوانٍ × 10.',
      options: [
        { id: 'hr_ok', label: `~${hr} bpm — ${hrBand}`, isCorrect: true },
        { id: 'hr_d1', label: `~${hr < 60 ? 82 : 46} bpm — ${hr < 60 ? 'Normal (60–100 bpm)' : 'Bradycardia (< 60 bpm)'}`, isCorrect: false },
        { id: 'hr_d2', label: `~${hr > 100 ? 72 : 138} bpm — ${hr > 100 ? 'Normal (60–100 bpm)' : 'Tachycardia (> 100 bpm)'}`, isCorrect: false },
        { id: 'hr_d3', label: '~185 bpm — Marked Tachycardia', isCorrect: false }
      ],
      correctSummary: `~${hr} bpm (${hrBand})`,
      rationaleEn: `Measured ventricular rate is ~${hr} bpm (${hrBand}).`,
      rationaleAr: `معدل ضربات القلب المقاس حوالي ${hr} نبضة/دقيقة.`
    },
    {
      stepNumber: 3,
      key: 'rhythm',
      titleEn: 'Rhythm',
      titleAr: '3. ما نوع النظم وانتظامه؟',
      lookAtLeads: 'Rhythm II',
      needsCalipers: true,
      questionEn: '3. What is the rhythm?',
      doctorRuleEn: 'Check R-R interval consistency across the long Rhythm II strip.',
      doctorRuleAr: 'افحص تساوي مسافات R-R على شريط Rhythm II السفلي.',
      options: [
        { id: 'r_ok', label: isReg ? 'Regular rhythm (consistent R-R intervals)' : 'Irregular rhythm (variable R-R intervals)', isCorrect: true },
        { id: 'r_d1', label: isReg ? 'Irregularly irregular (no consistent R-R)' : 'Strictly regular (constant R-R)', isCorrect: false },
        { id: 'r_d2', label: 'Chaotic undulating baseline (V-Fib / Torsades)', isCorrect: false },
        { id: 'r_d3', label: 'Ventricular paced rhythm (pacing spikes)', isCorrect: false }
      ],
      correctSummary: isReg ? 'Regular R-R intervals' : 'Irregular R-R intervals',
      rationaleEn: isReg ? 'Consecutive R-R intervals are regular across Rhythm II.' : 'R-R intervals vary significantly across Rhythm II.',
      rationaleAr: isReg ? 'مسافات R-R منتظمة على شريط Rhythm II.' : 'مسافات R-R غير منتظمة على شريط Rhythm II.'
    },
    {
      stepNumber: 4,
      key: 'p_pr',
      titleEn: 'P Wave & PR Interval',
      titleAr: '4. ما حالة الموجة P وفترة PR؟',
      lookAtLeads: 'II, V1',
      needsCalipers: true,
      questionEn: '4. What are the P wave & PR interval?',
      doctorRuleEn: 'Normal PR is 120–200 ms (3–5 small boxes) with upright P in II before each QRS.',
      doctorRuleAr: 'فترة PR الطبيعية 120–200 ms (3–5 مربعات صغيرة) مع موجة P موجبة في II.',
      options: [
        { id: 'pr_ok', label: prBand, isCorrect: true },
        { id: 'pr_d1', label: pr > 200 ? 'Normal PR (120–200 ms)' : 'Prolonged PR (> 200 ms, 1st-degree AV block)', isCorrect: false },
        { id: 'pr_d2', label: 'Short PR (< 120 ms) with delta wave', isCorrect: false },
        { id: 'pr_d3', label: 'Absent P waves with fibrillatory baseline', isCorrect: false }
      ],
      correctSummary: prBand,
      rationaleEn: `Measured PR interval is ${prBand}.`,
      rationaleAr: `قيمة فترة PR المقاسة: ${prBand}.`
    },
    {
      stepNumber: 5,
      key: 'qrs_axis',
      titleEn: 'QRS Complex & Axis',
      titleAr: '5. ما عرض QRS والمحور الكهربائي؟',
      lookAtLeads: 'I, aVF, V1–V6',
      needsCalipers: true,
      questionEn: '5. What are the QRS complex & electrical axis?',
      doctorRuleEn: 'Normal QRS < 120 ms; check Lead I & aVF polarity for Normal / LAD / RAD.',
      doctorRuleAr: 'عرض QRS الطبيعي < 120 ms؛ افحص قطبية Lead I و aVF لتحديد المحور.',
      options: [
        { id: 'qrs_ok', label: `${qrsBand} • ${axisTxt}`, isCorrect: true },
        { id: 'qrs_d1', label: `${qrs >= 120 ? 'Narrow QRS (< 120 ms)' : 'Wide QRS (≥ 120 ms)'} • ${axisTxt}`, isCorrect: false },
        { id: 'qrs_d2', label: `${qrsBand} • Extreme Right Axis (Northwest)`, isCorrect: false },
        { id: 'qrs_d3', label: 'Wide QRS (≥ 120 ms) • Right Axis Deviation', isCorrect: false }
      ],
      correctSummary: `${qrsBand} • ${axisTxt}`,
      rationaleEn: `QRS duration is ${qrsBand} with ${axisTxt}.`,
      rationaleAr: `عرض QRS هو ${qrsBand} مع محور ${axisTxt}.`
    },
    {
      stepNumber: 6,
      key: 'st_t_qt',
      titleEn: 'ST Segment, T Wave & U Wave',
      titleAr: '6. ما حالة قطعة ST وموجة T وموجة U؟',
      lookAtLeads: 'All 12 Leads',
      needsCalipers: true,
      questionEn: '6. What are the ST segment, T wave & U wave?',
      doctorRuleEn: 'Compare J-point against TP baseline; check contiguous territories and QTcF (< 450/460 ms).',
      doctorRuleAr: 'قارن نقطة J بخط TP الأساسي وافحص الأقطاب المتجاورة وطول QTcF.',
      options: [
        { id: 'st_ok', label: `${stBand} • ${qtcLabel}`, isCorrect: true },
        { id: 'st_d1', label: st >= 1.0 ? 'Isoelectric ST segment • Normal QTc' : 'Contiguous ST Elevation (+3.0 mm)', isCorrect: false },
        { id: 'st_d2', label: 'Diffuse concave ST elevation with PR depression', isCorrect: false },
        { id: 'st_d3', label: 'Prominent U wave with flattened T wave', isCorrect: false }
      ],
      correctSummary: `${stBand} • ${qtcLabel}`,
      rationaleEn: `ST segment shows ${stBand} with ${qtcLabel}.`,
      rationaleAr: `قطعة ST: ${stBand} وفترة QTcF حوالي ${qtc} ms.`
    },
    {
      stepNumber: 7,
      key: 'diagnosis',
      titleEn: 'Final Diagnosis',
      titleAr: '7. ما التشخيص النهائي؟',
      lookAtLeads: '12-Lead Synthesis',
      needsCalipers: false,
      questionEn: '7. What is the final diagnosis?',
      doctorRuleEn: 'Combine rate, rhythm, axis, intervals, and ST-T changes into one clinical diagnosis.',
      doctorRuleAr: 'ادمج جميع الخطوات السابقة للوصول إلى التشخيص النهائي.',
      options: [
        { id: 'diag_ok', label: diagLabel, isCorrect: true },
        ...distractors.map((d, i) => ({ id: `diag_d${i}`, label: d, isCorrect: false }))
      ],
      correctSummary: diagLabel,
      rationaleEn: savedCase.explanationEn || `${diagLabel} confirmed from the 7-step systematic reading.`,
      rationaleAr: savedCase.explanationAr || `التشخيص النهائي: ${savedCase.titleAr || diagLabel}.`
    }
  ];

  const shuffledSteps = steps.map((st, idx) => ({ ...st, options: deterministicShuffle(st.options, bankSeed + (idx + 1) * 37) }));
  const patchedSteps = applyCustomSevenStepNotes(shuffledSteps, savedCase.sevenStepNotes);
  const nonCondOvEntries = effectiveOverrides
    ? (Object.entries(effectiveOverrides) as Array<[StandardLeadName, EcgLeadMorphologyOverride]>).filter(([, v]) => Boolean(v))
    : [];
  const nonCondPWave = nonCondOvEntries.some(([, v]) => Boolean(v.pNotched))
    ? 'Broad, notched (M-shaped) P wave (> 120 ms) in Lead II & deep terminal negative P in V1 — P-Mitrale (LAE)'
    : nonCondOvEntries.some(([ln, v]) => (ln === 'II' || ln === 'III' || ln === 'aVF') && typeof v.pScale === 'number' && v.pScale >= 1.6)
      ? 'Tall, peaked P wave (> 2.5 mm) in II, III, aVF — P-Pulmonale (RAE)'
      : nonCondOvEntries.some(([ln, v]) => (ln === 'II' || ln === 'III' || ln === 'aVF') && typeof v.pScale === 'number' && v.pScale <= -0.3)
        ? 'Inverted (retrograde) P wave in inferior leads (II, III, aVF)'
        : pr > 0 ? 'Present' : 'Absent / Indeterminate';

  const structuredReportLines = applySavedCaseReportOverrides([
    `1. Patient Info: ${savedCase.patientInfo || savedCase.titleEn || 'Not provided'}`,
    `2. Calibration: Good (10 mm/mV)`,
    `3. Speed: ${speed} mm/s`,
    `4. Rhythm: ${isReg ? 'Regular' : 'Irregular'}`,
    `5. Heart Rate: ~${hr} bpm (${hrBand})`,
    `6. Axis: ${axisTxt}`,
    `7. P Wave: ${nonCondPWave}`,
    `8. PR Interval: ${pr > 0 ? `${pr} ms` : 'Not measurable'}`,
    `9. QRS Complex: ${qrs} ms (${qrs >= 120 ? 'Wide' : 'Narrow'})`,
    `10. ST Segment: ${stBand}`,
    `11. T Wave: QTcF ~${qtc} ms`,
    `12. U Wave: ${savedCase.uWaveNote || 'Absent (Normal)'}`,
    `# Diagnosis: ${diagLabel}`
  ], savedCase);

  return {
    id: `imported-coach-${savedCase.id}-${Date.now()}`,
    strip,
    sourceLabel: savedCase.inTrainingBank
      ? `Bank • ${diagLabel}`
      : `Imported • ${diagLabel}`,
    atlasTitleEn: diagLabel,
    patientInfo: savedCase.patientInfo || diagLabel,
    steps: patchedSteps,
    structuredReportLines,
    highYieldPearlEn: savedCase.highYieldEn || savedCase.explanationEn || diagLabel,
    highYieldPearlAr: savedCase.highYieldAr || savedCase.explanationAr || savedCase.titleAr || diagLabel
  };
}
