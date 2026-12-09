/**
 * UMEDT — Dedicated Drug Data Import, Schema Validator & Package Engine
 *
 * Strictly supports ONLY three formats for Drug Data:
 * 1. JSON (.json) — primary structured drug schema
 * 2. XLSX (.xlsx) — bulk drug spreadsheet (via shared fileParserService)
 * 3. ZIP  (.zip)  — complete drug package with manifest.json, data/*.json, and media/
 *
 * Explicitly rejects PDF, DOCX, CSV, TXT, SQLite, etc.
 * Never routes drug records into medical terminology storage.
 */

import type {
  DrugAdverseEffects,
  DrugAtcClassification,
  DrugAtcLevel,
  DrugClassificationDimension,
  DrugClassificationHierarchy,
  DrugClassificationNode,
  DrugClassifications,
  DrugClinicalProperties,
  DrugDosageAndAdministration,
  DrugImportIssue,
  DrugImportReport,
  DrugInteractionItem,
  DrugInteractionSeverity,
  DrugMediaAsset,
  DrugMediaKind,
  DrugPharmacokineticProperties,
  DrugPharmacokinetics,
  DrugProperties,
  DrugQtRiskLevel,
  DrugRecord,
  DrugReferenceItem,
  DrugRichContentBlock,
  DrugSafetyProperties,
  DrugSpecialPopulations,
  DrugTableBlock,
  DrugVerificationStatus,
  DrugZipPackageManifest,
  StoredDrugMediaRecord,
  SupportedDrugImportFormat
} from '../types/drug';
import {
  extractZipEntriesAsync,
  parseXlsxBytesToTables
} from './fileParserService';
import { assertNotSqlitePayload } from './dataPlatformService';
import {
  buildDrugProductKey,
  generateStableDrugId,
  loadDrugs,
  normalizeBarcode,
  normalizeDrugToken,
  saveDrugMediaRecord,
  saveDrugs
} from './drugStorageService';

export const DRUG_SCHEMA_VERSION = 1;
export const SUPPORTED_DRUG_EXTENSIONS: SupportedDrugImportFormat[] = ['json', 'xlsx', 'zip'];

const SUPPORTED_MEDIA_MIME_BY_EXT: Record<string, string> = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  webp: 'image/webp',
  svg: 'image/svg+xml',
  gif: 'image/gif'
};

export function detectDrugImportFormat(fileName: string): SupportedDrugImportFormat | null {
  const lower = (fileName || '').trim().toLowerCase();
  if (lower.endsWith('.json')) return 'json';
  if (lower.endsWith('.xlsx')) return 'xlsx';
  if (lower.endsWith('.zip')) return 'zip';
  return null;
}

function uint8ToBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function splitListValue(raw: unknown): string[] {
  if (Array.isArray(raw)) {
    return Array.from(
      new Set(
        raw
          .map((item) => (typeof item === 'string' || typeof item === 'number' ? String(item).trim() : ''))
          .filter(Boolean)
      )
    );
  }
  if (typeof raw === 'string') {
    return Array.from(
      new Set(
        raw
          .split(/[;|،\n]+/)
          .map((s) => s.trim())
          .filter(Boolean)
      )
    );
  }
  return [];
}

function safeString(value: unknown): string {
  if (typeof value === 'string') return value.trim();
  if (typeof value === 'number' || typeof value === 'boolean') return String(value).trim();
  return '';
}

function parseVerificationStatus(value: unknown): DrugVerificationStatus {
  const norm = safeString(value).toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'verified' || norm === 'approved' || norm === 'موثق') return 'verified';
  if (norm === 'peer_reviewed' || norm === 'reviewed' || norm === 'مراجع') return 'peer_reviewed';
  if (norm === 'draft' || norm === 'مسودة') return 'draft';
  return 'unverified';
}

function parseInteractionSeverity(value: unknown): DrugInteractionSeverity {
  const norm = safeString(value).toLowerCase();
  if (norm.includes('contra')) return 'contraindicated';
  if (norm.includes('major') || norm.includes('severe') || norm.includes('high')) return 'major';
  if (norm.includes('mod')) return 'moderate';
  if (norm.includes('minor') || norm.includes('mild') || norm.includes('low')) return 'minor';
  return 'unknown';
}

function parseMediaKind(value: unknown): DrugMediaKind {
  const norm = safeString(value).toLowerCase().replace(/[\s-]+/g, '_');
  if (norm === 'diagram') return 'diagram';
  if (norm === 'chemical_structure' || norm === 'structure') return 'chemical_structure';
  if (norm === 'packaging' || norm === 'box' || norm === 'bottle') return 'packaging';
  if (norm === 'chart' || norm === 'graph') return 'chart';
  if (norm === 'image' || norm === 'photo') return 'image';
  return 'other';
}

function parseDrugInteractions(raw: unknown): DrugInteractionItem[] {
  if (Array.isArray(raw)) {
    const items: DrugInteractionItem[] = [];
    for (const entry of raw) {
      if (typeof entry === 'string' && entry.trim()) {
        items.push(parseSingleInteractionText(entry));
      } else if (entry && typeof entry === 'object') {
        const obj = entry as Record<string, unknown>;
        const interactingDrug =
          safeString(obj.interactingDrug) ||
          safeString(obj.drug) ||
          safeString(obj.agent) ||
          safeString(obj.name);
        const clinicalEffect =
          safeString(obj.clinicalEffect) ||
          safeString(obj.effect) ||
          safeString(obj.description) ||
          safeString(obj.details);
        if (!interactingDrug && !clinicalEffect) continue;
        items.push({
          interactingDrug: interactingDrug || 'Interacting agent',
          severity: parseInteractionSeverity(obj.severity),
          mechanism: safeString(obj.mechanism) || undefined,
          clinicalEffect: clinicalEffect || interactingDrug,
          management: safeString(obj.management) || safeString(obj.action) || undefined
        });
      }
    }
    return items;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[;\n]+/)
      .map((line) => line.trim())
      .filter(Boolean)
      .map(parseSingleInteractionText);
  }
  return [];
}

function parseSingleInteractionText(line: string): DrugInteractionItem {
  // Supports "Warfarin [major]: Increases INR -> Monitor INR" or plain text
  const bracketMatch = /^([^:\[]+?)(?:\s*\[([^\]]+)\])?\s*:\s*(.+)$/.exec(line.trim());
  if (bracketMatch) {
    const [, agent, sev, rest] = bracketMatch;
    const [effectPart, mgmtPart] = rest.split(/->|=>|Management:/i).map((s) => s.trim());
    return {
      interactingDrug: agent.trim(),
      severity: parseInteractionSeverity(sev),
      clinicalEffect: effectPart || rest.trim(),
      management: mgmtPart || undefined
    };
  }
  return {
    interactingDrug: line.trim(),
    severity: 'unknown',
    clinicalEffect: line.trim()
  };
}

function parseReferences(raw: unknown): DrugReferenceItem[] {
  if (Array.isArray(raw)) {
    const refs: DrugReferenceItem[] = [];
    for (const item of raw) {
      if (typeof item === 'string' && item.trim()) {
        refs.push({ title: item.trim() });
      } else if (item && typeof item === 'object') {
        const obj = item as Record<string, unknown>;
        const title = safeString(obj.title) || safeString(obj.citation) || safeString(obj.source);
        if (!title) continue;
        refs.push({
          title,
          source: safeString(obj.source) || undefined,
          url: safeString(obj.url) || undefined,
          year: safeString(obj.year) || undefined,
          citation: safeString(obj.citation) || undefined
        });
      }
    }
    return refs;
  }
  if (typeof raw === 'string' && raw.trim()) {
    return raw
      .split(/[;\n]+/)
      .map((s) => s.trim())
      .filter(Boolean)
      .map((title) => ({ title }));
  }
  return [];
}

function parseTables(raw: unknown): DrugTableBlock[] {
  if (!Array.isArray(raw)) return [];
  const tables: DrugTableBlock[] = [];
  raw.forEach((item, index) => {
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const headers = Array.isArray(obj.headers)
      ? obj.headers.map((h) => safeString(h))
      : [];
    const rows = Array.isArray(obj.rows)
      ? obj.rows
          .filter((r): r is unknown[] => Array.isArray(r))
          .map((r) => r.map((cell) => safeString(cell)))
      : [];
    if (headers.length === 0 && rows.length === 0) return;
    tables.push({
      id: safeString(obj.id) || `tbl-${index + 1}`,
      title: safeString(obj.title) || `Table ${index + 1}`,
      titleAr: safeString(obj.titleAr) || undefined,
      headers,
      rows,
      caption: safeString(obj.caption) || undefined,
      section: safeString(obj.section) as DrugTableBlock['section']
    });
  });
  return tables;
}

