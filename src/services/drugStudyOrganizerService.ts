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

import type { DrugRecord } from '../types/drug';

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
  drugs: DrugRecord[];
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
  const atc = (drug.atcCode || '').trim().toUpperCase();
  if (atc) {
    const letter = atc[0];
    const matchByAtc = Object.values(BODY_SYSTEMS).find((s) => s.code === letter);
    if (matchByAtc) return matchByAtc;
  }

  const corpus = [
    drug.drugClass,
    drug.drugClassAr,
    drug.therapeuticCategory,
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
    for (const drug of drugs) {
      const clsKey = (drug.drugClass || 'Unclassified').trim();
      const stem = detectInnStem(drug.genericName);
      const existing = groupMap.get(clsKey);
      if (existing) {
        existing.drugs.push(drug);
      } else {
        groupMap.set(clsKey, {
          key: clsKey,
          titleAr: drug.drugClassAr || clsKey,
          titleEn: clsKey,
          subtitleAr: stem
            ? `علامة التمييز (${stem.stem}): ${stem.coreConceptAr}`
            : drug.therapeuticCategory || undefined,
          clueBadge: stem ? stem.stem : undefined,
          drugs: [drug]
        });
      }
    }
    return Array.from(groupMap.values()).sort((a, b) => a.titleEn.localeCompare(b.titleEn));
  }

  if (mode === 'system') {
    for (const drug of drugs) {
      const sys = classifyDrugBodySystem(drug);
      const existing = groupMap.get(sys.id);
      if (existing) {
        existing.drugs.push(drug);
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

export function findRelatedDrugs(
  drug: DrugRecord,
  allDrugs: DrugRecord[]
): { sameFamily: DrugRecord[]; sameSystem: DrugRecord[] } {
  const sys = classifyDrugBodySystem(drug);
  const stem = detectInnStem(drug.genericName);
  const classLower = (drug.drugClass || '').trim().toLowerCase();

  const sameFamily: DrugRecord[] = [];
  const sameSystem: DrugRecord[] = [];

  for (const candidate of allDrugs) {
    if (candidate.id === drug.id) continue;
    const candClassLower = (candidate.drugClass || '').trim().toLowerCase();
    const candStem = detectInnStem(candidate.genericName);

    if (
      (classLower && candClassLower === classLower) ||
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

  return [
    {
      stepNumber: 1,
      titleAr: 'الجهاز والهدف السريري',
      subtitleEn: system.nameEn,
      summaryAr: `${system.nameAr} — يُستخدم أساساً في: ${topIndications}`,
      targetSectionId: 'sec-indications'
    },
    {
      stepNumber: 2,
      titleAr: 'العائلة وعلامة التعرّف',
      subtitleEn: drug.drugClass,
      summaryAr: stem
        ? `${drug.drugClassAr || drug.drugClass} (لاحقة ${stem.stem}): ${stem.coreConceptAr}`
        : `${drug.drugClassAr || drug.drugClass}${drug.therapeuticCategory ? ` · ${drug.therapeuticCategory}` : ''}`,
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
