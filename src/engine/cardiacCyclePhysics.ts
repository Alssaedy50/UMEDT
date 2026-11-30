import {
  AnatomicalStructureMeta,
  SimulationAnimationStage,
  SimulationManifest,
  SimulationParameterSpec
} from '../types/simulation';

export type CardiacPhaseId =
  | 'atrial_systole'
  | 'isovolumetric_contraction'
  | 'ventricular_ejection'
  | 'isovolumetric_relaxation'
  | 'rapid_filling'
  | 'diastasis';

export interface CardiacCycleState {
  /** Normalized cycle progress in [0, 1) */
  phaseNorm: number;
  /** Elapsed time inside current beat (seconds) */
  beatTimeSec: number;
  /** RR interval duration (seconds) */
  rrIntervalSec: number;
  heartRateBpm: number;
  phaseId: CardiacPhaseId;
  phaseLabelAr: string;
  phaseLabelEn: string;
  phaseDescriptionAr: string;
  /** Pressures in mmHg */
  lvPressureMmHg: number;
  aorticPressureMmHg: number;
  laPressureMmHg: number;
  rvPressureMmHg: number;
  paPressureMmHg: number;
  /** Left Ventricular Volume in mL */
  lvVolumeMl: number;
  /** Derived hemodynamic indices */
  edvMl: number;
  esvMl: number;
  strokeVolumeMl: number;
  ejectionFractionPct: number;
  cardiacOutputLMin: number;
  /** Valve aperture factors 0 (closed) .. 1 (fully open), derived from pressure gradients */
  mitralOpen: number;
  tricuspidOpen: number;
  aorticOpen: number;
  pulmonaryOpen: number;
  /** Mechanical contraction factors 0 (relaxed) .. 1 (peak contraction) */
  atrialContraction: number;
  ventricularContraction: number;
  /** Synchronized Lead II ECG voltage in mV */
  ecgMv: number;
  /** Heart sound instantaneous trigger windows */
  s1Intensity: number; // Lub — AV valve closure
  s2Intensity: number; // Dub — Semilunar valve closure
}

export const CARDIAC_CYCLE_STAGES: SimulationAnimationStage[] = [
  {
    id: 'atrial_systole',
    labelAr: 'الانقباض الأذيني (Atrial Systole)',
    labelEn: 'Atrial Systole',
    startNorm: 0.0,
    endNorm: 0.11,
    descriptionAr:
      'ينقبض الأذينان عقب موجة P في تخطيط القلب لدفع آخر 20% من الدم نحو البطينين عبر الصمامين التاجي وثلاثي الشرفات.'
  },
  {
    id: 'isovolumetric_contraction',
    labelAr: 'الانقباض متساوي الحجم (Isovolumetric Contraction)',
    labelEn: 'Isovolumetric Contraction',
    startNorm: 0.11,
    endNorm: 0.17,
    descriptionAr:
      'يرتفع ضغط البطينين بسرعة مع مركب QRS، فيُغلق الصمامان الأذينيان البطينيان (الصوت القلبي الأول S1) بينما تبقى الصمامات الهلالية مغلقة.'
  },
  {
    id: 'ventricular_ejection',
    labelAr: 'قذف البطينين (Ventricular Ejection)',
    labelEn: 'Ventricular Ejection',
    startNorm: 0.17,
    endNorm: 0.43,
    descriptionAr:
      'عندما يتجاوز ضغط البطين الأيسر ضغط الأبهر (~80 mmHg) ينفتح الصمام الأبهري والرئوي ويُقذف الدم المؤكسج وغير المؤكسج إلى الدورتين.'
  },
  {
    id: 'isovolumetric_relaxation',
    labelAr: 'الارتخاء متساوي الحجم (Isovolumetric Relaxation)',
    labelEn: 'Isovolumetric Relaxation',
    startNorm: 0.43,
    endNorm: 0.51,
    descriptionAr:
      'يهبط ضغط البطينين أسفل ضغط الأبهر والشريان الرئوي عقب موجة T، فينغلق الصمامان الأبهري والرئوي محدثَين الصوت القلبي الثاني S2 وثلمة الديكروتيك.'
  },
  {
    id: 'rapid_filling',
    labelAr: 'الامتلاء البطيني السريع (Rapid Ventricular Filling)',
    labelEn: 'Rapid Filling',
    startNorm: 0.51,
    endNorm: 0.74,
    descriptionAr:
      'ينخفض ضغط البطينين دون الضغط الأذيني فينفتح الصمامان التاجي وثلاثي الشرفات، ويتدفق قرابة 70% من حجم الامتلاء بشكل سلبي سريع.'
  },
  {
    id: 'diastasis',
    labelAr: 'الامتلاء البطيء / الركود الانبساطي (Diastasis)',
    labelEn: 'Diastasis (Reduced Filling)',
    startNorm: 0.74,
    endNorm: 1.0,
    descriptionAr:
      'يتباطأ تدفق الدم نحو البطينين مع تقارب الضغط الأذيني والبطيني قبل بدء موجة P للدورة القلبية التالية.'
  }
];