function parseRichExplanations(raw: unknown): DrugRichContentBlock[] {
  if (typeof raw === 'string' && raw.trim()) {
    return [
      {
        id: 'exp-1',
        type: 'text',
        title: 'Medical Explanation',
        content: raw.trim()
      }
    ];
  }
  if (!Array.isArray(raw)) return [];
  const blocks: DrugRichContentBlock[] = [];
  raw.forEach((item, idx) => {
    if (typeof item === 'string' && item.trim()) {
      blocks.push({
        id: `exp-${idx + 1}`,
        type: 'text',
        content: item.trim()
      });
      return;
    }
    if (!item || typeof item !== 'object') return;
    const obj = item as Record<string, unknown>;
    const rawType = safeString(obj.type).toLowerCase();
    const type: DrugRichContentBlock['type'] =
      rawType === 'callout' || rawType === 'table' || rawType === 'media' || rawType === 'list'
        ? rawType
        : 'text';
    const content = safeString(obj.content) || safeString(obj.body) || safeString(obj.text);
    const contentAr = safeString(obj.contentAr) || safeString(obj.bodyAr);
    const items = splitListValue(obj.items);
    const table = obj.table ? parseTables([obj.table])[0] : undefined;
    const mediaId = safeString(obj.mediaId) || undefined;
    if (!content && !contentAr && items.length === 0 && !table && !mediaId) return;
    blocks.push({
      id: safeString(obj.id) || `exp-${idx + 1}`,
      type,
      title: safeString(obj.title) || undefined,
      titleAr: safeString(obj.titleAr) || undefined,
      content: content || undefined,
      contentAr: contentAr || undefined,
      items: items.length > 0 ? items : undefined,
      tone: (safeString(obj.tone) as DrugRichContentBlock['tone']) || undefined,
      table,
      mediaId
    });
  });
  return blocks;
}

function parseBooleanFlag(value: unknown): boolean | undefined {
  if (typeof value === 'boolean') return value;
  const norm = safeString(value).toLowerCase();
  if (!norm) return undefined;
  if (['true', '1', 'yes', 'y', 'نعم'].includes(norm)) return true;
  if (['false', '0', 'no', 'n', 'لا'].includes(norm)) return false;
  return undefined;
}

function parseQtRiskLevel(value: unknown): DrugQtRiskLevel | undefined {
  const norm = safeString(value).toLowerCase();
  if (!norm) return undefined;
  if (norm === 'none' || norm === 'no') return 'none';
  if (norm === 'low' || norm === 'mild') return 'low';
  if (norm === 'moderate' || norm === 'mod') return 'moderate';
  if (norm === 'high' || norm === 'severe' || norm === 'known') return 'high';
  if (norm === 'unknown') return 'unknown';
  return undefined;
}

function parseClassificationDimension(value: unknown): DrugClassificationDimension {
  const norm = safeString(value).toLowerCase();
  if (norm.startsWith('pharm')) return 'pharmacological';
  if (norm.startsWith('chem') || norm.startsWith('struct')) return 'chemical';
  return 'therapeutic';
}

function parseClassifications(raw: Record<string, unknown>): DrugClassifications | undefined {
  const rawObj =
    raw.classifications && typeof raw.classifications === 'object' && !Array.isArray(raw.classifications)
      ? (raw.classifications as Record<string, unknown>)
      : {};

  const therapeuticClasses = splitListValue(
    rawObj.therapeuticClasses ??
      rawObj.therapeutic_classes ??
      raw.therapeuticClasses ??
      raw.therapeutic_classes
  );
  const pharmacologicalClasses = splitListValue(
    rawObj.pharmacologicalClasses ??
      rawObj.pharmacological_classes ??
      raw.pharmacologicalClasses ??
      raw.pharmacological_classes
  );
  const chemicalClasses = splitListValue(
    rawObj.chemicalClasses ??
      rawObj.chemical_classes ??
      raw.chemicalClasses ??
      raw.chemical_classes
  );

  const hierarchies: DrugClassificationHierarchy[] = [];
  const rawHierarchies = rawObj.hierarchies ?? raw.classificationHierarchies ?? raw.classification_hierarchies;
  if (Array.isArray(rawHierarchies)) {
    for (const item of rawHierarchies) {
      if (typeof item === 'string' && item.trim()) {
        const levels = item
          .split(/\s*(?:>|->|\/)\s*/)
          .map((s) => s.trim())
          .filter(Boolean);
        if (levels.length > 0) {
          hierarchies.push({ dimension: 'therapeutic', levels });
        }
      } else if (item && typeof item === 'object') {
        const hObj = item as Record<string, unknown>;
        const levels = Array.isArray(hObj.levels)
          ? hObj.levels.map((l) => safeString(l)).filter(Boolean)
          : safeString(hObj.path ?? hObj.levels)
              .split(/\s*(?:>|->)\s*/)
              .map((s) => s.trim())
              .filter(Boolean);
        if (levels.length === 0) continue;
        const levelsAr = Array.isArray(hObj.levelsAr)
          ? hObj.levelsAr.map((l) => safeString(l)).filter(Boolean)
          : undefined;
        hierarchies.push({
          dimension: parseClassificationDimension(hObj.dimension ?? hObj.type),
          levels,
          levelsAr: levelsAr && levelsAr.length > 0 ? levelsAr : undefined,
          isPrimary: parseBooleanFlag(hObj.isPrimary)
        });
      }
    }
  } else if (typeof rawHierarchies === 'string' && rawHierarchies.trim()) {
    for (const pathStr of rawHierarchies.split(/[;\n]+/)) {
      const levels = pathStr
        .split(/\s*(?:>|->)\s*/)
        .map((s) => s.trim())
        .filter(Boolean);
      if (levels.length > 0) {
        hierarchies.push({ dimension: 'therapeutic', levels });
      }
    }
  }

  const nodes: DrugClassificationNode[] = [];
  if (Array.isArray(rawObj.nodes)) {
    rawObj.nodes.forEach((nodeItem, idx) => {
      if (!nodeItem || typeof nodeItem !== 'object') return;
      const nObj = nodeItem as Record<string, unknown>;
      const name = safeString(nObj.name);
      if (!name) return;
      nodes.push({
        id: safeString(nObj.id) || `cls-node-${idx + 1}`,
        name,
        nameAr: safeString(nObj.nameAr) || undefined,
        dimension: parseClassificationDimension(nObj.dimension),
        parentId: safeString(nObj.parentId) || undefined,
        level: typeof nObj.level === 'number' && Number.isFinite(nObj.level) ? nObj.level : idx + 1,
        isPrimary: parseBooleanFlag(nObj.isPrimary)
      });
    });
  }

  if (
    therapeuticClasses.length === 0 &&
    pharmacologicalClasses.length === 0 &&
    chemicalClasses.length === 0 &&
    hierarchies.length === 0 &&
    nodes.length === 0
  ) {
    return undefined;
  }

  return {
    ...(therapeuticClasses.length > 0 ? { therapeuticClasses } : {}),
    ...(pharmacologicalClasses.length > 0 ? { pharmacologicalClasses } : {}),
    ...(chemicalClasses.length > 0 ? { chemicalClasses } : {}),
    ...(hierarchies.length > 0 ? { hierarchies } : {}),
    ...(nodes.length > 0 ? { nodes } : {})
  };
}

function parseAtcLevelEntry(rawValue: unknown, fallbackCode?: string): DrugAtcLevel | undefined {
  if (rawValue && typeof rawValue === 'object' && !Array.isArray(rawValue)) {
    const obj = rawValue as Record<string, unknown>;
    const code = safeString(obj.code).toUpperCase() || fallbackCode || '';
    const name = safeString(obj.name ?? obj.label ?? obj.title);
    const nameAr = safeString(obj.nameAr ?? obj.name_ar) || undefined;
    if (!code && !name) return undefined;
    return {
      code,
      name: name || code,
      ...(nameAr ? { nameAr } : {})
    };
  }
  const text = safeString(rawValue);
  if (!text) return undefined;
  const splitMatch = /^([A-Za-z0-9]{1,7})\s*[-–:]\s*(.+)$/.exec(text);
  if (splitMatch) {
    return {
      code: splitMatch[1].toUpperCase(),
      name: splitMatch[2].trim()
    };
  }
  return {
    code: fallbackCode || '',
    name: text
  };
}

function parseAtcClassification(
  raw: Record<string, unknown>,
  fallbackAtcCode: string
): DrugAtcClassification | undefined {
  const rawAtc =
    raw.atcClassification && typeof raw.atcClassification === 'object' && !Array.isArray(raw.atcClassification)
      ? (raw.atcClassification as Record<string, unknown>)
      : raw.atc_classification && typeof raw.atc_classification === 'object' && !Array.isArray(raw.atc_classification)
        ? (raw.atc_classification as Record<string, unknown>)
        : {};

  const fullCode = (safeString(rawAtc.code) || fallbackAtcCode).toUpperCase();
  const level1 = parseAtcLevelEntry(
    rawAtc.level1Anatomical ?? rawAtc.level1 ?? raw.atcLevel1 ?? raw.atc_level1,
    fullCode.length >= 1 ? fullCode.slice(0, 1) : undefined
  );
  const level2 = parseAtcLevelEntry(
    rawAtc.level2Therapeutic ?? rawAtc.level2 ?? raw.atcLevel2 ?? raw.atc_level2,
    fullCode.length >= 3 ? fullCode.slice(0, 3) : undefined
  );
  const level3 = parseAtcLevelEntry(
    rawAtc.level3Pharmacological ?? rawAtc.level3 ?? raw.atcLevel3 ?? raw.atc_level3,
    fullCode.length >= 4 ? fullCode.slice(0, 4) : undefined
  );
  const level4 = parseAtcLevelEntry(
    rawAtc.level4Chemical ?? rawAtc.level4 ?? raw.atcLevel4 ?? raw.atc_level4,
    fullCode.length >= 5 ? fullCode.slice(0, 5) : undefined
  );
  const level5 = parseAtcLevelEntry(
    rawAtc.level5Substance ?? rawAtc.level5 ?? raw.atcLevel5 ?? raw.atc_level5,
    fullCode.length >= 7 ? fullCode.slice(0, 7) : fullCode || undefined
  );

  if (!level1 && !level2 && !level3 && !level4 && !level5 && Object.keys(rawAtc).length === 0) {
    return undefined;
  }

  const resolvedCode = fullCode || level5?.code || level4?.code || level3?.code || level2?.code || level1?.code || '';
  if (!resolvedCode && !level1 && !level2 && !level3 && !level4 && !level5) {
    return undefined;
  }

  return {
    code: resolvedCode,
    ...(level1 ? { level1Anatomical: level1 } : {}),
    ...(level2 ? { level2Therapeutic: level2 } : {}),
    ...(level3 ? { level3Pharmacological: level3 } : {}),
    ...(level4 ? { level4Chemical: level4 } : {}),
    ...(level5 ? { level5Substance: level5 } : {})
  };
}

