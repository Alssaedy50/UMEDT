/**
 * UMEDT — Dedicated Drug Database Data Model
 * Completely isolated from Medical Terms (DictionaryTerm) in types, storage, import, search, and UI.
 */

export type DrugVerificationStatus = 'verified' | 'peer_reviewed' | 'draft' | 'unverified';

export type DrugMediaKind =
  | 'image'
  | 'diagram'
  | 'chemical_structure'
  | 'packaging'
  | 'chart'
  | 'other';

export type DrugSectionKey =
  | 'overview'
  | 'pharmacodynamics'
  | 'pharmacokinetics'
  | 'indications'
  | 'dosage'
  | 'contraindications'
  | 'adverse_effects'
  | 'interactions'
  | 'special_populations'
  | 'toxicity'
  | 'monitoring'
  | 'explanations'
  | 'media'
  | 'references';

export interface DrugMediaAsset {
  id: string;
  drugId: string;
  kind: DrugMediaKind;
  title: string;
  titleAr?: string;
  caption?: string;
  captionAr?: string;
  mimeType: string;
  relativePath?: string;
  /** Key in IndexedDB `drug_media` store for offline binary persistence */
  mediaRecordId?: string;
  /** Optional inline data URL (stripped before localStorage metadata save; resolved from IndexedDB at runtime) */
  dataUrl?: string;
  sizeBytes?: number;
  section?: DrugSectionKey;
}

export interface StoredDrugMediaRecord {
  id: string;
  drugId: string;
  fileName: string;
  mimeType: string;
  dataUrl: string;
  sizeBytes: number;
  relativePath?: string;
  createdAt: string;
}

export interface DrugTableBlock {
  id: string;
  title: string;
  titleAr?: string;
  headers: string[];
  rows: string[][];
  caption?: string;
  section?: DrugSectionKey;
}

export interface DrugRichContentBlock {
  id: string;
  type: 'text' | 'callout' | 'table' | 'media' | 'list';
  title?: string;
  titleAr?: string;
  content?: string;
  contentAr?: string;
  items?: string[];
  tone?: 'clinical' | 'warning' | 'pearl' | 'info';
  table?: DrugTableBlock;
  mediaId?: string;
}

export interface DrugPharmacokinetics {
  absorption?: string;
  distribution?: string;
  metabolism?: string;
  elimination?: string;
  halfLife?: string;
  bioavailability?: string;
  onsetOfAction?: string;
  durationOfAction?: string;
  proteinBinding?: string;
  summary?: string;
  summaryAr?: string;
}

export interface DrugDosageAndAdministration {
  adult?: string;
  pediatric?: string;
  renalAdjustment?: string;
  hepaticAdjustment?: string;
  maxDailyDose?: string;
  administrationNotes?: string;
  notesAr?: string;
}

export interface DrugAdverseEffects {
  common?: string[];
  serious?: string[];
  rare?: string[];
  summary?: string;
  summaryAr?: string;
}

export type DrugInteractionSeverity =
  | 'contraindicated'
  | 'major'
  | 'moderate'
  | 'minor'
  | 'unknown';

export interface DrugInteractionItem {
  interactingDrug: string;
  severity: DrugInteractionSeverity;
  mechanism?: string;
  clinicalEffect: string;
  management?: string;
}

export interface DrugSpecialPopulations {
  pregnancy?: string;
  lactation?: string;
  pediatric?: string;
  geriatric?: string;
  renalImpairment?: string;
  hepaticImpairment?: string;
}

export interface DrugReferenceItem {
  title: string;
  source?: string;
  url?: string;
  year?: string;
  citation?: string;
}

export type DrugClassificationDimension = 'therapeutic' | 'pharmacological' | 'chemical';

export interface DrugClassificationNode {
  id: string;
  name: string;
  nameAr?: string;
  dimension: DrugClassificationDimension;
  parentId?: string;
  level: number;
  isPrimary?: boolean;
}

export interface DrugClassificationHierarchy {
  dimension: DrugClassificationDimension;
  /** Ordered levels from broadest parent class to most specific child class */
  levels: string[];
  levelsAr?: string[];
  isPrimary?: boolean;
}

export interface DrugClassifications {
  /** Clinical uses / organ-system therapeutic classes (e.g., ["Antihypertensive", "Heart Failure Agent"]) */
  therapeuticClasses?: string[];
  /** Mechanism / receptor-level pharmacological classes (e.g., ["ACE Inhibitor"]) */
  pharmacologicalClasses?: string[];
  /** Structural / chemical classes (e.g., ["Beta-lactam", "Aminopenicillin"]) */
  chemicalClasses?: string[];
  /** Ordered parent-to-child classification paths across any dimension */
  hierarchies?: DrugClassificationHierarchy[];
  /** Optional explicit parent/child node graph for tree navigation */
  nodes?: DrugClassificationNode[];
}

export interface DrugAtcLevel {
  code: string;
  name: string;
  nameAr?: string;
}

export interface DrugAtcClassification {
  /** Full 7-character WHO ATC code (e.g., "J01CA04") */
  code: string;
  /** Level 1: Anatomical main group (1st character, e.g., "J") */
  level1Anatomical?: DrugAtcLevel;
  /** Level 2: Therapeutic subgroup (characters 1-3, e.g., "J01") */
  level2Therapeutic?: DrugAtcLevel;
  /** Level 3: Pharmacological subgroup (characters 1-4, e.g., "J01C") */
  level3Pharmacological?: DrugAtcLevel;
  /** Level 4: Chemical subgroup (characters 1-5, e.g., "J01CA") */
  level4Chemical?: DrugAtcLevel;
  /** Level 5: Chemical substance (characters 1-7, e.g., "J01CA04") */
  level5Substance?: DrugAtcLevel;
}

