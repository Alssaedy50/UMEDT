export type EcgConditionId =
  | 'nsr'
  | 'sinus_tachy'
  | 'sinus_brady'
  | 'sinus_arrhythmia'
  | 'afib'
  | 'aflutter'
  | 'svt'
  | 'pac'
  | 'vtach'
  | 'vfib'
  | 'torsades'
  | 'pvc'
  | 'av_block_1'
  | 'av_block_2_mobitz1'
  | 'av_block_2_mobitz2'
  | 'av_block_3'
  | 'rbbb'
  | 'lbbb'
  | 'wpw'
  | 'stemi_anterior'
  | 'stemi_inferior'
  | 'pericarditis'
  | 'hyperkalemia'
  | 'hypokalemia';

export type EcgQuestionMode =
  | 'rhythm_id'
  | 'rate_calc'
  | 'axis_leads'
  | 'guided_steps'
  | 'rapid_osce';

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
  differentialPairIds?: EcgConditionId[];
}

export interface EcgLeadTrace {
  leadName: string;
  pathD: string;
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
  timeLimitSec?: number;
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
    highYieldEn: 'Verify all 4 pillars: Rate 60–100, Regular R-R, upright P before every QRS, PR 120–200 ms.',
    highYieldAr: 'لا تشخص النظم الجيبي الطبيعي إلا بتحقق 4 شروط: نبض 60–100، انتظام R-R، موجة P قبل كل QRS، ومسافة PR بين 120 و200 مللي ثانية.',
    differentialPairIds: ['sinus_arrhythmia', 'av_block_1', 'sinus_brady']
  },
  {
    id: 'sinus_tachy',
    nameEn: 'Sinus Tachycardia',
    nameAr: 'تسرع القلب الجيبي',
    category: 'sinus',
    hrRange: [112, 146],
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
      'Usually secondary to fever, pain, hypovolemia, anemia, or anxiety'
    ],
    keyFindingsAr: [
      'إيقاع منتظم بمركب QRS ضيق ومعدل نبض أعلى من 100 نبضة/دقيقة',
      'موجة P طبيعية ومستمرة قبل كل مركب QRS',
      'غالباً استجابة فسيولوجية ويُعالج السبب الأساسي'
    ],
    highYieldEn: 'Tachycardia is HR > 100 bpm. Treat the underlying cause rather than suppressing the sinus node.',
    highYieldAr: 'تسرع القلب يعني نبضاً أعلى من 100 نبضة/دقيقة؛ القاعدة السريرية هي علاج السبب الأساسي لا مجرد إبطاء النبض.',
    differentialPairIds: ['svt', 'aflutter', 'nsr']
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
      'إيقاع منتظم بمعدل نبض أقل من 60 نبضة/دقيقة (R-R أكبر من 5 مربعات كبيرة)',
      'موجة P طبيعية قبل كل مركب QRS',
      'مسافة PR ومركب QRS ضمن الحدود الطبيعية'
    ],
    highYieldEn: 'R-R > 5 large boxes = HR < 60 bpm. Treat with IV Atropine only if symptomatic.',
    highYieldAr: 'إذا تجاوزت المسافة بين موجتي R خمسة مربعات كبيرة فمعدل النبض أقل من 60؛ يُعالج بالأتربين فقط إذا كان مصحوباً بأعراض.',
    differentialPairIds: ['av_block_3', 'av_block_2_mobitz2', 'nsr']
  },
  {
    id: 'sinus_arrhythmia',
    nameEn: 'Respiratory Sinus Arrhythmia',
    nameAr: 'اضطراب النظم الجيبي التنفسي',
    category: 'sinus',
    hrRange: [62, 88],
    regular: false,
    pWavePresent: true,
    prMsRange: [135, 175],
    qrsMsRange: [80, 96],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Phasic R-R variation (>120 ms) speeding on inspiration and slowing on expiration',
      'Identical upright sinus P waves before every QRS',
      'Constant normal PR interval — benign finding common in young adults'
    ],
    keyFindingsAr: [
      'تغير تدريجي دوري في مسافات R-R يسرع مع الشهيق ويبطؤ مع الزفير',
      'موجات P جيبية متطابقة قبل كل مركب QRS',
      'مسافة PR ثابتة وطبيعية — ظاهرة فسيولوجية حميدة شائعة لدى الشباب'
    ],
    highYieldEn: 'Unlike AFib, Sinus Arrhythmia has identical upright P waves before every QRS and constant PR.',
    highYieldAr: 'الفرق الحاسم عن الرجفان الأذيني: هنا توجد موجة P جيبية واضحة ومتطابقة قبل كل مركب QRS مع مسافة PR ثابتة.',
    differentialPairIds: ['afib', 'pac', 'nsr']
  },
  {
    id: 'afib',
    nameEn: 'Atrial Fibrillation (AFib)',
    nameAr: 'الرجفان الأذيني',
    category: 'atrial',
    hrRange: [88, 142],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [80, 100],
    stElevationMm: 0,
    tWaveScale: 0.9,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Irregularly irregular R-R intervals with no repeating pattern',
      'Complete absence of distinct P waves',
      'Fine fibrillatory baseline undulations (f-waves) with narrow QRS'
    ],
    keyFindingsAr: [
      'عدم انتظام مطلق في مسافات R-R بدون أي نمط متكرر',
      'غياب تام لموجات P الواضحة',
      'خط أساس مرتجف بموجات دقيقة (f-waves) مع مركب QRS ضيق غالباً'
    ],
    highYieldEn: 'Hallmark: Irregularly irregular + absent P waves. Always calculate CHA2DS2-VASc for stroke prevention.',
    highYieldAr: 'العلامة الفارقة في الامتحان: عدم انتظام مطلق + غياب موجات P، مع ضرورة تقييم منع التجلط للوقاية من الجلطة الدماغية.',
    differentialPairIds: ['aflutter', 'sinus_arrhythmia', 'svt']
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
      'Classic sawtooth flutter (F) waves at ~300/min best seen in II, III, aVF',
      'Regular ventricular rate typically 150 bpm (2:1) or 75 bpm (4:1)',
      'Narrow QRS complexes with no flat isoelectric baseline'
    ],
    keyFindingsAr: [
      'موجات رفرفة بشكل أسنان المنشار (Sawtooth) بتردد أذيني ~300/دقيقة',
      'معدل بطيني منتظم غالباً قريب من 150 (توصيل 2:1) أو 75 (توصيل 4:1)',
      'مركب QRS ضيق مع اختفاء الخط المستوي بين الموجات'
    ],
    highYieldEn: 'Regular narrow-complex tachycardia right at 150 bpm is Atrial Flutter 2:1 until proven otherwise.',
    highYieldAr: 'أي تسرع منتظم بمركب QRS ضيق عند معدل قريب جداً من 150 نبضة/دقيقة يُشتبه أولاً بأنه رفرفة أذينية بتوصيل 2:1.',
    differentialPairIds: ['afib', 'svt', 'sinus_tachy']
  },
  {
    id: 'svt',
    nameEn: 'Supraventricular Tachycardia (SVT)',
    nameAr: 'تسرع القلب فوق البطيني',
    category: 'atrial',
    hrRange: [168, 212],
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
      'P waves hidden inside T waves or retrograde'
    ],
    keyFindingsAr: [
      'تسرع شديد ومنتظم جداً (عادة بين 150 و220 نبضة/دقيقة)',
      'مركب QRS ضيق (<120 مللي ثانية)',
      'موجات P مخفية داخل موجات T أو غير ظاهرة بوضوح'
    ],
    highYieldEn: 'Stable SVT: Vagal maneuvers -> IV Adenosine 6 mg rapid push. Unstable SVT: synchronized cardioversion.',
    highYieldAr: 'العلاج الأول لـ SVT المستقر: مناورات العصب الحائر ثم أدينوسين وريدي سريع؛ وإذا كان غير مستقر: صدمة كهربائية متزامنة.',
    differentialPairIds: ['vtach', 'aflutter', 'sinus_tachy']
  },
  {
    id: 'pac',
    nameEn: 'Premature Atrial Contraction (PAC)',
    nameAr: 'انقباض أذيني مبكر',
    category: 'atrial',
    hrRange: [68, 88],
    regular: false,
    pWavePresent: true,
    prMsRange: [140, 175],
    qrsMsRange: [80, 95],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Early ectopic beat with an abnormally shaped P wave followed by a NARROW QRS',
      'Incomplete (non-compensatory) pause after the early beat',
      'Distinguished from PVC by narrow QRS and preceding ectopic P wave'
    ],
    keyFindingsAr: [
      'ضربة مبكرة تسبقها موجة P مختلفة الشكل ويتبعها مركب QRS ضيق طبيعي',
      'وقفة غير تعويضية قصيرة بعد الضربة المبكرة',
      'يُفرّق عن PVC بضيق مركب QRS ووجود موجة P مبكرة قبله'
    ],
    highYieldEn: 'PAC = Early + Narrow QRS + Ectopic P wave; PVC = Early + Wide bizarre QRS + No P wave.',
    highYieldAr: 'الفرق الذهبي: PAC يعطي مركب QRS ضيق مع موجة P مبكرة، بينما PVC يعطي مركب QRS عريض وغريب بدون موجة P.',
    differentialPairIds: ['pvc', 'sinus_arrhythmia', 'afib']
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
      'Broad, uniform monomorphic ventricular complexes',
      'AV dissociation with independent hidden P waves'
    ],
    keyFindingsAr: [
      'تسرع منتظم بمركب QRS عريض جداً (أكبر من 3 مربعات صغيرة)',
      'شكل موجات بطينية عريضة ومتشابهة (Monomorphic)',
      'انفصال أذيني بطيني مع غياب ارتباط موجة P بالمركب'
    ],
    highYieldEn: 'Treat ANY wide-complex regular tachycardia as VT until proven otherwise. Pulseless VT = immediate defibrillation.',
    highYieldAr: 'أي تسرع منتظم بمركب QRS عريض يُعامل كـ VT حتى يثبت العكس؛ وإذا غاب النبض فهو حالة إنعاش تتطلب صدمة فورية غير متزامنة.',
    differentialPairIds: ['svt', 'torsades', 'vfib']
  },
  {
    id: 'vfib',
    nameEn: 'Ventricular Fibrillation (VFib)',
    nameAr: 'الرجفان البطيني',
    category: 'ventricular',
    hrRange: [250, 320],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [160, 220],
    stElevationMm: 0,
    tWaveScale: 0,
    axisLabelEn: 'Indeterminate (Chaotic)',
    axisLabelAr: 'غير محدد (فوضوي تماماً)',
    keyFindingsEn: [
      'Completely chaotic, erratic undulations of varying amplitude and frequency',
      'Zero identifiable P waves, QRS complexes, or T waves',
      'Zero cardiac output — immediate lethal cardiac arrest rhythm'
    ],
    keyFindingsAr: [
      'موجات فوضوية عشوائية تماماً مختلفة السعة والتردد',
      'اختفاء كامل لأي موجات P أو مركبات QRS أو موجات T مميزة',
      'توقف قلب فعلي يتطلب إنعاشاً قلبياً رئوياً وصدمة كهربائية فورية'
    ],
    highYieldEn: 'VFib is a SHOCKABLE arrest rhythm: immediate high-quality CPR + unsynchronized defibrillation.',
    highYieldAr: 'الرجفان البطيني إيقاع قابل للصدم: ابدأ الإنعاش القلبي الرئوي فوراً مع صدمة كهربائية غير متزامنة دون تأخير.',
    differentialPairIds: ['torsades', 'vtach', 'afib']
  },
  {
    id: 'torsades',
    nameEn: 'Torsades de Pointes (Polymorphic VT)',
    nameAr: 'تورساد دي بوانت (تسرع بطيني متعدد الأشكال)',
    category: 'ventricular',
    hrRange: [185, 240],
    regular: false,
    pWavePresent: false,
    prMsRange: [0, 0],
    qrsMsRange: [155, 195],
    stElevationMm: 0,
    tWaveScale: 0,
    axisLabelEn: 'Twisting / Oscillating Axis',
    axisLabelAr: 'محور متقلب ملتف حول خط الأساس',
    keyFindingsEn: [
      'Polymorphic wide-complex VT whose amplitude waxes and wanes in a spindle pattern',
      'QRS peaks appear to twist around the isoelectric baseline',
      'Triggered by prolonged QT interval (hypomagnesemia, hypokalemia, QT-prolonging drugs)'
    ],
    keyFindingsAr: [
      'تسرع بطيني عريض متعدد الأشكال تتزايد سعته وتتناقص بشكل مغزلي مميز',
      'تبدو قمم QRS كأنها تلتف حول خط الأساس',
      'يرتبط بتطاول فترة QT ونقص المغنيسيوم أو البوتاسيوم أو بعض الأدوية'
    ],
    highYieldEn: 'First-line drug for Torsades de Pointes: IV Magnesium Sulfate 2 g (even if serum Mg is normal).',
    highYieldAr: 'الدواء الأول لـ Torsades de Pointes هو كبريتات المغنيسيوم الوريدية 2 غرام، أو صدمة فورية إذا كان المريض غير مستقر.',
    differentialPairIds: ['vtach', 'vfib', 'pvc']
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
      'No P wave precedes the premature ventricular beat',
      'Discordant T wave followed by a full compensatory pause'
    ],
    keyFindingsAr: [
      'نظم جيبي طبيعي تقطعه ضربة مبكرة بمركب QRS عريض وغريب الشكل',
      'لا تسبق الضربة البطينية المبكرة أي موجة P',
      'موجة T معاكسة لاتجاه المركب وتليها وقفة تعويضية كاملة'
    ],
    highYieldEn: 'Isolated PVCs are often benign; frequent/multifocal PVCs warrant checking K+, Mg2+, and ischemia.',
    highYieldAr: 'الضربات البطينية المنفردة غالباً حميدة، لكن تكرارها أو تعدد أشكالها يستدعي فحص البوتاسيوم والمغنيسيوم ونقص التروية.',
    differentialPairIds: ['pac', 'vtach', 'rbbb']
  },
  {
    id: 'av_block_1',
    nameEn: 'First-Degree AV Block',
    nameAr: 'إحصار أذيني بطيني من الدرجة الأولى',
    category: 'conduction',
    hrRange: [60, 82],
    regular: true,
    pWavePresent: true,
    prMsRange: [245, 320],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Prolonged, fixed PR interval > 200 ms (> 5 small boxes)',
      'Every P wave is followed by a QRS complex (zero dropped beats)',
      'Regular rhythm with narrow QRS'
    ],
    keyFindingsAr: [
      'تطاول ثابت في مسافة PR لأكثر من 200 مللي ثانية (أكثر من مربع كبير واحد)',
      'كل موجة P لا تزال متبوعة بمركب QRS (لا توجد ضربات ساقطة)',
      'الإيقاع منتظم ومركب QRS ضيق'
    ],
    highYieldEn: 'Constant PR > 200 ms with NO dropped beats = First-degree AV block (usually benign, observe).',
    highYieldAr: 'إذا تجاوزت مسافة PR مربعاً كبيراً كاملاً بشكل ثابت دون سقوط أي ضربة فالتشخيص هو إحصار الدرجة الأولى.',
    differentialPairIds: ['av_block_2_mobitz1', 'av_block_2_mobitz2', 'nsr']
  },
  {
    id: 'av_block_2_mobitz1',
    nameEn: '2nd-Degree AV Block — Mobitz I (Wenckebach)',
    nameAr: 'إحصار درجة ثانية — موبيتز 1 (فينكباخ)',
    category: 'conduction',
    hrRange: [54, 72],
    regular: false,
    pWavePresent: true,
    prMsRange: [170, 310],
    qrsMsRange: [85, 100],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Progressive PR prolongation beat-by-beat until one P wave fails to conduct (dropped QRS)',
      'Grouped beating pattern with shortening R-R before the dropped beat',
      'Usually at AV node level — benign and responsive to Atropine if symptomatic'
    ],
    keyFindingsAr: [
      'تطاول تدريجي في مسافة PR من ضربة لأخرى حتى تسقط ضربة (موجة P بلا QRS)',
      'يتكرر النمط بشكل مجموعات ضربات بعد الضربة الساقطة',
      'خلل عادةً على مستوى العقدة الأذينية البطينية ويكون أقل خطورة من موبيتز 2'
    ],
    highYieldEn: 'Memory rule: "Longer, longer, longer, DROP — then you have a Wenckebach!"',
    highYieldAr: 'القاعدة المحفوظة: تطاول، ثم أطول، ثم أطول، ثم سقوط ضربة — هذا موبيتز 1 (فينكباخ).',
    differentialPairIds: ['av_block_2_mobitz2', 'av_block_1', 'av_block_3']
  },
  {
    id: 'av_block_2_mobitz2',
    nameEn: '2nd-Degree AV Block — Mobitz II',
    nameAr: 'إحصار درجة ثانية — موبيتز 2',
    category: 'conduction',
    hrRange: [44, 62],
    regular: false,
    pWavePresent: true,
    prMsRange: [155, 185],
    qrsMsRange: [105, 130],
    stElevationMm: 0,
    tWaveScale: 1,
    axisLabelEn: 'Normal / Leftward Axis',
    axisLabelAr: 'محور طبيعي أو مائل لليسار',
    keyFindingsEn: [
      'Constant, unchanging PR interval on conducted beats with sudden intermittent dropped QRS',
      'Regular P-P intervals with non-conducted P waves',
      'Infranodal His-Purkinje pathology — high risk of progressing to complete heart block'
    ],
    keyFindingsAr: [
      'مسافة PR ثابتة تماماً في الضربات الموصلة ثم سقوط مفاجئ لمركب QRS بلا إنذار',
      'موجات P منتظمة مع وجود موجة P لا يتبعها QRS',
      'حالة خطيرة تحت العقدة قد تتطور فجأة إلى إحصار كامل وتحتاج منظم ضربات'
    ],
    highYieldEn: 'Mobitz II = Constant PR + sudden dropped QRS -> high risk of Complete AV Block -> needs Pacemaker.',
    highYieldAr: 'الفرق القاتل عن موبيتز 1: هنا مسافة PR ثابتة تماماً ثم تسقط الضربة فجأة، وتستوجب تحضير منظم ضربات قلب.',
    differentialPairIds: ['av_block_2_mobitz1', 'av_block_3', 'sinus_brady']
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
    axisLabelAr: 'محور بؤرة الهروب',
    keyFindingsEn: [
      'Complete AV dissociation: P waves march at ~75/min, QRS marches independently at 30–45/min',
      'Constantly varying PR intervals with zero relationship between P and QRS',
      'Severe bradycardia requiring pacemaker therapy'
    ],
    keyFindingsAr: [
      'انفصال أذيني بطيني كامل: موجات P منتظمة وحدها ومركبات QRS منتظمة ببطء مستقل',
      'تغير مستمر في مسافة PR دون أي علاقة توصيل بين الأذين والبطين',
      'بطء شديد في النبض يتطلب منظم ضربات قلب دائم'
    ],
    highYieldEn: 'P waves and QRS march to their own independent drummers. Definitive therapy: permanent pacemaker.',
    highYieldAr: 'القاعدة الذهبية: موجات P ومركبات QRS منفصلة تماماً كلٌ يسير بإيقاعه المستقل، والعلاج النهائي منظم ضربات دائم.',
    differentialPairIds: ['av_block_2_mobitz2', 'sinus_brady', 'av_block_2_mobitz1']
  },
  {
    id: 'rbbb',
    nameEn: 'Right Bundle Branch Block (RBBB)',
    nameAr: 'إحصار الغصن الأيمن (RBBB)',
    category: 'conduction',
    hrRange: [66, 88],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [130, 155],
    stElevationMm: 0,
    tWaveScale: -0.6,
    axisLabelEn: 'Normal / Rightward Axis',
    axisLabelAr: 'محور طبيعي أو مائل لليمين',
    keyFindingsEn: [
      'Wide QRS >= 120 ms with classic rSR\' ("M-shaped" / rabbit ears) morphology',
      'Slurred wide S wave in lateral leads (I, V6)',
      'Secondary T-wave inversion in right precordial leads'
    ],
    keyFindingsAr: [
      'مركب QRS عريض (>= 120 مللي ثانية) مع شكل rSR\' المميز (أذنا الأرنب / حرف M)',
      'موجة S عريضة ومتباطئة في الأقطاب الجانبية',
      'انقلاب ثانوي في موجة T مرتبط بتأخر إزالة الاستقطاب'
    ],
    highYieldEn: 'MaRRoW mnemonic: M-shaped rSR\' in V1 and W-shaped wide S in V6 = Right Bundle Branch Block.',
    highYieldAr: 'تذكر قاعدة MaRRoW: شكل حرف M (أذنا الأرنب) في V1 وW في V6 يعني إحصار الغصن الأيمن RBBB.',
    differentialPairIds: ['lbbb', 'wpw', 'pvc']
  },
  {
    id: 'lbbb',
    nameEn: 'Left Bundle Branch Block (LBBB)',
    nameAr: 'إحصار الغصن الأيسر (LBBB)',
    category: 'conduction',
    hrRange: [64, 86],
    regular: true,
    pWavePresent: true,
    prMsRange: [145, 185],
    qrsMsRange: [135, 165],
    stElevationMm: 0,
    tWaveScale: -0.8,
    axisLabelEn: 'Left Axis Deviation',
    axisLabelAr: 'انحراف المحور لليسار',
    keyFindingsEn: [
      'Wide QRS >= 120 ms with broad, notched/monophasic R wave',
      'Appropriate discordance: ST-T segments deflect opposite to main QRS polarity',
      'New-onset LBBB with chest pain is a STEMI equivalent (check Sgarbossa criteria)'
    ],
    keyFindingsAr: [
      'مركب QRS عريض جداً (>= 120 مللي ثانية) مع قمة R عريضة ومثلومة',
      'تعاكس طبيعي في اتجاه ST وT مقابل اتجاه مركب QRS الرئيسي',
      'ظهور LBBB حديث مع ألم صدري يُعامل كاشتباه احتشاء حاد (معايير Sgarbossa)'
    ],
    highYieldEn: 'WiLLiaM mnemonic: W in V1 and broad M in V6 = Left Bundle Branch Block. Check Sgarbossa if chest pain.',
    highYieldAr: 'تذكر قاعدة WiLLiaM: شكل W في V1 وقمة عريضة M في V6 يعني LBBB؛ وظهوره حديثاً مع ألم صدر يرفع إنذار الجلطة.',
    differentialPairIds: ['rbbb', 'stemi_anterior', 'vtach']
  },
  {
    id: 'wpw',
    nameEn: 'Wolff-Parkinson-White (WPW) Pattern',
    nameAr: 'متلازمة وولف-باركنسون-وايت (WPW)',
    category: 'conduction',
    hrRange: [68, 92],
    regular: true,
    pWavePresent: true,
    prMsRange: [90, 110],
    qrsMsRange: [120, 140],
    stElevationMm: 0,
    tWaveScale: 0.7,
    axisLabelEn: 'Variable Accessory Pathway Axis',
    axisLabelAr: 'محور متغير حسب المسار الإضافي',
    keyFindingsEn: [
      'Classic triad: Short PR interval (<120 ms) + slurred QRS upstroke (Delta wave) + widened QRS',
      'Caused by an accessory bypass tract (Bundle of Kent) pre-exciting the ventricles',
      'AV nodal blockers (Adenosine, Verapamil, Digoxin) are DANGEROUS in pre-excited AFib'
    ],
    keyFindingsAr: [
      'الثلاثية الكلاسيكية: مسافة PR قصيرة (<120 مللي ثانية) + موجة دلتا مائلة في بداية QRS + اتساع QRS',
      'ناتج عن مسار توصيل إضافي (حزمة كينت) ينبه البطين مبكراً',
      'يُمنع إعطاء حاصرات العقدة الأذينية البطينية عند تزامنها مع رجفان أذيني (استخدم Procainamide أو الصدمة)'
    ],
    highYieldEn: 'WPW Triad: Short PR + Delta wave + Wide QRS. Avoid AV-nodal blockers in AFib + WPW (risk of VFib).',
    highYieldAr: 'ثلاثية WPW الامتحانية: PR قصيرة + موجة دلتا + QRS عريض؛ وتجنب حاصرات العقدة AV في AFib المصاحب لها.',
    differentialPairIds: ['rbbb', 'lbbb', 'nsr']
  },
  {
    id: 'stemi_anterior',
    nameEn: 'Acute Anterior STEMI',
    nameAr: 'احتشاء عضلة القلب الأمامي الحاد (STEMI)',
    category: 'ischemia_electrolyte',
    hrRange: [78, 108],
    regular: true,
    pWavePresent: true,
    prMsRange: [140, 180],
    qrsMsRange: [90, 110],
    stElevationMm: 3.4,
    tWaveScale: 1.3,
    axisLabelEn: 'Normal / Leftward Axis',
    axisLabelAr: 'محور طبيعي أو مائل لليسار',
    keyFindingsEn: [
      'Convex ("tombstone") ST-segment elevation >= 2 mm above isoelectric baseline',
      'Elevated J-point merging into a broad tall T wave (LAD territory V1–V4)',
      'Requires emergent reperfusion therapy (Primary PCI within 90 min)'
    ],
    keyFindingsAr: [
      'ارتفاع محدب واضح في قطعة ST بمقدار >= 2 ملم فوق خط الأساس',
      'ارتفاع نقطة J والتحامها بموجة T عريضة (غالباً انسداد الشريان LAD)',
      'طوارئ قصوى تستدعي إعادة التروية الفورية بالقسطرة خلال 90 دقيقة'
    ],
    highYieldEn: 'Never wait for troponin when diagnostic convex ST elevation is present — activate cath lab immediately.',
    highYieldAr: 'لا تنتظر نتيجة التروبونين عند وجود ارتفاع محدب تشخيصي لقطعة ST؛ الأولوية المطلقة لإعادة التروية الفورية.',
    differentialPairIds: ['pericarditis', 'stemi_inferior', 'hyperkalemia']
  },
  {
    id: 'stemi_inferior',
    nameEn: 'Acute Inferior STEMI (with Reciprocal Depression)',
    nameAr: 'احتشاء سفلي حاد مع انخفاض معاكس في Lead I',
    category: 'ischemia_electrolyte',
    hrRange: [56, 86],
    regular: true,
    pWavePresent: true,
    prMsRange: [150, 195],
    qrsMsRange: [90, 105],
    stElevationMm: 2.8,
    tWaveScale: 1.2,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'ST-segment elevation in inferior leads (II, III, aVF — RCA territory)',
      'Reciprocal ST-segment depression in high lateral leads (Lead I, aVL)',
      'Always check right-sided V4R before giving Nitrates (avoid preload drop in RV infarct)'
    ],
    keyFindingsAr: [
      'ارتفاع قطعة ST في الأقطاب السفلية (II وIII وaVF — شريان RCA)',
      'انخفاض معاكس (Reciprocal ST depression) في القطب Lead I وaVL',
      'تحقق من البطين الأيمن (V4R) قبل إعطاء النترات لتجنب هبوط الضغط الحاد'
    ],
    highYieldEn: 'Reciprocal ST depression in Lead I/aVL confirms true Inferior STEMI (rules out Pericarditis). Avoid Nitrates in RV infarction.',
    highYieldAr: 'وجود انخفاض ST معاكس في Lead I يؤكد الاحتشاء السفلي ويستبعد التهاب التأمور؛ وتجنب النترات عند اشتباه إصابة البطين الأيمن.',
    differentialPairIds: ['pericarditis', 'stemi_anterior', 'av_block_1']
  },
  {
    id: 'pericarditis',
    nameEn: 'Acute Pericarditis',
    nameAr: 'التهاب التأمور الحاد',
    category: 'ischemia_electrolyte',
    hrRange: [86, 114],
    regular: true,
    pWavePresent: true,
    prMsRange: [130, 165],
    qrsMsRange: [82, 96],
    stElevationMm: 1.8,
    tWaveScale: 1.0,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Diffuse concave-upward ("saddle-shaped") ST elevation across multiple leads (I, II, aVF)',
      'Characteristic PR-segment depression below the TP baseline',
      'No reciprocal ST depression (unlike territorial STEMI)'
    ],
    keyFindingsAr: [
      'ارتفاع مقعر منتشر لقطعة ST بشكل السرج في عدة أقطاب معاً (I وII وaVF)',
      'انخفاض مميز في قطعة PR أسفل خط الأساس',
      'لا يوجد انخفاض معاكس في الأقطاب المقابلة (عكس الاحتشاء الموضعي)'
    ],
    highYieldEn: 'STEMI vs Pericarditis: Pericarditis has DIFFUSE concave ST elevation + PR depression + NO reciprocal depression; treated with NSAIDs + Colchicine.',
    highYieldAr: 'الفرق الحاسم عن STEMI: ارتفاع ST مقعر ومنتشر + انخفاض PR + غياب الانخفاض المعاكس؛ والعلاج مضادات الالتهاب + كولشيسين.',
    differentialPairIds: ['stemi_anterior', 'stemi_inferior', 'hyperkalemia']
  },
  {
    id: 'hyperkalemia',
    nameEn: 'Hyperkalemia (Peaked T Waves)',
    nameAr: 'فرط بوتاسيوم الدم',
    category: 'ischemia_electrolyte',
    hrRange: [58, 78],
    regular: true,
    pWavePresent: true,
    prMsRange: [185, 225],
    qrsMsRange: [110, 130],
    stElevationMm: 0,
    tWaveScale: 2.7,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Tall, narrow, symmetrically peaked ("tented") T waves',
      'Flattened P waves with mildly prolonged PR interval',
      'Progressive QRS widening leading to sine-wave pattern if untreated'
    ],
    keyFindingsAr: [
      'موجات T عالية جداً وضيقة ومدببة القمة بشكل متماثل (كالخيمة)',
      'تسطح نسبي لموجة P وتطاول طفيف في مسافة PR',
      'اتساع تدريجي في مركب QRS مع ارتفاع البوتاسيوم أكثر'
    ],
    highYieldEn: 'First-line membrane stabilization in hyperkalemia with ECG changes: IV Calcium Gluconate immediately.',
    highYieldAr: 'الخطوة الأولى الفورية لحماية عضلة القلب عند ظهور تغيرات ECG في فرط البوتاسيوم هي غلوكونات الكالسيوم الوريدية.',
    differentialPairIds: ['hypokalemia', 'stemi_anterior', 'pericarditis']
  },
  {
    id: 'hypokalemia',
    nameEn: 'Hypokalemia (Flattened T + U Waves)',
    nameAr: 'نقص بوتاسيوم الدم (تسطح T وموجة U)',
    category: 'ischemia_electrolyte',
    hrRange: [68, 92],
    regular: true,
    pWavePresent: true,
    prMsRange: [145, 185],
    qrsMsRange: [85, 100],
    stElevationMm: -0.9,
    tWaveScale: 0.25,
    axisLabelEn: 'Normal Axis',
    axisLabelAr: 'محور طبيعي',
    keyFindingsEn: [
      'Flattened/diminished T waves with mild ST-segment depression',
      'Prominent U wave immediately following the T wave ("camel hump" appearance)',
      'Apparent QT/QU prolongation predisposing to Torsades de Pointes'
    ],
    keyFindingsAr: [
      'تسطح واضح في موجة T مع انخفاض طفيف في قطعة ST',
      'ظهور موجة U بارزة تلي موجة T مباشرة',
      'تطاول ظاهري لفترة QU يرفع خطر حدوث Torsades de Pointes'
    ],
    highYieldEn: 'Hypokalemia = "No Pot, No T, But U!" (Flat T + prominent U wave). Always check & replace Mg2+ alongside K+.',
    highYieldAr: 'قاعدة نقص البوتاسيوم: تسطح موجة T + ظهور موجة U بارزة؛ وتذكّر فحص وتعويض المغنيسيوم معه.',
    differentialPairIds: ['hyperkalemia', 'torsades', 'nsr']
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

function sampleBeatVoltageMv(
  dtMs: number,
  cond: EcgConditionDefinition,
  prMs: number,
  qrsMs: number,
  leadMultiplier: number,
  isPvcBeat: boolean,
  isDroppedQrs: boolean,
  isPacBeat: boolean,
  stOverrideMm?: number
): number {
  if (dtMs < 0) return 0;

  if (cond.id === 'vtach' || isPvcBeat) {
    const w = isPvcBeat ? 165 : qrsMs;
    const rPeak = w * 0.38;
    const v =
      gaussian(dtMs, rPeak, w * 0.16, 1.45) +
      gaussian(dtMs, rPeak + w * 0.28, w * 0.14, -0.78) +
      gaussian(dtMs, w * 1.15, 58, -0.45);
    return v * leadMultiplier;
  }

  let v = 0;

  // P wave
  if (cond.pWavePresent && cond.id !== 'av_block_3') {
    const pAmp = cond.id === 'hyperkalemia' ? 0.07 : isPacBeat ? -0.14 : 0.16;
    v += gaussian(dtMs, 45, 18, pAmp);
    // PR-segment depression in Acute Pericarditis
    if (cond.id === 'pericarditis' && dtMs > 70 && dtMs < prMs - 5) {
      v -= 0.08;
    }
  }

  if (isDroppedQrs) {
    return v * leadMultiplier;
  }

  const qrsStart = cond.pWavePresent && cond.id !== 'av_block_3' ? prMs : 70;
  const qrsScale = qrsMs / 90;

  if (cond.id === 'rbbb') {
    // Classic rSR' rabbit ears
    v += gaussian(dtMs, qrsStart + 16, 8, 0.55);
    v += gaussian(dtMs, qrsStart + 38, 10, -0.42);
    v += gaussian(dtMs, qrsStart + 68, 14, 1.15);
    v += gaussian(dtMs, qrsStart + 102, 16, -0.32);
  } else if (cond.id === 'lbbb') {
    // Broad notched monophasic R wave
    v += gaussian(dtMs, qrsStart + 32, 18, 1.05);
    v += gaussian(dtMs, qrsStart + 66, 20, 1.18);
  } else if (cond.id === 'wpw') {
    // Slurred Delta wave immediately bridging P into QRS
    v += gaussian(dtMs, qrsStart - 8, 18, 0.42);
    v += gaussian(dtMs, qrsStart + 26, 12, 1.28);
    v += gaussian(dtMs, qrsStart + 48, 10, -0.22);
  } else {
    // Normal Q, R, S complex
    v += gaussian(dtMs, qrsStart + 10 * qrsScale, 7 * qrsScale, -0.14);
    v += gaussian(dtMs, qrsStart + 28 * qrsScale, 10 * qrsScale, 1.25);
    v += gaussian(dtMs, qrsStart + 46 * qrsScale, 9 * qrsScale, -0.26);
  }

  const effStMm = stOverrideMm !== undefined ? stOverrideMm : cond.stElevationMm;
  if (Math.abs(effStMm) > 0.05) {
    const stMv = effStMm / 10;
    const stCenter = qrsStart + 115 * qrsScale;
    const stWidth = cond.id === 'pericarditis' ? 62 : 52;
    v += gaussian(dtMs, stCenter, stWidth, stMv);
  }

  // T wave
  const tCenter = qrsStart + 195 * qrsScale;
  const tWidth = cond.id === 'hyperkalemia' ? 23 : 38;
  const tAmp = 0.32 * cond.tWaveScale;
  v += gaussian(dtMs, tCenter, tWidth, tAmp);

  // Prominent U wave for Hypokalemia
  if (cond.id === 'hypokalemia') {
    v += gaussian(dtMs, tCenter + 115, 34, 0.24);
  }

  return v * leadMultiplier;
}

function buildCalibrationPulsePath(baselineMm: number): string {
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
  const widthMm = calOffsetMm + durationSec * 25;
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

  const totalMs = durationSec * 1000;
  const baseRrMs = 60000 / Math.max(30, heartRateBpm);
  const beats: Array<{
    onsetMs: number;
    isPvc: boolean;
    isPac: boolean;
    isDroppedQrs: boolean;
    beatPrMs: number;
  }> = [];

  let cursorMs = 140 + Math.round(rand() * 120);
  let beatIdx = 0;

  if (condition.id !== 'vfib' && condition.id !== 'torsades') {
    while (cursorMs < totalMs - 160) {
      const isPvc = condition.id === 'pvc' && beatIdx === 2;
      const isPac = condition.id === 'pac' && beatIdx === 2;
      let isDroppedQrs = false;
      let beatPrMs = prMs;

      if (condition.id === 'av_block_2_mobitz1') {
        const cyclePos = beatIdx % 4;
        if (cyclePos === 3) {
          isDroppedQrs = true;
        } else {
          beatPrMs = 160 + cyclePos * 68;
        }
      } else if (condition.id === 'av_block_2_mobitz2') {
        if (beatIdx === 2 || beatIdx === 5) {
          isDroppedQrs = true;
        }
      }

      beats.push({ onsetMs: cursorMs, isPvc, isPac, isDroppedQrs, beatPrMs });

      if (condition.id === 'afib') {
        cursorMs += baseRrMs * (0.6 + rand() * 0.88);
      } else if (condition.id === 'sinus_arrhythmia') {
        // Smooth respiratory sine modulation
        const phase = Math.sin((cursorMs / 3600) * Math.PI * 2);
        cursorMs += baseRrMs * (1 + 0.24 * phase);
      } else if ((condition.id === 'pvc' || condition.id === 'pac') && beatIdx === 1) {
        cursorMs += baseRrMs * 0.62;
      } else if (condition.id === 'pvc' && beatIdx === 2) {
        cursorMs += baseRrMs * 1.38;
      } else if (condition.id === 'pac' && beatIdx === 2) {
        cursorMs += baseRrMs * 1.12;
      } else {
        cursorMs += baseRrMs * (0.99 + rand() * 0.02);
      }
      beatIdx += 1;
    }
  }

  const independentPOnsets: number[] = [];
  if (condition.id === 'av_block_3') {
    let pCursor = 90;
    while (pCursor < totalMs - 80) {
      independentPOnsets.push(pCursor);
      pCursor += 800;
    }
  }

  const leadConfigs =
    layout === 'multi_3lead'
      ? [
          {
            leadName: 'Lead I',
            mult: condition.id === 'vtach' ? -0.75 : 0.72,
            stOverride:
              condition.id === 'stemi_inferior'
                ? -1.6
                : condition.id === 'pericarditis'
                  ? 1.5
                  : condition.stElevationMm * 0.45
          },
          {
            leadName: 'Lead II',
            mult: 1.0,
            stOverride: condition.stElevationMm
          },
          {
            leadName: 'aVF',
            mult: condition.id === 'vtach' || condition.id === 'lbbb' ? -0.82 : 0.85,
            stOverride:
              condition.id === 'stemi_inferior'
                ? 3.0
                : condition.id === 'pericarditis'
                  ? 1.7
                  : condition.stElevationMm * 0.85
          }
        ]
      : [{ leadName: 'Lead II (Rhythm)', mult: 1.0, stOverride: condition.stElevationMm }];

  const leads: EcgLeadTrace[] = leadConfigs.map((lc) => {
    const stepMs = 5;
    const segments: string[] = [buildCalibrationPulsePath(baselineMm)];
    const rPeaksMm: number[] = [];

    for (const b of beats) {
      if (b.isDroppedQrs) continue;
      const qrsStart = condition.pWavePresent && condition.id !== 'av_block_3' ? b.beatPrMs : 70;
      const rOffsetMs =
        b.isPvc || condition.id === 'vtach'
          ? b.isPvc
            ? 62
            : qrsMs * 0.38
          : qrsStart + 28 * (qrsMs / 90);
      const peakX = calOffsetMm + ((b.onsetMs + rOffsetMs) / 1000) * 25;
      if (peakX > calOffsetMm && peakX < widthMm - 2) {
        rPeaksMm.push(Number(peakX.toFixed(2)));
      }
    }

    for (let tMs = 0; tMs <= totalMs; tMs += stepMs) {
      let mv = 0;
      const tSec = tMs / 1000;

      if (condition.id === 'vfib') {
        mv =
          (0.55 * Math.sin(tSec * 29 + seed) +
            0.38 * Math.sin(tSec * 47 + seed * 0.7) +
            0.26 * Math.cos(tSec * 19 + seed * 1.3)) *
          lc.mult;
      } else if (condition.id === 'torsades') {
        // Twisting spindle amplitude modulation
        const envelope = 0.35 + 0.85 * Math.abs(Math.sin(tSec * 1.85 + seed * 0.1));
        const carrier = Math.sin(tSec * 22.5 + 0.5 * Math.sin(tSec * 3.1));
        mv = envelope * carrier * 1.15 * lc.mult;
      } else {
        if (condition.id === 'afib') {
          mv +=
            0.045 * Math.sin(tSec * 34 + seed) +
            0.032 * Math.sin(tSec * 53 + seed * 0.3) +
            0.02 * Math.cos(tSec * 77);
        }

        if (condition.id === 'aflutter') {
          const phase = (tMs % 200) / 200;
          mv +=
            (phase < 0.78 ? -0.18 * (phase / 0.78) : -0.18 + 0.24 * ((phase - 0.78) / 0.22)) *
            lc.mult;
        }

        if (condition.id === 'av_block_3') {
          for (const pOnset of independentPOnsets) {
            const dp = tMs - pOnset;
            if (dp >= 0 && dp < 110) {
              mv += gaussian(dp, 45, 18, 0.16) * lc.mult;
            }
          }
        }

        for (const b of beats) {
          const dt = tMs - b.onsetMs;
          if (dt >= 0 && dt < 620) {
            mv += sampleBeatVoltageMv(
              dt,
              condition,
              b.beatPrMs,
              qrsMs,
              lc.mult,
              b.isPvc,
              b.isDroppedQrs,
              b.isPac,
              lc.stOverride
            );
          }
        }
      }

      const xMm = calOffsetMm + tSec * 25;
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
  let rrMmAvg = (60000 / Math.max(30, heartRateBpm) / 1000) * 25;
  if (primaryPeaks.length >= 2) {
    let sum = 0;
    for (let i = 1; i < primaryPeaks.length; i += 1) {
      sum += primaryPeaks[i] - primaryPeaks[i - 1];
    }
    rrMmAvg = sum / (primaryPeaks.length - 1);
  }

  const clueStart = primaryPeaks.length >= 2 ? Math.max(calOffsetMm + 2, primaryPeaks[1] - 12) : 25;
  const clueEnd =
    (condition.id === 'pvc' || condition.id === 'pac') && primaryPeaks.length >= 3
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
    promptAr: 'في التخطيط ثلاثي الأقطاب أعلاه (Lead I موجب وaVF موجب)، ما هو المحور الكهربائي للقلب؟',
    promptEn: 'With positive QRS in both Lead I and aVF, what is the electrical axis?',
    conditionId: 'nsr',
    correct: { en: 'Normal Axis (-30° to +90°)', ar: 'محور كهربائي طبيعي (-30° إلى +90°)' },
    distractors: [
      { en: 'Left Axis Deviation (-30° to -90°)', ar: 'انحراف المحور لليسار (-30° إلى -90°)' },
      { en: 'Right Axis Deviation (+90° to +180°)', ar: 'انحراف المحور لليمين (+90° إلى +180°)' },
      { en: 'Extreme Axis Deviation (-90° to ±180°)', ar: 'انحراف محور شديد' }
    ],
    explanation:
      'Description: Quick Two-Lead Rule: 1. Lead I positive + aVF positive = Normal Axis. 2. Lead I positive + aVF negative = Left Axis Deviation. 3. Lead I negative + aVF positive = Right Axis Deviation. 4. Both negative = Extreme Axis.',
    highYield: '★ HIGH-YIELD: قاعدة الإبهامين: إذا كان كل من Lead I وaVF للأعلى فالمحور طبيعي مباشرة.'
  },
  {
    promptAr: 'في التخطيط ثلاثي الأقطاب أعلاه (Lead I موجب وaVF سالب مع مركب QRS عريض)، ما هو اتجاه المحور؟',
    promptEn: 'With positive QRS in Lead I and negative QRS in aVF, what is the electrical axis?',
    conditionId: 'lbbb',
    correct: { en: 'Left Axis Deviation (LAD)', ar: 'انحراف المحور لليسار (LAD)' },
    distractors: [
      { en: 'Normal Axis (-30° to +90°)', ar: 'محور طبيعي' },
      { en: 'Right Axis Deviation (RAD)', ar: 'انحراف المحور لليمين (RAD)' },
      { en: 'Extreme Axis Deviation', ar: 'انحراف محور شديد' }
    ],
    explanation:
      'Description: Lead I positive + aVF negative indicates Left Axis Deviation (confirm with Lead II negative for true LAD beyond -30°). Common causes include LBBB, LVH, left anterior fascicular block, and inferior MI.',
    highYield: '★ HIGH-YIELD: قاعدة "تركا بعضهما" (Lead I للأعلى وaVF للأسفل) = انحراف المحور لليسار LAD.'
  },
  {
    promptAr: 'في التخطيط ثلاثي الأقطاب أعلاه (ارتفاع ST في II وaVF مع انخفاض معاكس في Lead I)، ما هو الشريان المصاب غالباً؟',
    promptEn: 'ST elevation in II & aVF with reciprocal ST depression in Lead I localizes to which territory?',
    conditionId: 'stemi_inferior',
    correct: { en: 'Inferior Wall (Right Coronary Artery — RCA)', ar: 'الجدار السفلي (الشريان التاجي الأيمن RCA)' },
    distractors: [
      { en: 'Anterior Wall (LAD)', ar: 'الجدار الأمامي (LAD)' },
      { en: 'High Lateral Wall (LCx)', ar: 'الجدار الجانبي العلوي (LCx)' },
      { en: 'Diffuse Pericarditis (Non-territorial)', ar: 'التهاب تأمور منتشر' }
    ],
    explanation:
      'Description: Contiguous ST elevation in II, III, aVF with reciprocal depression in I & aVL localizes to the Inferior wall supplied by the RCA in ~80% of patients.',
    highYield: '★ HIGH-YIELD: وجود انخفاض معاكس في Lead I يحسم التشخيص لصالح الاحتشاء السفلي (RCA) ويستبعد التهاب التأمور.'
  },
  {
    promptAr: 'بسرعة ورق قياسية 25 ملم/ثانية، كم يمثل المربع الكبير (5 ملم) والمربع الصغير (1 ملم)؟',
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
    highYield: '★ HIGH-YIELD: مربع كبير واحد = 200 مللي ثانية، وهو الحد الأعلى الطبيعي لمسافة PR.'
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
    const regularPool = pool.filter(
      (c) => c.regular && c.id !== 'av_block_3' && c.id !== 'vfib' && c.id !== 'torsades'
    );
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
      promptAr: 'استخدم الفرجار الرقمي أو المربعات لحساب معدل النبض (Heart Rate) بدقة:',
      promptEn: 'Measure R-R interval and calculate the ventricular Heart Rate:',
      options,
      correctAnswerLabel: `~${trueHr} bpm (${target.nameEn})`,
      explanationText: `Description: Regular rhythm measurement: 1. Average R-R interval ≈ ${strip.rrMmAvg} mm (${largeBoxes} large boxes). 2. Formula: 1500 ÷ ${strip.rrMmAvg} ≈ ${trueHr} bpm (or 300 ÷ ${largeBoxes} large boxes). 3. Underlying rhythm: ${target.nameEn} (${target.nameAr}).`,
      highYieldNote: '★ HIGH-YIELD: لحساب النبض بدقة في الإيقاع المنتظم اقسم 1500 على عدد المربعات الصغيرة بين R-R، أو 300 على عدد المربعات الكبيرة.'
    };
  }

  // rhythm_id, guided_steps, or rapid_osce (differential look-alike drill with 25s timer!)
  const target = pool[Math.floor(Math.random() * pool.length)] || ECG_CONDITIONS[0];
  const useMultiLead =
    target.id === 'stemi_inferior' ||
    target.id === 'pericarditis' ||
    (target.id === 'stemi_anterior' && Math.random() > 0.35);
  const strip = generateEcgStrip(target.id, { layout: useMultiLead ? 'multi_3lead' : 'rhythm_ii' });

  // For rapid_osce, prioritize confusing look-alike differential pairs!
  let distractors: EcgConditionDefinition[] = [];
  if (mode === 'rapid_osce' && target.differentialPairIds?.length) {
    distractors = target.differentialPairIds
      .map((id) => ECG_CONDITIONS.find((c) => c.id === id))
      .filter((c): c is EcgConditionDefinition => Boolean(c && c.id !== target.id))
      .slice(0, 3);
  }
  if (distractors.length < 3) {
    const remaining = shuffleArray(
      ECG_CONDITIONS.filter(
        (c) => c.id !== target.id && !distractors.some((d) => d.id === c.id)
      )
    );
    distractors = [...distractors, ...remaining.slice(0, 3 - distractors.length)];
  }

  const options = shuffleArray([
    { id: target.id, labelEn: target.nameEn, labelAr: target.nameAr, isCorrect: true },
    ...distractors.map((o) => ({
      id: o.id,
      labelEn: o.nameEn,
      labelAr: o.nameAr,
      isCorrect: false
    }))
  ]);

  const guidedStepsText = `1. النبض ≈ ${strip.heartRateBpm} bpm  •  2. الانتظام: ${target.regular ? 'منتظم' : 'غير منتظم'}  •  3. موجة P: ${target.pWavePresent ? 'موجودة' : 'غائبة/مخفية'}\n4. مسافة PR: ${strip.prMs > 0 ? `${strip.prMs} ms` : 'غير ثابتة/غائبة'}  •  5. عرض QRS: ${strip.qrsMs} ms  •  6. قطعة ST: ${target.stElevationMm > 0 ? `ارتفاع +${target.stElevationMm}mm` : target.stElevationMm < 0 ? `انخفاض ${target.stElevationMm}mm` : 'على خط الأساس'}`;

  const promptAr =
    mode === 'guided_steps'
      ? `القراءة المنهجية (7 خطوات) — استنتج التشخيص النهائي:\n${guidedStepsText}`
      : mode === 'rapid_osce'
        ? 'إنذار طوارئ OSCE (تفريق تشخيصي سريع): ميّز الحالة الدقيقة بين المتشابهات قبل انتهاء الوقت!'
        : 'ما هو التشخيص الأدق لشريط تخطيط القلب المعروض أعلاه؟';

  const promptEn =
    mode === 'guided_steps'
      ? 'Use the 7-step systematic readout to determine the final diagnosis:'
      : mode === 'rapid_osce'
        ? 'Rapid OSCE Differential — distinguish the exact condition before time expires:'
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
    highYieldNote: `★ HIGH-YIELD: ${target.highYieldAr}`,
    timeLimitSec: mode === 'rapid_osce' ? 25 : undefined
  };
}
