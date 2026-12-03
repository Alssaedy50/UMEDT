/**
 * UMEDT — Clinical Pharmacology Study Organizer & Beginner Sequence Engine
 *
 * Structures drug records into medically sound hierarchies & learning chains:
 * 1. Body Systems (ATC anatomical + clinical system inference)
 * 2. Drug Families & INN Stem Clues (class concept + shared suffixes like -pril, -olol, -cillin)
 * 3. Clinical Diseases / Indications (symptom & diagnosis clusters)
 * 4. 5-Step Beginner Clinical Learning Chain (per drug)
 *
 * Strictly zero AI API calls — deterministic medical logic for 100% offline use.
 */

import type {
  DrugAtcClassification,
  DrugClassificationDimension,
  DrugClassificationHierarchy,
  DrugProperties,
  DrugRecord
} from '../types/drug';

export type DrugStudyGroupingMode = 'all' | 'family' | 'system' | 'disease';

export interface BodySystemDescriptor {
  id: string;
  code: string;
  nameAr: string;
  nameEn: string;
  shortAr: string;
  studyTipAr: string;
}

export interface InnStemDescriptor {
  id: string;
  stem: string;
  familyEn: string;
  familyAr: string;
  coreConceptAr: string;
}

export interface DrugLearningChainStep {
  stepNumber: number;
  titleAr: string;
  subtitleEn: string;
  summaryAr: string;
  detailEn?: string;
  targetSectionId?: string;
}

export interface DrugSectionGroup {
  key: string;
  titleAr: string;
  titleEn: string;
  subtitleAr?: string;
  clueBadge?: string;
  dimension?: DrugClassificationDimension;
  parentClass?: string;
  hierarchyLevels?: string[];
  drugs: DrugRecord[];
}

export interface NormalizedDrugClassificationAxes {
  therapeuticClasses: string[];
  pharmacologicalClasses: string[];
  chemicalClasses: string[];
  hierarchies: DrugClassificationHierarchy[];
}

export interface OfficialAtcReferenceView {
  code: string;
  level1: { code: string; name: string; nameAr?: string };
  level2?: { code: string; name: string; nameAr?: string };
  level3?: { code: string; name: string; nameAr?: string };
  level4?: { code: string; name: string; nameAr?: string };
  level5?: { code: string; name: string; nameAr?: string };
}

const BODY_SYSTEMS: Record<string, BodySystemDescriptor> = {
  cardiovascular: {
    id: 'cardiovascular',
    code: 'C',
    nameAr: 'الجهاز القلبي الوعائي',
    nameEn: 'Cardiovascular System',
    shortAr: 'القلب والضغط',
    studyTipAr: 'اربط كل دواء بمستقبله: ضغط الدم (ACE/ARB/CCB) أم معدل القلب والحمل القبلي (Beta/Diuretics).'
  },
  nervous: {
    id: 'nervous',
    code: 'N',
    nameAr: 'الجهاز العصبي المركزي والمحيطي',
    nameEn: 'Nervous System & CNS',
    shortAr: 'الأعصاب والألم',
    studyTipAr: 'تذكّر الناقل العصبي المستهدف (GABA، الدوبامين، السيروتونين، أو قنوات الصوديوم).'
  },
  antiinfective: {
    id: 'antiinfective',
    code: 'J',
    nameAr: 'مضادات العدوى والميكروبات',
    nameEn: 'Anti-infectives & Antimicrobials',
    shortAr: 'المضادات والعدوى',
    studyTipAr: 'احفظ 3 ركائز: نوع الميكروب المغطّى، موقع العمل (جدار/رايبوسوم/DNA)، وهل يحتاج تعديل كُلوي؟'
  },
  respiratory: {
    id: 'respiratory',
    code: 'R',
    nameAr: 'الجهاز التنفسي',
    nameEn: 'Respiratory System',
    shortAr: 'التنفس والربو',
    studyTipAr: 'فرّق بين موسّع القصبات الإسعافي (SABA) والمضاد الالتهابي الوقائي (ICS/LTRA).'
  },
  gi_metabolic: {
    id: 'gi_metabolic',
    code: 'A',
    nameAr: 'الجهاز الهضمي والتمثيل الغذائي والسكري',
    nameEn: 'GI & Metabolism / Diabetes',
    shortAr: 'الهضم والسكري',
    studyTipAr: 'في الهضم فرّق بين مثبطات الحمض والحركة؛ وفي السكري انتبه لخطر هبوط السكر والحماض.'
  },
  endocrine: {
    id: 'endocrine',
    code: 'H',
    nameAr: 'الغدد الصماء والهرمونات',
    nameEn: 'Endocrine & Hormonal',
    shortAr: 'الغدد والهرمونات',
    studyTipAr: 'انتبه للتغذية الراجعة الهرمونية وموعد أخذ الجرعة (صباحاً قبل الأكل للثيروكسين والكورتيزون).'
  },
  blood: {
    id: 'blood',
    code: 'B',
    nameAr: 'الدم والتخثر',
    nameEn: 'Blood & Hemopoietic System',
    shortAr: 'الدم والتجلط',
    studyTipAr: 'احفظ فحص المتابعة الخاص بكل دواء (INR للوارفارين، aPTT للهيبارين) والترياق المباشر.'
  },
  musculoskeletal: {
    id: 'musculoskeletal',
    code: 'M',
    nameAr: 'الجهاز العضلي الهيكلي والالتهاب',
    nameEn: 'Musculoskeletal & Anti-inflammatory',
    shortAr: 'العظام والالتهاب',
    studyTipAr: 'في NSAIDs تذكّر ثلاثي الحذر: المعدة، الكلية، والقلب.'
  },
  genitourinary: {
    id: 'genitourinary',
    code: 'G',
    nameAr: 'الجهاز البولي والتناسلي',
    nameEn: 'Genitourinary System',
    shortAr: 'الكلى والمسالك',
    studyTipAr: 'ركّز على تأثير الدواء على ضغط المريض ووظيفة الكلية والأملاح.'
  },
  oncology_immune: {
    id: 'oncology_immune',
    code: 'L',
    nameAr: 'المناعة والأورام',
    nameEn: 'Immunomodulators & Antineoplastics',
    shortAr: 'المناعة والأورام',
    studyTipAr: 'راقب تثبيط نخاع العظم (CBC) ومخاطر العدوى الانتهازية.'
  },
  dermatology: {
    id: 'dermatology',
    code: 'D',
    nameAr: 'الجلدية والموضعية',
    nameEn: 'Dermatologicals',
    shortAr: 'الجلدية',
    studyTipAr: 'انتبه لقوة التركيز الموضعي ومدة الاستخدام لتجنّب ترقّق الجلد أو الامتصاص الجهازي.'
  },
  sensory: {
    id: 'sensory',
    code: 'S',
    nameAr: 'العين والأذن والحواس',
    nameEn: 'Sensory Organs',
    shortAr: 'العين والأذن',
    studyTipAr: 'تأكّد من طريقة التقطير الصحيحة وعدم تلامس القطرة للعين.'
  },
  general: {
    id: 'general',
    code: 'Z',
    nameAr: 'تصنيفات سريرية عامة',
    nameEn: 'General Pharmacology',
    shortAr: 'عام / متعدد',
    studyTipAr: 'ابدأ دائماً بفهم آلية العمل الرئيسية ثم اربطها بالاستطباب والمانع.'
  }
};