function parseDrugProperties(raw: Record<string, unknown>): DrugProperties | undefined {
  const rawProps =
    raw.drugProperties && typeof raw.drugProperties === 'object' && !Array.isArray(raw.drugProperties)
      ? (raw.drugProperties as Record<string, unknown>)
      : raw.drug_properties && typeof raw.drug_properties === 'object' && !Array.isArray(raw.drug_properties)
        ? (raw.drug_properties as Record<string, unknown>)
        : {};

  const rawPkProps =
    rawProps.pharmacokinetic && typeof rawProps.pharmacokinetic === 'object'
      ? (rawProps.pharmacokinetic as Record<string, unknown>)
      : {};
  const pkProps: DrugPharmacokineticProperties = {
    bcsClass: safeString(rawPkProps.bcsClass ?? raw.bcsClass ?? raw.bcs_class) || undefined,
    cypSubstrates: splitListValue(rawPkProps.cypSubstrates ?? raw.cypSubstrates ?? raw.cyp_substrates),
    cypInhibitors: splitListValue(rawPkProps.cypInhibitors ?? raw.cypInhibitors ?? raw.cyp_inhibitors),
    cypInducers: splitListValue(rawPkProps.cypInducers ?? raw.cypInducers ?? raw.cyp_inducers),
    activeMetabolites: splitListValue(
      rawPkProps.activeMetabolites ?? raw.activeMetabolites ?? raw.active_metabolites
    ),
    narrowTherapeuticIndex: parseBooleanFlag(
      rawPkProps.narrowTherapeuticIndex ?? raw.narrowTherapeuticIndex ?? raw.narrow_therapeutic_index
    ),
    dialyzable: parseBooleanFlag(rawPkProps.dialyzable ?? raw.dialyzable),
    prodrug: parseBooleanFlag(rawPkProps.prodrug ?? raw.prodrug),
    timeDependentActivity: parseBooleanFlag(rawPkProps.timeDependentActivity ?? raw.timeDependentActivity),
    concentrationDependentActivity: parseBooleanFlag(
      rawPkProps.concentrationDependentActivity ?? raw.concentrationDependentActivity
    )
  };
  const cleanPk: DrugPharmacokineticProperties = {
    ...(pkProps.bcsClass ? { bcsClass: pkProps.bcsClass } : {}),
    ...(pkProps.cypSubstrates && pkProps.cypSubstrates.length > 0 ? { cypSubstrates: pkProps.cypSubstrates } : {}),
    ...(pkProps.cypInhibitors && pkProps.cypInhibitors.length > 0 ? { cypInhibitors: pkProps.cypInhibitors } : {}),
    ...(pkProps.cypInducers && pkProps.cypInducers.length > 0 ? { cypInducers: pkProps.cypInducers } : {}),
    ...(pkProps.activeMetabolites && pkProps.activeMetabolites.length > 0
      ? { activeMetabolites: pkProps.activeMetabolites }
      : {}),
    ...(pkProps.narrowTherapeuticIndex !== undefined
      ? { narrowTherapeuticIndex: pkProps.narrowTherapeuticIndex }
      : {}),
    ...(pkProps.dialyzable !== undefined ? { dialyzable: pkProps.dialyzable } : {}),
    ...(pkProps.prodrug !== undefined ? { prodrug: pkProps.prodrug } : {}),
    ...(pkProps.timeDependentActivity !== undefined
      ? { timeDependentActivity: pkProps.timeDependentActivity }
      : {}),
    ...(pkProps.concentrationDependentActivity !== undefined
      ? { concentrationDependentActivity: pkProps.concentrationDependentActivity }
      : {})
  };

  const rawSafetyProps =
    rawProps.safety && typeof rawProps.safety === 'object'
      ? (rawProps.safety as Record<string, unknown>)
      : {};
  const qtRisk = parseQtRiskLevel(
    rawSafetyProps.qtProlongationRisk ?? raw.qtProlongationRisk ?? raw.qt_risk
  );
  const cleanSafety: DrugSafetyProperties = {
    ...(safeString(rawSafetyProps.pregnancyCategory ?? raw.pregnancyCategory ?? raw.pregnancy_category)
      ? {
          pregnancyCategory: safeString(
            rawSafetyProps.pregnancyCategory ?? raw.pregnancyCategory ?? raw.pregnancy_category
          )
        }
      : {}),
    ...(safeString(rawSafetyProps.lactationSafety ?? raw.lactationSafety ?? raw.lactation_safety)
      ? {
          lactationSafety: safeString(
            rawSafetyProps.lactationSafety ?? raw.lactationSafety ?? raw.lactation_safety
          )
        }
      : {}),
    ...(parseBooleanFlag(rawSafetyProps.highAlertMedication ?? raw.highAlertMedication ?? raw.high_alert) !==
    undefined
      ? {
          highAlertMedication: parseBooleanFlag(
            rawSafetyProps.highAlertMedication ?? raw.highAlertMedication ?? raw.high_alert
          )
        }
      : {}),
    ...(parseBooleanFlag(rawSafetyProps.lookAlikeSoundAlike ?? raw.lookAlikeSoundAlike ?? raw.lasa) !==
    undefined
      ? {
          lookAlikeSoundAlike: parseBooleanFlag(
            rawSafetyProps.lookAlikeSoundAlike ?? raw.lookAlikeSoundAlike ?? raw.lasa
          )
        }
      : {}),
    ...(parseBooleanFlag(rawSafetyProps.beersCriteriaFlag ?? raw.beersCriteriaFlag ?? raw.beers_criteria) !==
    undefined
      ? {
          beersCriteriaFlag: parseBooleanFlag(
            rawSafetyProps.beersCriteriaFlag ?? raw.beersCriteriaFlag ?? raw.beers_criteria
          )
        }
      : {}),
    ...(safeString(
      rawSafetyProps.controlledSubstanceSchedule ??
        raw.controlledSubstanceSchedule ??
        raw.controlled_schedule
    )
      ? {
          controlledSubstanceSchedule: safeString(
            rawSafetyProps.controlledSubstanceSchedule ??
              raw.controlledSubstanceSchedule ??
              raw.controlled_schedule
          )
        }
      : {}),
    ...(qtRisk ? { qtProlongationRisk: qtRisk } : {}),
    ...(parseBooleanFlag(rawSafetyProps.teratogenicRisk ?? raw.teratogenicRisk ?? raw.teratogenic_risk) !==
    undefined
      ? {
          teratogenicRisk: parseBooleanFlag(
            rawSafetyProps.teratogenicRisk ?? raw.teratogenicRisk ?? raw.teratogenic_risk
          )
        }
      : {})
  };

  const rawClinicalProps =
    rawProps.clinical && typeof rawProps.clinical === 'object'
      ? (rawProps.clinical as Record<string, unknown>)
      : {};
  const spectrumOfActivity = splitListValue(
    rawClinicalProps.spectrumOfActivity ?? raw.spectrumOfActivity ?? raw.spectrum_of_activity
  );
  const targetReceptors = splitListValue(
    rawClinicalProps.targetReceptors ?? raw.targetReceptors ?? raw.target_receptors
  );
  const cleanClinical: DrugClinicalProperties = {
    ...(safeString(rawClinicalProps.prescriptionStatus ?? raw.prescriptionStatus ?? raw.prescription_status)
      ? {
          prescriptionStatus: safeString(
            rawClinicalProps.prescriptionStatus ?? raw.prescriptionStatus ?? raw.prescription_status
          )
        }
      : {}),
    ...(parseBooleanFlag(
      rawClinicalProps.whoEssentialMedicine ?? raw.whoEssentialMedicine ?? raw.who_essential
    ) !== undefined
      ? {
          whoEssentialMedicine: parseBooleanFlag(
            rawClinicalProps.whoEssentialMedicine ?? raw.whoEssentialMedicine ?? raw.who_essential
          )
        }
      : {}),
    ...(safeString(rawClinicalProps.onsetCategory ?? raw.onsetCategory ?? raw.onset_category)
      ? {
          onsetCategory: safeString(
            rawClinicalProps.onsetCategory ?? raw.onsetCategory ?? raw.onset_category
          )
        }
      : {}),
    ...(spectrumOfActivity.length > 0 ? { spectrumOfActivity } : {}),
    ...(targetReceptors.length > 0 ? { targetReceptors } : {}),
    ...(safeString(
      rawClinicalProps.storageRequirements ?? raw.storageRequirements ?? raw.storage_requirements
    )
      ? {
          storageRequirements: safeString(
            rawClinicalProps.storageRequirements ?? raw.storageRequirements ?? raw.storage_requirements
          )
        }
      : {}),
    ...(parseBooleanFlag(rawClinicalProps.lightSensitive ?? raw.lightSensitive ?? raw.light_sensitive) !==
    undefined
      ? {
          lightSensitive: parseBooleanFlag(
            rawClinicalProps.lightSensitive ?? raw.lightSensitive ?? raw.light_sensitive
          )
        }
      : {})
  };

  const hasPk = Object.keys(cleanPk).length > 0;
  const hasSafety = Object.keys(cleanSafety).length > 0;
  const hasClinical = Object.keys(cleanClinical).length > 0;
  if (!hasPk && !hasSafety && !hasClinical) return undefined;

  return {
    ...(hasPk ? { pharmacokinetic: cleanPk } : {}),
    ...(hasSafety ? { safety: cleanSafety } : {}),
    ...(hasClinical ? { clinical: cleanClinical } : {})
  };
}

