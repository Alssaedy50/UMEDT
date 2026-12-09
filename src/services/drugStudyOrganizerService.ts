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
    nameAr: 'Cardiovascular System',
    nameEn: 'Cardiovascular System',
    shortAr: 'Cardiovascular',
    studyTipAr: 'Link each drug to its target: blood pressure (ACE/ARB/CCB) vs heart rate & preload (Beta-blockers/Diuretics).'
  },
  nervous: {
    id: 'nervous',
    code: 'N',
    nameAr: 'Nervous System & CNS',
    nameEn: 'Nervous System & CNS',
    shortAr: 'Neuro & Pain',
    studyTipAr: 'Anchor each agent to its target neurotransmitter or channel (GABA, dopamine, serotonin, or sodium channels).'
  },
  antiinfective: {
    id: 'antiinfective',
    code: 'J',
    nameAr: 'Anti-infectives & Antimicrobials',
    nameEn: 'Anti-infectives & Antimicrobials',
    shortAr: 'Antimicrobials',
    studyTipAr: 'Focus on 3 pillars: spectrum covered, site of action (cell wall/ribosome/DNA), and renal dose adjustment.'
  },
  respiratory: {
    id: 'respiratory',
    code: 'R',
    nameAr: 'Respiratory System',
    nameEn: 'Respiratory System',
    shortAr: 'Respiratory',
    studyTipAr: 'Distinguish quick-relief bronchodilators (SABA) from maintenance anti-inflammatory controllers (ICS/LTRA).'
  },
  gi_metabolic: {
    id: 'gi_metabolic',
    code: 'A',
    nameAr: 'GI & Metabolism / Diabetes',
    nameEn: 'GI & Metabolism / Diabetes',
    shortAr: 'GI & Diabetes',
    studyTipAr: 'Separate acid suppression from motility agents in GI; in diabetes watch closely for hypoglycemia and acidosis risks.'
  },
  endocrine: {
    id: 'endocrine',
    code: 'H',
    nameAr: 'Endocrine & Hormonal',
    nameEn: 'Endocrine & Hormonal',
    shortAr: 'Endocrine',
    studyTipAr: 'Pay attention to feedback loops and dosing timing (morning pre-meal for levothyroxine and corticosteroids).'
  },
  blood: {
    id: 'blood',
    code: 'B',
    nameAr: 'Blood & Hemopoietic System',
    nameEn: 'Blood & Hemopoietic System',
    shortAr: 'Hematology',
    studyTipAr: 'Memorize the monitoring lab for each anticoagulant (INR for warfarin, aPTT for heparin) and its specific reversal agent.'
  },
  musculoskeletal: {
    id: 'musculoskeletal',
    code: 'M',
    nameAr: 'Musculoskeletal & Anti-inflammatory',
    nameEn: 'Musculoskeletal & Anti-inflammatory',
    shortAr: 'MSK & Pain',
    studyTipAr: 'With NSAIDs, remember the triple caution: gastric mucosa, renal perfusion, and cardiovascular risk.'
  },
  genitourinary: {
    id: 'genitourinary',
    code: 'G',
    nameAr: 'Genitourinary System',
    nameEn: 'Genitourinary System',
    shortAr: 'Renal & GU',
    studyTipAr: 'Track effects on blood pressure, renal function, and serum electrolytes.'
  },
  oncology_immune: {
    id: 'oncology_immune',
    code: 'L',
    nameAr: 'Immunomodulators & Antineoplastics',
    nameEn: 'Immunomodulators & Antineoplastics',
    shortAr: 'Oncology & Immune',
    studyTipAr: 'Monitor bone marrow suppression (CBC) and opportunistic infection risk.'
  },
  dermatology: {
    id: 'dermatology',
    code: 'D',
    nameAr: 'Dermatologicals',
    nameEn: 'Dermatologicals',
    shortAr: 'Dermatology',
    studyTipAr: 'Check topical potency and duration to avoid skin atrophy or systemic absorption.'
  },
  sensory: {
    id: 'sensory',
    code: 'S',
    nameAr: 'Sensory Organs',
    nameEn: 'Sensory Organs',
    shortAr: 'Eye & Ear',
    studyTipAr: 'Confirm proper drop instillation technique and avoid dropper tip contamination.'
  },
  general: {
    id: 'general',
    code: 'Z',
    nameAr: 'General Pharmacology',
    nameEn: 'General Pharmacology',
    shortAr: 'General',
    studyTipAr: 'Always start with the primary mechanism of action, then connect it to indications and contraindications.'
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
      familyAr: 'ACE Inhibitors',
      coreConceptAr: 'Lower blood pressure and protect kidneys/heart; watch for dry cough, hyperkalemia, and pregnancy contraindication.'
    }
  },
  {
    pattern: /sartan$/i,
    descriptor: {
      id: 'sartan',
      stem: '-sartan',
      familyEn: 'Angiotensin II Receptor Blockers (ARBs)',
      familyAr: 'Angiotensin II Receptor Blockers (ARBs)',
      coreConceptAr: 'Same benefits as -pril without bradykinin dry cough; raises potassium and strictly contraindicated in pregnancy.'
    }
  },
  {
    pattern: /(olol|alol|ilol)$/i,
    descriptor: {
      id: 'olol',
      stem: '-olol',
      familyEn: 'Beta-Adrenergic Blockers',
      familyAr: 'Beta-Adrenergic Blockers',
      coreConceptAr: 'Slow heart rate and reduce myocardial oxygen demand; caution in asthma (non-selective) and masking hypoglycemia symptoms.'
    }
  },
  {
    pattern: /dipine$/i,
    descriptor: {
      id: 'dipine',
      stem: '-dipine',
      familyEn: 'Dihydropyridine Calcium Channel Blockers',
      familyAr: 'Dihydropyridine Calcium Channel Blockers',
      coreConceptAr: 'Dilate peripheral arteries for hypertension and angina; classic adverse effect is ankle edema.'
    }
  },
  {
    pattern: /statin$/i,
    descriptor: {
      id: 'statin',
      stem: '-statin',
      familyEn: 'HMG-CoA Reductase Inhibitors',
      familyAr: 'HMG-CoA Reductase Inhibitors',
      coreConceptAr: 'Lower LDL and stabilize atherosclerotic plaques; monitor for myopathy (CK) and liver enzymes.'
    }
  },
  {
    pattern: /prazole$/i,
    descriptor: {
      id: 'prazole',
      stem: '-prazole',
      familyEn: 'Proton Pump Inhibitors (PPIs)',
      familyAr: 'Proton Pump Inhibitors (PPIs)',
      coreConceptAr: 'Take 30 minutes before breakfast to irreversibly inhibit parietal H+/K+ ATPase.'
    }
  },
  {
    pattern: /cillin$/i,
    descriptor: {
      id: 'cillin',
      stem: '-cillin',
      familyEn: 'Penicillin Beta-Lactams',
      familyAr: 'Penicillin Beta-Lactams',
      coreConceptAr: 'Bactericidal inhibitors of bacterial cell wall synthesis; always verify penicillin allergy history.'
    }
  },
  {
    pattern: /^(cef|ceph)/i,
    descriptor: {
      id: 'cef',
      stem: 'Cef- / Ceph-',
      familyEn: 'Cephalosporins',
      familyAr: 'Cephalosporins',
      coreConceptAr: 'Cell-wall inhibitors shifting from Gram-positive toward broader Gram-negative coverage across generations.'
    }
  },
  {
    pattern: /(thromycin|mycin)$/i,
    descriptor: {
      id: 'macrolide',
      stem: '-thromycin / -mycin',
      familyEn: 'Macrolides / Aminoglycosides / Glycopeptides',
      familyAr: 'Bacterial Protein Synthesis Inhibitors',
      coreConceptAr: 'Watch for QT prolongation & CYP450 interactions with macrolides, or nephrotoxicity/ototoxicity with aminoglycosides.'
    }
  },
  {
    pattern: /floxacin$/i,
    descriptor: {
      id: 'floxacin',
      stem: '-floxacin',
      familyEn: 'Fluoroquinolones',
      familyAr: 'Fluoroquinolones',
      coreConceptAr: 'Inhibit DNA gyrase; watch for tendon rupture risk and avoid routinely in children and pregnancy.'
    }
  },
  {
    pattern: /gliptin$/i,
    descriptor: {
      id: 'gliptin',
      stem: '-gliptin',
      familyEn: 'DPP-4 Inhibitors',
      familyAr: 'DPP-4 Inhibitors',
      coreConceptAr: 'Prolong endogenous GLP-1 activity; weight-neutral with low hypoglycemia risk as monotherapy.'
    }
  },
  {
    pattern: /gliflozin$/i,
    descriptor: {
      id: 'gliflozin',
      stem: '-gliflozin',
      familyEn: 'SGLT2 Inhibitors',
      familyAr: 'SGLT2 Inhibitors',
      coreConceptAr: 'Promote urinary glucose excretion with cardiac and renal protection; increase risk of genital mycotic infections.'
    }
  },
  {
    pattern: /glutide$/i,
    descriptor: {
      id: 'glutide',
      stem: '-glutide',
      familyEn: 'GLP-1 Receptor Agonists',
      familyAr: 'GLP-1 Receptor Agonists',
      coreConceptAr: 'Enhance glucose-dependent insulin release, slow gastric emptying, and promote weight loss; nausea is common.'
    }
  },
  {
    pattern: /(azepam|azolam)$/i,
    descriptor: {
      id: 'benzo',
      stem: '-azepam / -azolam',
      familyEn: 'Benzodiazepines',
      familyAr: 'Benzodiazepines',
      coreConceptAr: 'Increase GABA-A chloride channel opening frequency; risk of sedation/dependence; reversal agent is flumazenil.'
    }
  },
  {
    pattern: /triptan$/i,
    descriptor: {
      id: 'triptan',
      stem: '-triptan',
      familyEn: '5-HT1B/1D Agonists',
      familyAr: '5-HT1B/1D Agonists (Triptans)',
      coreConceptAr: 'Constrict dilated meningeal vessels for acute migraine; contraindicated in coronary artery disease and uncontrolled HTN.'
    }
  },
  {
    pattern: /azole$/i,
    descriptor: {
      id: 'azole',
      stem: '-azole',
      familyEn: 'Azole Antifungals / Nitroimidazoles',
      familyAr: 'Azole Antifungals / Nitroimidazoles',
      coreConceptAr: 'Monitor hepatic CYP450 drug interactions and QT interval prolongation.'
    }
  },
  {
    pattern: /caine$/i,
    descriptor: {
      id: 'caine',
      stem: '-caine',
      familyEn: 'Local Anesthetics',
      familyAr: 'Local Anesthetics',
      coreConceptAr: 'Block neuronal voltage-gated sodium channels; monitor for local anesthetic systemic toxicity (LAST).'
    }
  },
  {
    pattern: /mab$/i,
    descriptor: {
      id: 'mab',
      stem: '-mab',
      familyEn: 'Monoclonal Antibodies',
      familyAr: 'Monoclonal Antibodies',
      coreConceptAr: 'High-specificity targeted biologics; monitor for infusion reactions and latent infections.'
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
    titleAr: 'Hypertension',
    titleEn: 'Hypertension',
    keywords: /\b(hypertension|blood pressure|htn)\b|ضغط الدم|ارتفاع الضغط/i
  },
  {
    id: 'heart_failure_cad',
    titleAr: 'Heart Failure & Ischemic Heart Disease',
    titleEn: 'Heart Failure & Ischemic Heart Disease',
    keywords: /\b(heart failure|angina|myocardial|coronary|acs|cad|hfref)\b|قصور القلب|الذبحة|الاحتشاء/i
  },
  {
    id: 'arrhythmia',
    titleAr: 'Cardiac Arrhythmias',
    titleEn: 'Cardiac Arrhythmias',
    keywords: /\b(arrhythmia|atrial fibrillation|tachycardia|svt|afib)\b|عدم انتظام|الرجفان/i
  },
  {
    id: 'diabetes',
    titleAr: 'Diabetes Mellitus',
    titleEn: 'Diabetes Mellitus',
    keywords: /\b(diabetes|diabetic|glycemic|hyperglycemia|t2dm|t1dm)\b|السكري/i
  },
  {
    id: 'infections',
    titleAr: 'Bacterial & Microbial Infections',
    titleEn: 'Bacterial & Microbial Infections',
    keywords: /\b(infection|pneumonia|sepsis|uti|otitis|sinusitis|meningitis|bacter|endocarditis|cellulitis|h\. pylori)\b|عدوى|التهاب بكتيري|ذات الرئة/i
  },
  {
    id: 'pain_inflammation',
    titleAr: 'Pain, Fever & Inflammation',
    titleEn: 'Pain, Fever & Inflammation',
    keywords: /\b(pain|analges|fever|pyrexia|arthritis|gout|migraine|osteoarthritis|rheumatoid)\b|الألم|الحمى|الالتهاب|المفاصل/i
  },
  {
    id: 'respiratory_asthma',
    titleAr: 'Asthma & COPD',
    titleEn: 'Asthma & COPD',
    keywords: /\b(asthma|copd|bronchospasm|wheez|rhinitis|allergy|anaphylaxis)\b|الربو|القصبات|الحساسية/i
  },
  {
    id: 'gi_acid',
    titleAr: 'GERD, Peptic Ulcer & GI',
    titleEn: 'GERD, Peptic Ulcer & GI',
    keywords: /\b(gerd|ulcer|gastritis|reflux|nausea|vomit|diarrhea|constipation|ibs)\b|المعدة|القرحة|الارتجاع|الغثيان/i
  },
  {
    id: 'thrombosis',
    titleAr: 'Thromboembolism & Anticoagulation',
    titleEn: 'Thromboembolism & Anticoagulation',
    keywords: /\b(thromb|embol|dvt|stroke|coagul|antiplatelet|stent)\b|الجلطات|تخثر|السكتة/i
  },
  {
    id: 'dyslipidemia',
    titleAr: 'Dyslipidemia',
    titleEn: 'Dyslipidemia',
    keywords: /\b(lipid|cholesterol|ldl|triglyceride|atheroscleros)\b|الكوليسترول|الدهون/i
  },
  {
    id: 'cns_psych',
    titleAr: 'Seizures, Anxiety & Depression',
    titleEn: 'Seizures, Anxiety & Depression',
    keywords: /\b(seizure|epilepsy|depression|anxiety|panic|psychos|bipolar|insomnia|neuropath)\b|الصرع|الاكتئاب|القلق/i
  },
  {
    id: 'endocrine_thyroid',
    titleAr: 'Thyroid & Endocrine Disorders',
    titleEn: 'Thyroid & Endocrine Disorders',
    keywords: /\b(hypothyroid|hyperthyroid|adrenal|cushing|osteoporosis)\b|الدرقية|الغدد/i
  }
];