const INN_STEM_CATALOG: Array<{
  pattern: RegExp;
  descriptor: InnStemDescriptor;
}> = [
  {
    pattern: /pril$/i,
    descriptor: {
      id: 'pril',
      stem: '-pril',
      familyEn: 'ACE Inhibitors',
      familyAr: 'مثبطات الإنزيم المحول للأنجيوتنسين',
      coreConceptAr: 'تخفض الضغط وتحمي الكلى والقلب؛ تذكّر السعال الجاف وارتفاع البوتاسيوم ومنعها في الحمل.'
    }
  },
  {
    pattern: /sartan$/i,
    descriptor: {
      id: 'sartan',
      stem: '-sartan',
      familyEn: 'Angiotensin II Receptor Blockers (ARBs)',
      familyAr: 'حاصرات مستقبلات الأنجيوتنسين',
      coreConceptAr: 'نفس فائدة -pril دون السعال الجاف؛ ترفع البوتاسيوم وتُمنع تماماً في الحمل.'
    }
  },
  {
    pattern: /(olol|alol|ilol)$/i,
    descriptor: {
      id: 'olol',
      stem: '-olol',
      familyEn: 'Beta-Adrenergic Blockers',
      familyAr: 'حاصرات بيتا',
      coreConceptAr: 'تبطّئ نبض القلب وتقلل استهلاك الأكسجين؛ حذر في الربو (خصوصاً غير الانتقائية) وإخفاء أعراض هبوط السكر.'
    }
  },
  {
    pattern: /dipine$/i,
    descriptor: {
      id: 'dipine',
      stem: '-dipine',
      familyEn: 'Dihydropyridine Calcium Channel Blockers',
      familyAr: 'حاصرات قنوات الكالسيوم الوعائية',
      coreConceptAr: 'توسّع الشرايين المحيطية لعلاج الضغط والذبحة؛ العرض الكلاسيكي هو تورم الكاحلين.'
    }
  },
  {
    pattern: /statin$/i,
    descriptor: {
      id: 'statin',
      stem: '-statin',
      familyEn: 'HMG-CoA Reductase Inhibitors',
      familyAr: 'أدوية الستاتين للدهون',
      coreConceptAr: 'تخفض LDL وتثبّت اللويحة الشريانية؛ راقب ألم العضلات (CK) وإنزيمات الكبد.'
    }
  },
  {
    pattern: /prazole$/i,
    descriptor: {
      id: 'prazole',
      stem: '-prazole',
      familyEn: 'Proton Pump Inhibitors (PPIs)',
      familyAr: 'مثبطات مضخة البروتون',
      coreConceptAr: 'تُعطى قبل الإفطار بـ 30 دقيقة لتثبيط H+/K+ ATPase بفعالية عالية.'
    }
  },
  {
    pattern: /cillin$/i,
    descriptor: {
      id: 'cillin',
      stem: '-cillin',
      familyEn: 'Penicillin Beta-Lactams',
      familyAr: 'البنسلينات',
      coreConceptAr: 'تثبّط بناء جدار الخلية البكتيرية (قاتلة للبكتيريا)؛ تحقق دائماً من حساسية البنسلين.'
    }
  },
  {
    pattern: /^(cef|ceph)/i,
    descriptor: {
      id: 'cef',
      stem: 'Cef- / Ceph-',
      familyEn: 'Cephalosporins',
      familyAr: 'السيفالوسبورينات',
      coreConceptAr: 'تغطي موجبة وسالبة الجرام تدريجياً من الجيل الأول للرابع/الخامس عبر إيقاف تصنيع الجدار الخلوي.'
    }
  },
  {
    pattern: /(thromycin|mycin)$/i,
    descriptor: {
      id: 'macrolide',
      stem: '-thromycin / -mycin',
      familyEn: 'Macrolides / Aminoglycosides / Glycopeptides',
      familyAr: 'مثبطات تصنيع البروتين البكتيري',
      coreConceptAr: 'انتبه لـ QT وتداخلات CYP450 مع الماكروليدات، أو السمية الكلوية والسمعية مع الأمينوغليكوزيد.'
    }
  },
  {
    pattern: /floxacin$/i,
    descriptor: {
      id: 'floxacin',
      stem: '-floxacin',
      familyEn: 'Fluoroquinolones',
      familyAr: 'الفلوروكينولونات',
      coreConceptAr: 'تثبّط إنزيم DNA gyrase؛ تذكّر خطر تمزق الأوتار ومنعها روتينياً في الأطفال والحمل.'
    }
  },
  {
    pattern: /gliptin$/i,
    descriptor: {
      id: 'gliptin',
      stem: '-gliptin',
      familyEn: 'DPP-4 Inhibitors',
      familyAr: 'مثبطات DPP-4 للسكري',
      coreConceptAr: 'تحافظ على هرمون GLP-1؛ لا تسبب هبوط سكر منفردة وتتميز بثبات الوزن.'
    }
  },
  {
    pattern: /gliflozin$/i,
    descriptor: {
      id: 'gliflozin',
      stem: '-gliflozin',
      familyEn: 'SGLT2 Inhibitors',
      familyAr: 'مثبطات SGLT2 للسكري والقلب',
      coreConceptAr: 'تطرح الجلوكوز بالبول وتحمي القلب والكلى؛ تزيد خطر التهابات المسالك الفطرية.'
    }
  },
  {
    pattern: /glutide$/i,
    descriptor: {
      id: 'glutide',
      stem: '-glutide',
      familyEn: 'GLP-1 Receptor Agonists',
      familyAr: 'ناهضات مستقبل GLP-1',
      coreConceptAr: 'تحفز الإنسولين وتبطئ إفراغ المعدة وتنقص الوزن؛ أثرها الأشهر الغثيان.'
    }
  },
  {
    pattern: /(azepam|azolam)$/i,
    descriptor: {
      id: 'benzo',
      stem: '-azepam / -azolam',
      familyEn: 'Benzodiazepines',
      familyAr: 'البنزوديازيبينات',
      coreConceptAr: 'تزيد تردد فتح مستقبلات GABA-A؛ خطر التهدئة والاعتماد، والترياق هو Flumazenil.'
    }
  },
  {
    pattern: /triptan$/i,
    descriptor: {
      id: 'triptan',
      stem: '-triptan',
      familyEn: '5-HT1B/1D Agonists',
      familyAr: 'أدوية الشقيقة الحادة (التريبتان)',
      coreConceptAr: 'تقبّض الأوعية السحائية المتوسعة وتُمنع في أمراض الشرايين التاجية والضغط غير المنضبط.'
    }
  },
  {
    pattern: /azole$/i,
    descriptor: {
      id: 'azole',
      stem: '-azole',
      familyEn: 'Azole Antifungals / Nitroimidazoles',
      familyAr: 'مضادات الفطريات / الأوليات',
      coreConceptAr: 'راقب تداخلات إنزيمات الكبد CYP450 واستطالة فترة QT.'
    }
  },
  {
    pattern: /caine$/i,
    descriptor: {
      id: 'caine',
      stem: '-caine',
      familyEn: 'Local Anesthetics',
      familyAr: 'المخدرات الموضعية',
      coreConceptAr: 'تغلق قنوات الصوديوم العصبية فتوقف الإحساس بالألم؛ راقب السمية العصبية والقلبية (LAST).'
    }
  },
  {
    pattern: /mab$/i,
    descriptor: {
      id: 'mab',
      stem: '-mab',
      familyEn: 'Monoclonal Antibodies',
      familyAr: 'الأجسام المضادة وحيدة النسيلة',
      coreConceptAr: 'علاجات مستهدفة عالية الخصوصية؛ انتبه لتفاعلات التسريب والعدوى الكامنة.'
    }
  }
];