/**
 * Compares two version strings (semver like "2.1.0" vs "1.9.5" or ISO dates).
 * Returns > 0 if incoming is newer than existing, 0 if equal, < 0 if older.
 */
export function compareDrugVersions(
  incomingVersion: string,
  existingVersion: string,
  incomingReviewDate?: string,
  existingReviewDate?: string
): number {
  const parseParts = (v: string): number[] | null => {
    const clean = (v || '').trim().replace(/^v/i, '');
    if (!/^\d+(?:\.\d+)*$/.test(clean)) return null;
    return clean.split('.').map((n) => parseInt(n, 10));
  };

  const a = parseParts(incomingVersion);
  const b = parseParts(existingVersion);
  if (a && b) {
    const len = Math.max(a.length, b.length);
    for (let i = 0; i < len; i++) {
      const av = a[i] ?? 0;
      const bv = b[i] ?? 0;
      if (av !== bv) return av > bv ? 1 : -1;
    }
  } else if (incomingVersion && existingVersion && incomingVersion !== existingVersion) {
    const cmp = incomingVersion.localeCompare(existingVersion, undefined, { numeric: true });
    if (cmp !== 0) return cmp;
  }

  // Tie-breaker on ISO lastReviewDate if version strings match
  if (incomingReviewDate && existingReviewDate && incomingReviewDate !== existingReviewDate) {
    return incomingReviewDate.localeCompare(existingReviewDate);
  }
  return 0;
}

interface ValidatedDrugCandidate {
  record: DrugRecord;
  pendingMedia: StoredDrugMediaRecord[];
  warnings: DrugImportIssue[];
}

/**
 * Validates and normalizes a raw drug object against UMEDT's dedicated Drug Schema.
 * Rejects records missing essential fields (genericName, drugClass, and clinical substance).
 */