export const BEGINNER_STUDY_STEPS_GUIDE = [
  {
    step: 1,
    titleAr: 'Start with the Body System & Disease',
    descAr: 'Identify where the drug acts in the body and which condition it treats first to build a clear mental map.'
  },
  {
    step: 2,
    titleAr: 'Learn the Drug Class & INN Stem (-pril / -olol / -cillin)',
    descAr: 'Mastering one class rule lets you understand 6-10 drugs at once instead of memorizing each drug separately.'
  },
  {
    step: 3,
    titleAr: 'Connect Mechanism to Effects & Side Effects',
    descAr: 'Example: ACE inhibitors dilate vessels (lowering BP) while accumulating bradykinin (dry cough)—reasoning beats rote memorization.'
  },
  {
    step: 4,
    titleAr: 'Lock In Red Flags: Dosing, Contraindications & Antidotes',
    descAr: 'Clinical practice and exams focus on contraindications (pregnancy/asthma/renal), high-risk interactions, and key monitoring labs.'
  }
] as const;

export const PACKAGING_IMAGES_GUIDANCE_AR =
  'Study Tip on Images: Commercial packaging varies by country and manufacturer and changes frequently. Focus on scientific mechanism diagrams and physiological charts, using packaging photos only when managing local pharmacy stock.';