export const CARDIAC_ANATOMICAL_STRUCTURES: AnatomicalStructureMeta[] = [
  {
    id: 'right_atrium',
    nameEn: 'Right Atrium',
    nameAr: 'الأذين الأيمن',
    category: 'chamber',
    termLookupKeys: ['Right Atrium', 'Atrium', 'Atrial'],
    physiologicalRoleAr:
      'يستقبل الدم غير المؤكسج العائد من الجسم عبر الوريدين الأجوفين العلوي والسفلي، ويحتوي على العقدة الجيبية الأذينية (SA Node).',
    physiologicalRoleEn:
      'Receives deoxygenated systemic venous blood from the venae cavae and houses the sinoatrial (SA) pacemaker node.',
    clinicalNoteAr: 'توسّع الأذين الأيمن يظهر بموجة P مدببة (P pulmonale) في تخطيط القلب.',
    linkedTopicKeywords: ['cardiac', 'heart', 'atrium', 'circulation'],
    colorHex: '#2563eb'
  },
  {
    id: 'right_ventricle',
    nameEn: 'Right Ventricle',
    nameAr: 'البطين الأيمن',
    category: 'chamber',
    termLookupKeys: ['Right Ventricle', 'Ventricle', 'Ventricular'],
    physiologicalRoleAr:
      'يضخ الدم غير المؤكسج عبر الصمام الرئوي إلى الشريان الرئوي نحو الرئتين بضغط انقباضي منخفض نسبياً (~25 mmHg).',
    physiologicalRoleEn:
      'Pumps deoxygenated blood through the pulmonary valve into the pulmonary circulation at low pressure (~25/4 mmHg).',
    clinicalNoteAr: 'جداره العضلي أرق من البطين الأيسر بمقدار الثلث نظراً لانخفاض مقاومة الدورة الرئوية.',
    linkedTopicKeywords: ['cardiac', 'ventricle', 'pulmonary'],
    colorHex: '#1d4ed8'
  },
  {
    id: 'left_atrium',
    nameEn: 'Left Atrium',
    nameAr: 'الأذين الأيسر',
    category: 'chamber',
    termLookupKeys: ['Left Atrium', 'Atrium', 'Pulmonary'],
    physiologicalRoleAr:
      'يستقبل الدم المؤكسج العائد من الرئتين عبر الأوردة الرئوية الأربعة ويدفعه عبر الصمام التاجي إلى البطين الأيسر.',
    physiologicalRoleEn:
      'Receives oxygenated blood from the four pulmonary veins and delivers it across the mitral valve into the left ventricle.',
    clinicalNoteAr: 'تضيق الصمام التاجي يؤدي لارتفاع ضغط الأذين الأيسر واحتقان الرئة.',
    linkedTopicKeywords: ['cardiac', 'atrium', 'mitral'],
    colorHex: '#dc2626'
  },
  {
    id: 'left_ventricle',
    nameEn: 'Left Ventricle',
    nameAr: 'البطين الأيسر',
    category: 'chamber',
    termLookupKeys: ['Left Ventricle', 'Ventricle', 'Myocardium', 'Systole'],
    physiologicalRoleAr:
      'الحجرة العضلية الأقوى في القلب؛ تولد ضغطاً انقباضياً ~120 mmHg لقذف الدم المؤكسج عبر الصمام الأبهري إلى كامل الجسم.',
    physiologicalRoleEn:
      'Primary high-pressure pumping chamber generating ~120 mmHg systolic pressure to perfuse systemic circulation via the aorta.',
    clinicalNoteAr: 'الكسْر القذفي الطبيعي (Ejection Fraction) يتراوح بين 55% و70%.',
    linkedTopicKeywords: ['cardiac', 'ventricle', 'systole', 'heart failure'],
    colorHex: '#b91c1c'
  },
  {
    id: 'tricuspid_valve',
    nameEn: 'Tricuspid Valve',
    nameAr: 'الصمام ثلاثي الشرفات',
    category: 'valve',
    termLookupKeys: ['Tricuspid Valve', 'Tricuspid', 'Valve'],
    physiologicalRoleAr:
      'صمام أذيني بطيني أيمن يمنع ارتجاع الدم من البطين الأيمن إلى الأذين الأيمن أثناء الانقباض البطيني.',
    physiologicalRoleEn:
      'Right atrioventricular valve preventing systolic regurgitation from the right ventricle into the right atrium.',
    clinicalNoteAr: 'يسهم انغلاقه مع الصمام التاجي في تكوين الصوت القلبي الأول (S1).',
    linkedTopicKeywords: ['valve', 'cardiac', 'auscultation'],
    colorHex: '#38bdf8'
  },
  {
    id: 'pulmonary_valve',
    nameEn: 'Pulmonary Valve',
    nameAr: 'الصمام الرئوي',
    category: 'valve',
    termLookupKeys: ['Pulmonary Valve', 'Semilunar Valve', 'Valve'],
    physiologicalRoleAr:
      'صمام هلالي ينفتح عند ارتفاع ضغط البطين الأيمن فوق ضغط الشريان الرئوي (~8–10 mmHg) وينغلق في بداية الانبساط.',
    physiologicalRoleEn:
      'Semilunar outflow valve opening during RV ejection and closing at diastole onset to prevent pulmonary regurgitation.',
    clinicalNoteAr: 'تأخر انغلاقه أثناء الشهيق يفسّر الانشطار الفسيولوجي للصوت القلبي الثاني (S2).',
    linkedTopicKeywords: ['valve', 'pulmonary', 'heart sounds'],
    colorHex: '#0ea5e9'
  },
  {
    id: 'mitral_valve',
    nameEn: 'Mitral (Bicuspid) Valve',
    nameAr: 'الصمام التاجي (ثنائي الشرفات)',
    category: 'valve',
    termLookupKeys: ['Mitral Valve', 'Mitral', 'Bicuspid', 'Valve'],
    physiologicalRoleAr:
      'ينظم مرور الدم المؤكسج من الأذين الأيسر إلى البطين الأيسر أثناء الانبساط ويمنع ارتجاعه خلال الانقباض.',
    physiologicalRoleEn:
      'Left atrioventricular valve permitting diastolic LV filling and sealing tightly during high-pressure systole.',
    clinicalNoteAr: 'انغلاقه هو المكوّن الأساسي للصوت القلبي الأول (M1 من S1) ويُسمع بوضوح عند قمة القلب.',
    linkedTopicKeywords: ['mitral', 'valve', 'cardiac'],
    colorHex: '#f59e0b'
  },
  {
    id: 'aortic_valve',
    nameEn: 'Aortic Valve',
    nameAr: 'الصمام الأبهري',
    category: 'valve',
    termLookupKeys: ['Aortic Valve', 'Aortic', 'Semilunar', 'Valve'],
    physiologicalRoleAr:
      'صمام هلالي ثلاثي الشرفات ينفتح عندما يتجاوز ضغط البطين الأيسر الضغط الانبساطي للأبهر (~80 mmHg).',
    physiologicalRoleEn:
      'Three-cusp semilunar valve opening when LV pressure exceeds aortic diastolic pressure (~80 mmHg) and closing to create the dicrotic notch.',
    clinicalNoteAr: 'انغلاقه يُحدث المكوّن A2 من الصوت القلبي الثاني (S2) وثلمة الديكروتيك على منحنى الأبهر.',
    linkedTopicKeywords: ['aortic', 'valve', 'wiggers'],
    colorHex: '#fbbf24'
  },
  {
    id: 'aorta',
    nameEn: 'Aorta (Aortic Arch)',
    nameAr: 'الشريان الأبهر (قوس الأبهر)',
    category: 'vessel',
    termLookupKeys: ['Aorta', 'Aortic', 'Artery', 'Systemic'],
    physiologicalRoleAr:
      'الشريان الجهازي الرئيسي؛ يخزّن جداره المرن الطاقة خلال الانقباض ليحافظ على تدفق الدم الانبساطي (تأثير ويندكيسل Windkessel).',
    physiologicalRoleEn:
      'Elastic systemic conduit whose recoil (Windkessel effect) sustains arterial pressure and coronary perfusion during diastole.',
    clinicalNoteAr: 'الضغط الأبهري الطبيعي ~120/80 mmHg وتغذي الشرايين التاجية عضلة القلب أساساً أثناء الانبساط.',
    linkedTopicKeywords: ['aorta', 'vascular', 'blood pressure'],
    colorHex: '#ef4444'
  },
  {
    id: 'pulmonary_artery',
    nameEn: 'Pulmonary Trunk & Arteries',
    nameAr: 'الجذع والشرايين الرئوية',
    category: 'vessel',
    termLookupKeys: ['Pulmonary Artery', 'Pulmonary', 'Artery'],
    physiologicalRoleAr:
      'ينقل الدم غير المؤكسج من البطين الأيمن إلى الرئتين اليمنى واليسرى لتبادل الغازات في الأسناخ الرئوية.',
    physiologicalRoleEn:
      'Carries deoxygenated venous blood from the right ventricle to the pulmonary capillary bed for oxygenation.',
    clinicalNoteAr: 'فرط ضغط الشريان الرئوي يزيد الحمل البعدي (Afterload) على البطين الأيمن.',
    linkedTopicKeywords: ['pulmonary', 'circulation', 'vascular'],
    colorHex: '#3b82f6'
  },
  {
    id: 'vena_cava',
    nameEn: 'Superior & Inferior Vena Cava',
    nameAr: 'الوريد الأجوف العلوي والسفلي',
    category: 'vessel',
    termLookupKeys: ['Vena Cava', 'Venous', 'Vein'],
    physiologicalRoleAr:
      'يعيدان الدم الوريدي منخفض الأكسجين من الجزء العلوي والسفلي للجسم مباشرة إلى الأذين الأيمن.',
    physiologicalRoleEn:
      'Major systemic veins returning low-pressure deoxygenated blood into the right atrium (preload determinant).',
    clinicalNoteAr: 'الضغط الوريدي الوداجي (JVP) يعكس مباشرة تقلبات ضغط الأذين الأيمن (موجات a, c, v).',
    linkedTopicKeywords: ['vena cava', 'venous', 'preload'],
    colorHex: '#1e40af'
  },
  {
    id: 'conduction_septum',
    nameEn: 'Interventricular Septum & Conduction System',
    nameAr: 'الحاجز بين البطينين ونظام التوصيل الكهربائي',
    category: 'conduction',
    termLookupKeys: ['Conduction', 'ECG', 'Electrocardiogram', 'Septum', 'Purkinje'],
    physiologicalRoleAr:
      'يفصل البطينين ويحمل حزمة هيس وألياف بوركنجي التي تنقل النبضة الكهربائية بدقة لتزامن انقباض البطينين مع مركب QRS.',
    physiologicalRoleEn:
      'Muscular septum housing the His-Purkinje conduction network coordinating rapid synchronized ventricular depolarization (QRS).',
    clinicalNoteAr: 'تأخير العقدة الأذينية البطينية (AV Node) يمنح البطينين وقتاً كافياً للامتلاء قبل الانقباض.',
    linkedTopicKeywords: ['ecg', 'conduction', 'action potential', 'arrhythmia'],
    colorHex: '#10b981'
  }
];

