export type EcgConditionId =
  | 'nsr'
  | 'sinus_tachy'
  | 'sinus_brady'
  | 'afib'
  | 'aflutter'
  | 'svt'
  | 'vtach'
  | 'pvc'
  | 'av_block_1'
  | 'av_block_3'
  | 'stemi_anterior'
  | 'hyperkalemia';

export type EcgQuestionMode = 'rhythm_id' | 'rate_calc' | 'axis_leads' | 'guided_steps';
export type EcgLeadLayout = 'rhythm_ii' | 'multi_3lead';

export interface EcgConditionDefinition {
  id: EcgConditionId;
  nameEn: string;
  nameAr: string;
  category: 'sinus' | 'atrial' | 'ventricular' | 'conduction' | 'ischemia_electrolyte';
  hrRange: [number, number];
  regular: boolean;
  pWavePresent: boolean;
  prMsRange: [number, number];
  qrsMsRange: [number, number];
  stElevationMm: number;
  tWaveScale: number;
  axisLabelEn: string;
  axisLabelAr: string;
  keyFindingsEn: string[];
  keyFindingsAr: string[];
  highYieldAr: string;
  highYieldEn: string;
}

export interface EcgLeadTrace {
  leadName: string;
  /** SVG path string in mm coordinates (x: 0..durationMm, y: baseline - mv*10) */
  pathD: string;
  /** Beat peak X positions in mm (for calipers verification & visual clues) */
  rPeaksMm: number[];
}

export interface EcgGeneratedStrip {
  seed: number;
  condition: EcgConditionDefinition;
  heartRateBpm: number;
  prMs: number;
  qrsMs: number;
  rrMmAvg: number;
  durationSec: number;
  widthMm: number;
  heightMmPerLead: number;
  layout: EcgLeadLayout;
  leads: EcgLeadTrace[];
  clueRangeMm: [number, number];
}

export interface EcgDynamicOption {
  id: string;
  labelEn: string;
  labelAr: string;
  isCorrect: boolean;
}

export interface EcgDynamicQuestion {
  id: string;
  mode: EcgQuestionMode;
  strip: EcgGeneratedStrip;
  promptAr: string;
  promptEn: string;
  options: EcgDynamicOption[];
  correctAnswerLabel: string;
  explanationText: string;
  highYieldNote: string;
}