const DISEASE_CLUSTERS: Array<{
  id: string;
  titleAr: string;
  titleEn: string;
  keywords: RegExp;
}> = [
  {
    id: 'hypertension',
    titleAr: 'ارتفاع ضغط الدم',
    titleEn: 'Hypertension',
    keywords: /\b(hypertension|blood pressure|htn)\b|ضغط الدم|ارتفاع الضغط/i
  },
  {
    id: 'heart_failure_cad',
    titleAr: 'قصور القلب والشرايين التاجية',
    titleEn: 'Heart Failure & Ischemic Heart Disease',
    keywords: /\b(heart failure|angina|myocardial|coronary|acs|cad|hfref)\b|قصور القلب|الذبحة|الاحتشاء/i
  },
  {
    id: 'arrhythmia',
    titleAr: 'اضطرابات نظم القلب',
    titleEn: 'Cardiac Arrhythmias',
    keywords: /\b(arrhythmia|atrial fibrillation|tachycardia|svt|afib)\b|عدم انتظام|الرجفان/i
  },
  {
    id: 'diabetes',
    titleAr: 'داء السكري',
    titleEn: 'Diabetes Mellitus',
    keywords: /\b(diabetes|diabetic|glycemic|hyperglycemia|t2dm|t1dm)\b|السكري/i
  },
  {
    id: 'infections',
    titleAr: 'الالتهابات والعدوى البكتيرية/الميكروبية',
    titleEn: 'Bacterial & Microbial Infections',
    keywords: /\b(infection|pneumonia|sepsis|uti|otitis|sinusitis|meningitis|bacter|endocarditis|cellulitis|h\. pylori)\b|عدوى|التهاب بكتيري|ذات الرئة/i
  },
  {
    id: 'pain_inflammation',
    titleAr: 'الألم والحمى والالتهابات المفصلية',
    titleEn: 'Pain, Fever & Inflammation',
    keywords: /\b(pain|analges|fever|pyrexia|arthritis|gout|migraine|osteoarthritis|rheumatoid)\b|الألم|الحمى|الالتهاب|المفاصل/i
  },
  {
    id: 'respiratory_asthma',
    titleAr: 'الربو وانسداد الشعب الهوائية',
    titleEn: 'Asthma & COPD',
    keywords: /\b(asthma|copd|bronchospasm|wheez|rhinitis|allergy|anaphylaxis)\b|الربو|القصبات|الحساسية/i
  },
  {
    id: 'gi_acid',
    titleAr: 'قرحة المعدة والارتجاع والهضم',
    titleEn: 'GERD, Peptic Ulcer & GI',
    keywords: /\b(gerd|ulcer|gastritis|reflux|nausea|vomit|diarrhea|constipation|ibs)\b|المعدة|القرحة|الارتجاع|الغثيان/i
  },
  {
    id: 'thrombosis',
    titleAr: 'الجلطات وميوعة الدم',
    titleEn: 'Thromboembolism & Anticoagulation',
    keywords: /\b(thromb|embol|dvt|stroke|coagul|antiplatelet|stent)\b|الجلطات|تخثر|السكتة/i
  },
  {
    id: 'dyslipidemia',
    titleAr: 'ارتفاع الكوليسترول والدهون',
    titleEn: 'Dyslipidemia',
    keywords: /\b(lipid|cholesterol|ldl|triglyceride|atheroscleros)\b|الكوليسترول|الدهون/i
  },
  {
    id: 'cns_psych',
    titleAr: 'الصرع والاضطرابات العصبية والنفسية',
    titleEn: 'Seizures, Anxiety & Depression',
    keywords: /\b(seizure|epilepsy|depression|anxiety|panic|psychos|bipolar|insomnia|neuropath)\b|الصرع|الاكتئاب|القلق/i
  },
  {
    id: 'endocrine_thyroid',
    titleAr: 'الغدة الدرقية والغدد الصماء',
    titleEn: 'Thyroid & Endocrine Disorders',
    keywords: /\b(hypothyroid|hyperthyroid|adrenal|cushing|osteoporosis)\b|الدرقية|الغدد/i
  }
];