export const CARDIAC_CYCLE_PARAMETERS: SimulationParameterSpec[] = [
  {
    id: 'heartRateBpm',
    labelAr: 'معدل ضربات القلب (HR)',
    labelEn: 'Heart Rate',
    unit: 'BPM',
    min: 40,
    max: 180,
    step: 1,
    defaultValue: 72
  },
  {
    id: 'playbackSpeed',
    labelAr: 'سرعة المحاكاة',
    labelEn: 'Playback Speed',
    unit: 'x',
    min: 0.25,
    max: 2.0,
    step: 0.25,
    defaultValue: 1.0
  }
];

function gaussian(x: number, mu: number, sigma: number): number {
  const z = (x - mu) / sigma;
  return Math.exp(-0.5 * z * z);
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp((x - edge0) / (edge1 - edge0), 0, 1);
  return t * t * (3 - 2 * t);
}

/**
 * Computes scientifically coherent Wiggers-diagram pressures, ventricular volume,
 * valve openings (from actual pressure gradients), chamber mechanics, Lead II ECG,
 * and S1/S2 heart sound triggers at normalized phase `phaseNorm` in [0, 1).
 */
export function evaluateCardiacCycle(
  rawPhaseNorm: number,
  rawHeartRateBpm = 72
): CardiacCycleState {
  const phaseNorm = ((rawPhaseNorm % 1) + 1) % 1;
  const heartRateBpm = clamp(Math.round(rawHeartRateBpm), 40, 180);
  const rrIntervalSec = 60 / heartRateBpm;
  const beatTimeSec = phaseNorm * rrIntervalSec;

  // Mild physiological Frank-Starling filling adjustment at high tachycardia (>135 BPM)
  const tachycardiaFactor = clamp((heartRateBpm - 125) / 55, 0, 1);
  const edvMl = Math.round(120 - tachycardiaFactor * 16);
  const esvMl = Math.round(50 - tachycardiaFactor * 4);
  const strokeVolumeMl = Math.max(38, edvMl - esvMl);
  const ejectionFractionPct = Math.round((strokeVolumeMl / edvMl) * 100);
  const cardiacOutputLMin = Math.round(((heartRateBpm * strokeVolumeMl) / 1000) * 10) / 10;

  // 1. Left Atrial Pressure (mmHg): baseline 6.2, a-wave (~12.6), c-wave (~10), v-wave (~11.8) + y-descent
  const laPressureMmHg =
    6.4 +
    6.4 * gaussian(phaseNorm, 0.055, 0.028) + // a-wave
    3.4 * gaussian(phaseNorm, 0.14, 0.022) + // c-wave (AV valve bulging)
    5.4 * gaussian(phaseNorm, 0.505, 0.068) + // v-wave + gradual y-descent through rapid filling
    1.4 * gaussian(phaseNorm, 0.62, 0.075) - // sustained venous return driving rapid filling
    1.8 * gaussian(phaseNorm, 0.28, 0.055); // x-descent

  // 2. Left Ventricular Pressure (mmHg): diastolic nadir ~3.8 (elastic recoil suction) -> sharp systolic peak 122
  const systoleUp = smoothstep(0.105, 0.175, phaseNorm);
  const systolePeak = gaussian(phaseNorm, 0.295, 0.088);
  const systoleDown = 1 - smoothstep(0.39, 0.505, phaseNorm);
  const atrialKickBump = 3.2 * gaussian(phaseNorm, 0.068, 0.032);
  const earlyDiastolicSuction = -2.2 * gaussian(phaseNorm, 0.59, 0.085);
  const diastolicBase =
    5.4 +
    earlyDiastolicSuction +
    2.6 * smoothstep(0.68, 0.98, phaseNorm) +
    atrialKickBump;
  const lvSystolicEnvelope = systoleUp * systoleDown * (96 + 26 * systolePeak);
  const lvPressureMmHg = Math.max(3.2, diastolicBase + lvSystolicEnvelope);

  // 3. Aortic Pressure (mmHg): ~80 diastolic -> tracks LV during ejection (120) -> dicrotic notch at 0.435
  const ejectionTracking =
    smoothstep(0.165, 0.215, phaseNorm) * (1 - smoothstep(0.395, 0.445, phaseNorm));
  const dicroticNotch = -5.5 * gaussian(phaseNorm, 0.438, 0.014);
  const dicroticWave = 3.8 * gaussian(phaseNorm, 0.475, 0.024);
  // Exponential Windkessel runoff from 0.44 around through 0.16
  const runoffProgress = phaseNorm >= 0.44 ? phaseNorm - 0.44 : phaseNorm + (1 - 0.44);
  const windkesselDecay = 79 + 26 * Math.exp(-runoffProgress * 2.45);
  const aorticPressureMmHg =
    windkesselDecay * (1 - ejectionTracking) +
    Math.max(windkesselDecay, lvPressureMmHg - 2.2) * ejectionTracking +
    dicroticNotch +
    dicroticWave;

  // 4. Right Ventricular & Pulmonary Artery pressures (scaled physiological right-heart pressures)
  const rvPressureMmHg = 2.8 + (lvPressureMmHg - 4.5) * 0.195;
  const paPressureMmHg = 8.5 + (aorticPressureMmHg - 78) * 0.36;

  // 5. Left Ventricular Volume (mL)
  let lvVolumeMl = edvMl;
  if (phaseNorm < 0.11) {
    // Atrial systole adds final ~20% filling
    lvVolumeMl = edvMl - 16 + 16 * smoothstep(0.0, 0.105, phaseNorm);
  } else if (phaseNorm < 0.17) {
    // Isovolumetric contraction: volume stays constant at EDV
    lvVolumeMl = edvMl;
  } else if (phaseNorm < 0.43) {
    // Ejection: rapid then reduced emptying EDV -> ESV
    const t = smoothstep(0.17, 0.43, phaseNorm);
    lvVolumeMl = edvMl - (edvMl - esvMl) * Math.pow(t, 0.78);
  } else if (phaseNorm < 0.51) {
    // Isovolumetric relaxation: volume stays constant at ESV
    lvVolumeMl = esvMl;
  } else if (phaseNorm < 0.74) {
    // Rapid filling (~70% of stroke volume returns quickly)
    const t = smoothstep(0.51, 0.74, phaseNorm);
    lvVolumeMl = esvMl + (edvMl - 16 - esvMl) * (0.82 * t);
  } else {
    // Diastasis (slow filling up to pre-atrial-kick volume)
    const t = smoothstep(0.74, 1.0, phaseNorm);
    const startVol = esvMl + (edvMl - 16 - esvMl) * 0.82;
    lvVolumeMl = startVol + (edvMl - 16 - startVol) * t;
  }

  // 6. Valve Apertures derived directly from chamber pressure gradients
  const avGradient = laPressureMmHg - lvPressureMmHg;
  const mitralOpen =
    phaseNorm >= 0.11 && phaseNorm < 0.505
      ? 0
      : clamp(smoothstep(-0.4, 2.2, avGradient), 0, 1);
  const tricuspidOpen = mitralOpen;

  const semilunarGradient = lvPressureMmHg - aorticPressureMmHg;
  const aorticOpen =
    phaseNorm >= 0.165 && phaseNorm <= 0.438
      ? clamp(smoothstep(-3.0, 2.5, semilunarGradient + 2.8), 0, 1)
      : 0;
  const pulmonaryOpen = aorticOpen;

  // 7. Mechanical chamber contraction factors
  const atrialContraction = clamp(gaussian(phaseNorm, 0.055, 0.036), 0, 1);
  const ventricularContraction = clamp(
    smoothstep(0.11, 0.25, phaseNorm) * (1 - smoothstep(0.39, 0.53, phaseNorm)),
    0,
    1
  );

  // 8. Synchronized Lead II ECG waveform (mV)
  const pWave = 0.18 * gaussian(phaseNorm, 0.032, 0.018);
  const qWave = -0.14 * gaussian(phaseNorm, 0.102, 0.0065);
  const rWave = 1.25 * gaussian(phaseNorm, 0.116, 0.0082);
  const sWave = -0.26 * gaussian(phaseNorm, 0.132, 0.0075);
  const tWave = 0.34 * gaussian(phaseNorm, 0.365, 0.032);
  const ecgMv = Math.round((pWave + qWave + rWave + sWave + tWave) * 1000) / 1000;

  // 9. Heart sounds (S1 at AV closure ~0.115, S2 at semilunar closure ~0.435)
  const s1Intensity = gaussian(phaseNorm, 0.118, 0.012);
  const s2Intensity = gaussian(phaseNorm, 0.436, 0.011);

  // 10. Resolve active stage metadata
  const stage =
    CARDIAC_CYCLE_STAGES.find((s) => phaseNorm >= s.startNorm && phaseNorm < s.endNorm) ||
    CARDIAC_CYCLE_STAGES[CARDIAC_CYCLE_STAGES.length - 1];

  return {
    phaseNorm,
    beatTimeSec,
    rrIntervalSec,
    heartRateBpm,
    phaseId: stage.id as CardiacPhaseId,
    phaseLabelAr: stage.labelAr,
    phaseLabelEn: stage.labelEn,
    phaseDescriptionAr: stage.descriptionAr,
    lvPressureMmHg: Math.round(lvPressureMmHg * 10) / 10,
    aorticPressureMmHg: Math.round(aorticPressureMmHg * 10) / 10,
    laPressureMmHg: Math.round(laPressureMmHg * 10) / 10,
    rvPressureMmHg: Math.round(rvPressureMmHg * 10) / 10,
    paPressureMmHg: Math.round(paPressureMmHg * 10) / 10,
    lvVolumeMl: Math.round(lvVolumeMl * 10) / 10,
    edvMl,
    esvMl,
    strokeVolumeMl,
    ejectionFractionPct,
    cardiacOutputLMin,
    mitralOpen,
    tricuspidOpen,
    aorticOpen,
    pulmonaryOpen,
    atrialContraction,
    ventricularContraction,
    ecgMv,
    s1Intensity,
    s2Intensity
  };
}