export const ECG_CONDITIONS: ReadonlyArray<EcgConditionDefinition> = [
  {
    id: 'nsr',
    nameEn: 'Normal Sinus Rhythm',
    nameAr: 'النظم الجيبي الطبيعي',
    category: 'sinus',
    hrRange: [64, 94],
    regular: true,
    pWavePresent: true,
    prMsRange: [130, 180],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis (-30° to +90°)',
    axisLabelAr: 'محور كهربائي طبيعي (-30° إلى +90°)',
    keyFindingsEn: [
      'Regular rhythm with heart rate 60–100 bpm',
      'Upright P wave before every QRS in Lead II',
      'Normal PR interval (120–200 ms) and narrow QRS (<120 ms)'
    ],
    keyFindingsAr: [
      'إيقاع منتظم بمعدل نبض طبيعي بين 60 و100 نبضة/دقيقة',
      'موجة P موجبة تسبق كل مركب QRS في القطب II',
      'مسافة PR طبيعية (3–5 مربعات صغيرة) ومركب QRS ضيق'
    ],
    highYieldEn: 'Always verify all 4 pillars before calling NSR: Rate 60–100, Regular R-R, upright P before every QRS, and PR 120–200 ms.',
    highYieldAr: 'لا تشخص النظم الجيبي الطبيعي إلا بتحقق 4 شروط: نبض 60–100، انتظام R-R، موجة P قبل كل QRS، ومسافة PR بين 120 و200 مللي ثانية.'
  },
  {
    id: 'sinus_tachy',
    nameEn: 'Sinus Tachycardia',
    nameAr: 'تسرع القلب الجيبي',
    category: 'sinus',
    hrRange: [112, 148],
    regular: true,
    pWavePresent: true,
    prMsRange: [120, 160],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Regular narrow-complex rhythm with HR > 100 bpm',
      'Consistent upright P wave preceding each QRS',
      'Often physiological (fever, pain, hypovolemia, anxiety)'
    ],
    keyFindingsAr: [
      'إيقاع منتظم بمركب QRS ضيق ومعدل نبض أعلى من 100 نبضة/دقيقة',
      'موجة P طبيعية ومستمرة قبل كل مركب QRS',
      'غالباً استجابة فسيولوجية (حمى، ألم، نقص سوائل، قلق) ويُعالج السبب'
    ],
    highYieldEn: 'Sinus tachycardia is HR > 100 bpm (remember: >100 is Tachycardia, <60 is Bradycardia). Treat the underlying cause, not just the rate.',
    highYieldAr: 'تسرع القلب يعني نبضاً أعلى من 100 نبضة/دقيقة (وليس أقل من 60)، والقاعدة السريرية هي علاج السبب الأساسي لا مجرد إبطاء النبض.'
  },
  {
    id: 'sinus_brady',
    nameEn: 'Sinus Bradycardia',
    nameAr: 'بطء القلب الجيبي',
    category: 'sinus',
    hrRange: [40, 56],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 190],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Regular rhythm with HR < 60 bpm (R-R > 5 large boxes)',
      'Normal upright P wave before every QRS',
      'Normal PR interval and narrow QRS complex'
    ],
    keyFindingsAr: [
      'إيقاع منتظم بمعدل نبض أقل من 60 نبضة/دقيقة (مسافة R-R أكبر من 5 مربعات كبيرة)',
      'موجة P طبيعية قبل كل مركب QRS',
      'مسافة PR ومركب QRS ضمن الحدود الطبيعية'
    ],
    highYieldEn: 'R-R wider than 5 large boxes (>25 mm) immediately tells you HR < 60 bpm. Asymptomatic athletes require no treatment; symptomatic cases receive Atropine.',
    highYieldAr: 'إذا تجاوزت المسافة بين موجتي R خمسة مربعات كبيرة فمعدل النبض أقل من 60؛ يُعالج بالأتربين فقط إذا كان مصحوباً بأعراض.'
  },
  {
    id: 'afib',
    nameEn: 'Atrial Fibrillation (AFib)',
    nameAr: 'الرجفان الأذيني',
    category: 'atrial',
    hrRange: [88, 138],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 0.9,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Irregularly irregular R-R intervals (no predictable pattern)',
      'Complete absence of distinct P waves',
      'Fine fibrillatory baseline undulations (f-waves) with narrow QRS'
    ],
    keyFindingsAr: [
      'عدم انتظام مطلق في مسافات R-R بدون أي نمط متكرر',
      'غياب تام لموجات P الواضحة',
      'خط أساس مرتجف بموجات دقيقة (f-waves) مع مركب QRS ضيق غالباً'
    ],
    highYieldEn: 'Classic exam hallmark: "Irregularly irregular + absent P waves". Always assess anticoagulation (CHA2DS2-VASc) to prevent cardioembolic stroke.',
    highYieldAr: 'العلامة الفارقة في الامتحان: عدم انتظام مطلق + غياب موجات P، مع ضرورة تقييم منع التجلط للوقاية من الجلطة الدماغية.'
  },
  {
    id: 'aflutter',
    nameEn: 'Atrial Flutter',
    nameAr: 'الرفرفة الأذينية',
    category: 'atrial',
    hrRange: [75, 150],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 0.6,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Classic "sawtooth" flutter (F) waves at ~300/min in inferior leads',
      'Regular ventricular rate often near 150 bpm (2:1) or 75 bpm (4:1)',
      'Narrow QRS complexes with no flat isoelectric baseline'
    ],
    keyFindingsAr: [
      'موجات رفرفة بشكل أسنان المنشار (Sawtooth) بتردد أذيني ~300/دقيقة',
      'معدل بطيني منتظم غالباً قريب من 150 (توصيل 2:1) أو 75 (توصيل 4:1)',
      'مركب QRS ضيق مع اختفاء الخط المستوي بين الموجات'
    ],
    highYieldEn: 'A regular narrow-complex tachycardia right at 150 bpm is Atrial Flutter with 2:1 block until proven otherwise.',
    highYieldAr: 'أي تسرع منتظم بمركب QRS ضيق عند معدل قريب جداً من 150 نبضة/دقيقة يُشتبه أولاً بأنه رفرفة أذينية بتوصيل 2:1.'
  },
  {
    id: 'svt',
    nameEn: 'Supraventricular Tachycardia (SVT)',
    nameAr: 'تسرع القلب فوق البطيني',
    category: 'atrial',
    hrRange: [165, 210],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [75, 95],
    stElevationMm: 0,
    tWaveScale: 0.85,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Very rapid, strictly regular rhythm (typically 150–220 bpm)',
      'Narrow QRS complexes (<120 ms)',
      'P waves hidden/buried inside T waves or retrograde'
    ],
    keyFindingsAr: [
      'تسرع شديد ومنتظم جداً (عادة بين 150 و220 نبضة/دقيقة)',
      'مركب QRS ضيق (<120 مللي ثانية)',
      'موجات P مخفية داخل موجات T أو غير ظاهرة بوضوح'
    ],
    highYieldEn: 'Stable SVT first-line: Vagal maneuvers (modified Valsalva), then IV Adenosine 6 mg rapid push. Unstable SVT: synchronized cardioversion.',
    highYieldAr: 'العلاج الأول لـ SVT المستقر: مناورات العصب الحائر ثم أدينوسين وريدي سريع؛ وإذا كان غير مستقر: صدمة كهربائية متزامنة.'
  },
  {
    id: 'vtach',
    nameEn: 'Ventricular Tachycardia (Monomorphic VT)',
    nameAr: 'تسرع القلب البطيني',
    category: 'ventricular',
    hrRange: [155, 200],
    regular: true,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [150, 200],
    stElevationMm: 0,
    tWaveScale: -0.9,
    axisLabelEn: 'Extreme / Left Axis Deviation',
    axisLabelAr: 'انحراف محور كهربائي شديد',
    keyFindingsEn: [
      'Rapid regular wide-complex tachycardia (QRS > 120 ms, often > 150 ms)',
      'Bizarre, broad, monomorphic ventricular waveforms',
      'AV dissociation (no consistent P waves before QRS)'
    ],
    keyFindingsAr: [
      'تسرع منتظم بمركب QRS عريض جداً (أكبر من 3 مربعات صغيرة)',
      'شكل موجات بطينية عريضة ومتشابهة (Monomorphic)',
      'انفصال أذيني بطيني مع غياب ارتباط موجة P بالمركب'
    ],
    highYieldEn: 'Treat ANY wide-complex regular tachycardia as VT until proven otherwise. Pulseless VT is a shockable cardiac arrest rhythm (immediate defibrillation).',
    highYieldAr: 'أي تسرع منتظم بمركب QRS عريض يُعامل كـ VT حتى يثبت العكس؛ وإذا غاب النبض فهو حالة إنعاش تتطلب صدمة فورية غير متزامنة.'
  },
  {
    id: 'pvc',
    nameEn: 'Sinus Rhythm with PVCs',
    nameAr: 'نظم جيبي مع انقباضات بطينية مبكرة',
    category: 'ventricular',
    hrRange: [66, 86],
    regular: false,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Underlying Axis',
    axisLabelAr: 'محور أساسي طبيعي',
    keyFindingsEn: [
      'Underlying sinus rhythm interrupted by an early wide, bizarre QRS (>120 ms)',
      'No P wave precedes the premature wide beat',
      'Discordant T wave followed by a full compensatory pause'
    ],
    keyFindingsAr: [
      'نظم جيبي طبيعي تقطعه ضربة مبكرة بمركب QRS عريض وغريب الشكل',
      'لا تسبق الضربة البطينية المبكرة أي موجة P',
      'موجة T معاكسة لاتجاه المركب وتليها وقفة تعويضية كاملة'
    ],
    highYieldEn: 'Isolated PVCs in healthy hearts are usually benign; frequent/multifocal PVCs warrant checking electrolytes (K+, Mg2+) and ischemia.',
    highYieldAr: 'الضربات البطينية المنفردة غالباً حميدة، لكن تكرارها أو تعدد أشكالها يستدعي فحص البوتاسيوم والمغنيسيوم ونقص التروية.'
  },
  {
    id: 'av_block_1',
    nameEn: 'First-Degree AV Block',
    nameAr: 'إحصار أذيني بطيني من الدرجة الأولى',
    category: 'conduction',
    hrRange: [60, 82],
    regular: true,
    pWavePresent: true,
    prMsRange: [240, 320],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Prolonged, fixed PR interval > 200 ms (> 5 small boxes)',
      'Every P wave is still followed by a QRS complex (no dropped beats)',
      'Regular rhythm with narrow QRS'
    ],
    keyFindingsAr: [
      'تطاول ثابت في مسافة PR لأكثر من 200 مللي ثانية (أكثر من مربع كبير واحد)',
      'كل موجة P لا تزال متبوعة بمركب QRS (لا توجد ضربات ساقطة)',
      'الإيقاع منتظم ومركب QRS ضيق'
    ],
    highYieldEn: 'Measure PR from start of P to start of QRS: if > 5 small boxes (>200 ms) and constant with no dropped beats, it is 1st-degree AV block.',
    highYieldAr: 'إذا تجاوزت مسافة PR مربعاً كبيراً كاملاً بشكل ثابت دون سقوط أي ضربة فالتشخيص هو إحصار الدرجة الأولى.'
  },
  {
    id: 'av_block_3',
    nameEn: 'Third-Degree (Complete) AV Block',
    nameAr: 'الإحصار الأذيني البطيني الكامل (الدرجة الثالثة)',
    category: 'conduction',
    hrRange: [34, 44],
    regular: true,
    pWavePresent: true,
    prMsRange: [0, 0],
    qrsMsRange: [130, 155],
    stElevationMm: 0,
    tWaveScale: 0.9,
    axisLabelEn: 'Variable Escape Axis',
    axisLabelAr: 'محور نابع من بؤرة الهروب',
    keyFindingsEn: [
      'Complete AV dissociation: P waves march regularly at ~75/min, QRS marches independently at 30–45/min',
      'Constantly changing PR intervals with zero relationship between P and QRS',
      'Severe bradycardia with slow escape rhythm'
    ],
    keyFindingsAr: [
      'انفصال أذيني بطيني كامل: موجات P منتظمة وحدها، ومركبات QRS منتظمة ببطء مستقل (30–45/دقيقة)',
      'تغير مستمر في مسافة PR دون أي علاقة توصيل بين الأذين والبطين',
      'بطء شديد في النبض يعتمد على نظم هروب بطيني أو وصلي'
    ],
    highYieldEn: 'Classic rule: "P waves and QRS complexes do not talk to each other." Definitive treatment is a permanent pacemaker.',
    highYieldAr: 'القاعدة الذهبية: موجات P ومركبات QRS منفصلة تماماً كلٌ يسير بإيقاعه المستقل، والعلاج النهائي هو منظم ضربات قلب دائم.'
  },
  {
    id: 'stemi_anterior',
    nameEn: 'Acute Anterior STEMI',
    nameAr: 'احتشاء عضلة القلب الحاد مع ارتفاع قطعة ST',
    category: 'ischemia_electrolyte',
    hrRange: [78, 106],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [90, 110],
    stElevationMm: 3.2,
    tWaveScale: 1.3,
    axisLabelEn: 'Normal / Leftward Axis',
    axisLabelAr: 'محور طبيعي أو مائل لليسار',
    keyFindingsEn: [
      'Convex ("tombstone") ST-segment elevation ≥ 2 mm above isoelectric baseline',
      'Elevated J-point merging into a broad, tall T wave',
      'Requires immediate reperfusion therapy (Primary PCI within 90 min)'
    ],
    keyFindingsAr: [
      'ارتفاع محدب واضح في قطعة ST بمقدار ≥ 2 ملم فوق خط الأساس',
      'ارتفاع نقطة J والتحامها بموجة T عريضة ومرتفعة',
      'حالة طوارئ تستدعي إعادة التروية الفورية (قسطرة PCI خلال 90 دقيقة)'
    ],
    highYieldEn: 'Never wait for troponin to activate the cath lab when diagnostic ST elevation is present in contiguous leads.',
    highYieldAr: 'لا تنتظر نتيجة التروبونين عند وجود ارتفاع تشخيصي واضح لقطعة ST في أقطاب متجاورة؛ الأولوية المطلقة لإعادة التروية الفورية.'
  },
  {
    id: 'hyperkalemia',
    nameEn: 'Hyperkalemia (Peaked T Waves)',
    nameAr: 'فرط بوتاسيوم الدم',
    category: 'ischemia_electrolyte',
    hrRange: [58, 78],
    regular: true,
    pWavePresent: true,
    prMsRange: [180, 220],
    qrsMsRange: [110, 130],
    stElevationMm: 0,
    tWaveScale: 2.6,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Tall, narrow, symmetrically peaked ("tented") T waves',
      'Flattened P waves with mildly prolonged PR interval',
      'Progressive QRS widening as serum K+ climbs'
    ],
    keyFindingsAr: [
      'موجات T عالية جداً وضيقة ومدببة القمة بشكل متماثل (كالخيمة)',
      'تسطح نسبي لموجة P وتطاول طفيف في مسافة PR',
      'اتساع تدريجي في مركب QRS كلما ارتفع البوتاسيوم أكثر'
    ],
    highYieldEn: 'First-line immediate cardiac membrane stabilization in hyperkalemia with ECG changes: IV Calcium Gluconate (protects heart within minutes, does not lower K+).',
    highYieldAr: 'الخطوة الأولى الفورية لحماية عضلة القلب عند ظهور تغيرات ECG في فرط البوتاسيوم هي غلوكونات الكالسيوم الوريدية لتثبيت الغشاء الخلوي.'
  }
];