export const BEGINNER_STUDY_STEPS_GUIDE = [
  {
    step: 1,
    titleAr: 'ابدأ بالجهاز العضوي والمرض',
    descAr: 'حدّد أولاً أين يعمل الدواء في الجسم وما المرض الذي يعالجه؛ هذا يمنح عقلك خريطة مكانية بدل حفظ أسماء عشوائية.'
  },
  {
    step: 2,
    titleAr: 'تعلّم اسم العائلة واللاحقة (-pril / -olol / -cillin)',
    descAr: 'حفظ القاعدة العامة للعائلة الواحدة يجعلك تفهم 6–10 أدوية دفعة واحدة بدلاً من دراسة كل دواء من الصفر.'
  },
  {
    step: 3,
    titleAr: 'اربط آلية العمل بالنتيجة والأعراض الجانبية',
    descAr: 'مثلاً: مثبط ACE يوسّع الشرايين (ينزل الضغط) لكنه يراكم البراديكينين (سعال جاف) — الفهم يغني عن الحفظ الأعمى.'
  },
  {
    step: 4,
    titleAr: 'احفظ الخطوط الحمراء: الجرعة + الممنوعات + الترياق',
    descAr: 'في الامتحانات والسريريات التركيز يكون على متى يُمنع الدواء (حمل/ربو/كلية)، أخطر تداخل، وأهم تحليل مراقبة.'
  }
] as const;

export const PACKAGING_IMAGES_GUIDANCE_AR =
  'نصيحة علمية للصور: صور العبوات التجارية تختلف حسب الدولة والشركة المصنّعة وتتغير باستمرار، لذا لا يُنصح بالاعتماد عليها في الدراسة الدوائية. ركّز على المخططات العلمية لآلية العمل والرسوم الفسيولوجية، واستخدم صور العبوات فقط إذا كنت تدير مخزون صيدلية محلية.';

const ATC_LEVEL1_ANATOMICAL_NAMES: Record<string, { en: string; ar: string }> = {
  A: { en: 'Alimentary tract and metabolism', ar: 'الجهاز الهضمي والتمثيل الغذائي' },
  B: { en: 'Blood and blood forming organs', ar: 'الدم والأعضاء المكونة للدم' },
  C: { en: 'Cardiovascular system', ar: 'الجهاز القلبي الوعائي' },
  D: { en: 'Dermatologicals', ar: 'الأدوية الجلدية' },
  G: { en: 'Genito-urinary system and sex hormones', ar: 'الجهاز البولي التناسلي والهرمونات الجنسية' },
  H: { en: 'Systemic hormonal preparations, excl. sex hormones and insulins', ar: 'الهرمونات الجهازية' },
  J: { en: 'Antiinfectives for systemic use', ar: 'مضادات العدوى للاستخدام الجهازي' },
  L: { en: 'Antineoplastic and immunomodulating agents', ar: 'مضادات الأورام ومعدلات المناعة' },
  M: { en: 'Musculo-skeletal system', ar: 'الجهاز العضلي الهيكلي' },
  N: { en: 'Nervous system', ar: 'الجهاز العصبي' },
  P: { en: 'Antiparasitic products, insecticides and repellents', ar: 'مضادات الطفيليات' },
  R: { en: 'Respiratory system', ar: 'الجهاز التنفسي' },
  S: { en: 'Sensory organs', ar: 'الأعضاء الحسية' },
  V: { en: 'Various', ar: 'متفرقات' }
};

const NON_CLASS_PROPERTY_PATTERNS: RegExp[] = [
  /^(oral|iv|im|sc|subcutaneous|intravenous|intramuscular|topical|inhaled|ophthalmic|otic|rectal|sublingual|transdermal)$/i,
  /^(tablet|capsule|syrup|suspension|solution|injection|cream|ointment|gel|patch|inhaler|drops|suppository)s?$/i,
  /^(rx|otc|prescription|controlled|hospital[- ]only|high[- ]alert|lasa|prodrug|dialyzable|narrow therapeutic index|nti)$/i,
  /^(pregnancy category\s*[a-dx]|bcs class\s*[1-4i]+|qt prolongation)$/i,
  /^\d+\s*(mg|mcg|g|ml|iu|units?)$/i,
  /^(cyp\d+[a-z0-9]*\s*(substrate|inhibitor|inducer))$/i
];

function isNonClassificationPropertyLabel(rawLabel: string): boolean {
  const clean = (rawLabel || '').trim();
  if (!clean || clean.length < 2) return true;
  return NON_CLASS_PROPERTY_PATTERNS.some((re) => re.test(clean));
}

function normalizeClassComparisonKey(label: string): string {
  const lower = label
    .trim()
    .toLowerCase()
    .replace(/\s*\([^)]*\)\s*$/g, '')
    .replace(/[-_]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  // Collapse simple plural suffix for deduplication ("ACE Inhibitors" == "ACE Inhibitor")
  if (lower.length > 5 && lower.endsWith('s') && !lower.endsWith('ss') && !lower.endsWith('us')) {
    return lower.slice(0, -1);
  }
  return lower;
}

function deduplicateClassList(values: Array<string | undefined | null>): string[] {
  const map = new Map<string, string>();
  for (const raw of values) {
    const clean = (raw || '').trim().replace(/\s+/g, ' ');
    if (!clean || isNonClassificationPropertyLabel(clean)) continue;
    const key = normalizeClassComparisonKey(clean);
    if (!key) continue;
    const existing = map.get(key);
    if (!existing) {
      map.set(key, clean);
    } else if (clean.length > existing.length && !clean.includes('(')) {
      map.set(key, clean);
    }
  }
  return Array.from(map.values());
}

/**
 * Resolves and cleanly separates Therapeutic, Pharmacological, and Chemical classes
 * alongside ordered parent-to-child hierarchies, deduplicating aliases and stripping
 * any misplaced drug properties (routes, dosage forms, PK/safety flags).
 */