function validateAndNormalizeDrugRecord(
  rawInput: unknown,
  recordRef: string,
  options: {
    defaultDataSource?: string;
    defaultVersion?: string;
    zipMediaFiles?: Record<string, Uint8Array>;
    mediaRoot?: string;
  } = {}
): { candidate?: ValidatedDrugCandidate; error?: DrugImportIssue } {
  if (!rawInput || typeof rawInput !== 'object' || Array.isArray(rawInput)) {
    return {
      error: {
        severity: 'error',
        code: 'INVALID_RECORD_SHAPE',
        recordRef,
        message: `Record (${recordRef}) is not a valid drug object.`
      }
    };
  }

  const raw = rawInput as Record<string, unknown>;
  const warnings: DrugImportIssue[] = [];

  // Guard against mistakenly importing medical terminology records into the drug importer
  if (raw.term && raw.translation && !raw.genericName && !raw.generic_name) {
    return {
      error: {
        severity: 'error',
        code: 'TERM_RECORD_IN_DRUG_IMPORT',
        recordRef,
        message: `Record (${recordRef}) appears to be a medical term rather than a drug record (missing genericName).`
      }
    };
  }

  const genericName = safeString(raw.genericName ?? raw.generic_name);
  const classifications = parseClassifications(raw);
  const drugClass =
    safeString(raw.drugClass ?? raw.drug_class ?? raw.pharmacologicClass) ||
    classifications?.pharmacologicalClasses?.[0] ||
    classifications?.therapeuticClasses?.[0] ||
    classifications?.chemicalClasses?.[0] ||
    '';

  if (genericName.length < 2) {
    return {
      error: {
        severity: 'error',
        code: 'MISSING_GENERIC_NAME',
        recordRef,
        message: `Rejected (${recordRef}): genericName is missing or too short.`
      }
    };
  }

  if (drugClass.length < 2) {
    return {
      error: {
        severity: 'error',
        code: 'MISSING_DRUG_CLASS',
        recordRef,
        message: `Rejected "${genericName}" (${recordRef}): drugClass is required.`
      }
    };
  }

  const brandNames = splitListValue(raw.brandNames ?? raw.brand_names ?? raw.tradeNames);
  const strengths = splitListValue(raw.strengths ?? raw.strength);
  const dosageForms = splitListValue(raw.dosageForms ?? raw.dosage_forms ?? raw.dosageForm);
  const routesOfAdministration = splitListValue(
    raw.routesOfAdministration ?? raw.routes ?? raw.route
  );
  const manufacturers = splitListValue(raw.manufacturers ?? raw.manufacturer);
  const barcodes = Array.from(
    new Set(
      splitListValue(raw.barcodes ?? raw.barcode ?? raw.gtin)
        .map((b) => normalizeBarcode(b))
        .filter((b) => b.length >= 4)
    )
  );

  const mechanismOfAction = safeString(
    raw.mechanismOfAction ?? raw.mechanism_of_action ?? raw.moa
  );
  const pharmacodynamics = safeString(raw.pharmacodynamics);
  const indications = splitListValue(raw.indications ?? raw.clinicalUses ?? raw.clinical_uses);
  const indicationsAr = splitListValue(raw.indicationsAr ?? raw.indications_ar);

  const rawDosage =
    raw.dosageAndAdministration && typeof raw.dosageAndAdministration === 'object'
      ? (raw.dosageAndAdministration as Record<string, unknown>)
      : {};
  const dosageAndAdministration: DrugDosageAndAdministration = {
    adult:
      safeString(rawDosage.adult ?? raw.dosageAdult ?? raw.dosage_adult ?? (typeof raw.dosageAndAdministration === 'string' ? raw.dosageAndAdministration : '')) ||
      undefined,
    pediatric:
      safeString(rawDosage.pediatric ?? raw.dosagePediatric ?? raw.dosage_pediatric) || undefined,
    renalAdjustment:
      safeString(rawDosage.renalAdjustment ?? raw.dosageRenal ?? raw.dosage_renal) || undefined,
    hepaticAdjustment:
      safeString(rawDosage.hepaticAdjustment ?? raw.dosageHepatic ?? raw.dosage_hepatic) || undefined,
    maxDailyDose:
      safeString(rawDosage.maxDailyDose ?? raw.maxDailyDose ?? raw.max_daily_dose) || undefined,
    administrationNotes:
      safeString(
        rawDosage.administrationNotes ?? raw.administrationNotes ?? raw.administration_notes
      ) || undefined,
    notesAr: safeString(rawDosage.notesAr ?? raw.dosageNotesAr) || undefined
  };

  // Validate essential clinical content exists
  const hasClinicalSubstance =
    mechanismOfAction.length > 0 ||
    indications.length > 0 ||
    Boolean(dosageAndAdministration.adult || dosageAndAdministration.pediatric) ||
    safeString(raw.overview).length > 0;

  if (!hasClinicalSubstance) {
    return {
      error: {
        severity: 'error',
        code: 'INCOMPLETE_CLINICAL_DATA',
        recordRef,
        message: `Rejected "${genericName}" (${recordRef}): at least mechanism of action, indications, or dosage is required.`
      }
    };
  }

  const rawPk =
    raw.pharmacokinetics && typeof raw.pharmacokinetics === 'object'
      ? (raw.pharmacokinetics as Record<string, unknown>)
      : {};
  const pharmacokinetics: DrugPharmacokinetics = {
    absorption: safeString(rawPk.absorption ?? raw.pk_absorption) || undefined,
    distribution: safeString(rawPk.distribution ?? raw.pk_distribution) || undefined,
    metabolism: safeString(rawPk.metabolism ?? raw.pk_metabolism) || undefined,
    elimination: safeString(rawPk.elimination ?? raw.pk_elimination ?? rawPk.excretion) || undefined,
    halfLife: safeString(rawPk.halfLife ?? rawPk.half_life ?? raw.pk_half_life) || undefined,
    bioavailability: safeString(rawPk.bioavailability ?? raw.pk_bioavailability) || undefined,
    onsetOfAction: safeString(rawPk.onsetOfAction ?? rawPk.onset ?? raw.pk_onset) || undefined,
    durationOfAction:
      safeString(rawPk.durationOfAction ?? rawPk.duration ?? raw.pk_duration) || undefined,
    proteinBinding:
      safeString(rawPk.proteinBinding ?? raw.pk_protein_binding) || undefined,
    summary:
      safeString(
        rawPk.summary ?? (typeof raw.pharmacokinetics === 'string' ? raw.pharmacokinetics : '')
      ) || undefined,
    summaryAr: safeString(rawPk.summaryAr) || undefined
  };

  const rawAdverse =
    raw.adverseEffects && typeof raw.adverseEffects === 'object' && !Array.isArray(raw.adverseEffects)
      ? (raw.adverseEffects as Record<string, unknown>)
      : {};
  const adverseEffects: DrugAdverseEffects = {
    common: splitListValue(
      rawAdverse.common ??
        raw.adverseEffectsCommon ??
        raw.adverse_effects_common ??
        (Array.isArray(raw.adverseEffects) ? raw.adverseEffects : undefined)
    ),
    serious: splitListValue(
      rawAdverse.serious ?? raw.adverseEffectsSerious ?? raw.adverse_effects_serious
    ),
    rare: splitListValue(rawAdverse.rare ?? raw.adverseEffectsRare ?? raw.adverse_effects_rare),
    summary:
      safeString(
        rawAdverse.summary ?? (typeof raw.adverseEffects === 'string' ? raw.adverseEffects : '')
      ) || undefined,
    summaryAr: safeString(rawAdverse.summaryAr) || undefined
  };

  const rawSpecial =
    raw.specialPopulations && typeof raw.specialPopulations === 'object'
      ? (raw.specialPopulations as Record<string, unknown>)
      : {};
  const specialPopulations: DrugSpecialPopulations = {
    pregnancy: safeString(rawSpecial.pregnancy ?? raw.pregnancy) || undefined,
    lactation: safeString(rawSpecial.lactation ?? raw.lactation) || undefined,
    pediatric: safeString(rawSpecial.pediatric ?? raw.pediatricNotes ?? raw.pediatric_notes) || undefined,
    geriatric: safeString(rawSpecial.geriatric ?? raw.geriatricNotes ?? raw.geriatric_notes) || undefined,
    renalImpairment:
      safeString(rawSpecial.renalImpairment ?? raw.renalImpairment ?? raw.renal_impairment) ||
      undefined,
    hepaticImpairment:
      safeString(rawSpecial.hepaticImpairment ?? raw.hepaticImpairment ?? raw.hepatic_impairment) ||
      undefined
  };

  const productKey = buildDrugProductKey({
    genericName,
    strengths,
    dosageForms,
    manufacturers
  });

  const rawId = safeString(raw.id);
  const stableId =
    rawId.length >= 3
      ? rawId.replace(/[^a-zA-Z0-9._:-]+/g, '-')
      : generateStableDrugId({ genericName, strengths, dosageForms, manufacturers });

  const nowIso = new Date().toISOString();
  const todayIso = nowIso.slice(0, 10);
  const version = safeString(raw.version) || options.defaultVersion || '1.0.0';
  const lastReviewDate =
    safeString(raw.lastReviewDate ?? raw.last_review_date) || todayIso;

  // Process associated media assets (inline dataUrls/base64 OR ZIP relative paths)
  const mediaAssets: DrugMediaAsset[] = [];
  const pendingMedia: StoredDrugMediaRecord[] = [];
  const rawMediaList = Array.isArray(raw.media) ? raw.media : [];
  const mediaRootClean = (options.mediaRoot || 'media/').replace(/^\/+|\/+$/g, '');

  rawMediaList.forEach((mItem, idx) => {
    if (!mItem || typeof mItem !== 'object') return;
    const m = mItem as Record<string, unknown>;
    const assetId = safeString(m.id) || `${stableId}-media-${idx + 1}`;
    const title = safeString(m.title) || `Media ${idx + 1}`;
    const titleAr = safeString(m.titleAr) || undefined;
    const caption = safeString(m.caption) || undefined;
    const captionAr = safeString(m.captionAr) || undefined;
    const kind = parseMediaKind(m.kind ?? m.type);
    const section = (safeString(m.section) as DrugMediaAsset['section']) || 'media';
    const relativePathRaw = safeString(m.relativePath ?? m.path ?? m.file);
    let dataUrl = safeString(m.dataUrl);
    let mimeType = safeString(m.mimeType);
    let sizeBytes = typeof m.sizeBytes === 'number' ? m.sizeBytes : 0;

    if (!dataUrl && safeString(m.dataBase64)) {
      const b64 = safeString(m.dataBase64);
      mimeType = mimeType || 'image/png';
      dataUrl = b64.startsWith('data:') ? b64 : `data:${mimeType};base64,${b64}`;
      sizeBytes = sizeBytes || Math.round((b64.length * 3) / 4);
    }

    // Resolve binary asset inside ZIP archive if present
    if (!dataUrl && relativePathRaw && options.zipMediaFiles) {
      const cleanedPath = relativePathRaw.replace(/\\/g, '/').replace(/^\/+/, '');
      const candidates = [
        cleanedPath,
        `${mediaRootClean}/${cleanedPath}`,
        cleanedPath.startsWith(`${mediaRootClean}/`) ? cleanedPath : `${mediaRootClean}/${cleanedPath}`
      ];
      let matchedKey: string | undefined;
      for (const cand of candidates) {
        if (options.zipMediaFiles[cand]) {
          matchedKey = cand;
          break;
        }
      }
      if (!matchedKey) {
        // Case-insensitive fallback match within archive
        const lowerCand = cleanedPath.toLowerCase();
        matchedKey = Object.keys(options.zipMediaFiles).find(
          (k) => k.toLowerCase() === lowerCand || k.toLowerCase().endsWith(`/${lowerCand}`)
        );
      }

      if (matchedKey) {
        const bytes = options.zipMediaFiles[matchedKey];
        const ext = matchedKey.split('.').pop()?.toLowerCase() || '';
        const detectedMime = SUPPORTED_MEDIA_MIME_BY_EXT[ext];
        if (!detectedMime) {
          warnings.push({
            severity: 'warning',
            code: 'UNSUPPORTED_MEDIA_MIME',
            recordRef: `${genericName} -> ${matchedKey}`,
            message: `Ignored unsupported media format (${matchedKey}) in drug "${genericName}".`
          });
          return;
        }
        mimeType = mimeType || detectedMime;
        sizeBytes = bytes.byteLength;
        dataUrl = `data:${mimeType};base64,${uint8ToBase64(bytes)}`;
      } else {
        warnings.push({
          severity: 'warning',
          code: 'MISSING_ZIP_MEDIA',
          recordRef: `${genericName} -> ${relativePathRaw}`,
          message: `Media file "${relativePathRaw}" referenced in "${genericName}" was not found inside the ZIP package.`
        });
        return;
      }
    }

    if (!dataUrl) {
      warnings.push({
        severity: 'warning',
        code: 'EMPTY_MEDIA_ASSET',
        recordRef: `${genericName} -> ${title}`,
        message: `Media "${title}" has no valid data or path inside the package and was skipped.`
      });
      return;
    }

    const mediaRecordId = `drug-media-${stableId}-${assetId}`.replace(/[^a-zA-Z0-9._:-]+/g, '-');
    pendingMedia.push({
      id: mediaRecordId,
      drugId: stableId,
      fileName: relativePathRaw.split('/').pop() || `${assetId}.png`,
      mimeType: mimeType || 'image/png',
      dataUrl,
      sizeBytes: sizeBytes || Math.round((dataUrl.length * 3) / 4),
      relativePath: relativePathRaw || undefined,
      createdAt: nowIso
    });

    mediaAssets.push({
      id: assetId,
      drugId: stableId,
      kind,
      title,
      titleAr,
      caption,
      captionAr,
      mimeType: mimeType || 'image/png',
      relativePath: relativePathRaw || undefined,
      mediaRecordId,
      sizeBytes: sizeBytes || Math.round((dataUrl.length * 3) / 4),
      section
    });
  });

  const rawAtcCode = safeString(raw.atcCode ?? raw.atc_code).toUpperCase();
  const atcClassification = parseAtcClassification(raw, rawAtcCode);
  const resolvedAtcCode = rawAtcCode || atcClassification?.code || '';
  const drugProperties = parseDrugProperties(raw);

  const record: DrugRecord = {
    id: stableId,
    productKey,
    schemaVersion: DRUG_SCHEMA_VERSION,
    version,
    genericName,
    genericNameAr: safeString(raw.genericNameAr ?? raw.generic_name_ar) || undefined,
    brandNames,
    drugClass,
    drugClassAr: safeString(raw.drugClassAr ?? raw.drug_class_ar) || undefined,
    therapeuticCategory:
      safeString(raw.therapeuticCategory ?? raw.therapeutic_category) ||
      classifications?.therapeuticClasses?.[0] ||
      undefined,
    atcCode: resolvedAtcCode || undefined,
    classifications,
    atcClassification,
    drugProperties,
    strengths,
    dosageForms,
    routesOfAdministration: routesOfAdministration.length > 0 ? routesOfAdministration : undefined,
    manufacturers,
    barcodes,
    overview: safeString(raw.overview) || undefined,
    overviewAr: safeString(raw.overviewAr ?? raw.overview_ar) || undefined,
    pharmacodynamics: pharmacodynamics || undefined,
    pharmacodynamicsAr: safeString(raw.pharmacodynamicsAr ?? raw.pharmacodynamics_ar) || undefined,
    mechanismOfAction: mechanismOfAction || pharmacodynamics || 'Not specified',
    mechanismOfActionAr:
      safeString(raw.mechanismOfActionAr ?? raw.mechanism_of_action_ar) || undefined,
    pharmacokinetics,
    indications,
    indicationsAr: indicationsAr.length > 0 ? indicationsAr : undefined,
    clinicalUsesNotes: safeString(raw.clinicalUsesNotes ?? raw.clinical_uses_notes) || undefined,
    dosageAndAdministration,
    contraindications: splitListValue(raw.contraindications),
    contraindicationsAr: splitListValue(raw.contraindicationsAr ?? raw.contraindications_ar),
    precautions: splitListValue(raw.precautions),
    warnings: splitListValue(raw.warnings),
    boxedWarning: safeString(raw.boxedWarning ?? raw.boxed_warning) || undefined,
    adverseEffects,
    drugInteractions: parseDrugInteractions(raw.drugInteractions ?? raw.drug_interactions),
    specialPopulations,
    toxicityAndOverdose:
      safeString(raw.toxicityAndOverdose ?? raw.toxicity_overdose ?? raw.toxicity) || undefined,
    antidote: safeString(raw.antidote) || undefined,
    monitoringParameters: splitListValue(
      raw.monitoringParameters ?? raw.monitoring_parameters ?? raw.monitoring
    ),
    medicalExplanations: parseRichExplanations(
      raw.medicalExplanations ?? raw.medical_explanations ?? raw.explanations
    ),
    tables: parseTables(raw.tables),
    media: mediaAssets,
    references: parseReferences(raw.references),
    dataSource:
      safeString(raw.dataSource ?? raw.data_source) || options.defaultDataSource || 'UMEDT Drug Import',
    verificationStatus: parseVerificationStatus(raw.verificationStatus ?? raw.verification_status),
    lastReviewDate,
    relatedTopicIds: (() => {
      const ids = Array.from(
        new Set(
          splitListValue(raw.relatedTopicIds ?? raw.related_topic_ids ?? raw.topicIds ?? raw.topic_ids)
        )
      );
      return ids.length > 0 ? ids : undefined;
    })(),
    createdAt: nowIso,
    updatedAt: nowIso
  };

  return {
    candidate: { record, pendingMedia, warnings }
  };
}

