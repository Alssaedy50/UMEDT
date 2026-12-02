export type SimulationClassification =
  | 'validated_simulation'
  | 'educational_animation';

export type SimulationRuntimeType =
  | 'cardiac-cycle-v1'
  | 'threejs-glb'
  | 'html-sandbox';

export type SimulationQualityTier = 'auto' | 'low' | 'medium' | 'high';

export type SimulationImportFormat = 'zip' | 'html' | 'json';

export type CardiacCameraPreset = 'anterior' | 'cutaway' | 'valves' | 'posterior';

export interface SimulationAcademicLinks {
  academicLevel?: string;
  academicTerm?: string;
  blockId?: string;
  subjectId?: string;
  topicId?: string;
}

export interface AnatomicalStructureMeta {
  id: string;
  nameEn: string;
  nameAr: string;
  category: 'chamber' | 'valve' | 'vessel' | 'conduction' | 'tissue' | 'organ' | 'other';
  /** Keywords matched against UMEDT DictionaryTerm[] for live Arabic/English lookup */
  termLookupKeys: string[];
  physiologicalRoleAr: string;
  physiologicalRoleEn: string;
  clinicalNoteAr?: string;
  linkedTopicKeywords?: string[];
  colorHex?: string;
}

export interface SimulationParameterSpec {
  id: string;
  labelAr: string;
  labelEn: string;
  unit: string;
  min: number;
  max: number;
  step: number;
  defaultValue: number;
}

export interface SimulationAnimationStage {
  id: string;
  labelAr: string;
  labelEn: string;
  startNorm: number; // 0..1
  endNorm: number;   // 0..1
  descriptionAr: string;
  descriptionEn?: string;
}

export interface SimulationManifest {
  schemaVersion: '1.0';
  id: string;
  title: string;
  titleAr?: string;
  version: string;
  author?: string;
  classification: SimulationClassification;
  scientificValidationNote?: string;
  runtime: SimulationRuntimeType;
  entryHtml?: string;
  entryModelGlb?: string;
  summaryAr: string;
  summaryEn?: string;
  specialty?: string;
  tags: string[];
  educationalObjectivesAr: string[];
  equations?: string[];
  parameters: SimulationParameterSpec[];
  stages: SimulationAnimationStage[];
  structures: AnatomicalStructureMeta[];
  requiredFiles: string[];
  academicDefaults?: SimulationAcademicLinks;
  createdAt?: string;
  updatedAt?: string;
}

export interface SimulationAssetEntry {
  key: string; // `${simId}::${path}`
  simId: string;
  path: string;
  mimeType: string;
  data: Uint8Array;
  sizeBytes: number;
}

export interface InstalledSimulationRecord {
  id: string;
  title: string;
  titleAr?: string;
  version: string;
  classification: SimulationClassification;
  runtime: SimulationRuntimeType;
  checksumSha256: string;
  totalSizeBytes: number;
  fileCount: number;
  manifest: SimulationManifest;
  academicLinks: SimulationAcademicLinks;
  source: 'zip_import' | 'html_import' | 'json_import' | 'benchmark_zip' | 'umedt_data_catalog';
  sourceFormat?: SimulationImportFormat;
  sourceFileName?: string;
  installedAt: string;
  updatedAt: string;
}

export interface SimulationZipValidationIssue {
  severity: 'error' | 'warning';
  code:
    | 'INVALID_ZIP'
    | 'INVALID_HTML'
    | 'INVALID_JSON'
    | 'ZIP_SLIP'
    | 'ZIP_BOMB'
    | 'MISSING_MANIFEST'
    | 'INVALID_MANIFEST'
    | 'MISSING_FILE'
    | 'EXTERNAL_NETWORK_FORBIDDEN'
    | 'UNSUPPORTED_COMPRESSION'
    | 'DUPLICATE_EXACT'
    | 'DUPLICATE_UPDATE';
  messageAr: string;
  filePath?: string;
}

export interface SimulationZipInspectionResult {
  valid: boolean;
  detectedFormat?: SimulationImportFormat;
  manifest: SimulationManifest | null;
  files: Record<string, Uint8Array>;
  totalUncompressedBytes: number;
  fileCount: number;
  checksumSha256: string;
  issues: SimulationZipValidationIssue[];
  existingMatch: {
    id: string;
    version: string;
    sameChecksum: boolean;
  } | null;
}

export interface SimulationPromptConfig {
  medicalTopic: string;
  medicalTopicAr: string;
  classification: SimulationClassification;
  outputFormat: SimulationImportFormat;
  detailLevel: 'high' | 'light';
  academicLevel: string;
  academicTerm: string;
  blockName: string;
  subjectName: string;
  topicName: string;
  anatomicalStructures: string;
  physiologicalMechanisms: string;
  required3dModels: string;
  animationStages: string;
  interactiveControls: string;
  scientificEquations: string;
  educationalObjectives: string;
  targetRuntime: 'html-sandbox' | 'threejs-glb';
  includeAudioCues: boolean;
  includeDataJson: boolean;
  languageMode?: 'english' | 'english_essential_ar';
}

export interface UmedtDataSimulationCatalogEntry {
  id: string;
  title: string;
  titleAr?: string;
  version: string;
  classification: SimulationClassification;
  summaryAr: string;
  packagePath: string; // Relative path in UMEDT-DATA repo e.g. simulations/cardiac-cycle-v1.zip
  sizeBytes?: number;
  academicLinks?: SimulationAcademicLinks;
}

export type SimulationBridgeMessage =
  | { type: 'umedt:sim:ready'; version?: string }
  | { type: 'umedt:sim:selectStructure'; structureId: string; label?: string }
  | {
      type: 'umedt:sim:telemetry';
      metrics: Record<string, number | string>;
      phase?: string;
    }
  | { type: 'umedt:sim:error'; message: string };