export function resolveDrugClassificationAxes(
  drug: DrugRecord
): NormalizedDrugClassificationAxes {
  const explicit = drug.classifications;
  const hierarchies: DrugClassificationHierarchy[] = [];
  const seenHierarchyKeys = new Set<string>();

  for (const h of explicit?.hierarchies || []) {
    const levels = (h.levels || []).map((l) => l.trim()).filter((l) => l && !isNonClassificationPropertyLabel(l));
    if (levels.length === 0) continue;
    const hKey = `${h.dimension}:${levels.map(normalizeClassComparisonKey).join('>')}`;
    if (seenHierarchyKeys.has(hKey)) continue;
    seenHierarchyKeys.add(hKey);
    hierarchies.push({
      dimension: h.dimension,
      levels,
      levelsAr: h.levelsAr,
      isPrimary: h.isPrimary
    });
  }

  const hierarchyLeavesByDim: Record<DrugClassificationDimension, string[]> = {
    therapeutic: [],
    pharmacological: [],
    chemical: []
  };
  for (const h of hierarchies) {
    const leaf = h.levels[h.levels.length - 1];
    if (leaf) hierarchyLeavesByDim[h.dimension].push(leaf);
  }

  const nodeNamesByDim: Record<DrugClassificationDimension, string[]> = {
    therapeutic: [],
    pharmacological: [],
    chemical: []
  };
  for (const node of explicit?.nodes || []) {
    if (node.name && !isNonClassificationPropertyLabel(node.name)) {
      nodeNamesByDim[node.dimension].push(node.name);
    }
  }

  const therapeuticClasses = deduplicateClassList([
    ...(explicit?.therapeuticClasses || []),
    ...hierarchyLeavesByDim.therapeutic,
    ...nodeNamesByDim.therapeutic,
    drug.therapeuticCategory
  ]);

  const pharmacologicalClasses = deduplicateClassList([
    ...(explicit?.pharmacologicalClasses || []),
    ...hierarchyLeavesByDim.pharmacological,
    ...nodeNamesByDim.pharmacological,
    drug.drugClass
  ]);

  const chemicalClasses = deduplicateClassList([
    ...(explicit?.chemicalClasses || []),
    ...hierarchyLeavesByDim.chemical,
    ...nodeNamesByDim.chemical
  ]);

  // Remove cross-dimension duplicates when a label was already explicitly placed in a higher-specificity axis
  const pharmKeys = new Set(pharmacologicalClasses.map(normalizeClassComparisonKey));
  const filteredTherapeutic = therapeuticClasses.filter(
    (cls) => !pharmKeys.has(normalizeClassComparisonKey(cls)) || (explicit?.therapeuticClasses || []).includes(cls)
  );

  // Build fallback ordered hierarchy if none was explicitly provided
  if (hierarchies.length === 0) {
    const sys = classifyDrugBodySystem(drug);
    for (const pCls of pharmacologicalClasses) {
      const parent = filteredTherapeutic[0] || sys.nameEn;
      const levels =
        normalizeClassComparisonKey(parent) === normalizeClassComparisonKey(pCls)
          ? [pCls]
          : [parent, pCls];
      hierarchies.push({
        dimension: 'pharmacological',
        levels,
        isPrimary: hierarchies.length === 0
      });
    }
  }

  return {
    therapeuticClasses: filteredTherapeutic,
    pharmacologicalClasses,
    chemicalClasses,
    hierarchies
  };
}

/**
 * Extracts the official 5-level WHO ATC classification reference cleanly separated from
 * clinical/pharmacological study groupings.
 */
export function extractOfficialAtcReference(drug: DrugRecord): OfficialAtcReferenceView | null {
  const structured: DrugAtcClassification | undefined = drug.atcClassification;
  const rawCode = (structured?.code || drug.atcCode || '').trim().toUpperCase();
  if (!rawCode && !structured?.level1Anatomical) return null;

  const l1Code = structured?.level1Anatomical?.code || (rawCode.length >= 1 ? rawCode.slice(0, 1) : '');
  const l1Fallback = ATC_LEVEL1_ANATOMICAL_NAMES[l1Code];
  const level1 = {
    code: l1Code,
    name: structured?.level1Anatomical?.name || l1Fallback?.en || 'WHO ATC Anatomical Group',
    nameAr: structured?.level1Anatomical?.nameAr || l1Fallback?.ar
  };

  const level2 =
    structured?.level2Therapeutic ||
    (rawCode.length >= 3 ? { code: rawCode.slice(0, 3), name: drug.therapeuticCategory || rawCode.slice(0, 3) } : undefined);
  const level3 =
    structured?.level3Pharmacological ||
    (rawCode.length >= 4 ? { code: rawCode.slice(0, 4), name: drug.drugClass || rawCode.slice(0, 4) } : undefined);
  const level4 =
    structured?.level4Chemical ||
    (rawCode.length >= 5
      ? {
          code: rawCode.slice(0, 5),
          name: drug.classifications?.chemicalClasses?.[0] || rawCode.slice(0, 5)
        }
      : undefined);
  const level5 =
    structured?.level5Substance ||
    (rawCode.length >= 7
      ? { code: rawCode.slice(0, 7), name: drug.genericName, nameAr: drug.genericNameAr }
      : undefined);

  return {
    code: rawCode || level5?.code || level4?.code || level3?.code || level2?.code || level1.code,
    level1,
    level2,
    level3,
    level4,
    level5
  };
}

/**
 * Extracts separated drug properties (PK, safety, clinical) so UI & study layers
 * never treat drug attributes as drug classifications.
 */