/**
 * Extracts raw drug record items from parsed JSON payload.
 */
function extractRawDrugItemsFromJson(parsed: unknown): unknown[] {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === 'object') {
    const obj = parsed as Record<string, unknown>;
    if (Array.isArray(obj.drugs)) return obj.drugs;
    if (Array.isArray(obj.items)) return obj.items;
    if (Array.isArray(obj.records)) return obj.records;
    if (obj.genericName || obj.generic_name) return [obj];
  }
  return [];
}

/**
 * Maps an XLSX table row to a raw drug object using flexible normalized column headers.
 */
function mapXlsxRowToRawDrug(headers: string[], row: string[]): Record<string, unknown> {
  const normHeader = (h: string) =>
    h
      .trim()
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/g, '_')
      .replace(/^_+|_+$/g, '');

  const getCell = (...aliases: string[]): string => {
    for (const alias of aliases) {
      const idx = headers.findIndex((h) => normHeader(h) === alias);
      if (idx !== -1 && row[idx] !== undefined && row[idx].trim() !== '') {
        return row[idx].trim();
      }
    }
    return '';
  };

  return {
    id: getCell('id', 'drug_id', 'product_id', 'المعرف'),
    version: getCell('version', 'record_version', 'الإصدار'),
    genericName: getCell('generic_name', 'genericname', 'generic', 'الاسم_العلمي'),
    genericNameAr: getCell('generic_name_ar', 'genericnamear', 'الاسم_العلمي_بالعربية'),
    brandNames: getCell('brand_names', 'brandnames', 'trade_names', 'brands', 'الأسماء_التجارية'),
    drugClass: getCell('drug_class', 'drugclass', 'class', 'pharmacologic_class', 'الفئة_الدوائية'),
    drugClassAr: getCell('drug_class_ar', 'drugclassar', 'الفئة_بالعربية'),
    therapeuticCategory: getCell('therapeutic_category', 'category', 'التصنيف_العلاجي'),
    atcCode: getCell('atc_code', 'atc'),
    strengths: getCell('strengths', 'strength', 'dose_strength', 'التركيز', 'التراكيز'),
    dosageForms: getCell('dosage_forms', 'dosage_form', 'dosageforms', 'form', 'الشكل_الصيدلاني'),
    routesOfAdministration: getCell('routes', 'route', 'routes_of_administration', 'طريقة_الإعطاء'),
    manufacturers: getCell('manufacturers', 'manufacturer', 'company', 'الشركة_المصنعة'),
    barcodes: getCell('barcodes', 'barcode', 'gtin', 'ean', 'upc', 'الباركود'),
    overview: getCell('overview', 'summary', 'نبذة'),
    overviewAr: getCell('overview_ar', 'نبذة_بالعربية'),
    pharmacodynamics: getCell('pharmacodynamics', 'pd', 'الديناميكا_الدوائية'),
    mechanismOfAction: getCell('mechanism_of_action', 'mechanismofaction', 'moa', 'آلية_العمل'),
    mechanismOfActionAr: getCell('mechanism_of_action_ar', 'آلية_العمل_بالعربية'),
    pk_absorption: getCell('pk_absorption', 'absorption', 'الامتصاص'),
    pk_distribution: getCell('pk_distribution', 'distribution', 'التوزع'),
    pk_metabolism: getCell('pk_metabolism', 'metabolism', 'الأيض'),
    pk_elimination: getCell('pk_elimination', 'elimination', 'excretion', 'الإطراح'),
    pk_half_life: getCell('pk_half_life', 'half_life', 'halflife', 'نصف_العمر'),
    pk_bioavailability: getCell('pk_bioavailability', 'bioavailability', 'التوافر_الحيوي'),
    pk_onset: getCell('pk_onset', 'onset_of_action', 'onset'),
    pk_duration: getCell('pk_duration', 'duration_of_action', 'duration'),
    pk_protein_binding: getCell('pk_protein_binding', 'protein_binding'),
    indications: getCell('indications', 'clinical_uses', 'uses', 'الاستطبابات'),
    indicationsAr: getCell('indications_ar', 'الاستطبابات_بالعربية'),
    dosageAdult: getCell('dosage_adult', 'adult_dosage', 'dosage', 'dosage_and_administration', 'جرعة_البالغين'),
    dosagePediatric: getCell('dosage_pediatric', 'pediatric_dosage', 'جرعة_الأطفال'),
    dosageRenal: getCell('dosage_renal', 'renal_adjustment', 'تعديل_الكلى'),
    dosageHepatic: getCell('dosage_hepatic', 'hepatic_adjustment', 'تعديل_الكبد'),
    maxDailyDose: getCell('max_daily_dose', 'max_dose', 'الجرعة_القصوى'),
    administrationNotes: getCell('administration_notes', 'administration', 'ملاحظات_الإعطاء'),
    contraindications: getCell('contraindications', 'موانع_الاستعمال'),
    precautions: getCell('precautions', 'warnings_and_precautions', 'الاحتياطات'),
    warnings: getCell('warnings', 'التحذيرات'),
    boxedWarning: getCell('boxed_warning', 'black_box_warning', 'تحذير_صندوقي'),
    adverseEffectsCommon: getCell('adverse_effects_common', 'adverse_effects', 'side_effects', 'الأعراض_الجانبية'),
    adverseEffectsSerious: getCell('adverse_effects_serious', 'serious_adverse_effects', 'أعراض_خطيرة'),
    drugInteractions: getCell('drug_interactions', 'interactions', 'التداخلات_الدوائية'),
    pregnancy: getCell('pregnancy', 'pregnancy_category', 'الحمل'),
    lactation: getCell('lactation', 'breastfeeding', 'الرضاعة'),
    pediatricNotes: getCell('pediatric_notes', 'pediatrics', 'الأطفال'),
    geriatricNotes: getCell('geriatric_notes', 'geriatrics', 'كبار_السن'),
    renalImpairment: getCell('renal_impairment', 'القصور_الكلوي'),
    hepaticImpairment: getCell('hepatic_impairment', 'القصور_الكبدي'),
    toxicityAndOverdose: getCell('toxicity_overdose', 'toxicity', 'overdose', 'السمية'),
    antidote: getCell('antidote', 'الترياق'),
    monitoringParameters: getCell('monitoring', 'monitoring_parameters', 'المراقبة'),
    medicalExplanations: getCell('medical_explanations', 'explanations', 'clinical_pearls', 'شروحات_طبية'),
    references: getCell('references', 'المراجع'),
    dataSource: getCell('data_source', 'source', 'المصدر'),
    verificationStatus: getCell('verification_status', 'status', 'حالة_التوثيق'),
    lastReviewDate: getCell('last_review_date', 'review_date', 'تاريخ_المراجعة'),
    relatedTopicIds: getCell('related_topic_ids', 'relatedtopicids', 'topic_ids', 'المواضيع_المرتبطة'),
    therapeuticClasses: getCell('therapeutic_classes', 'therapeuticclasses', 'التصنيفات_العلاجية'),
    pharmacologicalClasses: getCell(
      'pharmacological_classes',
      'pharmacologicalclasses',
      'التصنيفات_الدوائية'
    ),
    chemicalClasses: getCell('chemical_classes', 'chemicalclasses', 'التصنيفات_الكيميائية'),
    classificationHierarchies: getCell(
      'classification_hierarchies',
      'classification_hierarchy',
      'التسلسل_التصنيفي'
    ),
    atcLevel1: getCell('atc_level_1', 'atc_level1', 'atc_anatomical'),
    atcLevel2: getCell('atc_level_2', 'atc_level2', 'atc_therapeutic'),
    atcLevel3: getCell('atc_level_3', 'atc_level3', 'atc_pharmacological'),
    atcLevel4: getCell('atc_level_4', 'atc_level4', 'atc_chemical'),
    atcLevel5: getCell('atc_level_5', 'atc_level5', 'atc_substance'),
    bcsClass: getCell('bcs_class', 'bcs'),
    cypSubstrates: getCell('cyp_substrates', 'cyp450_substrates'),
    cypInhibitors: getCell('cyp_inhibitors', 'cyp450_inhibitors'),
    cypInducers: getCell('cyp_inducers', 'cyp450_inducers'),
    narrowTherapeuticIndex: getCell('narrow_therapeutic_index', 'nti'),
    pregnancyCategory: getCell('pregnancy_category', 'fda_pregnancy'),
    highAlertMedication: getCell('high_alert', 'high_alert_medication'),
    qtProlongationRisk: getCell('qt_risk', 'qt_prolongation_risk'),
    prescriptionStatus: getCell('prescription_status', 'rx_status'),
    whoEssentialMedicine: getCell('who_essential', 'who_essential_medicine'),
    targetReceptors: getCell('target_receptors', 'receptors'),
    spectrumOfActivity: getCell('spectrum_of_activity', 'spectrum'),
    storageRequirements: getCell('storage_requirements', 'storage')
  };
}