export type DrugQtRiskLevel = 'none' | 'low' | 'moderate' | 'high' | 'unknown';

export interface DrugPharmacokineticProperties {
  bcsClass?: 'I' | 'II' | 'III' | 'IV' | string;
  cypSubstrates?: string[];
  cypInhibitors?: string[];
  cypInducers?: string[];
  activeMetabolites?: string[];
  narrowTherapeuticIndex?: boolean;
  dialyzable?: boolean;
  prodrug?: boolean;
  timeDependentActivity?: boolean;
  concentrationDependentActivity?: boolean;
}

export interface DrugSafetyProperties {
  pregnancyCategory?: string;
  lactationSafety?: string;
  highAlertMedication?: boolean;
  lookAlikeSoundAlike?: boolean;
  beersCriteriaFlag?: boolean;
  controlledSubstanceSchedule?: string;
  qtProlongationRisk?: DrugQtRiskLevel;
  teratogenicRisk?: boolean;
}

export interface DrugClinicalProperties {
  prescriptionStatus?: 'Rx' | 'OTC' | 'Controlled' | 'Hospital-Only' | string;
  whoEssentialMedicine?: boolean;
  onsetCategory?: 'immediate' | 'rapid' | 'intermediate' | 'delayed' | string;
  spectrumOfActivity?: string[];
  targetReceptors?: string[];
  storageRequirements?: string;
  lightSensitive?: boolean;
}

export interface DrugProperties {
  pharmacokinetic?: DrugPharmacokineticProperties;
  safety?: DrugSafetyProperties;
  clinical?: DrugClinicalProperties;
}

export interface DrugRecord {
  id: string;
  /** Composite normalized key: genericName|primaryStrength|primaryDosageForm|primaryManufacturer */
  productKey: string;
  schemaVersion: number;
  version: string;

  // Core Identification
  genericName: string;
  genericNameAr?: string;
  brandNames: string[];
  drugClass: string;
  drugClassAr?: string;
  therapeuticCategory?: string;
  atcCode?: string;
  strengths: string[];
  dosageForms: string[];
  routesOfAdministration?: string[];
  manufacturers: string[];
  barcodes: string[];

  // Structured Multi-Axis Classifications, WHO ATC Hierarchy & Drug Properties
  classifications?: DrugClassifications;
  atcClassification?: DrugAtcClassification;
  drugProperties?: DrugProperties;

  // Clinical Pharmacology Content
  overview?: string;
  overviewAr?: string;
  pharmacodynamics?: string;
  pharmacodynamicsAr?: string;
  mechanismOfAction: string;
  mechanismOfActionAr?: string;
  pharmacokinetics: DrugPharmacokinetics;
  indications: string[];
  indicationsAr?: string[];
  clinicalUsesNotes?: string;
  dosageAndAdministration: DrugDosageAndAdministration;
  contraindications: string[];
  contraindicationsAr?: string[];
  precautions: string[];
  warnings?: string[];
  boxedWarning?: string;
  adverseEffects: DrugAdverseEffects;
  drugInteractions: DrugInteractionItem[];
  specialPopulations: DrugSpecialPopulations;
  toxicityAndOverdose?: string;
  antidote?: string;
  monitoringParameters: string[];

  // Rich Explanations, Tables & Linked Media
  medicalExplanations: DrugRichContentBlock[];
  tables: DrugTableBlock[];
  media: DrugMediaAsset[];

  // Provenance & Governance
  references: DrugReferenceItem[];
  dataSource: string;
  verificationStatus: DrugVerificationStatus;
  lastReviewDate: string;

  // Bidirectional Pharmacology Topic Links
  relatedTopicIds?: string[];

  // Local User State (preserved across versioned updates)
  favorite?: boolean;
  personalNotes?: string;
  createdAt: string;
  updatedAt: string;
}

export type SupportedDrugImportFormat = 'json' | 'xlsx' | 'zip';

export interface DrugZipPackageManifest {
  packageType: 'umedt-drug-package';
  contentType: 'drugs';
  schemaVersion: number;
  packageId: string;
  packageName: string;
  version: string;
  createdAt?: string;
  author?: string;
  dataSource?: string;
  dataFiles: string[];
  mediaRoot?: string;
}

export interface DrugImportIssue {
  severity: 'error' | 'warning';
  code: string;
  recordRef?: string;
  message: string;
}

export interface DrugImportReport {
  success: boolean;
  contentType: 'drugs';
  format: SupportedDrugImportFormat | 'unsupported';
  sourceName: string;
  totalProcessed: number;
  addedCount: number;
  updatedCount: number;
  skippedCount: number;
  rejectedCount: number;
  mediaStoredCount: number;
  importedDrugIds: string[];
  updatedDrugIds: string[];
  errors: DrugImportIssue[];
  warnings: DrugImportIssue[];
  groupId?: string;
  summaryMessage: string;
}

export interface DrugBarcodeLookupResult {
  matched: boolean;
  rawBarcode: string;
  normalizedBarcode: string;
  drug?: DrugRecord;
  matches: DrugRecord[];
}
