/**
 * UMEDT — External AI Drug Data Prompt Generator (100% Local, Zero AI Calls)
 *
 * Strictly builds a complete, copy-ready prompt for external AI tools (ChatGPT, Gemini, Claude)
 * to generate import-ready JSON, XLSX, or ZIP drug datasets following UMEDT's exact drug schema.
 * Never calls an LLM or generates medical data inside the application.
 */

import type { SupportedDrugImportFormat } from '../types/drug';

export type DrugPromptDetailLevel = 'concise' | 'standard' | 'comprehensive';
export type DrugPromptLanguageMode = 'bilingual' | 'english';

export interface DrugPromptConfig {
  therapeuticClass: string;
  drugCount: number;
  detailLevel: DrugPromptDetailLevel;
  outputFormat: SupportedDrugImportFormat;
  languageMode: DrugPromptLanguageMode;
  includeBarcodes: boolean;
  includeClinicalTables: boolean;
  extraNotes?: string;
}

export const CURATED_THERAPEUTIC_CLASSES: Array<{ labelAr: string; valueEn: string }> = [
  { labelAr: 'المضادات الحيوية (Antibiotics)', valueEn: 'Antibiotics & Antimicrobials' },
  { labelAr: 'أدوية القلب والضغط (Cardiovascular)', valueEn: 'Cardiovascular & Antihypertensives' },
  { labelAr: 'أدوية السكري والغدد (Endocrine & Antidiabetics)', valueEn: 'Antidiabetics & Endocrine Agents' },
  { labelAr: 'المسكنات ومضادات الالتهاب (Analgesics & NSAIDs)', valueEn: 'Analgesics, Antipyretics & NSAIDs' },
  { labelAr: 'مضادات التخثر (Anticoagulants & Antiplatelets)', valueEn: 'Anticoagulants & Antiplatelets' },
  { labelAr: 'الجهاز التنفسي والربو (Respiratory)', valueEn: 'Respiratory & Asthma Medications' },
  { labelAr: 'الجهاز الهضمي (Gastrointestinal)', valueEn: 'Gastrointestinal & Acid-Suppressive Drugs' },
  { labelAr: 'الجهاز العصبي والنفسي (CNS & Psychotropics)', valueEn: 'CNS, Anticonvulsants & Psychotropics' },
  { labelAr: 'أدوية الطوارئ والعناية (Emergency & ICU)', valueEn: 'Emergency Medicine & Critical Care Drugs' }
];

const DETAIL_INSTRUCTIONS: Record<DrugPromptDetailLevel, string> = {
  concise:
    'Concise practical drug reference (recommended): essential mechanism of action, key PK metrics (half-life, route, elimination), primary clinical indications, standard adult/pediatric/renal dosing, major contraindications, high-yield adverse effects, top clinically significant interactions, and optional relatedTopicIds for deep Pharmacology topics. Do NOT write long textbook essays, quizzes, or flashcards.',
  standard:
    'Practical clinical formulary monograph: concise pharmacodynamics/MOA, key ADME parameters, primary indications, structured adult/pediatric/renal/hepatic dosing, contraindications, precautions, categorized adverse effects (common/serious), structured drug interactions with severity and management, special populations, monitoring parameters, and verified references. Keep explanations concise—deep study belongs in Topics.',
  comprehensive:
    'Extended formulary reference: detailed MOA/pharmacodynamics, full ADME pharmacokinetic parameters, complete dosing regimens with max daily doses & administration notes, boxed warnings, categorized adverse effects (common/serious/rare), structured drug-drug interactions (mechanism + effect + management), toxicity/antidote protocols, monitoring checklists, compact comparative tables, and authoritative textbook/guideline references (BNF, Lexicomp, Katzung, Goodman & Gilman, FDA Labels).'
};