function stripSingleRootPrefix(files: Record<string, Uint8Array>): Record<string, Uint8Array> {
  const keys = Object.keys(files);
  if (keys.length === 0 || files['manifest.json']) return files;
  const firstSegs = new Set(keys.map((k) => k.split('/')[0]));
  if (firstSegs.size !== 1) return files;
  const prefix = `${Array.from(firstSegs)[0]}/`;
  if (!keys.every((k) => k.startsWith(prefix))) return files;
  const stripped: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    stripped[k.slice(prefix.length)] = v;
  }
  return stripped;
}

export interface ParsedDrugImportBatch {
  format: SupportedDrugImportFormat;
  sourceName: string;
  candidates: ValidatedDrugCandidate[];
  errors: DrugImportIssue[];
  warnings: DrugImportIssue[];
  manifest?: DrugZipPackageManifest;
}

/**
 * Parses and validates drug bytes for JSON, XLSX, or ZIP format.
 */
export async function parseDrugImportBytes(params: {
  fileName: string;
  bytes: Uint8Array;
}): Promise<{ batch?: ParsedDrugImportBatch; fatalReport?: DrugImportReport }> {
  const format = detectDrugImportFormat(params.fileName);
  if (!format) {
    return {
      fatalReport: {
        success: false,
        contentType: 'drugs',
        format: 'unsupported',
        sourceName: params.fileName,
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        rejectedCount: 0,
        mediaStoredCount: 0,
        importedDrugIds: [],
        updatedDrugIds: [],
        errors: [
          {
            severity: 'error',
            code: 'UNSUPPORTED_DRUG_FORMAT',
            message:
              'Unsupported file format for drug data. Supported formats are strictly JSON (.json), XLSX (.xlsx), and ZIP (.zip).'
          }
        ],
        warnings: [],
        summaryMessage: 'File rejected: supported drug formats are .json, .xlsx, and .zip only.'
      }
    };
  }

  try {
    assertNotSqlitePayload(params.bytes);
  } catch (err) {
    return {
      fatalReport: {
        success: false,
        contentType: 'drugs',
        format,
        sourceName: params.fileName,
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        rejectedCount: 0,
        mediaStoredCount: 0,
        importedDrugIds: [],
        updatedDrugIds: [],
        errors: [
          {
            severity: 'error',
            code: 'SECURITY_REJECTED_SQLITE',
            message: err instanceof Error ? err.message : 'File rejected for security reasons.'
          }
        ],
        warnings: [],
        summaryMessage: 'File rejected for security reasons.'
      }
    };
  }

  const candidates: ValidatedDrugCandidate[] = [];
  const errors: DrugImportIssue[] = [];
  const warnings: DrugImportIssue[] = [];
  let manifest: DrugZipPackageManifest | undefined;

  if (format === 'json') {
    const text = new TextDecoder('utf-8').decode(params.bytes);
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (err) {
      return {
        fatalReport: {
          success: false,
          contentType: 'drugs',
          format: 'json',
          sourceName: params.fileName,
          totalProcessed: 0,
          addedCount: 0,
          updatedCount: 0,
          skippedCount: 0,
          rejectedCount: 0,
          mediaStoredCount: 0,
          importedDrugIds: [],
          updatedDrugIds: [],
          errors: [
            {
              severity: 'error',
              code: 'INVALID_JSON',
              message: `Failed to read JSON file: ${err instanceof Error ? err.message : String(err)}`
            }
          ],
          warnings: [],
          summaryMessage: 'Invalid JSON file that cannot be parsed.'
        }
      };
    }

    const metaObj = parsed && typeof parsed === 'object' && !Array.isArray(parsed)
      ? (parsed as Record<string, unknown>)
      : {};
    const rawItems = extractRawDrugItemsFromJson(parsed);
    if (rawItems.length === 0) {
      errors.push({
        severity: 'error',
        code: 'NO_DRUG_RECORDS',
        message: 'No drug records found inside the JSON file (ensure a "drugs" array is present).'
      });
    }
    rawItems.forEach((item, idx) => {
      const res = validateAndNormalizeDrugRecord(item, `JSON #${idx + 1}`, {
        defaultDataSource: safeString(metaObj.dataSource) || params.fileName,
        defaultVersion: safeString(metaObj.version) || '1.0.0'
      });
      if (res.error) errors.push(res.error);
      if (res.candidate) {
        warnings.push(...res.candidate.warnings);
        candidates.push(res.candidate);
      }
    });
  } else if (format === 'xlsx') {
    const { tables, warnings: xlsxWarnings } = await parseXlsxBytesToTables(params.bytes);
    xlsxWarnings.forEach((w) =>
      warnings.push({ severity: 'warning', code: 'XLSX_PARSE_WARNING', message: w })
    );

    if (tables.length === 0) {
      errors.push({
        severity: 'error',
        code: 'EMPTY_XLSX',
        message: 'No valid sheets or data found inside the XLSX file.'
      });
    } else {
      tables.forEach((table, tIdx) => {
        const hasGenericCol = table.headers.some((h) => {
          const nh = h.trim().toLowerCase().replace(/[^a-z0-9\u0600-\u06FF]+/g, '_');
          return ['generic_name', 'genericname', 'generic', 'الاسم_العلمي'].includes(nh);
        });
        if (!hasGenericCol) {
          warnings.push({
            severity: 'warning',
            code: 'XLSX_SHEET_SKIPPED',
            message: `Skipped worksheet (${table.title || tIdx + 1}) because no generic_name column was found.`
          });
          return;
        }
        table.rows.forEach((row, rIdx) => {
          if (!row.some((cell) => cell.trim().length > 0)) return;
          const rawObj = mapXlsxRowToRawDrug(table.headers, row);
          const res = validateAndNormalizeDrugRecord(
            rawObj,
            `${table.title || 'Sheet1'} Row ${rIdx + 2}`,
            { defaultDataSource: params.fileName }
          );
          if (res.error) errors.push(res.error);
          if (res.candidate) {
            warnings.push(...res.candidate.warnings);
            candidates.push(res.candidate);
          }
        });
      });
    }
  } else if (format === 'zip') {
    const { files: rawFiles, warnings: zipWarnings } = await extractZipEntriesAsync(params.bytes);
    zipWarnings.forEach((w) =>
      warnings.push({ severity: 'warning', code: 'ZIP_WARNING', message: w })
    );

    const files = stripSingleRootPrefix(rawFiles);
    const manifestBytes = files['manifest.json'];
    if (!manifestBytes) {
      errors.push({
        severity: 'error',
        code: 'MISSING_MANIFEST',
        message:
          'Compressed drug package (ZIP) must contain a manifest.json specifying data and media files.'
      });
    } else {
      try {
        const parsedManifest = JSON.parse(
          new TextDecoder('utf-8').decode(manifestBytes)
        ) as Partial<DrugZipPackageManifest>;

        if (
          parsedManifest.packageType !== 'umedt-drug-package' &&
          parsedManifest.contentType !== 'drugs'
        ) {
          errors.push({
            severity: 'error',
            code: 'INVALID_DRUG_MANIFEST_TYPE',
            message:
              'manifest.json does not match a drug package type (must specify packageType: "umedt-drug-package" or contentType: "drugs").'
          });
        } else {
          const declaredDataFiles =
            Array.isArray(parsedManifest.dataFiles) && parsedManifest.dataFiles.length > 0
              ? parsedManifest.dataFiles.map((f) => String(f).replace(/^\/+/, ''))
              : Object.keys(files).filter((k) => /^data\/.*\.json$/i.test(k));

          manifest = {
            packageType: 'umedt-drug-package',
            contentType: 'drugs',
            schemaVersion: Number(parsedManifest.schemaVersion) || DRUG_SCHEMA_VERSION,
            packageId: safeString(parsedManifest.packageId) || `drug-pkg-${Date.now().toString(36)}`,
            packageName: safeString(parsedManifest.packageName) || params.fileName,
            version: safeString(parsedManifest.version) || '1.0.0',
            createdAt: safeString(parsedManifest.createdAt) || new Date().toISOString(),
            author: safeString(parsedManifest.author) || undefined,
            dataSource: safeString(parsedManifest.dataSource) || parsedManifest.packageName || params.fileName,
            dataFiles: declaredDataFiles,
            mediaRoot: safeString(parsedManifest.mediaRoot) || 'media/'
          };

          if (declaredDataFiles.length === 0) {
            errors.push({
              severity: 'error',
              code: 'NO_DATA_FILES_IN_ZIP',
              message: 'No drug JSON files found inside the data/ folder of the ZIP package.'
            });
          }

          for (const dataPath of declaredDataFiles) {
            const dataBytes = files[dataPath];
            if (!dataBytes) {
              errors.push({
                severity: 'error',
                code: 'MISSING_DECLARED_DATA_FILE',
                recordRef: dataPath,
                message: `Data file "${dataPath}" listed in manifest.json was not found inside the ZIP package.`
              });
              continue;
            }
            try {
              const jsonObj = JSON.parse(new TextDecoder('utf-8').decode(dataBytes));
              const rawItems = extractRawDrugItemsFromJson(jsonObj);
              rawItems.forEach((item, idx) => {
                const res = validateAndNormalizeDrugRecord(item, `${dataPath} #${idx + 1}`, {
                  defaultDataSource: manifest?.dataSource || params.fileName,
                  defaultVersion: manifest?.version || '1.0.0',
                  zipMediaFiles: files,
                  mediaRoot: manifest?.mediaRoot || 'media/'
                });
                if (res.error) errors.push(res.error);
                if (res.candidate) {
                  warnings.push(...res.candidate.warnings);
                  candidates.push(res.candidate);
                }
              });
            } catch (err) {
              errors.push({
                severity: 'error',
                code: 'INVALID_ZIP_DATA_JSON',
                recordRef: dataPath,
                message: `Failed to parse data file (${dataPath}): ${err instanceof Error ? err.message : String(err)}`
              });
            }
          }
        }
      } catch (err) {
        errors.push({
          severity: 'error',
          code: 'INVALID_MANIFEST_JSON',
          message: `Invalid manifest.json: ${err instanceof Error ? err.message : String(err)}`
        });
      }
    }
  }

  return {
    batch: {
      format,
      sourceName: params.fileName,
      candidates,
      errors,
      warnings,
      manifest
    }
  };
}