function createPrng(seed: number): () => number {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

function gaussian(t: number, center: number, width: number, amp: number): number {
  const z = (t - center) / width;
  return amp * Math.exp(-0.5 * z * z);
}

/**
 * Generates realistic PQRST voltage (in mV, where 1 mV = 10 mm) at time offset dtMs from beat onset.
 */
function sampleBeatVoltageMv(
  dtMs: number,
  cond: EcgConditionDefinition,
  prMs: number,
  qrsMs: number,
  leadMultiplier: number,
  isPvcBeat: boolean
): number {
  if (dtMs < 0) return 0;

  if (cond.id === 'vtach' || isPvcBeat) {
    // Broad, bizarre monomorphic ventricular beat
    const w = isPvcBeat ? 165 : qrsMs;
    const rPeak = w * 0.38;
    let v =
      gaussian(dtMs, rPeak, w * 0.16, 1.45) +
      gaussian(dtMs, rPeak + w * 0.28, w * 0.14, -0.75) +
      gaussian(dtMs, w * 1.15, 58, -0.45);
    return v * leadMultiplier;
  }

  let v = 0;

  // P wave (if present and not complete AV block where P is synthesized independently)
  if (cond.pWavePresent && cond.id !== 'av_block_3') {
    const pAmp = cond.id === 'hyperkalemia' ? 0.08 : 0.16;
    v += gaussian(dtMs, 45, 18, pAmp);
  }

  const qrsStart = cond.pWavePresent && cond.id !== 'av_block_3' ? prMs : 70;
  const qrsScale = qrsMs / 90;

  // Q, R, S complex
  v += gaussian(dtMs, qrsStart + 10 * qrsScale, 7 * qrsScale, -0.14);
  v += gaussian(dtMs, qrsStart + 28 * qrsScale, 10 * qrsScale, 1.25);
  v += gaussian(dtMs, qrsStart + 46 * qrsScale, 9 * qrsScale, -0.26);

  // ST elevation (tombstone dome for STEMI)
  if (cond.stElevationMm > 0) {
    const stMv = cond.stElevationMm / 10;
    const stCenter = qrsStart + 115 * qrsScale;
    v += gaussian(dtMs, stCenter, 52, stMv);
  }

  // T wave
  const tCenter = qrsStart + 195 * qrsScale;
  const tWidth = cond.id === 'hyperkalemia' ? 24 : 38;
  const tAmp = 0.32 * cond.tWaveScale;
  v += gaussian(dtMs, tCenter, tWidth, tAmp);

  return v * leadMultiplier;
}

function buildCalibrationPulsePath(baselineMm: number): string {
  // Standard 10 mm high (1 mV), 5 mm wide (0.20 s) calibration pulse from x=2..7 mm
  return `M 0 ${baselineMm.toFixed(2)} L 2 ${baselineMm.toFixed(2)} L 2 ${(baselineMm - 10).toFixed(2)} L 7 ${(baselineMm - 10).toFixed(2)} L 7 ${baselineMm.toFixed(2)} L 10 ${baselineMm.toFixed(2)}`;
}

export function generateEcgStrip(
  conditionId: EcgConditionId,
  options?: {
    seed?: number;
    layout?: EcgLeadLayout;
    durationSec?: number;
    overrideHr?: number;
  }
): EcgGeneratedStrip {
  const condition = ECG_CONDITIONS.find((c) => c.id === conditionId) || ECG_CONDITIONS[0];
  const seed = options?.seed ?? Math.floor(Date.now() % 1000000) + Math.floor(Math.random() * 9999);
  const rand = createPrng(seed);
  const layout: EcgLeadLayout = options?.layout || 'rhythm_ii';
  const durationSec = options?.durationSec ?? (layout === 'multi_3lead' ? 4.4 : 6.0);
  const calOffsetMm = 10;
  const widthMm = calOffsetMm + durationSec * 25; // 25 mm/s
  const heightMmPerLead = layout === 'multi_3lead' ? 26 : 36;
  const baselineMm = layout === 'multi_3lead' ? 16 : 22;

  const [hrMin, hrMax] = condition.hrRange;
  const heartRateBpm =
    options?.overrideHr ??
    (condition.id === 'aflutter'
      ? rand() > 0.45
        ? 150
        : 75
      : Math.round(hrMin + rand() * (hrMax - hrMin)));

  const prMs =
    condition.prMsRange[1] > 0
      ? Math.round(condition.prMsRange[0] + rand() * (condition.prMsRange[1] - condition.prMsRange[0]))
      : 0;
  const qrsMs = Math.round(
    condition.qrsMsRange[0] + rand() * (condition.qrsMsRange[1] - condition.qrsMsRange[0])
  );

  // Generate beat onset times in ms
  const totalMs = durationSec * 1000;
  const baseRrMs = 60000 / heartRateBpm;
  const beats: Array<{ onsetMs: number; isPvc: boolean }> = [];
  let cursorMs = 140 + Math.round(rand() * 140);
  let beatIdx = 0;

  while (cursorMs < totalMs - 160) {
    const isPvc = condition.id === 'pvc' && beatIdx === 2;
    beats.push({ onsetMs: cursorMs, isPvc });

    if (condition.id === 'afib') {
      // Irregularly irregular spacing
      const factor = 0.62 + rand() * 0.85;
      cursorMs += baseRrMs * factor;
    } else if (condition.id === 'pvc' && beatIdx === 1) {
      // Premature beat arrives early
      cursorMs += baseRrMs * 0.62;
    } else if (condition.id === 'pvc' && beatIdx === 2) {
      // Full compensatory pause
      cursorMs += baseRrMs * 1.38;
    } else {
      // Very slight natural jitter (<2%)
      cursorMs += baseRrMs * (0.99 + rand() * 0.02);
    }
    beatIdx += 1;
  }

  // Independent atrial P-wave onsets for 3rd-degree AV block (~75 bpm)
  const independentPOnsets: number[] = [];
  if (condition.id === 'av_block_3') {
    let pCursor = 90;
    const pRrMs = 800; // 75 bpm
    while (pCursor < totalMs - 80) {
      independentPOnsets.push(pCursor);
      pCursor += pRrMs;
    }
  }

  const leadConfigs =
    layout === 'multi_3lead'
      ? [
          { leadName: 'Lead I', mult: condition.id === 'vtach' ? -0.75 : 0.72, stFactor: 0.45 },
          { leadName: 'Lead II', mult: 1.0, stFactor: 1.0 },
          { leadName: 'aVF', mult: condition.id === 'vtach' ? -0.85 : 0.82, stFactor: 0.85 }
        ]
      : [{ leadName: 'Lead II (Rhythm)', mult: 1.0, stFactor: 1.0 }];

  const leads: EcgLeadTrace[] = leadConfigs.map((lc) => {
    const stepMs = 5; // 0.125 mm resolution — ultra smooth
    const segments: string[] = [buildCalibrationPulsePath(baselineMm)];
    const rPeaksMm: number[] = [];

    for (const b of beats) {
      const qrsStart = condition.pWavePresent && condition.id !== 'av_block_3' ? prMs : 70;
      const rOffsetMs = b.isPvc || condition.id === 'vtach' ? (b.isPvc ? 62 : qrsMs * 0.38) : qrsStart + 28 * (qrsMs / 90);
      const peakX = calOffsetMm + ((b.onsetMs + rOffsetMs) / 1000) * 25;
      if (peakX > calOffsetMm && peakX < widthMm - 2) {
        rPeaksMm.push(Number(peakX.toFixed(2)));
      }
    }

    for (let tMs = 0; tMs <= totalMs; tMs += stepMs) {
      let mv = 0;

      // Fibrillatory baseline for AFib
      if (condition.id === 'afib') {
        mv +=
          0.045 * Math.sin((tMs / 1000) * 34 + seed) +
          0.032 * Math.sin((tMs / 1000) * 53 + seed * 0.3) +
          0.02 * Math.cos((tMs / 1000) * 77);
      }

      // Sawtooth F-waves for Atrial Flutter (~300/min = 200 ms cycle)
      if (condition.id === 'aflutter') {
        const phase = ((tMs % 200) / 200);
        // Classic negative-sloping sawtooth in Lead II/aVF
        mv += (phase < 0.78 ? -0.18 * (phase / 0.78) : -0.18 + 0.24 * ((phase - 0.78) / 0.22)) * lc.mult;
      }

      // Independent P waves for Complete AV Block
      if (condition.id === 'av_block_3') {
        for (const pOnset of independentPOnsets) {
          const dp = tMs - pOnset;
          if (dp >= 0 && dp < 110) {
            mv += gaussian(dp, 45, 18, 0.16) * lc.mult;
          }
        }
      }

      // Superimpose beat waveforms
      for (const b of beats) {
        const dt = tMs - b.onsetMs;
        if (dt >= 0 && dt < 580) {
          const leadCond =
            lc.stFactor === 1
              ? condition
              : { ...condition, stElevationMm: condition.stElevationMm * lc.stFactor };
          mv += sampleBeatVoltageMv(dt, leadCond, prMs, qrsMs, lc.mult, b.isPvc);
        }
      }

      const xMm = calOffsetMm + (tMs / 1000) * 25;
      const yMm = baselineMm - mv * 10;
      segments.push(`L ${xMm.toFixed(2)} ${yMm.toFixed(2)}`);
    }

    return {
      leadName: lc.leadName,
      pathD: segments.join(' '),
      rPeaksMm
    };
  });

  const primaryPeaks = leads[0]?.rPeaksMm || [];
  let rrMmAvg = (60000 / heartRateBpm / 1000) * 25;
  if (primaryPeaks.length >= 2) {
    let sum = 0;
    for (let i = 1; i < primaryPeaks.length; i += 1) {
      sum += primaryPeaks[i] - primaryPeaks[i - 1];
    }
    rrMmAvg = sum / (primaryPeaks.length - 1);
  }

  // Highlight region for visual clue after answering
  const clueStart = primaryPeaks.length >= 2 ? Math.max(calOffsetMm + 2, primaryPeaks[1] - 12) : 25;
  const clueEnd =
    condition.id === 'pvc' && primaryPeaks.length >= 3
      ? Math.min(widthMm - 4, primaryPeaks[2] + 10)
      : Math.min(widthMm - 4, clueStart + Math.max(24, rrMmAvg + 8));

  return {
    seed,
    condition,
    heartRateBpm,
    prMs,
    qrsMs,
    rrMmAvg: Number(rrMmAvg.toFixed(2)),
    durationSec,
    widthMm,
    heightMmPerLead,
    layout,
    leads,
    clueRangeMm: [Number(clueStart.toFixed(1)), Number(clueEnd.toFixed(1))]
  };
}

function shuffleArray<T>(arr: T[]): T[] {
  const copy = [...arr];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

const AXIS_AND_LEADS_POOL: Array<{
  promptAr: string;
  promptEn: string;
  conditionId: EcgConditionId;
  correct: { en: string; ar: string };
  distractors: Array<{ en: string; ar: string }>;
  explanation: string;
  highYield: string;
}> = [
  {
    promptAr: 'أين يُوضع القطب الصدري V4 بدقة على جدار الصدر؟',
    promptEn: 'Where is precordial electrode V4 accurately placed?',
    conditionId: 'nsr',
    correct: { en: 'Left 5th ICS, Midclavicular Line', ar: 'الفراغ الوربي الخامس الأيسر — خط منتصف الترقوة' },
    distractors: [
      { en: 'Right 4th ICS, Sternal Border', ar: 'الفراغ الوربي الرابع الأيمن — حافة القص' },
      { en: 'Left 6th ICS, Midaxillary Line', ar: 'الفراغ الوربي السادس الأيسر — خط منتصف الإبط' },
      { en: 'Right 5th ICS, Anterior Axillary Line', ar: 'الفراغ الوربي الخامس الأيمن — الخط الإبطي الأمامي' }
    ],
    explanation:
      'Description: Standard precordial placement places V1–V2 at the 4th ICS (right & left sternal borders), V4 at the left 5th ICS midclavicular line, V3 midway between V2 and V4, V5 at left 5th ICS anterior axillary line, and V6 at left 5th ICS midaxillary line.',
    highYield: '★ HIGH-YIELD: كل الأقطاب V4 وV5 وV6 تقع على الجهة اليسرى في الفراغ الوربي الخامس (LT 5th ICS) وليس السادس أو الأيمن.'
  },
  {
    promptAr: 'في تخطيط القلب ثلاثي الأقطاب أعلاه (Lead I موجب وaVF موجب)، ما هو المحور الكهربائي للقلب؟',
    promptEn: 'With positive QRS in both Lead I and aVF, what is the electrical axis?',
    conditionId: 'nsr',
    correct: { en: 'Normal Axis (-30° to +90°)', ar: 'محور كهربائي طبيعي (-30° إلى +90°)' },
    distractors: [
      { en: 'Left Axis Deviation (-30° to -90°)', ar: 'انحراف المحور لليسار (-30° إلى -90°)' },
      { en: 'Right Axis Deviation (+90° to +180°)', ar: 'انحراف المحور لليمين (+90° إلى +180°)' },
      { en: 'Extreme Axis Deviation (-90° to ±180°)', ar: 'انحراف محور شديد' }
    ],
    explanation:
      'Description: Quick Two-Lead Rule: 1. Lead I positive + aVF positive = Normal Axis. 2. Lead I positive + aVF negative = Left Axis Deviation (confirm with Lead II). 3. Lead I negative + aVF positive = Right Axis Deviation. 4. Both negative = Extreme Axis.',
    highYield: '★ HIGH-YIELD: قاعدة الإبهامين: إذا كان كل من Lead I وaVF للأعلى فالمحور طبيعي مباشرة.'
  },
  {
    promptAr: 'بسرعة ورق قياسية 25 ملم/ثانية، كم يمثل المربع الكبير الواحد (5 ملم) والمربع الصغير الواحد (1 ملم)؟',
    promptEn: 'At standard 25 mm/s paper speed, what duration do 1 large box and 1 small box represent?',
    conditionId: 'av_block_1',
    correct: { en: '0.20 sec (large) & 0.04 sec (small)', ar: '0.20 ثانية (كبير) و0.04 ثانية (صغير)' },
    distractors: [
      { en: '0.40 sec (large) & 0.08 sec (small)', ar: '0.40 ثانية (كبير) و0.08 ثانية (صغير)' },
      { en: '0.10 sec (large) & 0.02 sec (small)', ar: '0.10 ثانية (كبير) و0.02 ثانية (صغير)' },
      { en: '1.00 sec (large) & 0.20 sec (small)', ar: '1.00 ثانية (كبير) و0.20 ثانية (صغير)' }
    ],
    explanation:
      'Description: At 25 mm/s: 1. Each 1 mm small box = 0.04 s (40 ms). 2. Each 5 mm large box = 0.20 s (200 ms). 3. Five large boxes = 1.0 second. 4. Vertical calibration: 10 mm = 1.0 mV.',
    highYield: '★ HIGH-YIELD: مربع كبير واحد = 200 مللي ثانية، وهو الحد الأعلى الطبيعي لمسافة PR (لذلك أي PR أطول من مربع كبير = إحصار درجة أولى).'
  },
  {
    promptAr: 'ما الحد الفاصل الصحيح طبياً لتعريف تسرع القلب (Tachycardia) وبطء القلب (Bradycardia) عند البالغين؟',
    promptEn: 'What are the exact adult thresholds for Tachycardia and Bradycardia?',
    conditionId: 'sinus_tachy',
    correct: { en: 'Tachycardia > 100 bpm, Bradycardia < 60 bpm', ar: 'التسرع > 100 نبضة/دقيقة، والبطء < 60 نبضة/دقيقة' },
    distractors: [
      { en: 'Tachycardia < 60 bpm, Bradycardia > 100 bpm', ar: 'التسرع < 60 نبضة/دقيقة، والبطء > 100 نبضة/دقيقة' },
      { en: 'Tachycardia > 120 bpm, Bradycardia < 50 bpm', ar: 'التسرع > 120 نبضة/دقيقة، والبطء < 50 نبضة/دقيقة' },
      { en: 'Tachycardia > 90 bpm, Bradycardia < 70 bpm', ar: 'التسرع > 90 نبضة/دقيقة، والبطء < 70 نبضة/دقيقة' }
    ],
    explanation:
      'Description: Normal adult resting heart rate is 60–100 bpm: 1. Rate > 100 bpm = Tachycardia (R-R < 3 large boxes). 2. Rate < 60 bpm = Bradycardia (R-R > 5 large boxes).',
    highYield: '★ HIGH-YIELD: تذكر قاعدة 300: أقل من 3 مربعات كبيرة بين R-R يعني تسرع (>100)، وأكثر من 5 مربعات كبيرة يعني بطء (<60).'
  }
];

export function generateDynamicEcgQuestion(
  mode: EcgQuestionMode,
  allowedIds?: EcgConditionId[]
): EcgDynamicQuestion {
  const pool =
    allowedIds && allowedIds.length > 0
      ? ECG_CONDITIONS.filter((c) => allowedIds.includes(c.id))
      : [...ECG_CONDITIONS];

  if (mode === 'axis_leads') {
    const item = AXIS_AND_LEADS_POOL[Math.floor(Math.random() * AXIS_AND_LEADS_POOL.length)];
    const strip = generateEcgStrip(item.conditionId, { layout: 'multi_3lead' });
    const options = shuffleArray([
      { id: 'opt-correct', labelEn: item.correct.en, labelAr: item.correct.ar, isCorrect: true },
      ...item.distractors.map((d, idx) => ({
        id: `opt-d-${idx}`,
        labelEn: d.en,
        labelAr: d.ar,
        isCorrect: false
      }))
    ]);
    return {
      id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      strip,
      promptAr: item.promptAr,
      promptEn: item.promptEn,
      options,
      correctAnswerLabel: `${item.correct.en} — ${item.correct.ar}`,
      explanationText: item.explanation,
      highYieldNote: item.highYield
    };
  }

  if (mode === 'rate_calc') {
    // Pick a regular rhythm so 1500/mm or 300/large-boxes calculation is exact
    const regularPool = pool.filter((c) => c.regular && c.id !== 'av_block_3');
    const target = regularPool[Math.floor(Math.random() * regularPool.length)] || ECG_CONDITIONS[0];
    const strip = generateEcgStrip(target.id, { layout: 'rhythm_ii' });
    const trueHr = strip.heartRateBpm;
    const largeBoxes = Number((strip.rrMmAvg / 5).toFixed(1));

    const offsets = shuffleArray([-32, -18, 22, 38, -24, 28]);
    const distractorHrs: number[] = [];
    for (const off of offsets) {
      const candidate = Math.max(28, Math.min(230, trueHr + off));
      if (Math.abs(candidate - trueHr) >= 12 && !distractorHrs.includes(candidate)) {
        distractorHrs.push(candidate);
      }
      if (distractorHrs.length === 3) break;
    }

    const options = shuffleArray([
      {
        id: 'hr-correct',
        labelEn: `~${trueHr} bpm`,
        labelAr: `حوالي ${trueHr} نبضة/دقيقة`,
        isCorrect: true
      },
      ...distractorHrs.map((hr, idx) => ({
        id: `hr-d-${idx}`,
        labelEn: `~${hr} bpm`,
        labelAr: `حوالي ${hr} نبضة/دقيقة`,
        isCorrect: false
      }))
    ]);

    return {
      id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      mode,
      strip,
      promptAr: 'استخدم الفرجار الرقمي أو المربعات لحساب معدل النبض (Heart Rate) في هذا الشريط:',
      promptEn: 'Measure the R-R interval and calculate the ventricular Heart Rate:',
      options,
      correctAnswerLabel: `~${trueHr} bpm (${target.nameEn})`,
      explanationText: `Description: Regular rhythm measurement: 1. Average R-R interval ≈ ${strip.rrMmAvg} mm (${largeBoxes} large boxes). 2. Using the exact formula: 1500 ÷ ${strip.rrMmAvg} ≈ ${trueHr} bpm (or 300 ÷ ${largeBoxes} large boxes). 3. Underlying rhythm: ${target.nameEn} (${target.nameAr}).`,
      highYieldNote: `★ HIGH-YIELD: لحساب النبض بدقة في الإيقاع المنتظم اقسم 1500 على عدد المربعات الصغيرة بين R-R، أو 300 على عدد المربعات الكبيرة.`
    };
  }

  // Default: 'rhythm_id' or 'guided_steps'
  const target = pool[Math.floor(Math.random() * pool.length)] || ECG_CONDITIONS[0];
  const layout: EcgLeadLayout =
    target.id === 'stemi_anterior' && Math.random() > 0.4 ? 'multi_3lead' : 'rhythm_ii';
  const strip = generateEcgStrip(target.id, { layout });

  const others = shuffleArray(ECG_CONDITIONS.filter((c) => c.id !== target.id)).slice(0, 3);
  const options = shuffleArray([
    {
      id: target.id,
      labelEn: target.nameEn,
      labelAr: target.nameAr,
      isCorrect: true
    },
    ...others.map((o) => ({
      id: o.id,
      labelEn: o.nameEn,
      labelAr: o.nameAr,
      isCorrect: false
    }))
  ]);

  const guidedSummary =
    mode === 'guided_steps'
      ? `الخطوات السريعة: النبض ≈ ${strip.heartRateBpm} bpm • الانتظام: ${target.regular ? 'منتظم' : 'غير منتظم'} • موجة P: ${target.pWavePresent ? 'موجودة' : 'غائبة/مخفية'} • عرض QRS: ${strip.qrsMs} ms`
      : '';

  const promptAr =
    mode === 'guided_steps'
      ? `اقرأ الشريط منهجياً ثم اختر التشخيص الأدق:\n${guidedSummary}`
      : 'ما هو التشخيص الأدق لشريط تخطيط القلب المعروض أعلاه؟';

  const promptEn =
    mode === 'guided_steps'
      ? 'Use the 4-step clinical readout to identify the exact diagnosis:'
      : 'Identify the primary ECG rhythm or pathology shown above:';

  const findingsBullet = target.keyFindingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ');
  const findingsArLine = target.keyFindingsAr.join(' • ');

  return {
    id: `ecg-q-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    mode,
    strip,
    promptAr,
    promptEn,
    options,
    correctAnswerLabel: `${target.nameEn} (${target.nameAr})`,
    explanationText: `Description: ${target.nameEn} — HR ~${strip.heartRateBpm} bpm, QRS ${strip.qrsMs} ms${strip.prMs > 0 ? `, PR ${strip.prMs} ms` : ''}. Key findings: ${findingsBullet}\nالملخص العربي: ${findingsArLine}`,
    highYieldNote: `★ HIGH-YIELD: ${target.highYieldAr}`
  };
}