export function extractDrugPropertiesSummary(drug: DrugRecord): {
  pharmacokinetic: string[];
  safety: string[];
  clinical: string[];
  hasAny: boolean;
} {
  const props: DrugProperties | undefined = drug.drugProperties;
  const pk: string[] = [];
  const safety: string[] = [];
  const clinical: string[] = [];

  if (props?.pharmacokinetic) {
    if (props.pharmacokinetic.bcsClass) pk.push(`BCS Class ${props.pharmacokinetic.bcsClass}`);
    if (props.pharmacokinetic.prodrug) pk.push('Prodrug');
    if (props.pharmacokinetic.narrowTherapeuticIndex) pk.push('Narrow Therapeutic Index');
    if (props.pharmacokinetic.dialyzable !== undefined) {
      pk.push(props.pharmacokinetic.dialyzable ? 'Dialyzable' : 'Non-dialyzable');
    }
    if (props.pharmacokinetic.cypSubstrates?.length) {
      pk.push(`CYP Substrate: ${props.pharmacokinetic.cypSubstrates.join(', ')}`);
    }
    if (props.pharmacokinetic.cypInhibitors?.length) {
      pk.push(`CYP Inhibitor: ${props.pharmacokinetic.cypInhibitors.join(', ')}`);
    }
    if (props.pharmacokinetic.cypInducers?.length) {
      pk.push(`CYP Inducer: ${props.pharmacokinetic.cypInducers.join(', ')}`);
    }
  }

  if (props?.safety) {
    if (props.safety.highAlertMedication) safety.push('High-Alert Medication');
    if (props.safety.qtProlongationRisk && props.safety.qtProlongationRisk !== 'none') {
      safety.push(`QT Risk: ${props.safety.qtProlongationRisk}`);
    }
    if (props.safety.teratogenicRisk) safety.push('Teratogenic Risk');
    if (props.safety.beersCriteriaFlag) safety.push('Beers Criteria');
    if (props.safety.pregnancyCategory) safety.push(`Pregnancy: ${props.safety.pregnancyCategory}`);
    if (props.safety.controlledSubstanceSchedule) {
      safety.push(`Schedule: ${props.safety.controlledSubstanceSchedule}`);
    }
  }

  if (props?.clinical) {
    if (props.clinical.prescriptionStatus) clinical.push(props.clinical.prescriptionStatus);
    if (props.clinical.whoEssentialMedicine) clinical.push('WHO Essential Medicine');
    if (props.clinical.onsetCategory) clinical.push(`Onset: ${props.clinical.onsetCategory}`);
    if (props.clinical.targetReceptors?.length) {
      clinical.push(`Targets: ${props.clinical.targetReceptors.join(', ')}`);
    }
    if (props.clinical.spectrumOfActivity?.length) {
      clinical.push(`Spectrum: ${props.clinical.spectrumOfActivity.join(', ')}`);
    }
  }

  return {
    pharmacokinetic: pk,
    safety,
    clinical,
    hasAny: pk.length > 0 || safety.length > 0 || clinical.length > 0
  };
}