export function buildDrugDataPrompt(config: DrugPromptConfig): string {
  const drugCount = Math.max(1, Math.min(200, Math.round(config.drugCount || 10)));
  const category = (config.therapeuticClass || 'Essential Clinical Drugs').trim();
  const detailGuide = DETAIL_INSTRUCTIONS[config.detailLevel];
  const includeEssentialAr = config.languageMode === 'bilingual';
  const todayIso = new Date().toISOString().slice(0, 10);
  const packSlug = category.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 24) || 'pack';

  const langGuide = includeEssentialAr
    ? 'English MUST remain the primary language across ALL clinical fields, drug classes, brand names, indications, dosing regimens, pharmacokinetics, contraindications, adverse effects, interactions, tables, and references. Request concise Arabic ONLY where essential to explain core meaning (`genericNameAr`, `overviewAr`, `mechanismOfActionAr`, `dosageAndAdministration.notesAr`, `medicalExplanations[].contentAr`). Do NOT translate lists (`indications`, `contraindications`, `adverseEffects`), `drugClass`, or table headers/rows into Arabic.'
    : 'English ONLY. Write ALL fields, explanations, clinical tables, and references in authoritative medical English. Omit ALL `*Ar` fields and produce zero Arabic text.';

  const barcodeRule = config.includeBarcodes
    ? 'Include verified GTIN/EAN-13 product barcodes ONLY when authentic product packaging codes are known; otherwise set `"barcodes": []` (never fabricate clinical claims or barcodes).'
    : 'Set `"barcodes": []` unless exact manufacturer GTIN/EAN-13 product barcodes are provided.';

  const tableRule = config.includeClinicalTables
    ? 'Include at least 1 compact English clinical reference table in `tables` (e.g., renal dosing adjustments or spectrum of activity) where clinically helpful.'
    : 'Keep entries concise and scannable; omit verbose essays, quizzes, or flashcards (deep Pharmacology study lives in Topics).';

  const commonHeader = `You are a clinical pharmacology data author preparing an offline-ready concise drug reference dataset strictly formatted for the UMEDT Drug Library Importer.

=== REQUESTED DATASET ===
- Therapeutic Class / Drug Category: ${category}
- Number of Drugs: ${drugCount}
- Level of Clinical Detail: ${config.detailLevel.toUpperCase()}
  ${detailGuide}
- Language Rule: ${langGuide}
- Barcodes Rule: ${barcodeRule}
- Structure Rule: ${tableRule}
${config.extraNotes?.trim() ? `- Additional Instructions: ${config.extraNotes.trim()}\n` : ''}
=== MANDATORY VALIDATION & IDENTITY RULES ===
1. Content Type MUST be strictly Drugs (NEVER medical dictionary terms, full textbook topics, quizzes, or flashcards).
2. Every drug record MUST include non-empty English \`genericName\`, \`drugClass\`, and concise practical pharmacology content (\`mechanismOfAction\`, \`indications\`, \`dosageAndAdministration\`).
3. Stable ID format: lowercase slug combining generic + primary strength + dosage form + manufacturer (e.g., "drug-amoxicillin-500mg-capsule-gsk").
4. Version format: semantic version string (e.g., "1.0.0") so future updates cleanly replace older local versions without duplicating entries.
5. Optional Topic Linkage: include \`relatedTopicIds\` (array of UMEDT Topic IDs) only if exact Topic IDs are provided; otherwise omit or leave empty.
6. Medical accuracy: Use evidence-based pharmacology references (BNF, FDA Labeling, Goodman & Gilman, Katzung, WHO EML). Set \`verificationStatus\` honestly ("peer_reviewed" or "draft") and \`lastReviewDate\` to YYYY-MM-DD.`;

  if (config.outputFormat === 'json') {
    const samplePayload = {
      contentType: 'drugs',
      schemaVersion: 1,
      version: '1.0.0',
      dataSource: `UMEDT Clinical Formulary — ${category}`,
      drugs: [
        {
          id: 'drug-amoxicillin-500mg-capsule-gsk',
          version: '1.0.0',
          genericName: 'Amoxicillin',
          ...(includeEssentialAr ? { genericNameAr: 'أموكسيسيلين' } : {}),
          brandNames: ['Amoxil', 'Moxilin'],
          drugClass: 'Aminopenicillin (Beta-lactam Antibiotic)',
          therapeuticCategory: category,
          atcCode: 'J01CA04',
          strengths: ['500 mg', '250 mg'],
          dosageForms: ['Capsule', 'Oral Suspension'],
          routesOfAdministration: ['Oral'],
          manufacturers: ['GSK'],
          barcodes: config.includeBarcodes ? ['6281001001012'] : [],
          relatedTopicIds: [],
          overview:
            'Broad-spectrum aminopenicillin active against susceptible Gram-positive and select Gram-negative bacteria.',
          ...(includeEssentialAr
            ? { overviewAr: 'مضاد حيوي من البنسلينات لعلاج الالتهابات البكتيرية الشائعة.' }
            : {}),
          pharmacodynamics: 'Time-dependent bactericidal activity (fT > MIC correlates with efficacy).',
          mechanismOfAction:
            'Inhibits bacterial cell wall mucopeptide biosynthesis by binding to penicillin-binding proteins (PBPs), preventing transpeptidation and causing osmotic cell lysis.',
          ...(includeEssentialAr
            ? {
                mechanismOfActionAr:
                  'يثبط بناء جدار الخلية البكتيرية عبر الارتباط ببروتينات PBP مما يسبب تحلل البكتيريا.'
              }
            : {}),
          pharmacokinetics: {
            absorption: 'Rapid and well absorbed orally (~75–90%), unaffected by food.',
            distribution: 'Widely distributed into most tissues and fluids; poor CSF penetration unless meninges are inflamed.',
            metabolism: 'Partially metabolized in the liver to inactive penicilloic acid (~10–25%).',
            elimination: 'Primarily renal via glomerular filtration and tubular secretion (~60% unchanged in 6–8 hours).',
            halfLife: '1–1.5 hours (prolonged in severe renal impairment)',
            bioavailability: '75–90%',
            onsetOfAction: '30–60 minutes',
            durationOfAction: '8 hours',
            proteinBinding: '17–20%'
          },
          indications: [
            'Acute bacterial rhinosinusitis',
            'Community-acquired pneumonia (outpatient)',
            'Group A streptococcal pharyngitis',
            'Helicobacter pylori eradication (in combination therapy)'
          ],
          dosageAndAdministration: {
            adult: '500 mg orally every 8 hours or 875 mg every 12 hours depending on infection severity.',
            pediatric: '25–45 mg/kg/day divided every 12 hours (high-dose 80–90 mg/kg/day for acute otitis media).',
            renalAdjustment: 'CrCl 10–30 mL/min: 250–500 mg every 12h; CrCl <10 mL/min: 250–500 mg every 24h.',
            hepaticAdjustment: 'No routine dose adjustment required.',
            maxDailyDose: '4 g/day (adults)',
            administrationNotes: 'May be taken with or without meals; complete full prescribed course.',
            ...(includeEssentialAr
              ? { notesAr: 'يؤخذ مع أو بدون طعام مع إكمال المدة العلاجية كاملة.' }
              : {})
          },
          contraindications: [
            'History of severe IgE-mediated hypersensitivity (anaphylaxis) to penicillins or beta-lactams'
          ],
          precautions: [
            'Risk of non-allergic maculopapular rash in infectious mononucleosis (EBV)',
            'Clostridioides difficile-associated diarrhea'
          ],
          boxedWarning: '',
          adverseEffects: {
            common: ['Diarrhea', 'Nausea', 'Mild maculopapular skin rash'],
            serious: ['Anaphylaxis', 'Stevens-Johnson syndrome', 'C. difficile colitis'],
            rare: ['Interstitial nephritis', 'Reversible leukopenia']
          },
          drugInteractions: [
            {
              interactingDrug: 'Warfarin',
              severity: 'moderate',
              mechanism: 'Alters gut flora producing vitamin K',
              clinicalEffect: 'May increase INR and bleeding risk.',
              management: 'Monitor INR closely during and shortly after therapy.'
            },
            {
              interactingDrug: 'Allopurinol',
              severity: 'moderate',
              mechanism: 'Unknown immunologic interaction',
              clinicalEffect: 'Increased incidence of skin rash.',
              management: 'Monitor for cutaneous reactions.'
            }
          ],
          specialPopulations: {
            pregnancy: 'Generally considered safe across all trimesters when clinically indicated.',
            lactation: 'Low concentrations in breast milk; compatible with breastfeeding (monitor infant for diarrhea/thrush).',
            pediatric: 'Weight-based dosing required; verify suspension concentration.',
            geriatric: 'Assess renal function before prescribing high doses.',
            renalImpairment: 'Extend dosing interval when CrCl < 30 mL/min.',
            hepaticImpairment: 'Use standard dosing; rare cholestatic hepatitis reported.'
          },
          toxicityAndOverdose:
            'Generally well tolerated; large overdoses may cause GI distress, crystalluria, or seizures in renal failure.',
          antidote: 'No specific antidote; supportive care, hydration, and hemodialysis in severe renal toxicity.',
          monitoringParameters: [
            'Signs of hypersensitivity / anaphylaxis',
            'Resolution of fever and infection markers (WBC, CRP)',
            'Renal function in prolonged high-dose therapy'
          ],
          medicalExplanations: [
            {
              id: 'exp-pearl-1',
              type: 'callout',
              tone: 'pearl',
              title: 'Clinical Pearl: Why Amoxicillin Alone Fails Against Beta-Lactamase Producers',
              content:
                'Amoxicillin is susceptible to hydrolysis by bacterial beta-lactamases (e.g., S. aureus, beta-lactamase-producing H. influenzae). Combining it with clavulanic acid restores spectrum.',
              ...(includeEssentialAr
                ? { contentAr: 'يتحلل الأموكسيسيلين بإنزيمات بيتا لاكتاماز، لذا يُضاف الكلافولانيك لتغطية البكتيريا المنتجة للإنزيم.' }
                : {})
            }
          ],
          tables: [
            {
              id: 'tbl-renal-dosing',
              title: 'Renal Dose Adjustment Guide',
              headers: ['CrCl (mL/min)', 'Recommended Adult Dose', 'Interval'],
              rows: [
                ['> 30', '500 mg', 'Every 8 hours'],
                ['10–30', '250–500 mg', 'Every 12 hours'],
                ['< 10', '250–500 mg', 'Every 24 hours']
              ]
            }
          ],
          media: [],
          references: [
            {
              title: 'BNF — Amoxicillin Monograph',
              source: 'British National Formulary',
              year: '2025'
            },
            {
              title: 'FDA Prescribing Information — Amoxicillin',
              source: 'U.S. FDA',
              year: '2024'
            }
          ],
          dataSource: `UMEDT Clinical Formulary — ${category}`,
          verificationStatus: 'peer_reviewed',
          lastReviewDate: todayIso
        }
      ]
    };

    return `${commonHeader}

=== REQUIRED OUTPUT FORMAT: UMEDT DRUG JSON (.json) ===
Return ONLY a single valid UTF-8 JSON file (no markdown commentary outside the JSON block) following this EXACT schema:

\`\`\`json
${JSON.stringify(samplePayload, null, 2)}
\`\`\`

Generate ALL ${drugCount} drugs completely inside the \`drugs\` array without truncating or using placeholders like "...".`;
  }

  if (config.outputFormat === 'xlsx') {
    const xlsxColumns = [
      'id',
      'version',
      'generic_name',
      ...(includeEssentialAr ? ['generic_name_ar'] : []),
      'brand_names',
      'drug_class',
      'therapeutic_category',
      'atc_code',
      'strengths',
      'dosage_forms',
      'routes',
      'manufacturers',
      'barcodes',
      'overview',
      ...(includeEssentialAr ? ['overview_ar'] : []),
      'pharmacodynamics',
      'mechanism_of_action',
      ...(includeEssentialAr ? ['mechanism_of_action_ar'] : []),
      'pk_absorption',
      'pk_distribution',
      'pk_metabolism',
      'pk_elimination',
      'pk_half_life',
      'pk_bioavailability',
      'pk_onset',
      'pk_duration',
      'pk_protein_binding',
      'indications',
      'dosage_adult',
      'dosage_pediatric',
      'dosage_renal',
      'dosage_hepatic',
      'max_daily_dose',
      'administration_notes',
      'contraindications',
      'precautions',
      'boxed_warning',
      'adverse_effects_common',
      'adverse_effects_serious',
      'drug_interactions',
      'pregnancy',
      'lactation',
      'pediatric_notes',
      'geriatric_notes',
      'renal_impairment',
      'hepatic_impairment',
      'toxicity_overdose',
      'antidote',
      'monitoring',
      'medical_explanations',
      'references',
      'data_source',
      'verification_status',
      'last_review_date'
    ];

    return `${commonHeader}

=== REQUIRED OUTPUT FORMAT: UMEDT DRUG SPREADSHEET (.xlsx) ===
Produce a downloadable Excel spreadsheet (.xlsx) with a single header row in Sheet1 using these EXACT column names so UMEDT imports every column cleanly.
If your platform supports file generation (e.g., Code Interpreter / Python openpyxl), generate and provide the downloadable \`.xlsx\` file directly.

Exact Column Headers (Row 1):
${xlsxColumns.join(' | ')}

Formatting rules inside XLSX cells:
1. Separate multiple items in list columns (\`brand_names\`, \`strengths\`, \`dosage_forms\`, \`routes\`, \`manufacturers\`, \`barcodes\`, \`indications\`, \`contraindications\`, \`precautions\`, \`adverse_effects_common\`, \`adverse_effects_serious\`, \`monitoring\`, \`references\`) with a semicolon \`; \`.
2. Format \`barcodes\` as TEXT cells (never scientific notation like 6.28E+12).
3. Format \`drug_interactions\` entries separated by \`; \` using: \`InteractingDrug [severity]: Clinical effect -> Management\` (severity: contraindicated | major | moderate | minor).
4. Write a concise single plain-text English clinical pearl in \`medical_explanations\`.
5. Populate ALL ${drugCount} rows completely in authoritative English${includeEssentialAr ? ' (with concise Arabic explanation ONLY in generic_name_ar, overview_ar, and mechanism_of_action_ar)' : ''}, with zero empty required columns (\`generic_name\`, \`drug_class\`, \`mechanism_of_action\`, \`indications\`).`;
  }

  // ZIP complete drug package with manifest.json + data/drugs.json + media/<drug-slug>/...
  const zipFieldList = [
    '`id`',
    '`version`',
    '`genericName`',
    ...(includeEssentialAr ? ['`genericNameAr`'] : []),
    '`brandNames`',
    '`drugClass`',
    '`therapeuticCategory`',
    '`atcCode`',
    '`strengths`',
    '`dosageForms`',
    '`routesOfAdministration`',
    '`manufacturers`',
    '`barcodes`',
    '`overview`',
    ...(includeEssentialAr ? ['`overviewAr`'] : []),
    '`pharmacodynamics`',
    '`mechanismOfAction`',
    ...(includeEssentialAr ? ['`mechanismOfActionAr`'] : []),
    '`pharmacokinetics` (ADME + halfLife/bioavailability)',
    '`indications`',
    '`dosageAndAdministration`',
    '`contraindications`',
    '`precautions`',
    '`boxedWarning`',
    '`adverseEffects`',
    '`drugInteractions`',
    '`specialPopulations`',
    '`toxicityAndOverdose`',
    '`antidote`',
    '`monitoringParameters`',
    '`medicalExplanations`',
    '`tables`',
    '`references`',
    '`dataSource`',
    '`verificationStatus`',
    '`lastReviewDate`'
  ].join(', ');

  return `${commonHeader}

=== REQUIRED OUTPUT FORMAT: UMEDT COMPLETE DRUG ZIP PACKAGE (.zip) ===
Generate a downloadable standard ZIP archive (.zip) with the EXACT internal directory layout below (use Python zipfile in Code Interpreter if available):

\`\`\`text
umedt-drugs-${packSlug}.zip
├── manifest.json
├── data/
│   └── drugs.json
└── media/
    └── <drug-id-slug>/
        ├── mechanism.svg       (vector mechanism diagram / pathway)
        ├── structure.png       (chemical structure or pharmacological diagram)
        └── packaging.jpg       (optional product visual)
\`\`\`

1. \`manifest.json\` EXACT schema:
\`\`\`json
{
  "packageType": "umedt-drug-package",
  "contentType": "drugs",
  "schemaVersion": 1,
  "packageId": "umedt-drugs-${packSlug}-v1",
  "packageName": "UMEDT Drug Package — ${category}",
  "version": "1.0.0",
  "createdAt": "${new Date().toISOString()}",
  "author": "Clinical Pharmacy Editorial",
  "dataSource": "UMEDT Clinical Formulary — ${category}",
  "dataFiles": ["data/drugs.json"],
  "mediaRoot": "media/"
}
\`\`\`

2. \`data/drugs.json\` EXACT schema:
Use the full UMEDT Drug JSON object (\`{ "contentType": "drugs", "schemaVersion": 1, "version": "1.0.0", "drugs": [ ...${drugCount} complete drug records... ] }\`).
Include ALL clinical fields: ${zipFieldList}.

3. Linking media assets inside each drug's \`media\` array:
Every file placed in \`media/<drug-id-slug>/...\` MUST be declared in that drug's \`media\` array using its exact relative path:
\`\`\`json
"media": [
  {
    "id": "moa-diagram",
    "kind": "diagram",
    "title": "Mechanism of Action Diagram",
    "caption": "Target receptor and cellular pathway overview",
    "relativePath": "media/drug-amoxicillin-500mg-capsule-gsk/mechanism.svg",
    "mimeType": "image/svg+xml",
    "section": "pharmacodynamics"
  }
]
\`\`\`
Supported media formats inside \`media/\`: PNG, JPG, WEBP, SVG, GIF. Ensure every \`relativePath\` matches a real file inside the ZIP archive with zero missing links.`;
}