const ATC_LEVEL1_ANATOMICAL_NAMES: Record<string, { en: string; ar: string }> = {
  A: { en: 'Alimentary tract and metabolism', ar: 'Alimentary tract and metabolism' },
  B: { en: 'Blood and blood forming organs', ar: 'Blood and blood forming organs' },
  C: { en: 'Cardiovascular system', ar: 'Cardiovascular system' },
  D: { en: 'Dermatologicals', ar: 'Dermatologicals' },
  G: { en: 'Genito-urinary system and sex hormones', ar: 'Genito-urinary system and sex hormones' },
  H: { en: 'Systemic hormonal preparations, excl. sex hormones and insulins', ar: 'Systemic hormonal preparations' },
  J: { en: 'Antiinfectives for systemic use', ar: 'Antiinfectives for systemic use' },
  L: { en: 'Antineoplastic and immunomodulating agents', ar: 'Antineoplastic and immunomodulating agents' },
  M: { en: 'Musculo-skeletal system', ar: 'Musculo-skeletal system' },
  N: { en: 'Nervous system', ar: 'Nervous system' },
  P: { en: 'Antiparasitic products, insecticides and repellents', ar: 'Antiparasitic products' },
  R: { en: 'Respiratory system', ar: 'Respiratory system' },
  S: { en: 'Sensory organs', ar: 'Sensory organs' },
  V: { en: 'Various', ar: 'Various' }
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
    ...nodeNamesByDim.therapeutic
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
    (rawCode.length >= 3 ? { code: rawCode.slice(0, 3), name: rawCode.slice(0, 3) } : undefined);
  const level3 =
    structured?.level3Pharmacological ||
    (rawCode.length >= 4 ? { code: rawCode.slice(0, 4), name: rawCode.slice(0, 4) } : undefined);
  const level4 =
    structured?.level4Chemical ||
    (rawCode.length >= 5
      ? {
          code: rawCode.slice(0, 5),
          name: rawCode.slice(0, 5)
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
        titleAr: 'All Available Drugs',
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
        subtitleParts.push(`Stem clue (${stem.stem}): ${stem.coreConceptAr}`);
      } else if (dimension === 'therapeutic') {
        subtitleParts.push('Therapeutic Class');
      } else if (dimension === 'chemical') {
        subtitleParts.push('Chemical Class');
      } else if (drug.therapeuticCategory) {
        subtitleParts.push(drug.therapeuticCategory);
      }

      groupMap.set(normKey, {
        key: normKey,
        titleAr: className,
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
    drug.indications.length > 0
      ? drug.indications.slice(0, 2).join(' · ')
      : drug.indicationsAr && drug.indicationsAr.length > 0
        ? drug.indicationsAr.slice(0, 2).join(' · ')
        : 'See clinical indications';

  const redFlags: string[] = [];
  if (drug.boxedWarning) redFlags.push('Boxed Warning');
  if (drug.contraindications.length > 0) {
    redFlags.push(`Contraindications: ${drug.contraindications[0]}`);
  }
  if (drug.antidote) redFlags.push(`Antidote: ${drug.antidote}`);
  if (drug.dosageAndAdministration?.renalAdjustment) redFlags.push('Requires renal adjustment');

  const classLabel =
    axes.pharmacologicalClasses[0] || drug.drugClass || drug.drugClassAr;
  const therapeuticLabel =
    axes.therapeuticClasses.length > 0
      ? axes.therapeuticClasses.slice(0, 2).join(' · ')
      : drug.therapeuticCategory;

  return [
    {
      stepNumber: 1,
      titleAr: 'Body System & Clinical Target',
      subtitleEn: atcRef ? `${system.nameEn} · ATC ${atcRef.code}` : system.nameEn,
      summaryAr: `${system.nameEn} — Primary uses: ${topIndications}`,
      targetSectionId: 'sec-indications'
    },
    {
      stepNumber: 2,
      titleAr: 'Drug Class & Recognition Clue',
      subtitleEn: axes.pharmacologicalClasses.join(' / ') || drug.drugClass,
      summaryAr: stem
        ? `${classLabel} (stem ${stem.stem}): ${stem.coreConceptAr}`
        : `${classLabel}${therapeuticLabel ? ` · ${therapeuticLabel}` : ''}`,
      targetSectionId: 'sec-pd'
    },
    {
      stepNumber: 3,
      titleAr: 'How It Works (MOA)',
      subtitleEn: 'Mechanism of Action',
      summaryAr:
        drug.mechanismOfAction.length > 140
          ? `${drug.mechanismOfAction.slice(0, 140)}...`
          : drug.mechanismOfAction || drug.mechanismOfActionAr || 'See mechanism of action.',
      detailEn: drug.mechanismOfActionAr || undefined,
      targetSectionId: 'sec-pd'
    },
    {
      stepNumber: 4,
      titleAr: 'Dosing & Safety Alerts',
      subtitleEn: 'Dosing & Safety Alerts',
      summaryAr: [
        drug.dosageAndAdministration?.adult ? `Adult dose: ${drug.dosageAndAdministration.adult}` : '',
        ...redFlags
      ]
        .filter(Boolean)
        .join(' | ') || 'Review dosing, contraindications, and interactions.',
      targetSectionId: drug.boxedWarning || drug.contraindications.length > 0 ? 'sec-safety' : 'sec-indications'
    },
    {
      stepNumber: 5,
      titleAr: 'Monitoring & Brand Anchor',
      subtitleEn: 'Monitoring & Brands',
      summaryAr:
        [
          drug.monitoringParameters.length > 0
            ? `Monitor: ${drug.monitoringParameters.slice(0, 3).join(', ')}`
            : '',
          drug.brandNames.length > 0 ? `Common brands: ${drug.brandNames.slice(0, 2).join(', ')}` : ''
        ]
          .filter(Boolean)
          .join(' · ') || 'Review special populations and clinical monitoring below.',
      targetSectionId: 'sec-special'
    }
  ];
}