export function detectInnStem(genericName: string): InnStemDescriptor | null {
  const firstWord = (genericName || '')
    .trim()
    .split(/[\s/+,(]+/)[0]
    .replace(/[^a-zA-Z-]/g, '');
  if (!firstWord || firstWord.length < 4) return null;
  for (const item of INN_STEM_CATALOG) {
    if (item.pattern.test(firstWord)) {
      return item.descriptor;
    }
  }
  return null;
}

export function classifyDrugBodySystem(drug: DrugRecord): BodySystemDescriptor {
  const atc = (drug.atcClassification?.level1Anatomical?.code || drug.atcClassification?.code || drug.atcCode || '')
    .trim()
    .toUpperCase();
  if (atc) {
    const letter = atc[0];
    const matchByAtc = Object.values(BODY_SYSTEMS).find((s) => s.code === letter);
    if (matchByAtc) return matchByAtc;
  }

  const corpus = [
    drug.drugClass,
    drug.drugClassAr,
    drug.therapeuticCategory,
    ...(drug.classifications?.therapeuticClasses || []),
    ...(drug.classifications?.pharmacologicalClasses || []),
    drug.mechanismOfAction,
    ...(drug.indications || [])
  ]
    .filter(Boolean)
    .join(' ')
    .toLowerCase();

  if (
    /\b(antibiotic|antimicrobial|antiviral|antifungal|beta-lactam|penicillin|cephalosporin|macrolide|fluoroquinolone|carbapenem|sepsis|bacterial)\b|مضاد حيوي|مضادات العدوى/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.antiinfective;
  }
  if (
    /\b(cardio|hypertension|heart failure|beta[- ]?blocker|ace inhibitor|arb|calcium channel|angina|arrhythmia|statin|diuretic|vasodilator|lipid)\b|القلب|الضغط|الوعائي|الدهون/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.cardiovascular;
  }
  if (
    /\b(anticoagulant|antiplatelet|thrombolytic|heparin|warfarin|anemia|erythropoietin|factor x|coagul)\b|التخثر|الدم|الصفائح/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.blood;
  }
  if (
    /\b(asthma|bronchodilator|copd|inhaled corticosteroid|leukotriene|antihistamine|respiratory|pulmonary|cough)\b|التنفس|الربو|القصبات/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.respiratory;
  }
  if (
    /\b(diabetes|insulin|biguanide|sglt2|dpp-4|sulfonylurea|proton pump|ppi|h2 blocker|antiemetic|laxative|gastric|ulcer|gerd|gastrointestinal)\b|السكري|الهضم|المعدة|القرحة/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.gi_metabolic;
  }
  if (
    /\b(cns|neuro|epilep|seizure|antidepressant|ssri|snri|antipsychotic|benzodiazepine|opioid|anesthetic|migraine|parkinson|gaba)\b|العصبي|الصرع|الاكتئاب|الألم/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.nervous;
  }
  if (
    /\b(thyroid|corticosteroid|glucocorticoid|hormone|pituitary|adrenal|estrogen|testosterone)\b|الدرقية|هرمون|الغدد/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.endocrine;
  }
  if (
    /\b(nsaid|cox|arthritis|bisphosphonate|muscle relaxant|gout|musculoskeletal|osteoporosis)\b|المفاصل|العضلي|العظام/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.musculoskeletal;
  }
  if (
    /\b(urolog|alpha-1a|prostate|bladder|renal|contracept|obstetric|uterotonic)\b|البولي|البروستات/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.genitourinary;
  }
  if (
    /\b(chemotherap|antineoplastic|immunosuppressant|monoclonal|checkpoint|oncology)\b|الأورام|المناعة/i.test(
      corpus
    )
  ) {
    return BODY_SYSTEMS.oncology_immune;
  }
  if (/\b(topical|dermat|eczema|psoriasis|acne)\b|الجلدية|الموضعي/i.test(corpus)) {
    return BODY_SYSTEMS.dermatology;
  }
  if (/\b(ophthalmic|ocular|glaucoma|otic|eye drop)\b|العين|الأذن/i.test(corpus)) {
    return BODY_SYSTEMS.sensory;
  }

  return BODY_SYSTEMS.general;
}

export function extractDrugDiseaseClusters(
  drug: DrugRecord
): Array<{ id: string; titleAr: string; titleEn: string }> {
  const corpus = [
    ...(drug.indications || []),
    ...(drug.indicationsAr || []),
    drug.therapeuticCategory || '',
    drug.clinicalUsesNotes || ''
  ].join(' | ');

  const matched = DISEASE_CLUSTERS.filter((cluster) => cluster.keywords.test(corpus)).map(
    ({ id, titleAr, titleEn }) => ({ id, titleAr, titleEn })
  );

  if (matched.length > 0) return matched;

  const fallbackInd = (drug.indications?.[0] || drug.therapeuticCategory || 'General Clinical Use').trim();
  const shortLabel = fallbackInd.length > 42 ? `${fallbackInd.slice(0, 42)}...` : fallbackInd;
  return [
    {
      id: `custom-${shortLabel.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
      titleAr: drug.indicationsAr?.[0] || shortLabel,
      titleEn: shortLabel
    }
  ];
}

export function groupDrugsByStudyMode(
  drugs: DrugRecord[],
  mode: DrugStudyGroupingMode
): DrugSectionGroup[] {
  if (mode === 'all') {
    return [
      {
        key: 'all',
        titleAr: 'جميع الأدوية المتاحة',
        titleEn: 'All Drugs',
        drugs
      }
    ];
  }

  const groupMap = new Map<string, DrugSectionGroup>();

  if (mode === 'family') {
    const addToClassGroup = (
      className: string,
      dimension: DrugClassificationDimension,
      drug: DrugRecord,
      hierarchyLevels?: string[]
    ) => {
      const normKey = `${dimension}:${normalizeClassComparisonKey(className)}`;
      const stem = detectInnStem(drug.genericName);
      const dimensionBadge =
        dimension === 'therapeutic'
          ? 'Therapeutic'
          : dimension === 'chemical'
            ? 'Chemical'
            : stem
              ? stem.stem
              : 'Pharmacological';
      const parentClass =
        hierarchyLevels && hierarchyLevels.length > 1
          ? hierarchyLevels.slice(0, -1).join(' › ')
          : undefined;
      const existing = groupMap.get(normKey);
      if (existing) {
        if (!existing.drugs.some((d) => d.id === drug.id)) {
          existing.drugs.push(drug);
        }
        if (!existing.hierarchyLevels && hierarchyLevels?.length) {
          existing.hierarchyLevels = hierarchyLevels;
          existing.parentClass = parentClass;
        }
        return;
      }

      const subtitleParts: string[] = [];
      if (parentClass) subtitleParts.push(parentClass);
      if (dimension === 'pharmacological' && stem) {
        subtitleParts.push(`علامة التمييز (${stem.stem}): ${stem.coreConceptAr}`);
      } else if (dimension === 'therapeutic') {
        subtitleParts.push('تصنيف علاجي سريري (Therapeutic Class)');
      } else if (dimension === 'chemical') {
        subtitleParts.push('تصنيف بنيوي كيميائي (Chemical Class)');
      } else if (drug.therapeuticCategory) {
        subtitleParts.push(drug.therapeuticCategory);
      }

      groupMap.set(normKey, {
        key: normKey,
        titleAr:
          dimension === 'pharmacological' && drug.drugClassAr && normalizeClassComparisonKey(className) === normalizeClassComparisonKey(drug.drugClass)
            ? drug.drugClassAr
            : className,
        titleEn: className,
        subtitleAr: subtitleParts.join(' · ') || undefined,
        clueBadge: dimensionBadge,
        dimension,
        parentClass,
        hierarchyLevels,
        drugs: [drug]
      });
    };

    for (const drug of drugs) {
      const axes = resolveDrugClassificationAxes(drug);
      const findHierarchy = (dim: DrugClassificationDimension, cls: string) =>
        axes.hierarchies.find(
          (h) =>
            h.dimension === dim &&
            h.levels.some((l) => normalizeClassComparisonKey(l) === normalizeClassComparisonKey(cls))
        )?.levels;

      for (const pCls of axes.pharmacologicalClasses) {
        addToClassGroup(pCls, 'pharmacological', drug, findHierarchy('pharmacological', pCls));
      }
      for (const tCls of axes.therapeuticClasses) {
        addToClassGroup(tCls, 'therapeutic', drug, findHierarchy('therapeutic', tCls));
      }
      for (const cCls of axes.chemicalClasses) {
        addToClassGroup(cCls, 'chemical', drug, findHierarchy('chemical', cCls));
      }

      if (
        axes.pharmacologicalClasses.length === 0 &&
        axes.therapeuticClasses.length === 0 &&
        axes.chemicalClasses.length === 0
      ) {
        addToClassGroup(drug.drugClass || 'Unclassified', 'pharmacological', drug);
      }
    }

    const dimensionOrder: Record<DrugClassificationDimension, number> = {
      pharmacological: 0,
      therapeutic: 1,
      chemical: 2
    };
    return Array.from(groupMap.values()).sort((a, b) => {
      const dimCmp =
        (dimensionOrder[a.dimension || 'pharmacological'] ?? 0) -
        (dimensionOrder[b.dimension || 'pharmacological'] ?? 0);
      if (dimCmp !== 0) return dimCmp;
      const parentCmp = (a.parentClass || '').localeCompare(b.parentClass || '');
      if (parentCmp !== 0) return parentCmp;
      return a.titleEn.localeCompare(b.titleEn);
    });
  }

  if (mode === 'system') {
    for (const drug of drugs) {
      const sys = classifyDrugBodySystem(drug);
      const existing = groupMap.get(sys.id);
      if (existing) {
        if (!existing.drugs.some((d) => d.id === drug.id)) {
          existing.drugs.push(drug);
        }
      } else {
        groupMap.set(sys.id, {
          key: sys.id,
          titleAr: sys.nameAr,
          titleEn: sys.nameEn,
          subtitleAr: sys.studyTipAr,
          clueBadge: `ATC ${sys.code}`,
          drugs: [drug]
        });
      }
    }
    return Array.from(groupMap.values()).sort((a, b) => b.drugs.length - a.drugs.length);
  }

  // disease mode
  for (const drug of drugs) {
    const clusters = extractDrugDiseaseClusters(drug);
    for (const cluster of clusters) {
      const existing = groupMap.get(cluster.id);
      if (existing) {
        if (!existing.drugs.some((d) => d.id === drug.id)) {
          existing.drugs.push(drug);
        }
      } else {
        groupMap.set(cluster.id, {
          key: cluster.id,
          titleAr: cluster.titleAr,
          titleEn: cluster.titleEn,
          drugs: [drug]
        });
      }
    }
  }
  return Array.from(groupMap.values()).sort((a, b) => b.drugs.length - a.drugs.length);
}

export function groupDrugsByClassificationDimension(
  drugs: DrugRecord[],
  dimension: DrugClassificationDimension
): DrugSectionGroup[] {
  return groupDrugsByStudyMode(drugs, 'family').filter((g) => g.dimension === dimension);
}

export function findRelatedDrugs(
  drug: DrugRecord,
  allDrugs: DrugRecord[]
): { sameFamily: DrugRecord[]; sameSystem: DrugRecord[] } {
  const sys = classifyDrugBodySystem(drug);
  const stem = detectInnStem(drug.genericName);
  const axes = resolveDrugClassificationAxes(drug);
  const targetClassKeys = new Set(
    [...axes.pharmacologicalClasses, ...axes.therapeuticClasses].map(normalizeClassComparisonKey)
  );

  const sameFamily: DrugRecord[] = [];
  const sameSystem: DrugRecord[] = [];

  for (const candidate of allDrugs) {
    if (candidate.id === drug.id) continue;
    const candAxes = resolveDrugClassificationAxes(candidate);
    const candClassKeys = [
      ...candAxes.pharmacologicalClasses,
      ...candAxes.therapeuticClasses
    ].map(normalizeClassComparisonKey);
    const candStem = detectInnStem(candidate.genericName);

    if (
      candClassKeys.some((k) => targetClassKeys.has(k)) ||
      (stem && candStem && stem.id === candStem.id)
    ) {
      sameFamily.push(candidate);
      continue;
    }

    if (classifyDrugBodySystem(candidate).id === sys.id) {
      sameSystem.push(candidate);
    }
  }

  return {
    sameFamily: sameFamily.slice(0, 6),
    sameSystem: sameSystem.slice(0, 6)
  };
}

export function buildDrugLearningChain(drug: DrugRecord): DrugLearningChainStep[] {
  const system = classifyDrugBodySystem(drug);
  const stem = detectInnStem(drug.genericName);
  const axes = resolveDrugClassificationAxes(drug);
  const atcRef = extractOfficialAtcReference(drug);
  const topIndications =
    drug.indicationsAr && drug.indicationsAr.length > 0
      ? drug.indicationsAr.slice(0, 2).join('، ')
      : drug.indications.slice(0, 2).join(' · ') || 'انظر الاستطبابات السريرية';

  const redFlags: string[] = [];
  if (drug.boxedWarning) redFlags.push('تحذير مهم (Boxed Warning)');
  if (drug.contraindications.length > 0) {
    redFlags.push(`موانع: ${drug.contraindicationsAr?.[0] || drug.contraindications[0]}`);
  }
  if (drug.antidote) redFlags.push(`الترياق: ${drug.antidote}`);
  if (drug.dosageAndAdministration?.renalAdjustment) redFlags.push('يتطلب انتباهاً كلوياً');

  const classLabel =
    axes.pharmacologicalClasses[0] || drug.drugClassAr || drug.drugClass;
  const therapeuticLabel =
    axes.therapeuticClasses.length > 0
      ? axes.therapeuticClasses.slice(0, 2).join(' · ')
      : drug.therapeuticCategory;

  return [
    {
      stepNumber: 1,
      titleAr: 'الجهاز والهدف السريري',
      subtitleEn: atcRef ? `${system.nameEn} · ATC ${atcRef.code}` : system.nameEn,
      summaryAr: `${system.nameAr} — يُستخدم أساساً في: ${topIndications}`,
      targetSectionId: 'sec-indications'
    },
    {
      stepNumber: 2,
      titleAr: 'العائلة وعلامة التعرّف',
      subtitleEn: axes.pharmacologicalClasses.join(' / ') || drug.drugClass,
      summaryAr: stem
        ? `${drug.drugClassAr || classLabel} (لاحقة ${stem.stem}): ${stem.coreConceptAr}`
        : `${drug.drugClassAr || classLabel}${therapeuticLabel ? ` · ${therapeuticLabel}` : ''}`,
      targetSectionId: 'sec-pd'
    },
    {
      stepNumber: 3,
      titleAr: 'لماذا يعمل هكذا؟ (MOA)',
      subtitleEn: 'Mechanism of Action',
      summaryAr:
        drug.mechanismOfActionAr ||
        (drug.mechanismOfAction.length > 140
          ? `${drug.mechanismOfAction.slice(0, 140)}...`
          : drug.mechanismOfAction),
      detailEn: drug.mechanismOfActionAr ? drug.mechanismOfAction : undefined,
      targetSectionId: 'sec-pd'
    },
    {
      stepNumber: 4,
      titleAr: 'الجرعة والخطوط الحمراء',
      subtitleEn: 'Dosing & Safety Alerts',
      summaryAr: [
        drug.dosageAndAdministration?.adult ? `جرعة البالغين: ${drug.dosageAndAdministration.adult}` : '',
        ...redFlags
      ]
        .filter(Boolean)
        .join(' | ') || 'راجع قسم الجرعة والموانع والتداخلات.',
      targetSectionId: drug.boxedWarning || drug.contraindications.length > 0 ? 'sec-safety' : 'sec-indications'
    },
    {
      stepNumber: 5,
      titleAr: 'مرساة الحفظ والمراقبة',
      subtitleEn: 'Monitoring & Brands',
      summaryAr:
        [
          drug.monitoringParameters.length > 0
            ? `راقب: ${drug.monitoringParameters.slice(0, 3).join(', ')}`
            : '',
          drug.brandNames.length > 0 ? `أشهر الأسماء التجارية: ${drug.brandNames.slice(0, 2).join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' · ') || 'راجع الفئات الخاصة والمراقبة السريرية في الأسفل.',
      targetSectionId: 'sec-special'
    }
  ];
}