/**
 * Generates sampled Wiggers & ECG lookup curve across one full cardiac cycle (0..1)
 * for real-time oscilloscope rendering and package scientific data JSON.
 */
export function sampleFullCardiacCycleCurves(
  heartRateBpm = 72,
  sampleCount = 120
): Array<{
  phaseNorm: number;
  lvPressure: number;
  aorticPressure: number;
  laPressure: number;
  lvVolume: number;
  ecgMv: number;
}> {
  const count = Math.max(24, Math.min(360, Math.round(sampleCount)));
  const points: Array<{
    phaseNorm: number;
    lvPressure: number;
    aorticPressure: number;
    laPressure: number;
    lvVolume: number;
    ecgMv: number;
  }> = [];

  for (let i = 0; i < count; i++) {
    const p = i / count;
    const st = evaluateCardiacCycle(p, heartRateBpm);
    points.push({
      phaseNorm: Math.round(p * 1000) / 1000,
      lvPressure: st.lvPressureMmHg,
      aorticPressure: st.aorticPressureMmHg,
      laPressure: st.laPressureMmHg,
      lvVolume: st.lvVolumeMl,
      ecgMv: st.ecgMv
    });
  }
  return points;
}

export function createCardiacCycleBenchmarkManifest(): SimulationManifest {
  return {
    schemaVersion: '1.0',
    id: 'umedt-sim-cardiac-cycle-3d',
    title: 'Interactive 3D Cardiac Cycle Simulation',
    titleAr: 'محاكاة الدورة القلبية التفاعلية ثلاثية الأبعاد',
    version: '1.0.0',
    author: 'UMEDT Medical Physiology Lab',
    classification: 'validated_simulation',
    scientificValidationNote:
      'نموذج فسيولوجي مترابط لمعادلات مخطط ويغرز (Wiggers Diagram)، وتدرّجات الضغط الصمامية، ومنحنى تخطيط القلب الكهربائي (Lead II ECG)، والأصوات القلبية S1/S2.',
    runtime: 'cardiac-cycle-v1',
    entryHtml: 'index.html',
    summaryAr:
      'محاكاة طبية تفاعلية ثلاثية الأبعاد تعمل دون إنترنت بالكامل: تشمل الحجرات الأربع، الصمامات الأربع، تدفق الدم المؤكسج وغير المؤكسج، منحنيات الضغط والحجم، تخطيط القلب ECG، الأصوات القلبية S1/S2، والتحكم بمعدل النبض 40–180 BPM.',
    summaryEn:
      'Offline-first 3D interactive cardiac cycle simulation featuring four chambers, pressure-driven heart valves, directional oxygenated/deoxygenated blood flow, synchronized Wiggers curves, Lead II ECG, S1/S2 sounds, and live heart rate control (40-180 BPM).',
    specialty: 'Cardiovascular Physiology',
    tags: ['Cardiology', 'Cardiac Cycle', 'Wiggers Diagram', 'ECG', 'Heart Valves', '3D'],
    educationalObjectivesAr: [
      'التمييز البصري والفسيولوجي بين الانقباض الأذيني، الانقباض والارتخاء متساويَي الحجم، القذف، والامتلاء السريع.',
      'ربط تدرّجات الضغط بين الأذينين والبطينين والأبهر بلحظات انفتاح وانغلاق الصمامات الأربع وظهور الصوتين S1 وS2.',
      'تتبّع مسار الدم غير المؤكسج (الأزرق) والمؤكسج (الأحمر) وملاحظة تأثير تغيّر معدل النبض على النتاج القلبي (CO).'
    ],
    equations: [
      'SV = EDV - ESV (mL)',
      'EF = (SV / EDV) × 100 (%)',
      'CO = (HR × SV) / 1000 (L/min)',
      'RR = 60 / HR (s)',
      'AV Valve Open ⇔ P_atrium > P_ventricle',
      'Semilunar Valve Open ⇔ P_ventricle > P_artery'
    ],
    parameters: CARDIAC_CYCLE_PARAMETERS,
    stages: CARDIAC_CYCLE_STAGES,
    structures: CARDIAC_ANATOMICAL_STRUCTURES,
    requiredFiles: [
      'manifest.json',
      'index.html',
      'styles.css',
      'simulation.js',
      'data/cardiac_physiology.json'
    ],
    academicDefaults: {
      academicLevel: '2',
      academicTerm: '1'
    },
    createdAt: '2026-11-29T00:00:00.000Z',
    updatedAt: '2026-11-29T00:00:00.000Z'
  };
}