/**
 * Commits a validated drug batch into the isolated local Drug Database.
 * - Detects duplicates via stable ID or normalized (genericName + strength + dosageForm + manufacturer).
 * - Updates existing records when incoming version is newer (or forceUpdate is true),
 *   preserving user's local `favorite`, `personalNotes`, and `createdAt`.
 * - Persists linked binary media in IndexedDB `drug_media`.
 */
export async function commitParsedDrugBatch(params: {
  batch: ParsedDrugImportBatch;
  updatePolicy?: 'newer_version' | 'overwrite_existing' | 'skip_duplicates';
}): Promise<{
  report: DrugImportReport;
  addedRecords: DrugRecord[];
  updatedRecords: DrugRecord[];
}> {
  const policy = params.updatePolicy || 'newer_version';
  const existingDrugs = loadDrugs();
  const nextDrugs = [...existingDrugs];

  const byId = new Map<string, number>();
  const byProductKey = new Map<string, number>();
  nextDrugs.forEach((d, i) => {
    byId.set(d.id, i);
    if (d.productKey) byProductKey.set(d.productKey, i);
  });

  const addedRecords: DrugRecord[] = [];
  const updatedRecords: DrugRecord[] = [];
  let skippedCount = 0;
  let mediaStoredCount = 0;
  const warnings = [...params.batch.warnings];
  const errors = [...params.batch.errors];

  for (const cand of params.batch.candidates) {
    const incoming = cand.record;

    // Match by stable ID first, then composite productKey (generic + strength + dosageForm + manufacturer)
    let matchIdx = byId.get(incoming.id);
    if (matchIdx === undefined && incoming.productKey) {
      matchIdx = byProductKey.get(incoming.productKey);
    }

    if (matchIdx === undefined) {
      // Brand new drug record
      for (const mediaRec of cand.pendingMedia) {
        const stored = await saveDrugMediaRecord(mediaRec);
        if (stored) mediaStoredCount++;
      }
      const nextIndex = nextDrugs.length;
      nextDrugs.push(incoming);
      byId.set(incoming.id, nextIndex);
      if (incoming.productKey) byProductKey.set(incoming.productKey, nextIndex);
      addedRecords.push(incoming);
    } else {
      const existing = nextDrugs[matchIdx];
      const versionCmp = compareDrugVersions(
        incoming.version,
        existing.version,
        incoming.lastReviewDate,
        existing.lastReviewDate
      );

      const shouldUpdate =
        policy === 'overwrite_existing' ||
        (policy === 'newer_version' && versionCmp > 0);

      if (!shouldUpdate) {
        skippedCount++;
        warnings.push({
          severity: 'warning',
          code: 'DUPLICATE_SKIPPED',
          recordRef: incoming.genericName,
          message:
            versionCmp <= 0 && policy === 'newer_version'
              ? `Skipped "${incoming.genericName}" (v${incoming.version}) because an identical or newer version exists locally (v${existing.version}).`
              : `Skipped duplicate record "${incoming.genericName}".`
        });
        continue;
      }

      // Preserve stable local ID & user state across versioned updates
      const preservedId = existing.id;
      const mergedBarcodes = Array.from(
        new Set([...(existing.barcodes || []), ...(incoming.barcodes || [])])
      );
      const remappedMedia: DrugMediaAsset[] = [];

      for (const mediaRec of cand.pendingMedia) {
        const updatedMediaRec: StoredDrugMediaRecord = {
          ...mediaRec,
          drugId: preservedId
        };
        const stored = await saveDrugMediaRecord(updatedMediaRec);
        if (stored) mediaStoredCount++;
      }

      for (const asset of incoming.media || []) {
        remappedMedia.push({ ...asset, drugId: preservedId });
      }

      // Preserve existing user-attached media if incoming update didn't include media
      const finalMedia =
        remappedMedia.length > 0 ? remappedMedia : existing.media || [];

      const mergedRelatedTopicIds = Array.from(
        new Set([...(existing.relatedTopicIds || []), ...(incoming.relatedTopicIds || [])])
      );

      const updatedDrug: DrugRecord = {
        ...incoming,
        id: preservedId,
        barcodes: mergedBarcodes,
        media: finalMedia,
        relatedTopicIds: mergedRelatedTopicIds.length > 0 ? mergedRelatedTopicIds : undefined,
        favorite: existing.favorite,
        personalNotes: existing.personalNotes,
        createdAt: existing.createdAt,
        updatedAt: new Date().toISOString()
      };

      nextDrugs[matchIdx] = updatedDrug;
      if (updatedDrug.productKey) byProductKey.set(updatedDrug.productKey, matchIdx);
      updatedRecords.push(updatedDrug);
    }
  }

  let persistenceFailed = false;
  if (addedRecords.length > 0 || updatedRecords.length > 0) {
    persistenceFailed = !(await saveDrugs(nextDrugs));
    if (persistenceFailed) {
      errors.push({
        severity: 'error',
        code: 'DRUG_STORAGE_FAILED',
        message: 'Failed to save the drug database locally; import changes were not committed.'
      });
    }
  }

  const totalProcessed = params.batch.candidates.length + errors.filter((e) => Boolean(e.recordRef)).length;
  const rejectedCount = errors.filter((e) => Boolean(e.recordRef)).length;
  const hasMutatedOrSkipped =
    addedRecords.length > 0 || updatedRecords.length > 0 || skippedCount > 0;
  const success = hasMutatedOrSkipped && rejectedCount === 0 && errors.length === 0 && !persistenceFailed;

  const summaryParts: string[] = [];
  if (addedRecords.length > 0) summaryParts.push(`Added ${addedRecords.length} drug(s)`);
  if (updatedRecords.length > 0) summaryParts.push(`Updated ${updatedRecords.length}`);
  if (skippedCount > 0) summaryParts.push(`Skipped ${skippedCount} duplicate(s)`);
  if (rejectedCount > 0) summaryParts.push(`Rejected ${rejectedCount} incomplete`);
  if (mediaStoredCount > 0) summaryParts.push(`Saved ${mediaStoredCount} offline media`);

  const summaryMessage =
    summaryParts.length > 0
      ? summaryParts.join(' · ')
      : errors[0]?.message || 'No drug records were imported.';

  return {
    report: {
      success,
      contentType: 'drugs',
      format: params.batch.format,
      sourceName: params.batch.sourceName,
      totalProcessed: Math.max(totalProcessed, params.batch.candidates.length),
      addedCount: addedRecords.length,
      updatedCount: updatedRecords.length,
      skippedCount,
      rejectedCount,
      mediaStoredCount,
      importedDrugIds: addedRecords.map((d) => d.id),
      updatedDrugIds: updatedRecords.map((d) => d.id),
      errors,
      warnings,
      summaryMessage
    },
    addedRecords,
    updatedRecords
  };
}

export function normalizeDrugFileLabel(name: string): string {
  return normalizeDrugToken(name) || 'drug-dataset';
}
