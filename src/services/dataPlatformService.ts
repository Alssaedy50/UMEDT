import {
  AbbreviationCategory,
  BackupVerificationResult,
  ClinicalAbbreviation,
  ConflictResolutionStrategy,
  DataBackupRecord,
  DataDomainKey,
  DataPackageManifest,
  DataPackagePayload,
  DataValidationResult,
  DictionaryTerm,
  DomainPartialUpdateMetrics,
  DuplicateAndConflictReport,
  DuplicateGroupItem,
  LexiconCategory,
  LinkedSentence,
  MorphologicalAffix,
  PartialDatabasePatchPayload,
  PublishedReleaseBundle,
  PublisherSigningKeyPair,
  RecordConflictItem,
  RecordFieldDiff,
  ReleaseChangelogEntry,
  ReleasePrePublishGateResult,
  SignatureAlgorithm,
  TopicArticle,
  TopicCategory,
  TopicSection,
  TopicContentBlock,
  VersionBumpStrategy,
  VersionMetadata,
  ZipSecurityInspectionResult,
  ZipSecurityPolicy,
  ZipSecurityViolationCode,
  MedicalBlock,
  MedicalSubject,
  AcademicBookResource,
  UnifiedQuizQuestion,
  AcademicExamPackage,
  MediaAssetRecord,
  DataCatalogDocument,
  QuizAttemptRecord,
  UserStudyNoteRecord,
  ExtractedZipMediaFile,
  PublicContentDeletion
} from '../types/lexicon';
import type { MindMapDocument } from '../types/mindMap';
import type { DrugRecord, StoredDrugMediaRecord } from '../types/drug';
import { normalizeMindMapDocument } from './mindMapStorageService';
import {
  MedicalDrawingDocument,
  normalizeMedicalDrawingDocument
} from './medicalDrawingService';
import {
  normalizeAcademicBookResource,
  normalizeAcademicExamPackage,
  normalizeMediaAssetRecord,
  normalizeQuizQuestionRecord
} from './learningHierarchyService';
import {
  getCanonicalTermKey,
  mergeMatchedTermRecord
} from '../utils/termIdentity';

/**
 * UMED-2 Separated Version Architecture
 * 1. APP_VERSION: Binary / Android APK & UI logic version
 * 2. DB_SCHEMA_VERSION: Structural storage contract version
 * 3. BUNDLED_DATA_VERSION: Default offline seed lexicon version shipped with the build
 */
export const APP_VERSION = '2.8.30';
export const DB_SCHEMA_VERSION = 2;
export const BUNDLED_DATA_VERSION = '2026.10.0-umd';

export const SUPPORTED_IMPORT_EXTENSIONS = ['.json', '.zip'] as const;
const SQLITE_MAGIC_HEADER = 'SQLite format 3';

/**
 * Stage 5 Default ZIP & Download Security Policy:
 * Protects against oversized downloads, Zip Bombs (extreme decompression ratios),
 * Zip Slip path traversal (`../`), and dangerous executable/script payloads.
 */
export const DEFAULT_ZIP_SECURITY_POLICY: ZipSecurityPolicy = {
  maxDownloadBytes: 25 * 1024 * 1024, // 25 MB max network download
  maxCompressedArchiveBytes: 25 * 1024 * 1024, // 25 MB max compressed archive
  maxTotalUncompressedBytes: 50 * 1024 * 1024, // 50 MB max total extracted bytes
  maxSingleEntryUncompressedBytes: 20 * 1024 * 1024, // 20 MB max per single JSON entry
  maxCompressionRatio: 80, // 80:1 max expansion ratio to block Zip Bombs
  maxEntryCount: 64, // Max 64 files in a medical package archive
  maxPathDepth: 4 // Max 4 directory levels deep
};

const DANGEROUS_ARCHIVE_EXTENSIONS = [
  '.exe',
  '.dll',
  '.so',
  '.dylib',
  '.sh',
  '.bash',
  '.bat',
  '.cmd',
  '.ps1',
  '.vbs',
  '.js',
  '.mjs',
  '.cjs',
  '.wasm',
  '.php',
  '.py',
  '.rb',
  '.pl',
  '.jar',
  '.apk',
  '.dex',
  '.html',
  '.htm',
  '.scr',
  '.com'
];

const SAFE_ARCHIVE_MEDIA_MIME_MAP: Record<string, string> = {
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.gif': 'image/gif',
  '.bmp': 'image/bmp',
  '.avif': 'image/avif',
  '.svg': 'image/svg+xml',
  '.mp3': 'audio/mpeg',
  '.wav': 'audio/wav',
  '.ogg': 'audio/ogg',
  '.m4a': 'audio/mp4',
  '.aac': 'audio/aac',
  '.flac': 'audio/flac',
  '.mp4': 'video/mp4',
  '.webm': 'video/webm',
  '.mov': 'video/quicktime',
  '.m4v': 'video/x-m4v',
  '.pdf': 'application/pdf',
  '.txt': 'text/plain',
  '.md': 'text/markdown',
  '.csv': 'text/csv',
  '.epub': 'application/epub+zip',
  '.xml': 'application/xml'
};

function getSafeArchiveMediaMime(lowerFileName: string): string | null {
  for (const [ext, mime] of Object.entries(SAFE_ARCHIVE_MEDIA_MIME_MAP)) {
    if (lowerFileName.endsWith(ext)) return mime;
  }
  return null;
}

function normalizeArchiveEntryPath(rawPath: string): string {
  return rawPath
    .replace(/\\/g, '/')
    .replace(/^\.?\//, '')
    .replace(/\/+/g, '/')
    .trim();
}

export function inspectAndSanitizeSvgArchiveText(
  svgText: string,
  entryName: string
): { safe: boolean; sanitizedSvgText?: string; reason?: string } {
  const trimmed = (svgText || '').trim();
  if (!trimmed || !/<svg\b/i.test(trimmed)) {
    return {
      safe: false,
      reason: `SVG file '${entryName}' is invalid or missing an <svg> element.`
    };
  }
  const dangerousPatterns: Array<[RegExp, string]> = [
    [/<script\b/i, '<script>'],
    [/<foreignObject\b/i, '<foreignObject>'],
    [/\son[a-z]+\s*=/i, 'event handler (on*=)'],
    [/javascript\s*:/i, 'javascript: URI'],
    [/<iframe\b/i, '<iframe>'],
    [/<object\b/i, '<object>'],
    [/<embed\b/i, '<embed>'],
    [/data\s*:\s*text\/html/i, 'data:text/html']
  ];
  for (const [pattern, label] of dangerousPatterns) {
    if (pattern.test(trimmed)) {
      return {
        safe: false,
        reason: `SVG Security Guard: rejected '${entryName}' because it contains active or unsafe content (${label}).`
      };
    }
  }
  const sanitized = trimmed
    .replace(/<\?xml[\s\S]*?\?>/gi, '')
    .replace(/<!DOCTYPE[\s\S]*?>/gi, '')
    .trim();
  return {
    safe: true,
    sanitizedSvgText: sanitized
  };
}

const VALID_LEXICON_CATEGORIES = new Set<LexiconCategory>([
  'Medical',
  'AI',
  'Programming',
  'General'
]);

const VALID_TOPIC_CATEGORIES = new Set<TopicCategory>([
  'Medical',
  'Technology',
  'AI',
  'History',
  'General'
]);

const VALID_AFFIX_TYPES = new Set<MorphologicalAffix['type']>(['prefix', 'root', 'suffix']);

const VALID_ABBR_CATEGORIES = new Set<AbbreviationCategory>([
  'Ward & Hx',
  'Prescription (Rx)',
  'Cardiopulmonary',
  'Neurology & Labs'
]);

/**
 * Compares two semantic version strings (e.g. "2.1.0" vs "2.0.0").
 * Returns -1 if a < b, 0 if a == b, 1 if a > b.
 */
interface UmedNativeDataPlatformBridge {
  compareSemverNative?: (a: string, b: string) => number;
  compareDataVersionsNative?: (a: string, b: string) => number;
  checkManifestCompatibilityNative?: (
    manifestJson: string,
    appVersion: string,
    dbSchemaVersion: number
  ) => string;
  validateSafeZipEntryPathNative?: (rawFileName: string, maxPathDepth: number) => string;
  normalizePemStringNative?: (rawPem: string, preferredLabel: string) => string;
  normalizeManifestUrlNative?: (inputUrl: string) => string;
}

function getNativeDataPlatformBridge(): UmedNativeDataPlatformBridge | null {
  try {
    if (typeof window === 'undefined') return null;
    const bridge = (window as unknown as { UMEDAndroidBridge?: UmedNativeDataPlatformBridge })
      .UMEDAndroidBridge;
    return bridge || null;
  } catch {
    return null;
  }
}

export function compareSemver(a: string, b: string): number {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.compareSemverNative === 'function') {
      return Number(bridge.compareSemverNative(String(a || ''), String(b || '')));
    }
  } catch {
    // fall back to JS implementation
  }
  const cleanA = a
    .replace(/^v/i, '')
    .split(/[+-]/)[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const cleanB = b
    .replace(/^v/i, '')
    .split(/[+-]/)[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const len = Math.max(cleanA.length, cleanB.length, 3);
  for (let i = 0; i < len; i++) {
    const va = cleanA[i] ?? 0;
    const vb = cleanB[i] ?? 0;
    if (va > vb) return 1;
    if (va < vb) return -1;
  }
  return 0;
}

/**
 * Compares two data version identifiers (CalVer / SemVer such as "2026.11.0-umd" vs "2026.10.0-umd").
 * Returns 1 if a > b, -1 if a < b, 0 if equal.
 */
export function compareDataVersions(a: string, b: string): number {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.compareDataVersionsNative === 'function') {
      return Number(bridge.compareDataVersionsNative(String(a || ''), String(b || '')));
    }
  } catch {
    // fall back to JS implementation
  }
  const normA = a.trim().replace(/^v/i, '');
  const normB = b.trim().replace(/^v/i, '');
  if (normA === normB) return 0;
  const sem = compareSemver(normA, normB);
  if (sem !== 0) return sem;
  return normA.localeCompare(normB);
}

/**
 * Checks whether a remote or local DataPackageManifest is compatible with the running App & Schema.
 */
export function checkManifestCompatibility(manifest: Partial<DataPackageManifest>): {
  compatible: boolean;
  reason?: string;
} {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.checkManifestCompatibilityNative === 'function') {
      const parsed = JSON.parse(
        bridge.checkManifestCompatibilityNative(
          JSON.stringify(manifest || {}),
          APP_VERSION,
          DB_SCHEMA_VERSION
        )
      );
      if (parsed && typeof parsed.compatible === 'boolean') {
        return parsed.reason
          ? { compatible: parsed.compatible, reason: String(parsed.reason) }
          : { compatible: parsed.compatible };
      }
    }
  } catch {
    // fall back to JS implementation
  }
  if (typeof manifest.schemaVersion === 'number' && manifest.schemaVersion !== DB_SCHEMA_VERSION) {
    return {
      compatible: false,
      reason: `Schema version mismatch: package requires Schema v${manifest.schemaVersion} while the app runs Schema v${DB_SCHEMA_VERSION}.`
    };
  }
  if (typeof manifest.minAppVersion === 'string' && manifest.minAppVersion.trim() !== '') {
    if (compareSemver(APP_VERSION, manifest.minAppVersion) < 0) {
      return {
        compatible: false,
        reason: `App version is outdated: package requires at least app v${manifest.minAppVersion} (current v${APP_VERSION}).`
      };
    }
  }
  return { compatible: true };
}


export function createDefaultVersionMetadata(
  overrides?: Partial<VersionMetadata>
): VersionMetadata {
  return {
    appVersion: APP_VERSION,
    schemaVersion: DB_SCHEMA_VERSION,
    dataVersion: BUNDLED_DATA_VERSION,
    lastDataUpdateAt: new Date().toISOString(),
    dataSource: 'bundled-seed',
    packageId: `umed2-seed-${BUNDLED_DATA_VERSION}`,
    remoteChannel: 'stable',
    ...overrides
  };
}

/**
 * Guard against SQLite binary imports (.db, .sqlite, .sqlite3).
 * User-facing imports are strictly restricted to JSON and ZIP packages.
 */
export function assertNotSqlitePayload(bytesOrText: Uint8Array | string, fileName?: string): void {
  if (fileName) {
    const lower = fileName.toLowerCase().trim();
    if (
      lower.endsWith('.sqlite') ||
      lower.endsWith('.sqlite3') ||
      lower.endsWith('.db') ||
      lower.endsWith('.db3')
    ) {
      throw new Error(
        'SQLite database files (.db / .sqlite) are not supported as user import formats. Please use approved JSON or ZIP data packages only.'
      );
    }
  }

  if (typeof bytesOrText === 'string') {
    if (bytesOrText.startsWith(SQLITE_MAGIC_HEADER)) {
      throw new Error(
        'Binary SQLite file rejected. Only JSON (.json) or ZIP (.zip) medical data packages are allowed.'
      );
    }
  } else if (bytesOrText.byteLength >= 15) {
    const header = new TextDecoder('ascii').decode(bytesOrText.subarray(0, 15));
    if (header === SQLITE_MAGIC_HEADER) {
      throw new Error(
        'Binary SQLite file rejected. Only JSON (.json) or ZIP (.zip) medical data packages are allowed.'
      );
    }
  }
}

function isNonEmptyString(val: unknown): val is string {
  return typeof val === 'string' && val.trim().length > 0;
}

function normalizeLexiconCategory(val: unknown): LexiconCategory {
  if (typeof val === 'string' && VALID_LEXICON_CATEGORIES.has(val as LexiconCategory)) {
    return val as LexiconCategory;
  }
  return 'Medical';
}

function validateTermEntry(raw: unknown, index: number, errors: string[]): DictionaryTerm | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`terms[${index}]: item is not a valid object.`);
    return null;
  }
  const item = raw as Record<string, unknown>;
  const itemErrors: string[] = [];

  if (!isNonEmptyString(item.term)) {
    itemErrors.push(`terms[${index}]: 'term' field is missing or empty.`);
  }
  if (!isNonEmptyString(item.translation)) {
    itemErrors.push(`terms[${index}] (${String(item.term || '')}): 'translation' field is missing or empty.`);
  }

  if (item.category !== undefined && typeof item.category === 'string') {
    if (!VALID_LEXICON_CATEGORIES.has(item.category as LexiconCategory)) {
      itemErrors.push(
        `terms[${index}] (${String(item.term || '')}): category '${item.category}' is invalid.`
      );
    }
  }

  if (item.examples !== undefined) {
    if (!Array.isArray(item.examples)) {
      itemErrors.push(`terms[${index}] (${String(item.term || '')}): 'examples' field must be an array.`);
    } else {
      item.examples.forEach((ex, exIdx) => {
        if (!ex || typeof ex !== 'object' || !isNonEmptyString((ex as Record<string, unknown>).en)) {
          itemErrors.push(
            `terms[${index}].examples[${exIdx}]: contextual example must include a valid English 'en' text.`
          );
        }
      });
    }
  }

  if (item.relations !== undefined && (!item.relations || typeof item.relations !== 'object' || Array.isArray(item.relations))) {
    itemErrors.push(`terms[${index}] (${String(item.term || '')}): 'relations' field must be an object.`);
  }

  if (itemErrors.length > 0) {
    errors.push(...itemErrors);
    return null;
  }

  const termStr = String(item.term).trim();
  const translationStr = String(item.translation).trim();
  const relObj = (item.relations as Record<string, unknown>) || {};

  return {
    id: isNonEmptyString(item.id) ? item.id.trim() : `pkg-term-${index + 1}-${termStr.toLowerCase().replace(/[^a-z0-9]/g, '')}`,
    term: termStr,
    termNormalized: isNonEmptyString(item.termNormalized)
      ? item.termNormalized.trim().toLowerCase()
      : termStr.toLowerCase(),
    translation: translationStr,
    phonetic: isNonEmptyString(item.phonetic) ? item.phonetic.trim() : isNonEmptyString(item.pronunciation) ? item.pronunciation.trim() : '/.../',
    pos: isNonEmptyString(item.pos) ? item.pos.trim() : 'Noun · Medical Term',
    category: normalizeLexiconCategory(item.category),
    specialty: isNonEmptyString(item.specialty) ? item.specialty.trim() : undefined,
    umdCode: isNonEmptyString(item.umdCode) ? item.umdCode.trim() : undefined,
    keepEnglish: item.keepEnglish !== undefined ? Boolean(item.keepEnglish) : true,
    favorite: Boolean(item.favorite),
    collections: Array.isArray(item.collections) ? item.collections.map(String) : [],
    ingestedAt: isNonEmptyString(item.ingestedAt) ? item.ingestedAt.trim() : 'Updated Data Package',
    definitionAr: isNonEmptyString(item.definitionAr) ? item.definitionAr.trim() : translationStr,
    definitionEn: isNonEmptyString(item.definitionEn) ? item.definitionEn.trim() : termStr,
    clinicalNote: isNonEmptyString(item.clinicalNote) ? item.clinicalNote.trim() : undefined,
    morphology:
      item.morphology && typeof item.morphology === 'object'
        ? (item.morphology as DictionaryTerm['morphology'])
        : undefined,
    examples: Array.isArray(item.examples)
      ? item.examples.map((ex) => {
          const e = ex as Record<string, unknown>;
          return {
            en: String(e.en).trim(),
            ar: isNonEmptyString(e.ar) ? e.ar.trim() : ''
          };
        })
      : (isNonEmptyString(item.exampleEn)
          ? [{
              en: item.exampleEn.trim(),
              ar: isNonEmptyString(item.exampleAr) ? item.exampleAr.trim() : ''
            }]
          : []),
    relations: {
      synonyms: Array.isArray(relObj.synonyms) ? relObj.synonyms.map(String) : [],
      broader: Array.isArray(relObj.broader) ? relObj.broader.map(String) : [],
      related: Array.isArray(relObj.related) ? relObj.related.map(String) : []
    },
    srsData:
      item.srsData && typeof item.srsData === 'object'
        ? (item.srsData as DictionaryTerm['srsData'])
        : undefined
  };
}

function validateSentenceEntry(
  raw: unknown,
  index: number,
  errors: string[]
): LinkedSentence | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`sentences[${index}]: item is not a valid object.`);
    return null;
  }
  const item = raw as Record<string, unknown>;
  const itemErrors: string[] = [];

  if (!isNonEmptyString(item.en)) {
    itemErrors.push(`sentences[${index}]: English text 'en' is missing or empty.`);
  }
  if (!isNonEmptyString(item.ar)) {
    itemErrors.push(`sentences[${index}]: Arabic translation 'ar' is missing or empty.`);
  }
  if (item.category !== undefined && typeof item.category === 'string') {
    if (!VALID_LEXICON_CATEGORIES.has(item.category as LexiconCategory)) {
      itemErrors.push(`sentences[${index}]: category '${item.category}' is invalid.`);
    }
  }

  if (itemErrors.length > 0) {
    errors.push(...itemErrors);
    return null;
  }

  return {
    id: isNonEmptyString(item.id) ? item.id.trim() : `pkg-sent-${index + 1}`,
    en: String(item.en).trim(),
    ar: String(item.ar).trim(),
    category: normalizeLexiconCategory(item.category),
    specialty: isNonEmptyString(item.specialty) ? item.specialty.trim() : undefined,
    sourceType:
      item.sourceType === 'manual' ||
      item.sourceType === 'file' ||
      item.sourceType === 'long_text' ||
      item.sourceType === 'termux' ||
      item.sourceType === 'seed'
        ? item.sourceType
        : 'file',
    linkedTermIds: Array.isArray(item.linkedTermIds) ? item.linkedTermIds.map(String) : [],
    tags: Array.isArray(item.tags) ? item.tags.map(String) : [],
    favorite: Boolean(item.favorite),
    createdAt: isNonEmptyString(item.createdAt) ? item.createdAt.trim() : 'Updated Data Package',
    notes: isNonEmptyString(item.notes) ? item.notes.trim() : undefined,
    srsData:
      item.srsData && typeof item.srsData === 'object'
        ? (item.srsData as LinkedSentence['srsData'])
        : undefined
  };
}

function validateTopicEntry(raw: unknown, index: number, errors: string[]): TopicArticle | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`topics[${index}]: item is not a valid object.`);
    return null;
  }
  const item = raw as Record<string, unknown>;
  const itemErrors: string[] = [];

  const resolvedTitle = isNonEmptyString(item.title)
    ? String(item.title).trim()
    : isNonEmptyString(item.titleEn)
      ? String(item.titleEn).trim()
      : isNonEmptyString(item.titleAr)
        ? String(item.titleAr).trim()
        : '';

  if (!isNonEmptyString(item.id)) {
    itemErrors.push(`topics[${index}]: 'id' field is missing.`);
  }
  if (!resolvedTitle) {
    itemErrors.push(`topics[${index}]: 'title' field is missing.`);
  }
  if (!Array.isArray(item.sections)) {
    itemErrors.push(`topics[${index}]: 'sections' field must be an array.`);
  }

  if (itemErrors.length > 0) {
    errors.push(...itemErrors);
    return null;
  }

  const cat =
    typeof item.category === 'string' && VALID_TOPIC_CATEGORIES.has(item.category as TopicCategory)
      ? (item.category as TopicCategory)
      : 'Medical';

  const sections: TopicSection[] = (item.sections as Array<Record<string, unknown>>).map(
    (sec, sIdx) => ({
      id: isNonEmptyString(sec?.id) ? String(sec.id).trim() : `sec-${index}-${sIdx}`,
      heading: isNonEmptyString(sec?.heading)
        ? String(sec.heading).trim()
        : isNonEmptyString(sec?.headingEn)
          ? String(sec.headingEn).trim()
          : isNonEmptyString(sec?.headingAr)
            ? String(sec.headingAr).trim()
            : undefined,
      headingEn: isNonEmptyString(sec?.headingEn) ? String(sec.headingEn).trim() : undefined,
      headingAr: isNonEmptyString(sec?.headingAr) ? String(sec.headingAr).trim() : undefined,
      paragraphs: Array.isArray(sec?.paragraphs) ? sec.paragraphs.map(String) : [],
      ...(Array.isArray(sec?.contentBlocks)
        ? { contentBlocks: sec.contentBlocks as TopicContentBlock[] }
        : {})
    })
  );

  return {
    id: String(item.id).trim(),
    title: resolvedTitle,
    ...(isNonEmptyString(item.titleEn) ? { titleEn: String(item.titleEn).trim() } : {}),
    ...(isNonEmptyString(item.titleAr) ? { titleAr: String(item.titleAr).trim() } : {}),
    subtitle: isNonEmptyString(item.subtitle) ? item.subtitle.trim() : '',
    category: cat,
    ...(isNonEmptyString(item.blockId) ? { blockId: String(item.blockId).trim() } : {}),
    ...(isNonEmptyString(item.subjectId) ? { subjectId: String(item.subjectId).trim() } : {}),
    ...(Array.isArray(item.relatedTopicIds)
      ? { relatedTopicIds: item.relatedTopicIds.map(String) }
      : {}),
    ...(Array.isArray(item.relatedDrugIds)
      ? { relatedDrugIds: item.relatedDrugIds.map(String) }
      : {}),
    ...(isNonEmptyString(item.lastOpenedAt)
      ? { lastOpenedAt: String(item.lastOpenedAt).trim() }
      : {}),
    author: isNonEmptyString(item.author) ? item.author.trim() : 'UMED-2 Editorial',
    publishedAt: isNonEmptyString(item.publishedAt)
      ? item.publishedAt.trim()
      : new Date().toISOString().slice(0, 10),
    readingTimeMinutes:
      typeof item.readingTimeMinutes === 'number' && item.readingTimeMinutes > 0
        ? item.readingTimeMinutes
        : 5,
    favorite: Boolean(item.favorite),
    sections,
    images: Array.isArray(item.images) ? (item.images as TopicArticle['images']) : [],
    links: Array.isArray(item.links) ? (item.links as TopicArticle['links']) : [],
    attachments: Array.isArray(item.attachments)
      ? (item.attachments as TopicArticle['attachments'])
      : []
  };
}

function validateAffixEntry(
  raw: unknown,
  index: number,
  errors: string[]
): MorphologicalAffix | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`customAffixes[${index}]: item is not a valid object.`);
    return null;
  }
  const item = raw as Record<string, unknown>;
  const itemErrors: string[] = [];

  const affixText = isNonEmptyString(item.affix)
    ? String(item.affix).trim()
    : isNonEmptyString(item.morpheme)
    ? String(item.morpheme).trim()
    : '';

  if (!affixText) {
    itemErrors.push(`customAffixes[${index}]: 'affix' field is missing.`);
  }
  if (!isNonEmptyString(item.meaningAr)) {
    itemErrors.push(`customAffixes[${index}]: 'meaningAr' field is missing.`);
  }
  const type = isNonEmptyString(item.type) ? item.type.trim().toLowerCase() : '';
  if (!VALID_AFFIX_TYPES.has(type as MorphologicalAffix['type'])) {
    itemErrors.push(`customAffixes[${index}]: type '${String(item.type)}' is invalid.`);
  }

  if (itemErrors.length > 0) {
    errors.push(...itemErrors);
    return null;
  }

  const cleanKey = isNonEmptyString(item.cleanKey)
    ? item.cleanKey.trim().toLowerCase()
    : affixText.replace(/[^a-zA-Z]/g, '').toLowerCase();

  return {
    id: isNonEmptyString(item.id) ? item.id.trim() : `pkg-affix-${index + 1}-${cleanKey}`,
    affix: affixText,
    cleanKey: cleanKey || 'root',
    type: type as MorphologicalAffix['type'],
    meaningAr: String(item.meaningAr).trim(),
    meaningEn: isNonEmptyString(item.meaningEn) ? item.meaningEn.trim() : affixText,
    combiningRule: isNonEmptyString(item.combiningRule)
      ? item.combiningRule.trim()
      : 'Standard medical compound combining rule (WHO UMD)',
    examples: Array.isArray(item.examples) ? item.examples.map(String) : []
  };
}

function validateAbbreviationEntry(
  raw: unknown,
  index: number,
  errors: string[]
): ClinicalAbbreviation | null {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    errors.push(`customAbbreviations[${index}]: item is not a valid object.`);
    return null;
  }
  const item = raw as Record<string, unknown>;
  const itemErrors: string[] = [];

  const expEn = isNonEmptyString(item.defaultExpansionEn)
    ? String(item.defaultExpansionEn).trim()
    : isNonEmptyString(item.fullEn)
    ? String(item.fullEn).trim()
    : '';
  const transAr = isNonEmptyString(item.defaultTranslationAr)
    ? String(item.defaultTranslationAr).trim()
    : isNonEmptyString(item.fullAr)
    ? String(item.fullAr).trim()
    : '';

  if (!isNonEmptyString(item.abbr)) {
    itemErrors.push(`customAbbreviations[${index}]: 'abbr' field is missing.`);
  }
  if (!expEn) {
    itemErrors.push(`customAbbreviations[${index}]: 'defaultExpansionEn' field is missing.`);
  }
  if (!transAr) {
    itemErrors.push(`customAbbreviations[${index}]: 'defaultTranslationAr' field is missing.`);
  }

  if (itemErrors.length > 0) {
    errors.push(...itemErrors);
    return null;
  }

  const cat: AbbreviationCategory =
    typeof item.category === 'string' &&
    VALID_ABBR_CATEGORIES.has(item.category as AbbreviationCategory)
      ? (item.category as AbbreviationCategory)
      : 'Ward & Hx';

  return {
    id: isNonEmptyString(item.id)
      ? item.id.trim()
      : `pkg-abbr-${index + 1}-${String(item.abbr).trim().toUpperCase()}`,
    abbr: String(item.abbr).trim(),
    isAmbiguous: Boolean(item.isAmbiguous),
    defaultExpansionEn: expEn,
    defaultTranslationAr: transAr,
    category: cat,
    priority: typeof item.priority === 'number' ? item.priority : 90,
    candidates: Array.isArray(item.candidates)
      ? (item.candidates as ClinicalAbbreviation['candidates'])
      : [
          {
            expansionEn: expEn,
            translationAr: transAr,
            specialty: cat,
            triggers: []
          }
        ]
  };
}

/**
 * Strictly validates a raw parsed JSON payload (either full backup format, DataPackagePayload format,
 * raw terms array, or modular ZIP collection format) and returns a unified DataValidationResult.
 * Enforces all-or-nothing validation: if ANY single item in the batch is malformed, `valid` is false.
 */
export function validateDataPackageObject(raw: unknown): DataValidationResult {
  const errors: string[] = [];
  const warnings: string[] = [];

  if (!raw || typeof raw !== 'object') {
    return {
      valid: false,
      errors: ['Root of the data file must be a JSON object or a valid array of terms.'],
      warnings: [],
      manifest: {
        packageId: 'invalid',
        dataVersion: '0.0.0',
        minAppVersion: APP_VERSION,
        schemaVersion: DB_SCHEMA_VERSION,
        releasedAt: new Date().toISOString(),
        channel: 'stable',
        counts: { terms: 0, sentences: 0, topics: 0, affixes: 0, abbreviations: 0 }
      }
    };
  }

  // Support legacy top-level array of terms OR umed-unified-backup-v2.3 / umed-granular-export-v1 envelopes (nested inside `.data`)
  const rawEnvelope: Record<string, unknown> = Array.isArray(raw)
    ? { terms: raw }
    : (raw as Record<string, unknown>);
  const nestedDataCandidate =
    rawEnvelope.data &&
    typeof rawEnvelope.data === 'object' &&
    !Array.isArray(rawEnvelope.data)
      ? (rawEnvelope.data as Record<string, unknown>)
      : null;
  const rawFormatStr = typeof rawEnvelope.format === 'string' ? rawEnvelope.format.toLowerCase() : '';
  const nestedData =
    nestedDataCandidate &&
    (rawFormatStr.startsWith('umed-unified-backup') ||
      rawFormatStr.startsWith('umed-granular-export') ||
      Array.isArray(nestedDataCandidate.terms) ||
      Array.isArray(nestedDataCandidate.sentences) ||
      Array.isArray(nestedDataCandidate.topics) ||
      Array.isArray(nestedDataCandidate.blocks) ||
      Array.isArray(nestedDataCandidate.subjects) ||
      Array.isArray(nestedDataCandidate.books) ||
      Array.isArray(nestedDataCandidate.quizQuestions) ||
      Array.isArray(nestedDataCandidate.questions) ||
      Array.isArray(nestedDataCandidate.exams) ||
      Array.isArray(nestedDataCandidate.mindMaps) ||
      Array.isArray(nestedDataCandidate.medicalDrawings) ||
      Array.isArray(nestedDataCandidate.drugs) ||
      Array.isArray(nestedDataCandidate.userNotes))
      ? nestedDataCandidate
      : null;
  const obj: Record<string, unknown> = nestedData
    ? {
        ...rawEnvelope,
        ...nestedData,
        manifest: rawEnvelope.manifest || nestedData.manifest,
        versionMetadata: nestedData.versionMetadata || rawEnvelope.versionMetadata,
        exportedAt: rawEnvelope.exportedAt || nestedData.exportedAt
      }
    : rawEnvelope;

  const rawManifest =
    obj.manifest && typeof obj.manifest === 'object' && !Array.isArray(obj.manifest)
      ? (obj.manifest as Record<string, unknown>)
      : {};
  const rawVersionMeta =
    obj.versionMetadata &&
    typeof obj.versionMetadata === 'object' &&
    !Array.isArray(obj.versionMetadata)
      ? (obj.versionMetadata as Record<string, unknown>)
      : {};

  const incomingSchemaVersion =
    typeof rawManifest.schemaVersion === 'number'
      ? rawManifest.schemaVersion
      : typeof rawVersionMeta.schemaVersion === 'number'
      ? rawVersionMeta.schemaVersion
      : typeof obj.schemaVersion === 'number'
      ? obj.schemaVersion
      : typeof obj.version === 'number'
      ? obj.version
      : DB_SCHEMA_VERSION;

  const incomingMinAppVersion =
    typeof rawManifest.minAppVersion === 'string'
      ? rawManifest.minAppVersion
      : APP_VERSION;

  const compat = checkManifestCompatibility({
    schemaVersion: incomingSchemaVersion,
    minAppVersion: incomingMinAppVersion
  });

  if (!compat.compatible && compat.reason) {
    errors.push(compat.reason);
  }

  if (obj.terms !== undefined && !Array.isArray(obj.terms)) {
    errors.push("'terms' field must be an array.");
  }
  if (obj.sentences !== undefined && !Array.isArray(obj.sentences)) {
    errors.push("'sentences' field must be an array.");
  }
  if (obj.topics !== undefined && !Array.isArray(obj.topics)) {
    errors.push("'topics' field must be an array.");
  }
  if (obj.customAffixes !== undefined && !Array.isArray(obj.customAffixes)) {
    errors.push("'customAffixes' field must be an array.");
  }
  if (obj.customAbbreviations !== undefined && !Array.isArray(obj.customAbbreviations)) {
    errors.push("'customAbbreviations' field must be an array.");
  }
  if (obj.publicDeletions !== undefined && !Array.isArray(obj.publicDeletions)) {
    errors.push("'publicDeletions' field must be an array.");
  }

  const rawTerms = Array.isArray(obj.terms) ? obj.terms : [];
  const rawSentences = Array.isArray(obj.sentences) ? obj.sentences : [];
  const rawTopics = Array.isArray(obj.topics) ? obj.topics : [];
  const rawAffixes = Array.isArray(obj.customAffixes)
    ? obj.customAffixes
    : Array.isArray(obj.morphologicalAffixes)
    ? obj.morphologicalAffixes
    : Array.isArray(obj.affixes)
    ? obj.affixes
    : [];
  const rawAbbreviations = Array.isArray(obj.customAbbreviations)
    ? obj.customAbbreviations
    : Array.isArray(obj.clinicalAbbreviations)
    ? obj.clinicalAbbreviations
    : Array.isArray(obj.abbreviations)
    ? obj.abbreviations
    : [];

  const rawBlocks = Array.isArray(obj.blocks) ? obj.blocks : [];
  const rawSubjects = Array.isArray(obj.subjects) ? obj.subjects : [];
  const rawBooks = Array.isArray(obj.books) ? obj.books : [];
  const rawQuestions = Array.isArray(obj.questions)
    ? obj.questions
    : Array.isArray(obj.quizQuestions)
    ? obj.quizQuestions
    : [];
  const rawQuizAttempts = Array.isArray(obj.quizAttempts) ? obj.quizAttempts : [];
  const rawExams = Array.isArray(obj.exams) ? obj.exams : [];
  const rawUserNotes = Array.isArray(obj.userNotes) ? obj.userNotes : [];
  const rawMindMaps = Array.isArray(obj.mindMaps)
    ? obj.mindMaps
    : Array.isArray(obj.mind_maps)
    ? obj.mind_maps
    : [];
  const rawMedicalDrawings = Array.isArray(obj.medicalDrawings)
    ? obj.medicalDrawings
    : Array.isArray(obj.medical_drawings)
    ? obj.medical_drawings
    : Array.isArray(obj.drawings)
    ? obj.drawings
    : [];
  const rawDrugs = Array.isArray(obj.drugs) ? obj.drugs : [];
  const rawDrugMedia = Array.isArray(obj.drugMedia) ? obj.drugMedia : [];
  const rawMediaAssets = Array.isArray(obj.mediaAssets)
    ? obj.mediaAssets
    : Array.isArray(obj.mediaIndex)
    ? obj.mediaIndex
    : Array.isArray(obj['media-index'])
    ? obj['media-index']
    : [];
  const rawPublicDeletions = Array.isArray(obj.publicDeletions) ? obj.publicDeletions : [];

  const totalItems =
    rawTerms.length +
    rawSentences.length +
    rawTopics.length +
    rawAffixes.length +
    rawAbbreviations.length +
    rawBlocks.length +
    rawSubjects.length +
    rawBooks.length +
    rawQuestions.length +
    rawQuizAttempts.length +
    rawExams.length +
    rawUserNotes.length +
    rawMindMaps.length +
    rawMedicalDrawings.length +
    rawDrugs.length +
    rawMediaAssets.length +
    rawPublicDeletions.length;

  if (totalItems === 0 && errors.length === 0) {
    errors.push(
      'Data package is empty and contains no medical records (terms, sentences, topics, notes, mind maps, affixes, or abbreviations).'
    );
  }

  const validatedTerms: DictionaryTerm[] = [];
  const validatedSentences: LinkedSentence[] = [];
  const validatedTopics: TopicArticle[] = [];
  const validatedAffixes: MorphologicalAffix[] = [];
  const validatedAbbreviations: ClinicalAbbreviation[] = [];

  for (let i = 0; i < rawTerms.length; i++) {
    const entry = validateTermEntry(rawTerms[i], i, errors);
    if (entry) validatedTerms.push(entry);
  }

  for (let i = 0; i < rawSentences.length; i++) {
    const entry = validateSentenceEntry(rawSentences[i], i, errors);
    if (entry) validatedSentences.push(entry);
  }

  for (let i = 0; i < rawTopics.length; i++) {
    const entry = validateTopicEntry(rawTopics[i], i, errors);
    if (entry) validatedTopics.push(entry);
  }

  for (let i = 0; i < rawAffixes.length; i++) {
    const entry = validateAffixEntry(rawAffixes[i], i, errors);
    if (entry) validatedAffixes.push(entry);
  }

  for (let i = 0; i < rawAbbreviations.length; i++) {
    const entry = validateAbbreviationEntry(rawAbbreviations[i], i, errors);
    if (entry) validatedAbbreviations.push(entry);
  }

  const validatedBlocks: MedicalBlock[] = rawBlocks
    .filter((b): b is Record<string, unknown> => Boolean(b && typeof b === 'object' && !Array.isArray(b)))
    .filter((b) => isNonEmptyString(b.id))
    .map((b, idx) => ({
      id: String(b.id).trim(),
      code: isNonEmptyString(b.code) ? String(b.code).trim() : String(b.id).trim().toUpperCase(),
      titleEn: isNonEmptyString(b.titleEn) ? String(b.titleEn).trim() : String(b.titleAr || b.id),
      titleAr: isNonEmptyString(b.titleAr) ? String(b.titleAr).trim() : String(b.titleEn || b.id),
      descriptionEn: typeof b.descriptionEn === 'string' ? b.descriptionEn : '',
      descriptionAr: typeof b.descriptionAr === 'string' ? b.descriptionAr : '',
      colorAccent: typeof b.colorAccent === 'string' ? b.colorAccent : 'emerald',
      order: typeof b.order === 'number' ? b.order : idx + 1,
      createdAt: typeof b.createdAt === 'string' ? b.createdAt : new Date().toISOString().slice(0, 10),
      updatedAt: typeof b.updatedAt === 'string' ? b.updatedAt : new Date().toISOString().slice(0, 10)
    }));

  const validatedSubjects: MedicalSubject[] = rawSubjects
    .filter((s): s is Record<string, unknown> => Boolean(s && typeof s === 'object' && !Array.isArray(s)))
    .filter((s) => isNonEmptyString(s.id))
    .map((s, idx) => ({
      id: String(s.id).trim(),
      code: isNonEmptyString(s.code) ? String(s.code).trim() : String(s.id).trim().toUpperCase(),
      blockId: isNonEmptyString(s.blockId) ? String(s.blockId).trim() : undefined,
      isStandalone: typeof s.isStandalone === 'boolean' ? s.isStandalone : !isNonEmptyString(s.blockId),
      titleEn: isNonEmptyString(s.titleEn) ? String(s.titleEn).trim() : String(s.titleAr || s.id),
      titleAr: isNonEmptyString(s.titleAr) ? String(s.titleAr).trim() : String(s.titleEn || s.id),
      descriptionEn: typeof s.descriptionEn === 'string' ? s.descriptionEn : '',
      descriptionAr: typeof s.descriptionAr === 'string' ? s.descriptionAr : '',
      order: typeof s.order === 'number' ? s.order : idx + 1,
      createdAt: typeof s.createdAt === 'string' ? s.createdAt : new Date().toISOString().slice(0, 10),
      updatedAt: typeof s.updatedAt === 'string' ? s.updatedAt : new Date().toISOString().slice(0, 10)
    }));

  const validatedBooks: AcademicBookResource[] = rawBooks
    .filter((bk): bk is Record<string, unknown> => Boolean(bk && typeof bk === 'object' && !Array.isArray(bk)))
    .filter((bk) => isNonEmptyString(bk.id))
    .map((bk) => normalizeAcademicBookResource(bk));

  const validatedQuestions: UnifiedQuizQuestion[] = rawQuestions
    .filter((q): q is Record<string, unknown> => Boolean(q && typeof q === 'object' && !Array.isArray(q)))
    .filter((q) => isNonEmptyString(q.id) && isNonEmptyString(q.questionEn || q.stemEn || q.question))
    .map((q, idx) => normalizeQuizQuestionRecord(q, idx));

  const validatedExams: AcademicExamPackage[] = rawExams
    .filter((ex): ex is Record<string, unknown> => Boolean(ex && typeof ex === 'object' && !Array.isArray(ex)))
    .filter((ex) => isNonEmptyString(ex.id))
    .map((ex) => normalizeAcademicExamPackage(ex));

  const validatedMediaAssets: MediaAssetRecord[] = rawMediaAssets
    .filter((ma): ma is Record<string, unknown> => Boolean(ma && typeof ma === 'object' && !Array.isArray(ma)))
    .filter((ma) => isNonEmptyString(ma.id))
    .map((ma) => normalizeMediaAssetRecord(ma));

  const publicDeletionDomains = new Set([
    'terms', 'sentences', 'topics', 'customAffixes', 'customAbbreviations',
    'blocks', 'subjects', 'books', 'questions', 'exams', 'mediaAssets'
  ]);
  const validatedPublicDeletions: PublicContentDeletion[] = [];
  for (let i = 0; i < rawPublicDeletions.length; i++) {
    const rawDeletion = rawPublicDeletions[i];
    if (!rawDeletion || typeof rawDeletion !== 'object' || Array.isArray(rawDeletion)) {
      errors.push(`publicDeletions[${i}]: must be a valid object.`);
      continue;
    }
    const deletion = rawDeletion as Record<string, unknown>;
    const deletedAt = isNonEmptyString(deletion.deletedAt) ? deletion.deletedAt.trim() : '';
    const reason = isNonEmptyString(deletion.reason) ? deletion.reason.trim() : '';
    const recordSha256 = deletion.recordSha256;
    if (!isNonEmptyString(deletion.id) || deletion.id.trim().length > 256 ||
        !isNonEmptyString(deletion.domain) || !publicDeletionDomains.has(String(deletion.domain)) ||
        !deletedAt || Number.isNaN(Date.parse(deletedAt)) ||
        reason.length < 8 || reason.length > 500 ||
        (recordSha256 !== undefined && (typeof recordSha256 !== 'string' || !/^[a-f0-9]{64}$/i.test(recordSha256)))) {
      errors.push(`publicDeletions[${i}]: domain, id, deletedAt, reason, or recordSha256 fields are invalid or missing.`);
      continue;
    }
    validatedPublicDeletions.push({
      domain: deletion.domain as PublicContentDeletion['domain'],
      id: deletion.id.trim(),
      deletedAt,
      reason,
      ...(typeof recordSha256 === 'string' ? { recordSha256: recordSha256.toLowerCase() } : {})
    });
  }

  // Verify declared manifest counts if present
  if (rawManifest.counts && typeof rawManifest.counts === 'object') {
    const declared = rawManifest.counts as Record<string, unknown>;
    if (typeof declared.terms === 'number' && declared.terms !== validatedTerms.length) {
      errors.push(
        `Terms count mismatch with package manifest: expected ${declared.terms}, got ${validatedTerms.length} valid.`
      );
    }
    if (
      typeof declared.sentences === 'number' &&
      declared.sentences !== validatedSentences.length
    ) {
      errors.push(
        `Sentences count mismatch with package manifest: expected ${declared.sentences}, got ${validatedSentences.length} valid.`
      );
    }
  }

  const dataVersion =
    isNonEmptyString(rawManifest.dataVersion)
      ? rawManifest.dataVersion.trim()
      : isNonEmptyString(rawVersionMeta.dataVersion)
      ? rawVersionMeta.dataVersion.trim()
      : isNonEmptyString(obj.dataVersion)
      ? String(obj.dataVersion).trim()
      : `${BUNDLED_DATA_VERSION}+local.${new Date().toISOString().slice(0, 10)}`;

  const manifest: DataPackageManifest = {
    packageId: isNonEmptyString(rawManifest.packageId)
      ? rawManifest.packageId.trim()
      : `umed2-pkg-${dataVersion}`,
    dataVersion,
    minAppVersion: incomingMinAppVersion,
    schemaVersion: incomingSchemaVersion,
    releasedAt: isNonEmptyString(rawManifest.releasedAt)
      ? rawManifest.releasedAt.trim()
      : isNonEmptyString(obj.exportedAt)
      ? String(obj.exportedAt).trim()
      : new Date().toISOString(),
    channel: rawManifest.channel === 'beta' ? 'beta' : 'stable',
    checksum: isNonEmptyString(rawManifest.checksum) ? rawManifest.checksum.trim() : undefined,
    sha256: isNonEmptyString(rawManifest.sha256) ? rawManifest.sha256.trim() : undefined,
    signature: typeof rawManifest.signature === 'string' ? rawManifest.signature.trim() : undefined,
    description: isNonEmptyString(rawManifest.description)
      ? rawManifest.description.trim()
      : undefined,
    packageFormat: isNonEmptyString(rawManifest.packageFormat)
      ? rawManifest.packageFormat.trim()
      : undefined,
    manifestUrl: isNonEmptyString(rawManifest.manifestUrl)
      ? rawManifest.manifestUrl.trim()
      : undefined,
    catalogVersion: isNonEmptyString(rawManifest.catalogVersion)
      ? rawManifest.catalogVersion.trim()
      : undefined,
    filesSha256:
      rawManifest.filesSha256 && typeof rawManifest.filesSha256 === 'object'
        ? (rawManifest.filesSha256 as Record<string, string>)
        : undefined,
    extendedCounts:
      rawManifest.extendedCounts && typeof rawManifest.extendedCounts === 'object'
        ? (rawManifest.extendedCounts as Record<string, number>)
        : validatedBlocks.length +
            validatedSubjects.length +
            validatedBooks.length +
            validatedQuestions.length +
            validatedExams.length +
            validatedMediaAssets.length >
          0
        ? {
            blocks: validatedBlocks.length,
            subjects: validatedSubjects.length,
            topics: validatedTopics.length,
            terms: validatedTerms.length,
            sentences: validatedSentences.length,
            customAffixes: validatedAffixes.length,
            customAbbreviations: validatedAbbreviations.length,
            books: validatedBooks.length,
            questions: validatedQuestions.length,
            exams: validatedExams.length,
            mediaAssets: validatedMediaAssets.length
          }
        : undefined,
    counts: {
      terms: validatedTerms.length,
      sentences: validatedSentences.length,
      topics: validatedTopics.length,
      affixes: validatedAffixes.length,
      abbreviations: validatedAbbreviations.length
    }
  };

  if (errors.length > 0) {
    return {
      valid: false,
      errors,
      warnings,
      manifest
    };
  }

  const validatedQuizAttempts = rawQuizAttempts.filter(
    (a): a is QuizAttemptRecord => Boolean(a && typeof a === 'object' && !Array.isArray(a) && isNonEmptyString((a as Record<string, unknown>).id))
  );
  const validatedUserNotes = rawUserNotes.filter(
    (n): n is UserStudyNoteRecord => Boolean(n && typeof n === 'object' && !Array.isArray(n) && isNonEmptyString((n as Record<string, unknown>).id))
  );
  const validatedMindMaps: MindMapDocument[] = rawMindMaps
    .map((m) => normalizeMindMapDocument(m))
    .filter((m): m is MindMapDocument => Boolean(m));
  const validatedMedicalDrawings: MedicalDrawingDocument[] = rawMedicalDrawings
    .map((d) => normalizeMedicalDrawingDocument(d))
    .filter((d): d is MedicalDrawingDocument => Boolean(d));
  const validatedDrugs: DrugRecord[] = rawDrugs.filter(
    (d): d is DrugRecord =>
      Boolean(
        d &&
          typeof d === 'object' &&
          !Array.isArray(d) &&
          isNonEmptyString((d as Record<string, unknown>).id) &&
          isNonEmptyString((d as Record<string, unknown>).genericName)
      )
  );
  const validatedDrugMedia: StoredDrugMediaRecord[] = rawDrugMedia.filter(
    (m): m is StoredDrugMediaRecord =>
      Boolean(
        m &&
          typeof m === 'object' &&
          !Array.isArray(m) &&
          isNonEmptyString((m as Record<string, unknown>).id) &&
          isNonEmptyString((m as Record<string, unknown>).dataUrl)
      )
  );

  if (
    validatedMindMaps.length > 0 ||
    validatedMedicalDrawings.length > 0 ||
    validatedDrugs.length > 0
  ) {
    manifest.extendedCounts = {
      ...(manifest.extendedCounts || {
        terms: validatedTerms.length,
        sentences: validatedSentences.length,
        topics: validatedTopics.length
      }),
      ...(validatedMindMaps.length > 0 ? { mindMaps: validatedMindMaps.length } : {}),
      ...(validatedMedicalDrawings.length > 0
        ? { medicalDrawings: validatedMedicalDrawings.length }
        : {}),
      ...(validatedDrugs.length > 0 ? { drugs: validatedDrugs.length } : {})
    };
  }

  const payload: DataPackagePayload = {
    manifest,
    terms: validatedTerms,
    sentences: validatedSentences,
    topics: validatedTopics,
    customAffixes: validatedAffixes,
    customAbbreviations: validatedAbbreviations,
    ...(validatedBlocks.length > 0 ? { blocks: validatedBlocks } : {}),
    ...(validatedSubjects.length > 0 ? { subjects: validatedSubjects } : {}),
    ...(validatedBooks.length > 0 ? { books: validatedBooks } : {}),
    ...(validatedQuestions.length > 0 ? { questions: validatedQuestions } : {}),
    ...(validatedQuizAttempts.length > 0 ? { quizAttempts: validatedQuizAttempts } : {}),
    ...(validatedExams.length > 0 ? { exams: validatedExams } : {}),
    ...(validatedMediaAssets.length > 0 ? { mediaAssets: validatedMediaAssets } : {}),
    ...(validatedPublicDeletions.length > 0 ? { publicDeletions: validatedPublicDeletions } : {}),
    ...(validatedUserNotes.length > 0 ? { userNotes: validatedUserNotes } : {}),
    ...(validatedMindMaps.length > 0 ? { mindMaps: validatedMindMaps } : {}),
    ...(validatedMedicalDrawings.length > 0
      ? { medicalDrawings: validatedMedicalDrawings }
      : {}),
    ...(validatedDrugs.length > 0 ? { drugs: validatedDrugs } : {}),
    ...(validatedDrugMedia.length > 0 ? { drugMedia: validatedDrugMedia } : {}),
    ...(obj.catalog && typeof obj.catalog === 'object' && !Array.isArray(obj.catalog)
      ? { catalog: obj.catalog as DataCatalogDocument }
      : {}),
    studyStats:
      obj.studyStats && typeof obj.studyStats === 'object' && !Array.isArray(obj.studyStats)
        ? (obj.studyStats as DataPackagePayload['studyStats'])
        : undefined,
    settings:
      obj.settings && typeof obj.settings === 'object' && !Array.isArray(obj.settings)
        ? (obj.settings as DataPackagePayload['settings'])
        : undefined
  };

  return {
    valid: true,
    errors: [],
    warnings,
    manifest,
    payload
  };
}

const CRC32_LOOKUP_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c;
  }
  return table;
})();

export function computeCrc32Checksum(buf: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    crc = CRC32_LOOKUP_TABLE[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
  }
  return (crc ^ 0xffffffff) >>> 0;
}

/**
 * Validates a ZIP entry path against Zip Slip (`../`), null bytes, absolute paths,
 * Windows drive letters, excessive directory depth, and executable/malicious file extensions.
 */
export function validateSafeZipEntryPath(
  rawFileName: string,
  maxPathDepth: number = DEFAULT_ZIP_SECURITY_POLICY.maxPathDepth
): {
  safe: boolean;
  violationCode?: ZipSecurityViolationCode;
  reason?: string;
} {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.validateSafeZipEntryPathNative === 'function') {
      const parsed = JSON.parse(
        bridge.validateSafeZipEntryPathNative(String(rawFileName || ''), maxPathDepth)
      );
      if (parsed && typeof parsed.safe === 'boolean') {
        return parsed;
      }
    }
  } catch {
    // fall back to JS implementation
  }
  if (!rawFileName || rawFileName.includes('\0')) {
    return {
      safe: false,
      violationCode: 'ZIP_SLIP_TRAVERSAL',
      reason: `Blocked suspicious archive entry containing invalid characters (Null Byte).`
    };
  }

  if (
    rawFileName.startsWith('/') ||
    rawFileName.startsWith('\\') ||
    rawFileName.includes('\\') ||
    /^[a-zA-Z]:/.test(rawFileName)
  ) {
    return {
      safe: false,
      violationCode: 'ZIP_SLIP_TRAVERSAL',
      reason: `Zip Slip Protection: rejected absolute or unsafe path '${rawFileName}' inside ZIP archive.`
    };
  }

  const segments = rawFileName.split('/').filter((s) => s.length > 0);
  if (segments.some((seg) => seg === '..' || seg === '.' || seg.includes('..'))) {
    return {
      safe: false,
      violationCode: 'ZIP_SLIP_TRAVERSAL',
      reason: `Zip Slip Protection: path traversal attempt ('../') detected in entry '${rawFileName}'.`
    };
  }

  if (segments.length > maxPathDepth) {
    return {
      safe: false,
      violationCode: 'ZIP_SLIP_TRAVERSAL',
      reason: `Rejected entry '${rawFileName}': folder nesting depth (${segments.length}) exceeds allowed security limit (${maxPathDepth}).`
    };
  }

  const lower = rawFileName.toLowerCase().trim();
  for (const ext of DANGEROUS_ARCHIVE_EXTENSIONS) {
    if (lower.endsWith(ext)) {
      return {
        safe: false,
        violationCode: 'DANGEROUS_FILE_TYPE',
        reason: `Security Guard: blocked potentially malicious executable or script ('${rawFileName}') inside data archive.`
      };
    }
  }

  return { safe: true };
}

/**
 * Bounded Streaming DEFLATE Decompressor (Stage 5 Anti-Zip-Bomb Engine):
 * Reads decompressed chunks incrementally and aborts immediately if:
 * - Total decompressed bytes for the entry exceed `maxUncompressedBytes`, OR
 * - The real-time expansion ratio (`decompressed / compressed`) exceeds `maxRatio` (for payloads > 2 KB),
 * even if the attacker spoofed the uncompressed size in the ZIP header.
 */
async function inflateRawBytesBounded(
  compressed: Uint8Array,
  options: {
    entryName: string;
    maxUncompressedBytes: number;
    maxCompressionRatio: number;
  }
): Promise<Uint8Array> {
  if (typeof DecompressionStream === 'undefined') {
    throw new Error('DecompressionStream is unavailable in this environment for ZIP decompression.');
  }

  const ds = new DecompressionStream('deflate-raw');
  const writer = ds.writable.getWriter();
  const writePromise = writer
    .write(new Uint8Array(compressed))
    .then(() => writer.close())
    .catch(() => {
      // Handled by reader stream
    });

  const reader = ds.readable.getReader();
  const chunks: Uint8Array[] = [];
  let totalOut = 0;
  const compressedLen = Math.max(1, compressed.byteLength);

  try {
    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        totalOut += value.byteLength;

        if (totalOut > options.maxUncompressedBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `Zip Bomb Protection: entry '${options.entryName}' exceeded maximum uncompressed size (${Math.round(
              options.maxUncompressedBytes / 1024
            )} KB). Operation aborted immediately.`
          );
        }

        const currentRatio = totalOut / compressedLen;
        if (totalOut > 2048 && currentRatio > options.maxCompressionRatio) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `Zip Bomb Protection: dangerous expansion ratio (${Math.round(
              currentRatio
            )}:1) detected in '${options.entryName}', exceeding safe limit (${
              options.maxCompressionRatio
            }:1).`
          );
        }

        chunks.push(value);
      }
    }
  } finally {
    await writePromise;
  }

  const out = new Uint8Array(totalOut);
  let offset = 0;
  for (const chunk of chunks) {
    out.set(chunk, offset);
    offset += chunk.byteLength;
  }
  return out;
}

/**
 * Inspects and extracts all `.json` files from a `.zip` archive while enforcing strict
 * Stage 5 Security & Reliability guards:
 * 1. SQLite binary rejection
 * 2. Compressed archive byte limit (`maxCompressedArchiveBytes`)
 * 3. Maximum entry count limit (`maxEntryCount`)
 * 4. Zip Slip / Path Traversal (`../`, absolute paths, deep nesting) & Executable payload blocklist
 * 5. Zip Bomb defense (header + real-time streaming decompression ratio & byte cap)
 * 6. CRC-32 cryptographic integrity verification per entry
 */
export async function inspectAndExtractSafeZipPackage(
  zipBytes: Uint8Array,
  customPolicy?: Partial<ZipSecurityPolicy>
): Promise<{
  inspection: ZipSecurityInspectionResult;
  jsonFiles: Record<string, unknown>;
  jsonFilesByPath?: Record<string, unknown>;
  mediaFiles?: Record<string, ExtractedZipMediaFile>;
  rawFileSha256ByPath?: Record<string, string>;
}> {
  const policy: ZipSecurityPolicy = {
    ...DEFAULT_ZIP_SECURITY_POLICY,
    ...(customPolicy || {})
  };

  try {
    assertNotSqlitePayload(zipBytes);
  } catch (err) {
    return {
      inspection: {
        safe: false,
        archiveSizeBytes: zipBytes.byteLength,
        totalUncompressedBytes: 0,
        entryCount: 0,
        maxObservedCompressionRatio: 0,
        violationCode: 'SQLITE_FORBIDDEN',
        reason: err instanceof Error ? err.message : String(err)
      },
      jsonFiles: {}
    };
  }

  if (zipBytes.byteLength > policy.maxCompressedArchiveBytes) {
    return {
      inspection: {
        safe: false,
        archiveSizeBytes: zipBytes.byteLength,
        totalUncompressedBytes: 0,
        entryCount: 0,
        maxObservedCompressionRatio: 0,
        violationCode: 'ARCHIVE_TOO_LARGE',
        reason: `Compressed ZIP archive size (${(zipBytes.byteLength / (1024 * 1024)).toFixed(
          2
        )} MB) exceeds the allowed security limit (${(
          policy.maxCompressedArchiveBytes /
          (1024 * 1024)
        ).toFixed(1)} MB).`
      },
      jsonFiles: {}
    };
  }

  if (
    zipBytes.byteLength < 22 ||
    zipBytes[0] !== 0x50 ||
    zipBytes[1] !== 0x4b
  ) {
    return {
      inspection: {
        safe: false,
        archiveSizeBytes: zipBytes.byteLength,
        totalUncompressedBytes: 0,
        entryCount: 0,
        maxObservedCompressionRatio: 0,
        violationCode: 'CORRUPT_HEADER',
        reason: 'Invalid ZIP file: PK header is missing.'
      },
      jsonFiles: {}
    };
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);

  // Locate End of Central Directory (EOCD) signature 0x06054b50 from the end of the buffer
  let eocdOffset = -1;
  const minEocdSearch = Math.max(0, zipBytes.byteLength - 65557);
  for (let i = zipBytes.byteLength - 22; i >= minEocdSearch; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      eocdOffset = i;
      break;
    }
  }

  if (eocdOffset === -1) {
    return {
      inspection: {
        safe: false,
        archiveSizeBytes: zipBytes.byteLength,
        totalUncompressedBytes: 0,
        entryCount: 0,
        maxObservedCompressionRatio: 0,
        violationCode: 'CORRUPT_HEADER',
        reason: 'Corrupt or incomplete ZIP file: End of Central Directory (EOCD) not found.'
      },
      jsonFiles: {}
    };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const centralDirOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries > policy.maxEntryCount) {
    return {
      inspection: {
        safe: false,
        archiveSizeBytes: zipBytes.byteLength,
        totalUncompressedBytes: 0,
        entryCount: totalEntries,
        maxObservedCompressionRatio: 0,
        violationCode: 'TOO_MANY_ENTRIES',
        reason: `ZIP archive rejected: entry count (${totalEntries}) exceeds maximum allowed (${policy.maxEntryCount} files).`
      },
      jsonFiles: {}
    };
  }

  const jsonFiles: Record<string, unknown> = {};
  const jsonFilesByPath: Record<string, unknown> = {};
  const mediaFiles: Record<string, ExtractedZipMediaFile> = {};
  const rawFileSha256ByPath: Record<string, string> = {};
  const decoder = new TextDecoder('utf-8');
  let ptr = centralDirOffset;
  let cumulativeUncompressedBytes = 0;
  let maxObservedRatio = 1;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (ptr + 46 > zipBytes.byteLength || view.getUint32(ptr, true) !== 0x02014b50) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          violationCode: 'CORRUPT_HEADER',
          reason: 'Central directory header inside the ZIP file is corrupted.'
        },
        jsonFiles: {}
      };
    }

    const compressionMethod = view.getUint16(ptr + 10, true);
    const expectedCrc32 = view.getUint32(ptr + 16, true);
    const compressedSize = view.getUint32(ptr + 20, true);
    const declaredUncompressedSize = view.getUint32(ptr + 24, true);
    const fileNameLen = view.getUint16(ptr + 28, true);
    const extraLen = view.getUint16(ptr + 30, true);
    const commentLen = view.getUint16(ptr + 32, true);
    const localHeaderOffset = view.getUint32(ptr + 42, true);

    if (ptr + 46 + fileNameLen > zipBytes.byteLength) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          violationCode: 'CORRUPT_HEADER',
          reason: 'Truncated or corrupted filename in the ZIP central directory.'
        },
        jsonFiles: {}
      };
    }

    const rawFileName = decoder.decode(
      zipBytes.subarray(ptr + 46, ptr + 46 + fileNameLen)
    );
    ptr += 46 + fileNameLen + extraLen + commentLen;

    // 1. Validate EVERY entry path against Zip Slip & dangerous executables BEFORE ignoring or extracting
    const pathCheck = validateSafeZipEntryPath(rawFileName, policy.maxPathDepth);
    if (!pathCheck.safe) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: pathCheck.violationCode,
          reason: pathCheck.reason
        },
        jsonFiles: {}
      };
    }

    // 2. Check declared header sizes & ratios against Zip Bomb thresholds
    const headerRatio =
      compressedSize > 0 ? declaredUncompressedSize / compressedSize : declaredUncompressedSize;
    if (headerRatio > maxObservedRatio) {
      maxObservedRatio = Number(headerRatio.toFixed(1));
    }

    if (declaredUncompressedSize > policy.maxSingleEntryUncompressedBytes) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'ENTRY_TOO_LARGE',
          reason: `Zip Bomb Protection: declared size for '${rawFileName}' (${(
            declaredUncompressedSize /
            (1024 * 1024)
          ).toFixed(2)} MB) exceeds single-file maximum (${(
            policy.maxSingleEntryUncompressedBytes /
            (1024 * 1024)
          ).toFixed(1)} MB).`
        },
        jsonFiles: {}
      };
    }

    if (declaredUncompressedSize > 2048 && headerRatio > policy.maxCompressionRatio) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'ZIP_BOMB_RATIO',
          reason: `Zip Bomb Protection: compression ratio for '${rawFileName}' (${Math.round(
            headerRatio
          )}:1) exceeds allowed security limit (${policy.maxCompressionRatio}:1).`
        },
        jsonFiles: {}
      };
    }

    if (
      cumulativeUncompressedBytes + declaredUncompressedSize >
      policy.maxTotalUncompressedBytes
    ) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes + declaredUncompressedSize,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'TOTAL_UNCOMPRESSED_EXCEEDED',
          reason: `Zip Bomb Protection: total uncompressed data size exceeds maximum allowed (${(
            policy.maxTotalUncompressedBytes /
            (1024 * 1024)
          ).toFixed(1)} MB).`
        },
        jsonFiles: {}
      };
    }

    if (
      rawFileName.endsWith('/') ||
      rawFileName.includes('__MACOSX') ||
      rawFileName.split('/').pop()?.startsWith('._')
    ) {
      continue;
    }

    const baseName = (rawFileName.split('/').pop() || rawFileName).toLowerCase();
    try {
      assertNotSqlitePayload(new Uint8Array(0), baseName);
    } catch (err) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'SQLITE_FORBIDDEN',
          reason: err instanceof Error ? err.message : String(err)
        },
        jsonFiles: {}
      };
    }

    const isJsonEntry = baseName.endsWith('.json');
    const inferredMediaMime = isJsonEntry ? null : getSafeArchiveMediaMime(baseName);
    if (!isJsonEntry && !inferredMediaMime) {
      continue;
    }

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'CORRUPT_HEADER',
          reason: `Local ZIP file header is corrupted for '${rawFileName}'.`
        },
        jsonFiles: {}
      };
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > zipBytes.byteLength) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'CORRUPT_HEADER',
          reason: `Data for '${rawFileName}' inside ZIP exceeds archive bounds.`
        },
        jsonFiles: {}
      };
    }

    const compressedSlice = zipBytes.subarray(dataStart, dataEnd);
    let uncompressedBytes: Uint8Array;

    const remainingTotalAllowance = Math.min(
      policy.maxSingleEntryUncompressedBytes,
      policy.maxTotalUncompressedBytes - cumulativeUncompressedBytes
    );

    if (compressionMethod === 0) {
      if (compressedSlice.byteLength > remainingTotalAllowance) {
        return {
          inspection: {
            safe: false,
            archiveSizeBytes: zipBytes.byteLength,
            totalUncompressedBytes: cumulativeUncompressedBytes,
            entryCount: totalEntries,
            maxObservedCompressionRatio: maxObservedRatio,
            blockedEntryName: rawFileName,
            violationCode: 'ENTRY_TOO_LARGE',
            reason: `File size for '${rawFileName}' exceeds maximum allowed limit.`
          },
          jsonFiles: {}
        };
      }
      uncompressedBytes = compressedSlice;
    } else if (compressionMethod === 8) {
      try {
        uncompressedBytes = await inflateRawBytesBounded(compressedSlice, {
          entryName: rawFileName,
          maxUncompressedBytes: remainingTotalAllowance,
          maxCompressionRatio: policy.maxCompressionRatio
        });
      } catch (err) {
        const msg = err instanceof Error ? err.message : String(err);
        return {
          inspection: {
            safe: false,
            archiveSizeBytes: zipBytes.byteLength,
            totalUncompressedBytes: cumulativeUncompressedBytes,
            entryCount: totalEntries,
            maxObservedCompressionRatio: maxObservedRatio,
            blockedEntryName: rawFileName,
            violationCode: msg.includes('expansion ratio') ? 'ZIP_BOMB_RATIO' : 'ENTRY_TOO_LARGE',
            reason: msg
          },
          jsonFiles: {}
        };
      }
    } else {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'CORRUPT_HEADER',
          reason: `Unsupported ZIP compression method (${compressionMethod}) in '${rawFileName}'. Please use standard Store or Deflate.`
        },
        jsonFiles: {}
      };
    }

    // 3. Verify actual extracted byte length & CRC-32 integrity
    const actualRatio =
      compressedSlice.byteLength > 0
        ? uncompressedBytes.byteLength / compressedSlice.byteLength
        : uncompressedBytes.byteLength;
    if (actualRatio > maxObservedRatio) {
      maxObservedRatio = Number(actualRatio.toFixed(1));
    }

    cumulativeUncompressedBytes += uncompressedBytes.byteLength;
    if (cumulativeUncompressedBytes > policy.maxTotalUncompressedBytes) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'TOTAL_UNCOMPRESSED_EXCEEDED',
          reason: `Zip Bomb Protection: total extracted data exceeded maximum allowed (${Math.round(
            policy.maxTotalUncompressedBytes / 1024
          )} KB).`
        },
        jsonFiles: {}
      };
    }

    const actualCrc32 = computeCrc32Checksum(uncompressedBytes);
    if (expectedCrc32 !== 0 && actualCrc32 !== expectedCrc32) {
      return {
        inspection: {
          safe: false,
          archiveSizeBytes: zipBytes.byteLength,
          totalUncompressedBytes: cumulativeUncompressedBytes,
          entryCount: totalEntries,
          maxObservedCompressionRatio: maxObservedRatio,
          blockedEntryName: rawFileName,
          violationCode: 'CRC32_MISMATCH',
          reason: `Integrity verification failed for '${rawFileName}' inside archive (CRC-32 Mismatch: expected 0x${expectedCrc32.toString(
            16
          )}, got 0x${actualCrc32.toString(16)}).`
        },
        jsonFiles: {}
      };
    }

    assertNotSqlitePayload(uncompressedBytes, rawFileName);

    const normalizedPath = normalizeArchiveEntryPath(rawFileName);
    const normalizedLower = normalizedPath.toLowerCase();
    const sha256Hex = await computeSha256Hex(uncompressedBytes);
    rawFileSha256ByPath[normalizedLower] = sha256Hex;

    if (isJsonEntry) {
      const jsonText = decoder.decode(uncompressedBytes);
      let parsedJson: unknown;
      try {
        parsedJson = JSON.parse(jsonText);
      } catch (err) {
        throw new Error(
          `JSON syntax error inside archive entry '${rawFileName}': ${
            err instanceof Error ? err.message : String(err)
          }`
        );
      }
      jsonFilesByPath[normalizedLower] = parsedJson;
      if (!(baseName in jsonFiles)) {
        jsonFiles[baseName] = parsedJson;
      } else {
        jsonFiles[normalizedLower] = parsedJson;
      }
    } else if (inferredMediaMime) {
      const isSvg = baseName.endsWith('.svg');
      let finalBytes = new Uint8Array(uncompressedBytes);
      let sanitizedSvgText: string | undefined;

      if (isSvg) {
        const rawSvgText = decoder.decode(finalBytes);
        const svgCheck = inspectAndSanitizeSvgArchiveText(rawSvgText, rawFileName);
        if (!svgCheck.safe || !svgCheck.sanitizedSvgText) {
          return {
            inspection: {
              safe: false,
              archiveSizeBytes: zipBytes.byteLength,
              totalUncompressedBytes: cumulativeUncompressedBytes,
              entryCount: totalEntries,
              maxObservedCompressionRatio: maxObservedRatio,
              blockedEntryName: rawFileName,
              violationCode: 'DANGEROUS_FILE_TYPE',
              reason: svgCheck.reason || `SVG file '${rawFileName}' rejected by security policy.`
            },
            jsonFiles: {}
          };
        }
        sanitizedSvgText = svgCheck.sanitizedSvgText;
        finalBytes = new TextEncoder().encode(sanitizedSvgText);
      }

      mediaFiles[normalizedLower] = {
        relativePath: normalizedPath,
        normalizedPath: normalizedLower,
        baseName,
        mimeType: inferredMediaMime,
        sizeBytes: finalBytes.byteLength,
        sha256: sha256Hex,
        bytes: finalBytes,
        ...(isSvg ? { isSvg: true, sanitizedSvgText } : {})
      };
    }
  }

  if (Object.keys(jsonFiles).length === 0) {
    throw new Error('ZIP archive does not contain any .json medical data files.');
  }

  return {
    inspection: {
      safe: true,
      archiveSizeBytes: zipBytes.byteLength,
      totalUncompressedBytes: cumulativeUncompressedBytes,
      entryCount: totalEntries,
      maxObservedCompressionRatio: maxObservedRatio
    },
    jsonFiles,
    jsonFilesByPath,
    mediaFiles,
    rawFileSha256ByPath
  };
}

/**
 * Zero-dependency ZIP Archive Reader for UMED-2 Data Packages.
 * Extracts all `.json` files from a standard `.zip` archive while enforcing
 * Stage 5 security guards (Zip Bomb, Zip Slip, executable blocklist, CRC-32).
 */
export async function extractJsonFilesFromZipBytes(
  zipBytes: Uint8Array,
  customPolicy?: Partial<ZipSecurityPolicy>
): Promise<Record<string, unknown>> {
  const { inspection, jsonFiles } = await inspectAndExtractSafeZipPackage(zipBytes, customPolicy);
  if (!inspection.safe) {
    throw new Error(
      inspection.reason || 'ZIP file rejected by the ZIP Security Guard.'
    );
  }
  return jsonFiles;
}

function extractZipJsonArray(content: unknown, domainKey?: string): unknown[] | null {
  if (Array.isArray(content)) return content;
  if (content && typeof content === 'object') {
    const obj = content as Record<string, unknown>;
    if (domainKey && Array.isArray(obj[domainKey])) return obj[domainKey] as unknown[];
    if (Array.isArray(obj.items)) return obj.items as unknown[];
    if (Array.isArray(obj.records)) return obj.records as unknown[];
    if (Array.isArray(obj.data)) return obj.data as unknown[];
  }
  return null;
}

function mergeZipCollectionArray(
  target: Record<string, unknown>,
  field: string,
  incoming: unknown[]
): void {
  const current = Array.isArray(target[field]) ? (target[field] as unknown[]) : [];
  target[field] = [...current, ...incoming];
}

/**
 * Combines modular JSON files from a ZIP archive (including all 13 UMEDT-DATA files:
 * `manifest.json`, `catalog.json`, `terms.json`, `sentences.json`, `topics.json`,
 * `affixes.json`, `abbreviations.json`, `blocks.json`, `subjects.json`, `books.json`,
 * `questions.json`, `exams.json`, `media-index.json`) OR subfolder shards OR a single unified JSON file inside the ZIP
 * into a unified object ready for `validateDataPackageObject`.
 */
export function assemblePackageFromZipJsonMap(
  jsonFiles: Record<string, unknown>,
  jsonFilesByPath?: Record<string, unknown>
): Record<string, unknown> {
  const sourceEntries = Object.entries(
    jsonFilesByPath && Object.keys(jsonFilesByPath).length > 0 ? jsonFilesByPath : jsonFiles
  );
  if (sourceEntries.length === 1) {
    const [, single] = sourceEntries[0];
    const [onlyName] = sourceEntries[0];
    const baseOnly = (onlyName.split('/').pop() || onlyName).toLowerCase();
    if (single && typeof single === 'object') {
      if (Array.isArray(single)) {
        if (baseOnly === 'topics.json') return { topics: single };
        if (baseOnly === 'blocks.json') return { blocks: single };
        if (baseOnly === 'subjects.json') return { subjects: single };
        if (baseOnly === 'sentences.json') return { sentences: single };
        if (baseOnly === 'books.json') return { books: single };
        if (baseOnly === 'questions.json' || baseOnly === 'quiz-questions.json') {
          return { questions: single };
        }
        if (baseOnly === 'exams.json') return { exams: single };
        if (baseOnly === 'media-index.json' || baseOnly === 'mediaassets.json') {
          return { mediaAssets: single };
        }
        if (baseOnly === 'public-deletions.json' || baseOnly === 'publicdeletions.json') {
          return { publicDeletions: single };
        }
        return { terms: single };
      }
      return single as Record<string, unknown>;
    }
  }

  const combined: Record<string, unknown> = {};
  const catalogCollectionByPath = new Map<string, string>();

  // Pre-scan catalog.json so subfolder paths referenced in catalog.collections[].rawUrl route accurately
  for (const [rawName, content] of sourceEntries) {
    const base = (rawName.split('/').pop() || rawName).toLowerCase();
    if (base === 'catalog.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      combined.catalog = content;
      const collections = (content as { collections?: Array<{ id?: string; contentType?: string; rawUrl?: string }> }).collections;
      if (Array.isArray(collections)) {
        for (const col of collections) {
          if (!col?.rawUrl) continue;
          const normPath = normalizeArchiveEntryPath(col.rawUrl).toLowerCase();
          const typeKey = (col.contentType || col.id || '').toLowerCase();
          if (normPath && typeKey) {
            catalogCollectionByPath.set(normPath, typeKey);
          }
        }
      }
    }
  }

  for (const [rawName, content] of sourceEntries) {
    const normPath = normalizeArchiveEntryPath(rawName).toLowerCase();
    const name = (normPath.split('/').pop() || normPath).toLowerCase();
    const catalogMappedType = catalogCollectionByPath.get(normPath) || '';
    const dirSegment = normPath.includes('/') ? normPath.split('/')[0] : '';

    if (name === 'manifest.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      combined.manifest = content;
    } else if (name === 'catalog.json' && content && typeof content === 'object' && !Array.isArray(content)) {
      combined.catalog = content;
    } else if (
      name === 'terms.json' ||
      catalogMappedType === 'term' ||
      catalogMappedType === 'terms' ||
      dirSegment === 'terms'
    ) {
      const arr = extractZipJsonArray(content, 'terms');
      if (arr) mergeZipCollectionArray(combined, 'terms', arr);
    } else if (
      name === 'sentences.json' ||
      catalogMappedType === 'sentence' ||
      catalogMappedType === 'sentences' ||
      dirSegment === 'sentences'
    ) {
      const arr = extractZipJsonArray(content, 'sentences');
      if (arr) mergeZipCollectionArray(combined, 'sentences', arr);
    } else if (
      name === 'topics.json' ||
      catalogMappedType === 'topic' ||
      catalogMappedType === 'topics' ||
      dirSegment === 'topics'
    ) {
      const arr = extractZipJsonArray(content, 'topics');
      if (arr) mergeZipCollectionArray(combined, 'topics', arr);
    } else if (
      name === 'affixes.json' ||
      name === 'custom-affixes.json' ||
      name === 'customaffixes.json' ||
      name === 'morphology.json' ||
      catalogMappedType === 'affix' ||
      catalogMappedType === 'affixes'
    ) {
      const arr = extractZipJsonArray(content, 'affixes') || extractZipJsonArray(content, 'customAffixes');
      if (arr) mergeZipCollectionArray(combined, 'customAffixes', arr);
    } else if (
      name === 'abbreviations.json' ||
      name === 'custom-abbreviations.json' ||
      name === 'customabbreviations.json' ||
      catalogMappedType === 'abbreviation' ||
      catalogMappedType === 'abbreviations'
    ) {
      const arr =
        extractZipJsonArray(content, 'abbreviations') ||
        extractZipJsonArray(content, 'customAbbreviations');
      if (arr) mergeZipCollectionArray(combined, 'customAbbreviations', arr);
    } else if (
      name === 'blocks.json' ||
      catalogMappedType === 'block' ||
      catalogMappedType === 'blocks'
    ) {
      const arr = extractZipJsonArray(content, 'blocks');
      if (arr) mergeZipCollectionArray(combined, 'blocks', arr);
    } else if (
      name === 'subjects.json' ||
      catalogMappedType === 'subject' ||
      catalogMappedType === 'subjects'
    ) {
      const arr = extractZipJsonArray(content, 'subjects');
      if (arr) mergeZipCollectionArray(combined, 'subjects', arr);
    } else if (
      name === 'books.json' ||
      catalogMappedType === 'book' ||
      catalogMappedType === 'books'
    ) {
      const arr = extractZipJsonArray(content, 'books');
      if (arr) mergeZipCollectionArray(combined, 'books', arr);
    } else if (
      name === 'questions.json' ||
      name === 'quiz-questions.json' ||
      catalogMappedType === 'question' ||
      catalogMappedType === 'questions'
    ) {
      const arr =
        extractZipJsonArray(content, 'questions') || extractZipJsonArray(content, 'quizQuestions');
      if (arr) mergeZipCollectionArray(combined, 'questions', arr);
    } else if (
      name === 'exams.json' ||
      catalogMappedType === 'exam' ||
      catalogMappedType === 'exams'
    ) {
      const arr = extractZipJsonArray(content, 'exams');
      if (arr) mergeZipCollectionArray(combined, 'exams', arr);
    } else if (name === 'public-deletions.json' || name === 'publicdeletions.json') {
      const arr = extractZipJsonArray(content, 'publicDeletions');
      if (arr) combined.publicDeletions = arr;
    } else if (name === 'quiz-attempts.json') {
      const arr = extractZipJsonArray(content, 'quizAttempts');
      if (arr) mergeZipCollectionArray(combined, 'quizAttempts', arr);
    } else if (name === 'user-notes.json') {
      const arr = extractZipJsonArray(content, 'userNotes');
      if (arr) mergeZipCollectionArray(combined, 'userNotes', arr);
    } else if (name === 'mindmaps.json' || name === 'mind-maps.json') {
      const arr = extractZipJsonArray(content, 'mindMaps');
      if (arr) mergeZipCollectionArray(combined, 'mindMaps', arr);
    } else if (
      name === 'medical-drawings.json' ||
      name === 'medicaldrawings.json' ||
      name === 'drawings.json' ||
      name === 'memos.json'
    ) {
      const arr =
        extractZipJsonArray(content, 'medicalDrawings') ||
        extractZipJsonArray(content, 'drawings');
      if (arr) mergeZipCollectionArray(combined, 'medicalDrawings', arr);
    } else if (name === 'drugs.json' || catalogMappedType === 'drugs' || catalogMappedType === 'drug') {
      const arr = extractZipJsonArray(content, 'drugs');
      if (arr) mergeZipCollectionArray(combined, 'drugs', arr);
    } else if (name === 'drug-media-index.json' || name === 'drugmedia.json') {
      const arr = extractZipJsonArray(content, 'drugMedia');
      if (arr) mergeZipCollectionArray(combined, 'drugMedia', arr);
    } else if (
      name === 'media-index.json' ||
      name === 'mediaassets.json' ||
      name === 'media-assets.json' ||
      name === 'media.json' ||
      catalogMappedType.includes('media')
    ) {
      const arr =
        extractZipJsonArray(content, 'mediaAssets') || extractZipJsonArray(content, 'media');
      if (arr) mergeZipCollectionArray(combined, 'mediaAssets', arr);
    } else if (
      (name === 'data.json' ||
        name === 'package.json' ||
        name === 'database.json' ||
        name.includes('dictengine')) &&
      content &&
      typeof content === 'object' &&
      !Array.isArray(content)
    ) {
      Object.assign(combined, content);
    }
  }

  if (
    !combined.terms &&
    !combined.sentences &&
    !combined.topics &&
    !combined.customAffixes &&
    !combined.customAbbreviations &&
    !combined.blocks &&
    !combined.subjects &&
    !combined.books &&
    !combined.questions &&
    !combined.exams &&
    !combined.mindMaps &&
    !combined.medicalDrawings &&
    !combined.drugs &&
    !combined.mediaAssets
  ) {
    for (const [, content] of sourceEntries) {
      if (content && typeof content === 'object' && !Array.isArray(content)) {
        const candidate = content as Record<string, unknown>;
        if (
          Array.isArray(candidate.terms) ||
          Array.isArray(candidate.sentences) ||
          Array.isArray(candidate.topics) ||
          Array.isArray(candidate.blocks) ||
          Array.isArray(candidate.subjects) ||
          Array.isArray(candidate.books) ||
          Array.isArray(candidate.questions) ||
          Array.isArray(candidate.exams) ||
          Array.isArray(candidate.mindMaps) ||
          Array.isArray(candidate.medicalDrawings) ||
          Array.isArray(candidate.drugs) ||
          Array.isArray(candidate.mediaAssets)
        ) {
          Object.assign(combined, candidate);
        }
      }
    }
  }

  return combined;
}

/**
 * Parses and validates either a `.json` or `.zip` File / Uint8Array / JSON string.
 * Enforces the JSON/ZIP-only policy, Stage 5 ZIP security limits, and rejects SQLite or malformed files before any storage mutation.
 */
export async function parseAndValidateImportInput(
  input: File | Uint8Array | string,
  fileNameHint?: string,
  zipPolicy?: Partial<ZipSecurityPolicy>
): Promise<{
  sourceFormat: 'json' | 'zip';
  validation: DataValidationResult;
  mediaFiles?: Record<string, ExtractedZipMediaFile>;
  rawFileSha256ByPath?: Record<string, string>;
}> {
  const effectivePolicy: ZipSecurityPolicy = {
    ...DEFAULT_ZIP_SECURITY_POLICY,
    ...(zipPolicy || {})
  };

  const fileName =
    typeof input !== 'string' && 'name' in input ? input.name : fileNameHint || '';

  if (fileName) {
    const lower = fileName.toLowerCase().trim();
    assertNotSqlitePayload(new Uint8Array(0), lower);
    if (!lower.endsWith('.json') && !lower.endsWith('.zip')) {
      throw new Error(
        `File format '${fileName}' is not supported for unified data packages. Only .json and .zip files are allowed.`
      );
    }
  }

  if (typeof input === 'string') {
    const byteLen = new TextEncoder().encode(input).byteLength;
    if (byteLen > effectivePolicy.maxTotalUncompressedBytes) {
      throw new Error(
        `JSON file size (${(byteLen / (1024 * 1024)).toFixed(
          2
        )} MB) exceeds maximum allowed (${(
          effectivePolicy.maxTotalUncompressedBytes /
          (1024 * 1024)
        ).toFixed(1)} MB).`
      );
    }
    assertNotSqlitePayload(input, fileName);
    let parsed: unknown;
    try {
      parsed = JSON.parse(input);
    } catch (err) {
      throw new Error(
        `Invalid JSON file: ${err instanceof Error ? err.message : String(err)}`
      );
    }
    return {
      sourceFormat: 'json',
      validation: validateDataPackageObject(parsed)
    };
  }

  if (
    typeof File !== 'undefined' &&
    input instanceof File &&
    input.size > effectivePolicy.maxDownloadBytes
  ) {
    throw new Error(
      `File size for '${input.name}' (${(input.size / (1024 * 1024)).toFixed(
        2
      )} MB) exceeds maximum security limit (${(
        effectivePolicy.maxDownloadBytes /
        (1024 * 1024)
      ).toFixed(1)} MB).`
    );
  }

  const bytes =
    input instanceof Uint8Array
      ? input
      : new Uint8Array(await (input as File).arrayBuffer());

  assertNotSqlitePayload(bytes, fileName);

  const isZipSignature =
    bytes.byteLength >= 4 &&
    bytes[0] === 0x50 &&
    bytes[1] === 0x4b &&
    (bytes[2] === 0x03 || bytes[2] === 0x05);

  if (isZipSignature || fileName.toLowerCase().endsWith('.zip')) {
    const extracted = await inspectAndExtractSafeZipPackage(bytes, effectivePolicy);
    if (!extracted.inspection.safe) {
      throw new Error(
        extracted.inspection.reason ||
          'ZIP file rejected by the ZIP Security Guard.'
      );
    }
    const combinedObject = assemblePackageFromZipJsonMap(
      extracted.jsonFiles,
      extracted.jsonFilesByPath
    );
    const validation = validateDataPackageObject(combinedObject);

    // Verify manifest.filesSha256 against actual extracted archive files if declared
    const declaredFilesSha = validation.manifest?.filesSha256;
    if (declaredFilesSha && extracted.rawFileSha256ByPath) {
      for (const [declaredPath, rawExpected] of Object.entries(declaredFilesSha)) {
        if (typeof rawExpected !== 'string' || !rawExpected.trim()) continue;
        const normDecl = normalizeArchiveEntryPath(declaredPath).toLowerCase();
        const baseDecl = (normDecl.split('/').pop() || normDecl).toLowerCase();
        const actualDigest =
          extracted.rawFileSha256ByPath[normDecl] ||
          Object.entries(extracted.rawFileSha256ByPath).find(
            ([k]) => (k.split('/').pop() || k).toLowerCase() === baseDecl
          )?.[1];
        if (!actualDigest) {
          validation.errors.push(
            `File '${declaredPath}' declared in manifest.filesSha256 is missing from the archive.`
          );
          validation.valid = false;
          continue;
        }
        const expectedNorm = normalizeExpectedSha256Hex(rawExpected);
        if (actualDigest.toLowerCase() !== expectedNorm) {
          validation.errors.push(
            `SHA-256 verification failed for file '${declaredPath}' inside the archive.`
          );
          validation.valid = false;
        }
      }
    }

    return {
      sourceFormat: 'zip',
      validation,
      mediaFiles: extracted.mediaFiles,
      rawFileSha256ByPath: extracted.rawFileSha256ByPath
    };
  }

  if (bytes.byteLength > effectivePolicy.maxTotalUncompressedBytes) {
    throw new Error(
      `JSON file size (${(bytes.byteLength / (1024 * 1024)).toFixed(
        2
      )} MB) exceeds maximum allowed (${(
        effectivePolicy.maxTotalUncompressedBytes /
        (1024 * 1024)
      ).toFixed(1)} MB).`
    );
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  assertNotSqlitePayload(text, fileName);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new Error(
      `Corrupted or invalid JSON file: ${err instanceof Error ? err.message : String(err)}`
    );
  }

  return {
    sourceFormat: 'json',
    validation: validateDataPackageObject(parsed)
  };
}

/**
 * Creates a standard, uncompressed (Store method 0) ZIP archive in memory containing modular
 * UMED-2 JSON files (`manifest.json`, `terms.json`, `sentences.json`, `topics.json`, `affixes.json`, `abbreviations.json`)
 * plus optional binary/SVG media entries. Zero external dependencies.
 */
export function buildDataPackageZipBytes(
  payload: DataPackagePayload,
  options?: {
    mediaEntries?: Array<{ path: string; bytes: Uint8Array }>;
  }
): Uint8Array {
  const files: Array<{ name: string; data: Uint8Array }> = [];
  const encoder = new TextEncoder();

  const fileMap: Record<string, unknown> = {
    'manifest.json': payload.manifest,
    'terms.json': payload.terms,
    'sentences.json': payload.sentences,
    'topics.json': payload.topics,
    'affixes.json': payload.customAffixes,
    'abbreviations.json': payload.customAbbreviations,
    ...(payload.catalog ? { 'catalog.json': payload.catalog } : {}),
    ...(payload.blocks && payload.blocks.length > 0 ? { 'blocks.json': payload.blocks } : {}),
    ...(payload.subjects && payload.subjects.length > 0
      ? { 'subjects.json': payload.subjects }
      : {}),
    ...(payload.books && payload.books.length > 0 ? { 'books.json': payload.books } : {}),
    ...(payload.questions && payload.questions.length > 0
      ? { 'questions.json': payload.questions }
      : {}),
    ...(payload.exams && payload.exams.length > 0 ? { 'exams.json': payload.exams } : {}),
    ...(payload.quizAttempts && payload.quizAttempts.length > 0
      ? { 'quiz-attempts.json': payload.quizAttempts }
      : {}),
    ...(payload.userNotes && payload.userNotes.length > 0
      ? { 'user-notes.json': payload.userNotes }
      : {}),
    ...(payload.mindMaps && payload.mindMaps.length > 0
      ? { 'mindmaps.json': payload.mindMaps }
      : {}),
    ...(payload.medicalDrawings && payload.medicalDrawings.length > 0
      ? { 'medical-drawings.json': payload.medicalDrawings }
      : {}),
    ...(payload.drugs && payload.drugs.length > 0
      ? { 'drugs.json': payload.drugs }
      : {}),
    ...(payload.drugMedia && payload.drugMedia.length > 0
      ? { 'drug-media-index.json': payload.drugMedia }
      : {}),
    ...(payload.mediaAssets && payload.mediaAssets.length > 0
      ? { 'media-index.json': payload.mediaAssets }
      : {}),
    ...(payload.publicDeletions && payload.publicDeletions.length > 0
      ? { 'public-deletions.json': payload.publicDeletions }
      : {})
  };

  for (const [name, content] of Object.entries(fileMap)) {
    files.push({
      name,
      data: encoder.encode(JSON.stringify(content, null, 2))
    });
  }

  for (const mediaEntry of options?.mediaEntries || []) {
    if (!mediaEntry?.path || !mediaEntry.bytes) continue;
    files.push({
      name: normalizeArchiveEntryPath(mediaEntry.path),
      data: mediaEntry.bytes
    });
  }

  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c;
  }

  const computeCrc32 = (buf: Uint8Array): number => {
    let crc = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      crc = crcTable[(crc ^ buf[i]) & 0xff] ^ (crc >>> 8);
    }
    return (crc ^ 0xffffffff) >>> 0;
  };

  const localHeaders: Uint8Array[] = [];
  const centralHeaders: Uint8Array[] = [];
  let offset = 0;

  for (const file of files) {
    const nameBytes = encoder.encode(file.name);
    const crc = computeCrc32(file.data);
    const size = file.data.byteLength;

    const local = new Uint8Array(30 + nameBytes.byteLength + size);
    const lView = new DataView(local.buffer);
    lView.setUint32(0, 0x04034b50, true);
    lView.setUint16(4, 20, true);
    lView.setUint16(6, 0x0800, true);
    lView.setUint16(8, 0, true);
    lView.setUint16(10, 0, true);
    lView.setUint16(12, 0, true);
    lView.setUint32(14, crc, true);
    lView.setUint32(18, size, true);
    lView.setUint32(22, size, true);
    lView.setUint16(26, nameBytes.byteLength, true);
    lView.setUint16(28, 0, true);
    local.set(nameBytes, 30);
    local.set(file.data, 30 + nameBytes.byteLength);
    localHeaders.push(local);

    const central = new Uint8Array(46 + nameBytes.byteLength);
    const cView = new DataView(central.buffer);
    cView.setUint32(0, 0x02014b50, true);
    cView.setUint16(4, 20, true);
    cView.setUint16(6, 20, true);
    cView.setUint16(8, 0x0800, true);
    cView.setUint16(10, 0, true);
    cView.setUint16(12, 0, true);
    cView.setUint16(14, 0, true);
    cView.setUint32(16, crc, true);
    cView.setUint32(20, size, true);
    cView.setUint32(24, size, true);
    cView.setUint16(28, nameBytes.byteLength, true);
    cView.setUint16(30, 0, true);
    cView.setUint16(32, 0, true);
    cView.setUint16(34, 0, true);
    cView.setUint16(36, 0, true);
    cView.setUint32(38, 0, true);
    cView.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralHeaders.push(central);

    offset += local.byteLength;
  }

  const centralDirSize = centralHeaders.reduce((acc, b) => acc + b.byteLength, 0);
  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, files.length, true);
  eView.setUint16(10, files.length, true);
  eView.setUint32(12, centralDirSize, true);
  eView.setUint32(16, offset, true);
  eView.setUint16(20, 0, true);

  const totalSize = offset + centralDirSize + 22;
  const out = new Uint8Array(totalSize);
  let pos = 0;
  for (const l of localHeaders) {
    out.set(l, pos);
    pos += l.byteLength;
  }
  for (const c of centralHeaders) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Computes the lowercase 64-character hexadecimal SHA-256 digest of a byte buffer
 * using the standard Web Crypto API (`crypto.subtle.digest`).
 */
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('Web Crypto API is unavailable for computing SHA-256 checksums.');
  }
  const slice = bytes.buffer.slice(
    bytes.byteOffset,
    bytes.byteOffset + bytes.byteLength
  ) as ArrayBuffer;
  const hashBuffer = await globalThis.crypto.subtle.digest('SHA-256', slice);
  const hashArray = Array.from(new Uint8Array(hashBuffer));
  return hashArray.map((b) => b.toString(16).padStart(2, '0')).join('');
}

function decodeBase64ToBytes(b64: string): Uint8Array {
  const clean = b64
    .trim()
    .replace(/-/g, '+')
    .replace(/_/g, '/')
    .replace(/\s+/g, '');
  const padded = clean.padEnd(clean.length + ((4 - (clean.length % 4)) % 4), '=');
  if (typeof atob === 'function') {
    const bin = atob(padded);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i);
    }
    return out;
  }
  throw new Error('Base64 decoding is not supported in this environment.');
}

function normalizeExpectedSha256Hex(rawExpected: string): string {
  const trimmed = rawExpected
    .trim()
    .replace(/^sha-?256:/i, '')
    .trim();

  if (/^[0-9a-fA-F]{64}$/.test(trimmed)) {
    return trimmed.toLowerCase();
  }

  // Support base64-encoded 32-byte SHA-256 digest if provided
  try {
    const decoded = decodeBase64ToBytes(trimmed);
    if (decoded.byteLength === 32) {
      return Array.from(decoded)
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fall through
  }

  return trimmed.toLowerCase();
}

/**
 * Verifies the SHA-256 checksum of downloaded package bytes before importing.
 */
export async function verifyPackageChecksum(
  bytes: Uint8Array,
  expectedChecksum?: string
): Promise<{
  valid: boolean;
  actualHex: string;
  expectedHex: string;
  reason?: string;
}> {
  const actualHex = await computeSha256Hex(bytes);

  if (!expectedChecksum || !expectedChecksum.trim()) {
    return {
      valid: false,
      actualHex,
      expectedHex: '',
      reason:
        'Cloud update manifest is missing the mandatory SHA-256 checksum (checksum / sha256).'
    };
  }

  const expectedHex = normalizeExpectedSha256Hex(expectedChecksum);
  if (!/^[0-9a-f]{64}$/.test(expectedHex)) {
    return {
      valid: false,
      actualHex,
      expectedHex,
      reason: `Invalid SHA-256 checksum format in update manifest (${expectedChecksum}).`
    };
  }

  if (actualHex !== expectedHex) {
    return {
      valid: false,
      actualHex,
      expectedHex,
      reason: `Package integrity check failed (SHA-256 Mismatch): expected ${expectedHex.slice(
        0,
        12
      )}... does not match downloaded file ${actualHex.slice(0, 12)}...`
    };
  }

  return {
    valid: true,
    actualHex,
    expectedHex
  };
}

/**
 * Supported signature algorithms, with ECDSA-P256-SHA256 as the authoritative production standard.
 */
export const PRODUCTION_SIGNATURE_ALGORITHM: SignatureAlgorithm = 'ECDSA-P256-SHA256';
const SUPPORTED_SIGNATURE_ALGORITHMS = new Set<string>([
  'ECDSA-P256-SHA256',
  'RSASSA-PKCS1-v1_5-SHA256',
  'Ed25519'
]);

export function assertValidSignatureAlgorithm(
  algorithm: unknown,
  options?: { requireProductionEcdsa?: boolean }
): SignatureAlgorithm {
  const algoStr = typeof algorithm === 'string' ? algorithm.trim() : '';
  if (!algoStr || !SUPPORTED_SIGNATURE_ALGORITHMS.has(algoStr)) {
    throw new Error(
      `Unsupported or invalid digital signature algorithm (${String(
        algorithm || 'empty'
      )}). Production standard is ECDSA-P256-SHA256.`
    );
  }
  if (options?.requireProductionEcdsa && algoStr !== PRODUCTION_SIGNATURE_ALGORITHM) {
    throw new Error(
      `Production releases strictly require ${PRODUCTION_SIGNATURE_ALGORITHM} (received: ${algoStr}).`
    );
  }
  return algoStr as SignatureAlgorithm;
}

/**
 * Normalizes a PEM string (handling escaped "\\n" sequences from environment variables or secrets).
 */
export function normalizePemString(
  rawPem: string,
  preferredLabel?: 'PUBLIC KEY' | 'PRIVATE KEY'
): string {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.normalizePemStringNative === 'function') {
      return bridge.normalizePemStringNative(String(rawPem || ''), preferredLabel || '');
    }
  } catch {
    // fall back to JS implementation
  }
  const cleaned = (rawPem || '').replace(/\\n/g, '\n').trim();
  if (!cleaned) return '';
  if (cleaned.includes('-----BEGIN') && cleaned.includes('-----END')) {
    return cleaned;
  }
  const pure = cleaned.replace(/\s+/g, '');
  if (/^[A-Za-z0-9+/=_-]+$/.test(pure)) {
    if (preferredLabel) {
      return formatPemBlock(pure, preferredLabel);
    }
    const isPrivate =
      pure.startsWith('MIGHAgE') ||
      pure.startsWith('MIGTAgE') ||
      pure.startsWith('MIIEvgIB') ||
      pure.startsWith('MIIBPAIBA');
    const label = isPrivate ? 'PRIVATE KEY' : 'PUBLIC KEY';
    return formatPemBlock(pure, label);
  }
  return cleaned;
}

/**
 * Parses an SPKI PEM public key (`-----BEGIN PUBLIC KEY-----`) or raw base64 SPKI string into an ArrayBuffer.
 * Note: Only PUBLIC keys are ever parsed or used by the client. Private keys are explicitly rejected.
 */
export function parsePublicKeyPemToSpkiBuffer(
  publicKeyPem: string,
  options?: { strictPemHeaders?: boolean }
): ArrayBuffer {
  const trimmed = normalizePemString(publicKeyPem);
  if (!trimmed) {
    throw new Error('Public Key PEM is empty or invalid.');
  }
  if (trimmed.includes('PRIVATE KEY')) {
    throw new Error(
      'Security Error: Private Keys are forbidden inside the app or Public Key field. Use PUBLIC KEY only.'
    );
  }
  if (
    trimmed.includes('-----BEGIN RSA PUBLIC KEY-----') ||
    trimmed.includes('-----BEGIN EC PUBLIC KEY-----')
  ) {
    throw new Error(
      'Unsupported Public Key format: export the public key in standard SPKI PEM format (-----BEGIN PUBLIC KEY-----).'
    );
  }
  if (
    options?.strictPemHeaders &&
    (!trimmed.includes('-----BEGIN PUBLIC KEY-----') ||
      !trimmed.includes('-----END PUBLIC KEY-----'))
  ) {
    throw new Error(
      'Invalid Public Key format: must be SPKI PEM containing -----BEGIN PUBLIC KEY----- and -----END PUBLIC KEY----- headers.'
    );
  }
  const stripped = trimmed
    .replace(/-----BEGIN PUBLIC KEY-----/g, '')
    .replace(/-----END PUBLIC KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/=_-]+$/.test(stripped)) {
    throw new Error('Public Key PEM is empty or contains invalid characters.');
  }
  const bytes = decodeBase64ToBytes(stripped);
  if (bytes.byteLength < 32) {
    throw new Error('Public Key (SPKI) data is too short or corrupted.');
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

function decodeSignatureToBytes(signatureStr: string): Uint8Array {
  const clean = signatureStr.trim().replace(/^sig:/i, '').trim();
  if (/^[0-9a-fA-F]+$/.test(clean) && clean.length % 2 === 0 && clean.length >= 128) {
    const out = new Uint8Array(clean.length / 2);
    for (let i = 0; i < out.length; i++) {
      out[i] = parseInt(clean.slice(i * 2, i * 2 + 2), 16);
    }
    return out;
  }
  return decodeBase64ToBytes(clean);
}

/**
 * Converts an ASN.1 DER-encoded ECDSA signature (as produced by OpenSSL CLI)
 * into IEEE P1363 64-byte (r || s) format expected by Web Crypto `ECDSA` verification.
 * If the signature is already 64 bytes (P1363), returns it unchanged.
 */
function ecdsaDerToP1363IfNeeded(sigBytes: Uint8Array, componentLength = 32): Uint8Array {
  if (sigBytes.byteLength === componentLength * 2) {
    return sigBytes;
  }
  if (sigBytes.byteLength < 8 || sigBytes[0] !== 0x30) {
    return sigBytes;
  }
  try {
    let offset = 2;
    if (sigBytes[1] & 0x80) {
      const lenBytes = sigBytes[1] & 0x7f;
      offset = 2 + lenBytes;
    }
    if (sigBytes[offset] !== 0x02) return sigBytes;
    const rLen = sigBytes[offset + 1];
    const rBytes = sigBytes.subarray(offset + 2, offset + 2 + rLen);
    offset = offset + 2 + rLen;

    if (sigBytes[offset] !== 0x02) return sigBytes;
    const sLen = sigBytes[offset + 1];
    const sBytes = sigBytes.subarray(offset + 2, offset + 2 + sLen);

    const normalizeInt = (slice: Uint8Array): Uint8Array => {
      let clean = slice;
      while (clean.length > componentLength && clean[0] === 0x00) {
        clean = clean.subarray(1);
      }
      if (clean.length > componentLength) return clean;
      const padded = new Uint8Array(componentLength);
      padded.set(clean, componentLength - clean.length);
      return padded;
    };

    const rNorm = normalizeInt(rBytes);
    const sNorm = normalizeInt(sBytes);
    if (rNorm.length !== componentLength || sNorm.length !== componentLength) {
      return sigBytes;
    }

    const out = new Uint8Array(componentLength * 2);
    out.set(rNorm, 0);
    out.set(sNorm, componentLength);
    return out;
  } catch {
    return sigBytes;
  }
}

/**
 * Verifies the cryptographic digital signature of a downloaded data package using a configurable Public Key.
 * Never invents, stores, or exposes private signing keys.
 */
export async function verifyPackageSignature(options: {
  bytes: Uint8Array;
  signature?: string;
  publicKeyPem?: string;
  requireSignature?: boolean;
  algorithm?: SignatureAlgorithm;
}): Promise<{
  verified: boolean;
  skipped: boolean;
  reason?: string;
}> {
  const hasPublicKey = Boolean(options.publicKeyPem && options.publicKeyPem.trim().length > 0);
  const mustVerify = Boolean(options.requireSignature || hasPublicKey);

  if (!mustVerify) {
    return {
      verified: false,
      skipped: true
    };
  }

  if (!hasPublicKey) {
    return {
      verified: false,
      skipped: false,
      reason:
        'Digital signature verification is required for cloud packages, but no Public Key PEM is configured in update settings.'
    };
  }

  if (!options.signature || !options.signature.trim()) {
    return {
      verified: false,
      skipped: false,
      reason:
        'Update rejected: Public Key is configured, but the package manifest does not contain a digital signature.'
    };
  }

  try {
    const algo = assertValidSignatureAlgorithm(options.algorithm || 'ECDSA-P256-SHA256');
    const spkiBuffer = parsePublicKeyPemToSpkiBuffer(options.publicKeyPem!);
    const rawSigBytes = decodeSignatureToBytes(options.signature);
    const dataBuffer = options.bytes.buffer.slice(
      options.bytes.byteOffset,
      options.bytes.byteOffset + options.bytes.byteLength
    ) as ArrayBuffer;

    let isValid = false;

    if (algo === 'ECDSA-P256-SHA256') {
      const cryptoKey = await globalThis.crypto.subtle.importKey(
        'spki',
        spkiBuffer,
        { name: 'ECDSA', namedCurve: 'P-256' },
        false,
        ['verify']
      );
      const p1363Sig = ecdsaDerToP1363IfNeeded(rawSigBytes, 32);
      const sigBuf = p1363Sig.buffer.slice(
        p1363Sig.byteOffset,
        p1363Sig.byteOffset + p1363Sig.byteLength
      ) as ArrayBuffer;
      isValid = await globalThis.crypto.subtle.verify(
        { name: 'ECDSA', hash: { name: 'SHA-256' } },
        cryptoKey,
        sigBuf,
        dataBuffer
      );
    } else if (algo === 'RSASSA-PKCS1-v1_5-SHA256') {
      const cryptoKey = await globalThis.crypto.subtle.importKey(
        'spki',
        spkiBuffer,
        { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
        false,
        ['verify']
      );
      const sigBuf = rawSigBytes.buffer.slice(
        rawSigBytes.byteOffset,
        rawSigBytes.byteOffset + rawSigBytes.byteLength
      ) as ArrayBuffer;
      isValid = await globalThis.crypto.subtle.verify(
        { name: 'RSASSA-PKCS1-v1_5' },
        cryptoKey,
        sigBuf,
        dataBuffer
      );
    } else if (algo === 'Ed25519') {
      const cryptoKey = await globalThis.crypto.subtle.importKey(
        'spki',
        spkiBuffer,
        { name: 'Ed25519' },
        false,
        ['verify']
      );
      const sigBuf = rawSigBytes.buffer.slice(
        rawSigBytes.byteOffset,
        rawSigBytes.byteOffset + rawSigBytes.byteLength
      ) as ArrayBuffer;
      isValid = await globalThis.crypto.subtle.verify(
        { name: 'Ed25519' },
        cryptoKey,
        sigBuf,
        dataBuffer
      );
    }

    if (!isValid) {
      return {
        verified: false,
        skipped: false,
        reason:
          'Digital signature verification failed using the configured Public Key. Package rejected to protect data integrity.'
      };
    }

    return {
      verified: true,
      skipped: false
    };
  } catch (err) {
    return {
      verified: false,
      skipped: false,
      reason: `Error verifying digital signature with Public Key: ${
        err instanceof Error ? err.message : String(err)
      }`
    };
  }
}

function isCorsRestrictedAssetUrl(url: string): boolean {
  return (
    /^https?:\/\/(release-assets|objects|codeload)\.githubusercontent\.com\//i.test(url) ||
    /^https?:\/\/github\.com\/[^/]+\/[^/]+\/releases\/download\//i.test(url) ||
    /^https?:\/\/api\.github\.com\/repos\/[^/]+\/[^/]+\/releases\/assets\//i.test(url)
  );
}

async function tryNativeOrRelayFetch(url: string, init?: RequestInit): Promise<Response | null> {
  // 1. Android Capacitor Native Bridge (completely bypasses WebView CORS)
  if (typeof window !== 'undefined') {
    const win = window as unknown as {
      UMEDNativeDownloader?: {
        fetchRemoteUrlBase64?: (targetUrl: string) => string;
      };
    };
    if (typeof win.UMEDNativeDownloader?.fetchRemoteUrlBase64 === 'function') {
      const rawJson = win.UMEDNativeDownloader.fetchRemoteUrlBase64(url);
      const parsed = JSON.parse(rawJson || '{}') as {
        ok?: boolean;
        status?: number;
        statusText?: string;
        contentType?: string;
        base64?: string;
        error?: string;
      };
      if (parsed && typeof parsed.status === 'number' && parsed.status > 0) {
        const bytes = decodeBase64ToBytes(parsed.base64 || '');
        const body =
          parsed.status === 204 || parsed.status === 304
            ? null
            : new Blob([bytes.buffer as ArrayBuffer], {
                type: parsed.contentType || 'application/octet-stream'
              });
        return new Response(body, {
          status: parsed.status,
          statusText: parsed.statusText || '',
          headers: parsed.contentType ? { 'Content-Type': parsed.contentType } : undefined
        });
      }
      if (parsed?.error) {
        throw new Error(parsed.error);
      }
    }
  }

  // 2. Web / Cloudflare Pages / Local Express Relay (/api/remote-fetch)
  if (
    typeof window !== 'undefined' &&
    typeof window.location?.origin === 'string' &&
    /^https?:$/i.test(window.location.protocol) &&
    typeof globalThis.fetch === 'function'
  ) {
    try {
      const relayUrl = `/api/remote-fetch?url=${encodeURIComponent(url)}`;
      const relayRes = await globalThis.fetch(relayUrl, {
        headers: init?.headers,
        cache: 'no-store'
      });
      const contentType = relayRes.headers.get('content-type') || '';
      const isHtmlFallback = contentType.includes('text/html');
      if (relayRes.ok || (!isHtmlFallback && relayRes.status !== 404)) {
        return relayRes;
      }
    } catch {
      // Relay endpoint not available (e.g., pure static preview); fall through to direct fetch
    }
  }

  return null;
}

async function performRemoteFetch(
  url: string,
  init?: RequestInit,
  customFetch?: typeof fetch
): Promise<Response> {
  if (customFetch) {
    return customFetch(url, init);
  }

  // Prefer Android native HTTP or /api/remote-fetch relay for known CORS-blocked GitHub asset endpoints
  if (isCorsRestrictedAssetUrl(url)) {
    const bridged = await tryNativeOrRelayFetch(url, init).catch(() => null);
    if (bridged) {
      return bridged;
    }
  }

  try {
    const directRes = await globalThis.fetch(url, init);
    if (directRes.status !== 0) {
      return directRes;
    }
  } catch (directErr) {
    const bridged = await tryNativeOrRelayFetch(url, init).catch(() => null);
    if (bridged) {
      return bridged;
    }
    throw directErr;
  }

  const fallbackRes = await tryNativeOrRelayFetch(url, init);
  if (fallbackRes) {
    return fallbackRes;
  }
  throw new Error('Could not connect to the cloud updates server.');
}

interface ParsedGitHubLocation {
  owner: string;
  repo: string;
  branch?: string;
  channel?: 'stable' | 'beta';
  tag?: string;
  fileName?: string;
}

function parseGitHubRepoLocation(url: string): ParsedGitHubLocation | null {
  const rawMatch = url.match(
    /^https?:\/\/raw\.githubusercontent\.com\/([^/]+)\/([^/]+)\/([^/]+)(?:\/(.*))?$/i
  );
  if (rawMatch) {
    const [, owner, repo, branch, rest = ''] = rawMatch;
    const channelMatch = rest.match(/^data\/releases\/(stable|beta)\/([^/?#]+)/i);
    const fileName = rest.split('/').pop()?.split('?')[0] || undefined;
    return {
      owner,
      repo,
      branch,
      channel: channelMatch?.[1]?.toLowerCase() === 'beta' ? 'beta' : 'stable',
      fileName: channelMatch?.[2] || fileName
    };
  }

  const releaseDownloadMatch = url.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)/i
  );
  if (releaseDownloadMatch) {
    const [, owner, repo, tag, fileName] = releaseDownloadMatch;
    return {
      owner,
      repo,
      tag,
      channel: /beta/i.test(tag) ? 'beta' : 'stable',
      fileName
    };
  }

  const ghRepoMatch = url.match(/^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(\.git)?(\/.*)?$/i);
  if (ghRepoMatch) {
    const [, owner, repo] = ghRepoMatch;
    return { owner, repo, channel: 'stable' };
  }

  return null;
}

interface GitHubReleaseAssetPair {
  tagName: string;
  version: string;
  manifestAsset?: {
    name: string;
    browserDownloadUrl: string;
    apiAssetUrl: string;
  };
  packageAsset?: {
    name: string;
    browserDownloadUrl: string;
    apiAssetUrl: string;
  };
}

interface GitHubApiReleaseItem {
  tag_name?: string;
  draft?: boolean;
  prerelease?: boolean;
  published_at?: string;
  assets?: Array<{
    name?: string;
    url?: string;
    browser_download_url?: string;
  }>;
}

async function findGitHubReleaseAssets(params: {
  owner: string;
  repo: string;
  channel?: 'stable' | 'beta';
  preferredFileOrVersion?: string;
  customFetch?: typeof fetch;
}): Promise<GitHubReleaseAssetPair | null> {
  const { owner, repo, channel = 'stable', preferredFileOrVersion, customFetch } = params;
  const releasesApiUrl = `https://api.github.com/repos/${owner}/${repo}/releases?per_page=25`;

  let releasesRes: Response;
  try {
    releasesRes = await performRemoteFetch(
      releasesApiUrl,
      {
        headers: { Accept: 'application/vnd.github+json' },
        cache: 'no-store'
      },
      customFetch
    );
  } catch {
    return null;
  }

  if (!releasesRes.ok) {
    return null;
  }

  const rawList = (await releasesRes.json()) as unknown;
  if (!Array.isArray(rawList)) return null;

  const releases = rawList.filter((item): item is GitHubApiReleaseItem => {
    if (!item || typeof item !== 'object') return false;
    const rel = item as GitHubApiReleaseItem;
    if (rel.draft) return false;
    return Array.isArray(rel.assets) && rel.assets.length > 0;
  });

  if (releases.length === 0) return null;

  const extractVersion = (tag: string): string =>
    tag
      .trim()
      .replace(/^data-v/i, '')
      .replace(/^v/i, '');

  const normalizedPref = (preferredFileOrVersion || '').trim().toLowerCase();

  // Prefer explicit asset/tag match when downloading a specific versioned ZIP
  if (normalizedPref) {
    const exactMatch = releases.find((rel) => {
      const tagLower = (rel.tag_name || '').toLowerCase();
      if (tagLower === normalizedPref || extractVersion(tagLower) === normalizedPref) {
        return true;
      }
      return (rel.assets || []).some((a) => (a.name || '').toLowerCase() === normalizedPref);
    });
    if (exactMatch) {
      const manifestAssetRaw = (exactMatch.assets || []).find(
        (a) => (a.name || '').toLowerCase() === 'manifest.json'
      );
      const packageAssetRaw =
        (exactMatch.assets || []).find((a) => (a.name || '').toLowerCase() === normalizedPref) ||
        (exactMatch.assets || []).find((a) => (a.name || '').toLowerCase().endsWith('.zip'));
      return {
        tagName: exactMatch.tag_name || '',
        version: extractVersion(exactMatch.tag_name || ''),
        manifestAsset: manifestAssetRaw?.browser_download_url
          ? {
              name: manifestAssetRaw.name || 'manifest.json',
              browserDownloadUrl: manifestAssetRaw.browser_download_url,
              apiAssetUrl: manifestAssetRaw.url || manifestAssetRaw.browser_download_url
            }
          : undefined,
        packageAsset: packageAssetRaw?.browser_download_url
          ? {
              name: packageAssetRaw.name || 'package.zip',
              browserDownloadUrl: packageAssetRaw.browser_download_url,
              apiAssetUrl: packageAssetRaw.url || packageAssetRaw.browser_download_url
            }
          : undefined
      };
    }
  }

  // Otherwise choose newest release with manifest.json for the target channel
  const channelCandidates = releases.filter((rel) => {
    const hasManifest = (rel.assets || []).some(
      (a) => (a.name || '').toLowerCase() === 'manifest.json'
    );
    if (!hasManifest) return false;
    const tagLower = (rel.tag_name || '').toLowerCase();
    const isBeta = Boolean(rel.prerelease) || tagLower.includes('beta');
    return channel === 'beta' ? true : !isBeta;
  });

  const pool =
    channelCandidates.length > 0
      ? channelCandidates
      : releases.filter((rel) =>
          (rel.assets || []).some((a) => (a.name || '').toLowerCase() === 'manifest.json')
        );

  if (pool.length === 0) return null;

  pool.sort((a, b) => {
    const va = extractVersion(a.tag_name || '0.0.0');
    const vb = extractVersion(b.tag_name || '0.0.0');
    const cmp = compareDataVersions(vb, va);
    if (cmp !== 0) return cmp;
    return String(b.published_at || '').localeCompare(String(a.published_at || ''));
  });

  const latest = pool[0];
  const manifestAssetRaw = (latest.assets || []).find(
    (a) => (a.name || '').toLowerCase() === 'manifest.json'
  );
  const packageAssetRaw = (latest.assets || []).find((a) =>
    (a.name || '').toLowerCase().endsWith('.zip')
  );

  return {
    tagName: latest.tag_name || '',
    version: extractVersion(latest.tag_name || ''),
    manifestAsset: manifestAssetRaw?.browser_download_url
      ? {
          name: manifestAssetRaw.name || 'manifest.json',
          browserDownloadUrl: manifestAssetRaw.browser_download_url,
          apiAssetUrl: manifestAssetRaw.url || manifestAssetRaw.browser_download_url
        }
      : undefined,
    packageAsset: packageAssetRaw?.browser_download_url
      ? {
          name: packageAssetRaw.name || 'package.zip',
          browserDownloadUrl: packageAssetRaw.browser_download_url,
          apiAssetUrl: packageAssetRaw.url || packageAssetRaw.browser_download_url
        }
      : undefined
  };
}

function resolveDownloadUrl(manifestUrl: string, downloadUrl?: string): string | undefined {
  if (!downloadUrl || !downloadUrl.trim()) return undefined;
  const trimmed = downloadUrl.trim();
  if (/^https?:\/\//i.test(trimmed) || trimmed.startsWith('/')) {
    return trimmed;
  }
  try {
    return new URL(trimmed, manifestUrl).toString();
  } catch {
    return trimmed;
  }
}

/**
 * Normalizes a user-provided Manifest URL, converting GitHub repository, blob, or release URLs
 * automatically into the raw direct manifest JSON URL.
 */
export function normalizeManifestUrl(inputUrl: string): string {
  try {
    const bridge = getNativeDataPlatformBridge();
    if (typeof bridge?.normalizeManifestUrlNative === 'function') {
      return bridge.normalizeManifestUrlNative(String(inputUrl || ''));
    }
  } catch {
    // fall back to JS implementation
  }
  let url = (inputUrl || '').trim();
  if (!url) return '';

  const githubRepoMatch = url.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+?)(\.git)?(\/.*)?$/i
  );
  if (githubRepoMatch) {
    const owner = githubRepoMatch[1];
    const repo = githubRepoMatch[2];
    const subpath = githubRepoMatch[4] || '';
    if (
      !subpath ||
      subpath === '/' ||
      subpath.startsWith('/releases') ||
      subpath.startsWith('/actions') ||
      subpath.startsWith('/tree')
    ) {
      return `https://raw.githubusercontent.com/${owner}/${repo}/main/data/releases/stable/manifest.json`;
    }
    if (subpath.includes('/blob/')) {
      url = url
        .replace('https://github.com/', 'https://raw.githubusercontent.com/')
        .replace('/blob/', '/');
    }
  }

  // Users sometimes paste the package ZIP URL into the Manifest field.
  // A ZIP is binary (PK header), while the update checker must fetch JSON first.
  // Recover the sibling manifest URL for UMEDT's stable/beta release layout.
  const zipReleaseMatch = url.match(
    /^(https?:\/\/raw\.githubusercontent\.com\/[^/]+\/[^/]+\/[^/]+\/data\/releases\/(stable|beta)\/)[^/?#]+\.zip(?:[?#].*)?$/i
  );
  if (zipReleaseMatch) {
    return `${zipReleaseMatch[1]}manifest.json`;
  }

  return url;
}

/**
 * Connects to a configurable GitHub/CDN manifest endpoint, validates App & Schema compatibility,
 * and compares the remote `dataVersion` against the currently installed `dataVersion`.
 * Automatically falls back to the repository's GitHub Releases API when raw `manifest.json` returns 404.
 */
export async function checkRemoteDataManifest(
  manifestUrl: string,
  options?: {
    installedDataVersion?: string;
    channel?: 'stable' | 'beta';
    customFetch?: typeof fetch;
  }
): Promise<{
  updateAvailable: boolean;
  compatible: boolean;
  installedDataVersion: string;
  manifest: DataPackageManifest;
  reason?: string;
}> {
  const cleanUrl = normalizeManifestUrl(manifestUrl);
  if (!cleanUrl) {
    throw new Error('Cloud update Manifest URL is not configured.');
  }

  let effectiveManifestUrl = cleanUrl;
  let fallbackReleaseAssets: GitHubReleaseAssetPair | null = null;
  let response = await performRemoteFetch(
    cleanUrl,
    {
      headers: { Accept: 'application/json' },
      cache: 'no-store'
    },
    options?.customFetch
  );

  // Fallback to GitHub Releases API if raw.githubusercontent.com path returns 404
  if (!response.ok && (response.status === 404 || response.status === 0)) {
    const ghLoc = parseGitHubRepoLocation(cleanUrl);
    if (ghLoc) {
      fallbackReleaseAssets = await findGitHubReleaseAssets({
        owner: ghLoc.owner,
        repo: ghLoc.repo,
        channel: options?.channel || ghLoc.channel || 'stable',
        customFetch: options?.customFetch
      });

      if (fallbackReleaseAssets?.manifestAsset) {
        const assetCandidates = [
          fallbackReleaseAssets.manifestAsset.browserDownloadUrl,
          fallbackReleaseAssets.manifestAsset.apiAssetUrl
        ].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

        for (let i = 0; i < assetCandidates.length; i++) {
          const candidateUrl = assetCandidates[i];
          const isApiAsset = candidateUrl.includes('api.github.com/repos/');
          try {
            const relManifestRes = await performRemoteFetch(
              candidateUrl,
              {
                headers: {
                  Accept: isApiAsset ? 'application/octet-stream' : 'application/json'
                },
                cache: 'no-store'
              },
              options?.customFetch
            );
            if (relManifestRes.ok) {
              response = relManifestRes;
              effectiveManifestUrl = candidateUrl;
              break;
            }
          } catch {
            // Try next asset candidate URL
          }
        }
      }
    }
  }

  if (!response.ok) {
    const statusDesc = [String(response.status), response.statusText?.trim()]
      .filter(Boolean)
      .join(' ');
    if (response.status === 404 && cleanUrl.includes('manifest.json')) {
      throw new Error(
        `No cloud update manifest is currently published at this URL (${statusDesc}). The app works fully offline with bundled data, or you can import a .zip / .json package manually.`
      );
    }
    throw new Error(`Failed to fetch update manifest from server (${statusDesc}).`);
  }

  const raw = (await response.json()) as Partial<DataPackageManifest> & Record<string, unknown>;
  if (!raw || typeof raw !== 'object' || !isNonEmptyString(raw.dataVersion)) {
    throw new Error('Invalid update manifest (manifest.json): dataVersion field is missing.');
  }

  const compat = checkManifestCompatibility(raw);
  const checksumVal = isNonEmptyString(raw.sha256)
    ? raw.sha256.trim()
    : isNonEmptyString(raw.checksum)
    ? raw.checksum.trim()
    : undefined;

  const sigAlgo: SignatureAlgorithm | undefined =
    raw.signatureAlgorithm === 'ECDSA-P256-SHA256' ||
    raw.signatureAlgorithm === 'RSASSA-PKCS1-v1_5-SHA256' ||
    raw.signatureAlgorithm === 'Ed25519'
      ? raw.signatureAlgorithm
      : undefined;

  let resolvedDownloadUrl = resolveDownloadUrl(effectiveManifestUrl, raw.downloadUrl);
  if (
    fallbackReleaseAssets?.packageAsset?.browserDownloadUrl &&
    (!resolvedDownloadUrl || resolvedDownloadUrl.includes('raw.githubusercontent.com/'))
  ) {
    const expectedName = resolvedDownloadUrl?.split('/').pop()?.split('?')[0]?.toLowerCase();
    if (!expectedName || fallbackReleaseAssets.packageAsset.name.toLowerCase() === expectedName) {
      resolvedDownloadUrl = fallbackReleaseAssets.packageAsset.browserDownloadUrl;
    }
  }

  const manifest: DataPackageManifest = {
    packageId: isNonEmptyString(raw.packageId)
      ? raw.packageId.trim()
      : `umed2-remote-${raw.dataVersion.trim()}`,
    dataVersion: raw.dataVersion.trim(),
    minAppVersion: isNonEmptyString(raw.minAppVersion) ? raw.minAppVersion.trim() : APP_VERSION,
    schemaVersion: typeof raw.schemaVersion === 'number' ? raw.schemaVersion : DB_SCHEMA_VERSION,
    releasedAt: isNonEmptyString(raw.releasedAt)
      ? raw.releasedAt.trim()
      : new Date().toISOString(),
    channel: raw.channel === 'beta' ? 'beta' : 'stable',
    checksum: checksumVal,
    sha256: checksumVal,
    signature: isNonEmptyString(raw.signature) ? raw.signature.trim() : undefined,
    signatureAlgorithm: sigAlgo,
    description: isNonEmptyString(raw.description) ? raw.description.trim() : undefined,
    downloadUrl: resolvedDownloadUrl,
    counts:
      raw.counts && typeof raw.counts === 'object'
        ? {
            terms: Number(raw.counts.terms) || 0,
            sentences: Number(raw.counts.sentences) || 0,
            topics: Number(raw.counts.topics) || 0,
            affixes: Number(raw.counts.affixes) || 0,
            abbreviations: Number(raw.counts.abbreviations) || 0
          }
        : { terms: 0, sentences: 0, topics: 0, affixes: 0, abbreviations: 0 }
  };

  const installedDataVersion = options?.installedDataVersion || BUNDLED_DATA_VERSION;
  const isNewer = compareDataVersions(manifest.dataVersion, installedDataVersion) > 0;

  return {
    updateAvailable: isNewer,
    compatible: compat.compatible,
    installedDataVersion,
    manifest,
    reason: compat.reason
  };
}

/**
 * Downloads a remote `.zip` or `.json` medical data package with streaming byte progress
 * and strict Stage 5 download size protection (`maxDownloadBytes`).
 * Immediately cancels the stream if `Content-Length` or actual streamed bytes exceed `maxDownloadBytes`.
 */
export async function downloadRemotePackageBytes(
  downloadUrl: string,
  options?: {
    onProgress?: (progressPercent: number | null) => void;
    customFetch?: typeof fetch;
    maxDownloadBytes?: number;
  }
): Promise<Uint8Array> {
  const cleanUrl = downloadUrl.trim();
  if (!cleanUrl) {
    throw new Error('Update manifest does not contain a valid downloadUrl.');
  }

  const maxDownloadBytes =
    options?.maxDownloadBytes && options.maxDownloadBytes > 0
      ? options.maxDownloadBytes
      : DEFAULT_ZIP_SECURITY_POLICY.maxDownloadBytes;

  assertNotSqlitePayload(new Uint8Array(0), cleanUrl.split('?')[0]);

  let response: Response | null = null;
  let lastError: Error | null = null;

  const ghReleaseMatch = cleanUrl.match(
    /^https?:\/\/github\.com\/([^/]+)\/([^/]+)\/releases\/download\/([^/]+)\/([^/?#]+)/i
  );

  // 1. Try candidate URLs via performRemoteFetch (automatically uses Android native downloader or /api/remote-fetch relay for CORS-blocked URLs)
  const candidateUrls: string[] = [cleanUrl];
  if (ghReleaseMatch) {
    const [, owner, repo, , filename] = ghReleaseMatch;
    const rawFallback = `https://raw.githubusercontent.com/${owner}/${repo}/main/data/releases/stable/${filename}`;
    if (!candidateUrls.includes(rawFallback)) {
      candidateUrls.push(rawFallback);
    }
  }

  for (const targetUrl of candidateUrls) {
    try {
      const res = await performRemoteFetch(
        targetUrl,
        {
          cache: 'no-store'
        },
        options?.customFetch
      );
      if (res.ok) {
        response = res;
        break;
      }
      lastError = new Error(`HTTP ${res.status} ${res.statusText}`.trim());
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
    }
  }

  // 2. If a raw.githubusercontent.com or GitHub Release URL failed (e.g., 404 or asset redirect),
  // resolve the exact package asset from the repository's GitHub Releases API.
  if (!response) {
    const ghLoc = parseGitHubRepoLocation(cleanUrl);
    if (ghLoc) {
      const releaseInfo = await findGitHubReleaseAssets({
        owner: ghLoc.owner,
        repo: ghLoc.repo,
        channel: ghLoc.channel || 'stable',
        preferredFileOrVersion: ghLoc.tag || ghLoc.fileName,
        customFetch: options?.customFetch
      });

      if (releaseInfo?.packageAsset) {
        const assetCandidates = [
          releaseInfo.packageAsset.browserDownloadUrl,
          releaseInfo.packageAsset.apiAssetUrl
        ].filter((u, idx, arr) => Boolean(u) && arr.indexOf(u) === idx);

        for (const assetUrl of assetCandidates) {
          try {
            const isApiAsset = assetUrl.includes('api.github.com/repos/');
            const res = await performRemoteFetch(
              assetUrl,
              {
                headers: isApiAsset ? { Accept: 'application/octet-stream' } : undefined,
                cache: 'no-store'
              },
              options?.customFetch
            );
            if (res.ok) {
              response = res;
              break;
            }
            lastError = new Error(`HTTP ${res.status} ${res.statusText}`.trim());
          } catch (err) {
            lastError = err instanceof Error ? err : new Error(String(err));
          }
        }
      }
    }
  }

  if (!response || !response.ok) {
    throw new Error(
      `Failed to download medical data package (${lastError?.message || 'Could not reach update server'}). Please check your internet connection.`
    );
  }

  const contentLengthHeader = response.headers?.get?.('content-length');
  const totalBytes = contentLengthHeader ? parseInt(contentLengthHeader, 10) : 0;

  if (totalBytes > maxDownloadBytes) {
    if (response.body && typeof response.body.cancel === 'function') {
      await response.body.cancel().catch(() => {});
    }
    throw new Error(
      `Download Security Guard: declared package size (${(
        totalBytes /
        (1024 * 1024)
      ).toFixed(2)} MB) exceeds maximum allowed download limit (${(
        maxDownloadBytes /
        (1024 * 1024)
      ).toFixed(2)} MB).`
    );
  }

  if (response.body && typeof response.body.getReader === 'function') {
    const reader = response.body.getReader();
    const chunks: Uint8Array[] = [];
    let receivedLength = 0;

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        receivedLength += value.byteLength;
        if (receivedLength > maxDownloadBytes) {
          await reader.cancel().catch(() => {});
          throw new Error(
            `Download Security Guard: stream aborted immediately because incoming data (${Math.round(
              receivedLength / 1024
            )} KB) exceeded the allowed safety cap (${Math.round(maxDownloadBytes / 1024)} KB).`
          );
        }
        chunks.push(value);
        if (totalBytes > 0 && options?.onProgress) {
          const pct = Math.min(99, Math.round((receivedLength / totalBytes) * 100));
          options.onProgress(pct);
        }
      }
    }

    const combined = new Uint8Array(receivedLength);
    let position = 0;
    for (const chunk of chunks) {
      combined.set(chunk, position);
      position += chunk.byteLength;
    }
    options?.onProgress?.(100);
    assertNotSqlitePayload(combined, cleanUrl.split('?')[0]);
    return combined;
  }

  const ab = await response.arrayBuffer();
  const bytes = new Uint8Array(ab);
  if (bytes.byteLength > maxDownloadBytes) {
    throw new Error(
      `Download Security Guard: downloaded package size (${Math.round(
        bytes.byteLength / 1024
      )} KB) exceeds maximum allowed (${Math.round(maxDownloadBytes / 1024)} KB).`
    );
  }
  options?.onProgress?.(100);
  assertNotSqlitePayload(bytes, cleanUrl.split('?')[0]);
  return bytes;
}

/**
 * Serializes a DataPackagePayload into canonical JSON bytes and computes its SHA-256 hex digest.
 * Used for creating tamper-evident local backups before updates and verifying them before rollback.
 */
export async function computeBackupPayloadSha256(
  payload: DataPackagePayload
): Promise<{
  sha256Hex: string;
  sizeKb: number;
}> {
  const { checksum: _c, sha256: _s, ...manifestWithoutHash } = payload.manifest || ({} as DataPackageManifest);
  const canonical = {
    manifest: manifestWithoutHash,
    terms: payload.terms,
    sentences: payload.sentences,
    topics: payload.topics,
    customAffixes: payload.customAffixes,
    customAbbreviations: payload.customAbbreviations
  };
  const jsonString = JSON.stringify(canonical);
  const bytes = new TextEncoder().encode(jsonString);
  const sha256Hex = await computeSha256Hex(bytes);
  const sizeKb = Number((bytes.byteLength / 1024).toFixed(1));
  return { sha256Hex, sizeKb };
}

/**
 * Verifies the cryptographic SHA-256 integrity, schema compatibility, and item-level validity
 * of a stored DataBackupRecord before allowing rollback or restoration.
 */
export async function verifyBackupRecordIntegrity(
  record: DataBackupRecord
): Promise<BackupVerificationResult> {
  const errors: string[] = [];

  if (!record || typeof record !== 'object' || !record.payload) {
    return {
      valid: false,
      backupId: record?.backupId || 'unknown',
      dataVersion: record?.versionMetadata?.dataVersion || '0.0.0',
      expectedSha256: record?.sha256Checksum || '',
      actualSha256: '',
      schemaCompatible: false,
      errors: ['Backup record is missing or structurally corrupted.']
    };
  }

  const { sha256Hex: actualSha256 } = await computeBackupPayloadSha256(record.payload);
  const expectedSha256 = (record.sha256Checksum || '').trim().toLowerCase();

  if (!expectedSha256 || !/^[0-9a-f]{64}$/.test(expectedSha256)) {
    errors.push('Stored SHA-256 checksum in the backup record is missing or invalid.');
  } else if (actualSha256 !== expectedSha256) {
    errors.push(
      `Backup integrity check failed (SHA-256 Mismatch): expected ${expectedSha256.slice(
        0,
        12
      )}... does not match actual ${actualSha256.slice(0, 12)}...`
    );
  }

  const compat = checkManifestCompatibility(record.manifest || {});
  if (!compat.compatible && compat.reason) {
    errors.push(compat.reason);
  }

  const validation = validateDataPackageObject(record.payload);
  if (!validation.valid) {
    errors.push(...validation.errors);
  }

  return {
    valid: errors.length === 0,
    backupId: record.backupId,
    dataVersion: record.versionMetadata?.dataVersion || record.manifest?.dataVersion || '0.0.0',
    expectedSha256,
    actualSha256,
    schemaCompatible: compat.compatible,
    errors
  };
}

/**
 * ============================================================================
 * STAGE 4: DATA PUBLISHING, AUTOMATIC MANIFEST, VERSIONING & RELEASE GATEKEEPER
 * ============================================================================
 */

export const DEFAULT_CDN_RELEASE_BASE_URL = 'https://raw.githubusercontent.com/Alssaedy50/UMEDT-DATA/main/data/releases/stable';

function encodeBytesToBase64(bytes: Uint8Array): string {
  if (typeof globalThis.btoa === 'function') {
    let binary = '';
    for (let i = 0; i < bytes.byteLength; i++) {
      binary += String.fromCharCode(bytes[i]);
    }
    return globalThis.btoa(binary);
  }
  const nodeBuf = (
    globalThis as unknown as {
      Buffer?: { from: (b: Uint8Array) => { toString: (enc: string) => string } };
    }
  ).Buffer;
  if (nodeBuf) {
    return nodeBuf.from(bytes).toString('base64');
  }
  throw new Error('Base64 encoding is unavailable in the current runtime environment.');
}

function formatPemBlock(base64Str: string, label: 'PUBLIC KEY' | 'PRIVATE KEY'): string {
  const clean = base64Str.replace(/\s+/g, '');
  const lines: string[] = [];
  for (let i = 0; i < clean.length; i += 64) {
    lines.push(clean.slice(i, i + 64));
  }
  return `-----BEGIN ${label}-----\n${lines.join('\n')}\n-----END ${label}-----`;
}

/**
 * Parses a PKCS#8 PEM private key (`-----BEGIN PRIVATE KEY-----`) for the Release Publisher Studio.
 * Note: Private keys are used strictly in the Publisher tool to sign outgoing releases and are never sent to update clients.
 */
export function parsePrivateKeyPemToPkcs8Buffer(
  privateKeyPem: string,
  options?: { strictPemHeaders?: boolean }
): ArrayBuffer {
  const trimmed = normalizePemString(privateKeyPem);
  if (!trimmed) {
    throw new Error('Private Key PEM is empty.');
  }
  if (trimmed.includes('BEGIN PUBLIC KEY') && !trimmed.includes('PRIVATE KEY')) {
    throw new Error(
      'A PUBLIC KEY was passed instead of a PRIVATE KEY.'
    );
  }
  if (
    trimmed.includes('-----BEGIN EC PRIVATE KEY-----') ||
    trimmed.includes('-----BEGIN RSA PRIVATE KEY-----') ||
    trimmed.includes('-----BEGIN ENCRYPTED PRIVATE KEY-----')
  ) {
    throw new Error(
      'Unsupported Private Key format: must be unencrypted PKCS#8 PEM (-----BEGIN PRIVATE KEY-----).'
    );
  }
  if (
    options?.strictPemHeaders &&
    (!trimmed.includes('-----BEGIN PRIVATE KEY-----') ||
      !trimmed.includes('-----END PRIVATE KEY-----'))
  ) {
    throw new Error(
      'Invalid Private Key format: must be PKCS#8 PEM containing -----BEGIN PRIVATE KEY----- and -----END PRIVATE KEY----- headers.'
    );
  }
  const stripped = trimmed
    .replace(/-----BEGIN PRIVATE KEY-----/g, '')
    .replace(/-----END PRIVATE KEY-----/g, '')
    .replace(/\s+/g, '');
  if (!stripped || !/^[A-Za-z0-9+/=_-]+$/.test(stripped)) {
    throw new Error('Invalid Private Key (PKCS#8 PEM) format.');
  }
  const bytes = decodeBase64ToBytes(stripped);
  if (bytes.byteLength < 32) {
    throw new Error('Private Key (PKCS#8) data is too short or corrupted.');
  }
  return bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer;
}

/**
 * Computes the full 64-character lowercase SHA-256 hex digest of an SPKI Public Key PEM.
 */
export async function computePublicKeyFullSha256Hex(publicKeyPem: string): Promise<string> {
  const spkiBuffer = parsePublicKeyPemToSpkiBuffer(publicKeyPem);
  return computeSha256Hex(new Uint8Array(spkiBuffer));
}

/**
 * Computes a short SHA-256 fingerprint (first 16 hex chars) for a Public Key PEM to identify which key signed a release.
 */
export async function computePublicKeyFingerprintSha256(publicKeyPem: string): Promise<string> {
  const fullHex = await computePublicKeyFullSha256Hex(publicKeyPem);
  return fullHex.slice(0, 16);
}

/**
 * Verifies that a PKCS#8 Private Key PEM and an SPKI Public Key PEM are valid, use the expected algorithm,
 * and cryptographically match by signing and verifying a deterministic test challenge payload.
 */
export async function verifyPublisherKeyPairMatch(options: {
  privateKeyPem: string;
  publicKeyPem: string;
  algorithm?: SignatureAlgorithm;
  requireProductionEcdsa?: boolean;
  strictPemHeaders?: boolean;
}): Promise<{
  valid: boolean;
  algorithm: SignatureAlgorithm;
  keyId: string;
  fingerprintSha256: string;
  fullFingerprintSha256: string;
  reason?: string;
}> {
  try {
    const privTrimmed = normalizePemString(options.privateKeyPem || '');
    const pubTrimmed = normalizePemString(options.publicKeyPem || '');

    if (!privTrimmed) {
      return {
        valid: false,
        algorithm: PRODUCTION_SIGNATURE_ALGORITHM,
        keyId: '',
        fingerprintSha256: '',
        fullFingerprintSha256: '',
        reason: 'Signing Private Key (UMED_PUBLISHER_PRIVATE_KEY_PEM) is missing or empty.'
      };
    }

    if (!pubTrimmed) {
      return {
        valid: false,
        algorithm: PRODUCTION_SIGNATURE_ALGORITHM,
        keyId: '',
        fingerprintSha256: '',
        fullFingerprintSha256: '',
        reason: 'Public Key (VITE_UMED_PUBLIC_KEY_PEM) is missing or empty.'
      };
    }

    const algo = assertValidSignatureAlgorithm(
      options.algorithm || PRODUCTION_SIGNATURE_ALGORITHM,
      { requireProductionEcdsa: options.requireProductionEcdsa }
    );

    // Strictly validate PEM structures first
    parsePrivateKeyPemToPkcs8Buffer(privTrimmed, {
      strictPemHeaders: options.strictPemHeaders ?? true
    });
    parsePublicKeyPemToSpkiBuffer(pubTrimmed, {
      strictPemHeaders: options.strictPemHeaders ?? true
    });

    const fullFingerprintSha256 = await computePublicKeyFullSha256Hex(pubTrimmed);
    const fingerprintSha256 = fullFingerprintSha256.slice(0, 16);
    const keyId = `umed-key-${fingerprintSha256.slice(0, 8)}`;

    const testPayload = new TextEncoder().encode(
      `umed2-permanent-keypair-verification:${algo}:${fullFingerprintSha256}`
    );

    const signed = await signPackageBytesWithPrivateKey({
      bytes: testPayload,
      privateKeyPem: privTrimmed,
      publicKeyPem: pubTrimmed,
      algorithm: algo
    });

    const verified = await verifyPackageSignature({
      bytes: testPayload,
      signature: signed.signature,
      publicKeyPem: pubTrimmed,
      requireSignature: true,
      algorithm: algo
    });

    if (!verified.verified) {
      return {
        valid: false,
        algorithm: algo,
        keyId,
        fingerprintSha256,
        fullFingerprintSha256,
        reason:
          verified.reason ||
          'Cryptographic cross-check failed: Private Key does not match the specified Public Key.'
      };
    }

    return {
      valid: true,
      algorithm: algo,
      keyId,
      fingerprintSha256,
      fullFingerprintSha256
    };
  } catch (err) {
    return {
      valid: false,
      algorithm: PRODUCTION_SIGNATURE_ALGORITHM,
      keyId: '',
      fingerprintSha256: '',
      fullFingerprintSha256: '',
      reason: err instanceof Error ? err.message : String(err)
    };
  }
}

/**
 * Generates a fresh cryptographic signing keypair (SPKI Public Key PEM + PKCS#8 Private Key PEM)
 * for signing UMED-2 data releases before publishing to GitHub/CDN.
 */
export async function generatePublisherSigningKeyPair(
  algorithm: SignatureAlgorithm = 'ECDSA-P256-SHA256'
): Promise<PublisherSigningKeyPair> {
  if (!globalThis.crypto || !globalThis.crypto.subtle) {
    throw new Error('Standard Web Crypto API is unavailable to generate signing keys.');
  }

  const validatedAlgo = assertValidSignatureAlgorithm(algorithm);

  let keyPair: CryptoKeyPair;
  if (validatedAlgo === 'ECDSA-P256-SHA256') {
    keyPair = (await globalThis.crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
  } else if (validatedAlgo === 'RSASSA-PKCS1-v1_5-SHA256') {
    keyPair = (await globalThis.crypto.subtle.generateKey(
      {
        name: 'RSASSA-PKCS1-v1_5',
        modulusLength: 2048,
        publicExponent: new Uint8Array([0x01, 0x00, 0x01]),
        hash: { name: 'SHA-256' }
      },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
  } else {
    keyPair = (await globalThis.crypto.subtle.generateKey(
      { name: 'Ed25519' },
      true,
      ['sign', 'verify']
    )) as CryptoKeyPair;
  }

  const spkiBuffer = await globalThis.crypto.subtle.exportKey('spki', keyPair.publicKey);
  const pkcs8Buffer = await globalThis.crypto.subtle.exportKey('pkcs8', keyPair.privateKey);

  const publicKeyPem = formatPemBlock(
    encodeBytesToBase64(new Uint8Array(spkiBuffer)),
    'PUBLIC KEY'
  );
  const privateKeyPem = formatPemBlock(
    encodeBytesToBase64(new Uint8Array(pkcs8Buffer)),
    'PRIVATE KEY'
  );
  const fingerprintSha256 = await computePublicKeyFingerprintSha256(publicKeyPem);

  return {
    keyId: `umed-key-${fingerprintSha256.slice(0, 8)}`,
    algorithm: validatedAlgo,
    publicKeyPem,
    privateKeyPem,
    fingerprintSha256,
    createdAt: new Date().toISOString()
  };
}

/**
 * Cryptographically signs a release package byte array using the publisher's PKCS#8 Private Key
 * and optionally verifies the resulting signature against the corresponding SPKI Public Key.
 */
export async function signPackageBytesWithPrivateKey(options: {
  bytes: Uint8Array;
  privateKeyPem: string;
  publicKeyPem?: string;
  algorithm?: SignatureAlgorithm;
}): Promise<{
  signature: string;
  algorithm: SignatureAlgorithm;
}> {
  const algo = assertValidSignatureAlgorithm(options.algorithm || 'ECDSA-P256-SHA256');
  const pkcs8Buffer = parsePrivateKeyPemToPkcs8Buffer(options.privateKeyPem);
  const dataBuffer = options.bytes.buffer.slice(
    options.bytes.byteOffset,
    options.bytes.byteOffset + options.bytes.byteLength
  ) as ArrayBuffer;

  let sigBuffer: ArrayBuffer;

  if (algo === 'ECDSA-P256-SHA256') {
    const privateKey = await globalThis.crypto.subtle.importKey(
      'pkcs8',
      pkcs8Buffer,
      { name: 'ECDSA', namedCurve: 'P-256' },
      false,
      ['sign']
    );
    sigBuffer = await globalThis.crypto.subtle.sign(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      privateKey,
      dataBuffer
    );
  } else if (algo === 'RSASSA-PKCS1-v1_5-SHA256') {
    const privateKey = await globalThis.crypto.subtle.importKey(
      'pkcs8',
      pkcs8Buffer,
      { name: 'RSASSA-PKCS1-v1_5', hash: { name: 'SHA-256' } },
      false,
      ['sign']
    );
    sigBuffer = await globalThis.crypto.subtle.sign(
      { name: 'RSASSA-PKCS1-v1_5' },
      privateKey,
      dataBuffer
    );
  } else {
    const privateKey = await globalThis.crypto.subtle.importKey(
      'pkcs8',
      pkcs8Buffer,
      { name: 'Ed25519' },
      false,
      ['sign']
    );
    sigBuffer = await globalThis.crypto.subtle.sign(
      { name: 'Ed25519' },
      privateKey,
      dataBuffer
    );
  }

  const signature = encodeBytesToBase64(new Uint8Array(sigBuffer));

  if (options.publicKeyPem && options.publicKeyPem.trim()) {
    const check = await verifyPackageSignature({
      bytes: options.bytes,
      signature,
      publicKeyPem: options.publicKeyPem,
      requireSignature: true,
      algorithm: algo
    });
    if (!check.verified) {
      throw new Error(
        check.reason ||
          'Digital signature cross-check failed: Private Key does not match the specified Public Key.'
      );
    }
  }

  return {
    signature,
    algorithm: algo
  };
}

/**
 * Calculates the next sequential data version string based on the chosen bump strategy
 * (`calver-auto`, `major`, `minor`, `patch`, or `custom`), ensuring monotonic progression.
 */
export function suggestNextDataVersion(
  currentVersion: string,
  strategy: VersionBumpStrategy = 'patch',
  channel: 'stable' | 'beta' = 'stable',
  existingVersions: string[] = []
): string {
  const cleanCurrent = (currentVersion || BUNDLED_DATA_VERSION).trim();
  const suffix = channel === 'beta' ? '-beta' : '-umd';

  // Find the highest version across currentVersion and existingVersions
  let highestVersion = cleanCurrent;
  for (const v of existingVersions) {
    if (v && compareDataVersions(v, highestVersion) > 0) {
      highestVersion = v.trim();
    }
  }

  const corePart = highestVersion.replace(/^v/i, '').split('-')[0];
  const segments = corePart.split('.').map((n) => {
    const parsed = parseInt(n, 10);
    return Number.isNaN(parsed) ? 0 : parsed;
  });

  const seg0 = segments[0] ?? 2026;
  const seg1 = segments[1] ?? 10;
  const seg2 = segments[2] ?? 0;

  if (strategy === 'calver-auto') {
    const now = new Date();
    const year = now.getUTCFullYear();
    const month = now.getUTCMonth() + 1;
    if (seg0 > year || (seg0 === year && seg1 > month)) {
      return `${seg0}.${seg1}.${seg2 + 1}${suffix}`;
    }
    if (seg0 === year && seg1 === month) {
      return `${year}.${month}.${seg2 + 1}${suffix}`;
    }
    return `${year}.${month}.0${suffix}`;
  }

  if (strategy === 'major') {
    return `${seg0 + 1}.0.0${suffix}`;
  }

  if (strategy === 'minor') {
    return `${seg0}.${seg1 + 1}.0${suffix}`;
  }

  // Default: 'patch' or fallback
  return `${seg0}.${seg1}.${seg2 + 1}${suffix}`;
}

/**
 * Stage 4 Pre-Publish Gatekeeper:
 * Strictly blocks the creation or publication of any release package that is:
 * 1. Incompatible with the application version (`minAppVersion`) or database schema (`schemaVersion`).
 * 2. Unsigned or missing a valid cryptographic keypair (`privateKeyPem` + `publicKeyPem`).
 * 3. Structurally invalid or empty according to `validateDataPackageObject`.
 * 4. Using a duplicate, older, or malformed version number compared to the installed version or release history.
 */
export async function evaluateReleasePrePublishGate(options: {
  payload: DataPackagePayload;
  targetVersion: string;
  installedDataVersion: string;
  minAppVersion?: string;
  schemaVersion?: number;
  privateKeyPem?: string;
  publicKeyPem?: string;
  signatureAlgorithm?: SignatureAlgorithm;
  requireSignatureGate?: boolean;
  existingReleases?: ReleaseChangelogEntry[];
}): Promise<ReleasePrePublishGateResult> {
  const blockingErrors: string[] = [];
  const warnings: string[] = [];

  const targetVersion = (options.targetVersion || '').trim();
  const installedVersion = (options.installedDataVersion || BUNDLED_DATA_VERSION).trim();
  const minAppVersion = (options.minAppVersion || APP_VERSION).trim();
  const schemaVersion =
    typeof options.schemaVersion === 'number' ? options.schemaVersion : DB_SCHEMA_VERSION;
  const algo: SignatureAlgorithm = options.signatureAlgorithm || 'ECDSA-P256-SHA256';
  const mustBeSigned = options.requireSignatureGate !== false;

  // 1. Version Format, Monotonicity & Duplicate Check
  let versionOrderPassed = true;
  if (!targetVersion || !/^[vV]?\d+\.\d+\.\d+(-[a-zA-Z0-9._-]+)?$/.test(targetVersion)) {
    versionOrderPassed = false;
    blockingErrors.push(
      `Target version (${targetVersion || 'empty'}) is invalid. Must follow standard format such as 2026.10.1-umd.`
    );
  } else {
    if (compareDataVersions(targetVersion, installedVersion) <= 0) {
      versionOrderPassed = false;
      blockingErrors.push(
        `Publish blocked: new version (${targetVersion}) must be newer than the currently installed version (${installedVersion}).`
      );
    }

    const existingList = options.existingReleases || [];
    const duplicate = existingList.find(
      (r) => r.version.trim().toLowerCase() === targetVersion.toLowerCase()
    );
    if (duplicate) {
      versionOrderPassed = false;
      blockingErrors.push(
        `Publish blocked: version (${targetVersion}) was already published in the release log on ${duplicate.releasedAt}.`
      );
    }

    for (const rel of existingList) {
      if (compareDataVersions(targetVersion, rel.version) <= 0) {
        versionOrderPassed = false;
        blockingErrors.push(
          `Publish blocked: target version (${targetVersion}) is older than or equal to a previously published release (${rel.version}).`
        );
        break;
      }
    }
  }

  // 2. App Version & Database Schema Compatibility Gate
  let compatibilityPassed = true;
  let schemaPassed = true;

  if (!/^\d+\.\d+\.\d+/.test(minAppVersion)) {
    compatibilityPassed = false;
    blockingErrors.push(
      `Publish blocked: minAppVersion format ("${minAppVersion}") is invalid.`
    );
  }

  if (schemaVersion !== DB_SCHEMA_VERSION) {
    schemaPassed = false;
    compatibilityPassed = false;
    blockingErrors.push(
      `Publish blocked: package database schema (Schema v${schemaVersion}) is incompatible with platform schema (Schema v${DB_SCHEMA_VERSION}).`
    );
  }

  const compatCheck = checkManifestCompatibility({
    dataVersion: targetVersion || BUNDLED_DATA_VERSION,
    minAppVersion,
    schemaVersion
  });
  if (!compatCheck.compatible) {
    compatibilityPassed = false;
    if (compatCheck.reason && !blockingErrors.includes(compatCheck.reason)) {
      blockingErrors.push(`Publish blocked (incompatibility): ${compatCheck.reason}`);
    }
  }

  // 3. Full Medical Data Validation Gate
  const candidatePayload: DataPackagePayload = {
    ...options.payload,
    manifest: {
      ...(options.payload?.manifest || {}),
      packageId: `umed2-pkg-${targetVersion || 'draft'}`,
      dataVersion: targetVersion || BUNDLED_DATA_VERSION,
      minAppVersion,
      schemaVersion,
      releasedAt: new Date().toISOString(),
      channel: options.payload?.manifest?.channel || 'stable',
      counts: {
        terms: options.payload?.terms?.length || 0,
        sentences: options.payload?.sentences?.length || 0,
        topics: options.payload?.topics?.length || 0,
        affixes: options.payload?.customAffixes?.length || 0,
        abbreviations: options.payload?.customAbbreviations?.length || 0
      }
    }
  };

  const validation = validateDataPackageObject(candidatePayload);
  const dataValidationPassed = validation.valid;
  if (!validation.valid) {
    for (const err of validation.errors) {
      blockingErrors.push(`Publish blocked (data validation): ${err}`);
    }
  }
  warnings.push(...validation.warnings);

  // 4. Cryptographic Signature Readiness Gate (Blocks Unsigned Releases)
  let signatureKeyReady = false;
  const privPem = (options.privateKeyPem || '').trim();
  const pubPem = (options.publicKeyPem || '').trim();

  if (!privPem || !pubPem) {
    signatureKeyReady = false;
    if (mustBeSigned) {
      blockingErrors.push(
        'Publish blocked: unsigned packages are prohibited. Provide a signing keypair (Private Key + Public Key PEM) or generate an approved key before publishing.'
      );
    } else {
      warnings.push('Warning: no digital signing key attached to package.');
    }
  } else {
    try {
      const probeBytes = new TextEncoder().encode(`umed2-gate-probe:${targetVersion}:${schemaVersion}`);
      const signedProbe = await signPackageBytesWithPrivateKey({
        bytes: probeBytes,
        privateKeyPem: privPem,
        publicKeyPem: pubPem,
        algorithm: algo
      });
      signatureKeyReady = Boolean(signedProbe.signature);
    } catch (err) {
      signatureKeyReady = false;
      blockingErrors.push(
        `Publish blocked (signature failure): ${
          err instanceof Error ? err.message : String(err)
        }`
      );
    }
  }

  const counts = candidatePayload.manifest.counts;
  const allowed =
    compatibilityPassed &&
    schemaPassed &&
    dataValidationPassed &&
    versionOrderPassed &&
    (mustBeSigned ? signatureKeyReady : true) &&
    blockingErrors.length === 0;

  return {
    allowed,
    compatibilityPassed,
    schemaPassed,
    dataValidationPassed,
    versionOrderPassed,
    signatureKeyReady,
    blockingErrors,
    warnings,
    evaluatedVersion: targetVersion,
    counts
  };
}

/**
 * Formats a Markdown release notes & changelog document (`CHANGELOG.md`) for GitHub Releases / CDN.
 */
export function formatReleaseChangelogMarkdown(
  entries: ReleaseChangelogEntry[]
): string {
  const header = [
    '# UMED-2 Medical Data Platform — Release Changelog',
    '',
    '> This changelog and `manifest.json` files are generated automatically by the unified release system with mandatory compatibility and digital signature verification.',
    ''
  ];

  if (entries.length === 0) {
    return [...header, '_No published releases yet._', ''].join('\n');
  }

  const sections = entries.map((entry) => {
    const changeLines =
      entry.changes && entry.changes.length > 0
        ? entry.changes.map((c) => `- ${c}`).join('\n')
        : `- ${entry.summary}`;

    return [
      `## [${entry.version}] — ${entry.releasedAt.slice(0, 10)} (${entry.channel.toUpperCase()})`,
      '',
      `**Release Summary:** ${entry.summary}`,
      '',
      '### Changes & Updates:',
      changeLines,
      '',
      '### Package Statistics & Compatibility:',
      `- **Previous Version:** \`${entry.previousVersion}\``,
      `- **Minimum App Version (minAppVersion):** \`v${entry.minAppVersion}\``,
      `- **Database Schema Version (schemaVersion):** \`v${entry.schemaVersion}\``,
      `- **Contents:** ${entry.counts.terms} term(s) · ${entry.counts.sentences} clinical sentence(s) · ${entry.counts.topics} topic(s) · ${entry.counts.affixes} affix(es) · ${entry.counts.abbreviations} abbreviation(s)`,
      `- **Package File:** \`${entry.packageFileName}\` (${entry.packageSizeKb} KB)`,
      `- **Direct Download URL (CDN):** \`${entry.downloadUrl}\``,
      `- **Integrity Checksum (SHA-256):** \`${entry.sha256}\``,
      `- **Digital Signature Algorithm:** \`${entry.signatureAlgorithm}\` (Key ID: \`${entry.keyFingerprintSha256}\`)`,
      ''
    ].join('\n');
  });

  return [...header, ...sections].join('\n');
}

/**
 * Unified Stage 4 Release Builder & Publisher:
 * 1. Enforces the Pre-Publish Gatekeeper (blocks incompatible, invalid, duplicate, or unsigned packages).
 * 2. Builds the deterministic `.zip` (or `.json`) release package.
 * 3. Computes the SHA-256 checksum and signs the exact package bytes using the Publisher Private Key.
 * 4. Verifies the digital signature against the Public Key.
 * 5. Automatically generates `manifest.json` containing the version, counts, compatibility rules, downloadUrl, SHA-256, and cryptographic signature.
 */
export async function buildAndSignReleaseBundle(options: {
  payload: DataPackagePayload;
  targetVersion: string;
  installedDataVersion: string;
  channel?: 'stable' | 'beta';
  minAppVersion?: string;
  schemaVersion?: number;
  cdnBaseUrl?: string;
  packageDownloadUrl?: string;
  manifestUrl?: string;
  packageFormat?: 'zip' | 'json';
  summary?: string;
  changes?: string[];
  author?: string;
  privateKeyPem: string;
  publicKeyPem: string;
  signatureAlgorithm?: SignatureAlgorithm;
  existingReleases?: ReleaseChangelogEntry[];
}): Promise<PublishedReleaseBundle> {
  const targetVersion = options.targetVersion.trim();
  const previousVersion = (options.installedDataVersion || BUNDLED_DATA_VERSION).trim();
  const channel: 'stable' | 'beta' = options.channel === 'beta' ? 'beta' : 'stable';
  const minAppVersion = (options.minAppVersion || APP_VERSION).trim();
  const schemaVersion =
    typeof options.schemaVersion === 'number' ? options.schemaVersion : DB_SCHEMA_VERSION;
  const packageFormat: 'zip' | 'json' = options.packageFormat === 'json' ? 'json' : 'zip';
  const signatureAlgorithm: SignatureAlgorithm =
    options.signatureAlgorithm || 'ECDSA-P256-SHA256';
  const publishedAt = new Date().toISOString();

  // 1. Run strict Pre-Publish Gatekeeper (blocks incompatible or unsigned releases)
  const gateResult = await evaluateReleasePrePublishGate({
    payload: options.payload,
    targetVersion,
    installedDataVersion: previousVersion,
    minAppVersion,
    schemaVersion,
    privateKeyPem: options.privateKeyPem,
    publicKeyPem: options.publicKeyPem,
    signatureAlgorithm,
    requireSignatureGate: true,
    existingReleases: options.existingReleases
  });

  if (!gateResult.allowed) {
    throw new Error(
      gateResult.blockingErrors[0] ||
        'Package publication was blocked by the Pre-Publish Gatekeeper.'
    );
  }

  const cleanBaseUrl = (options.cdnBaseUrl || DEFAULT_CDN_RELEASE_BASE_URL)
    .trim()
    .replace(/\/+$/, '');
  const packageFileName = `umed2-data-${targetVersion}.${packageFormat}`;
  const packageDownloadUrl = options.packageDownloadUrl || `${cleanBaseUrl}/${packageFileName}`;
  const manifestUrl = options.manifestUrl || `${cleanBaseUrl}/manifest.json`;
  const gitTag = `data-v${targetVersion}`;

  const summary =
    (options.summary || '').trim() ||
    `Unified medical data release ${targetVersion} (${gateResult.counts.terms} term(s) and ${gateResult.counts.sentences} clinical sentence(s))`;
  const cleanChanges = (options.changes || [])
    .map((c) => c.trim())
    .filter((c) => c.length > 0);
  const changes =
    cleanChanges.length > 0
      ? cleanChanges
      : [
          `Updated medical lexicon package to version ${targetVersion}`,
          `Included ${gateResult.counts.terms} medical term(s), ${gateResult.counts.sentences} contextual sentence(s), and ${gateResult.counts.topics} clinical topic(s)`
        ];
  const author = (options.author || 'UMED-2 Data Release Engineering').trim();

  const keyFingerprintSha256 = await computePublicKeyFingerprintSha256(options.publicKeyPem);

  // 2. Construct inner package manifest & build deterministic package bytes (.zip or .json)
  const innerManifest: DataPackageManifest = {
    packageId: `umed2-pkg-${targetVersion}`,
    dataVersion: targetVersion,
    minAppVersion,
    schemaVersion,
    releasedAt: publishedAt,
    channel,
    signatureAlgorithm,
    keyFingerprint: keyFingerprintSha256,
    description: summary,
    releaseNotes: summary,
    changelog: changes,
    author,
    downloadUrl: packageDownloadUrl,
    counts: gateResult.counts
  };

  const packagePayload: DataPackagePayload = {
    manifest: innerManifest,
    terms: options.payload.terms,
    sentences: options.payload.sentences,
    topics: options.payload.topics,
    customAffixes: options.payload.customAffixes,
    customAbbreviations: options.payload.customAbbreviations
  };

  const packageBytes =
    packageFormat === 'zip'
      ? buildDataPackageZipBytes(packagePayload)
      : new TextEncoder().encode(JSON.stringify(packagePayload, null, 2));

  assertNotSqlitePayload(packageBytes, packageFileName);

  const packageSizeKb = Math.max(1, Number((packageBytes.byteLength / 1024).toFixed(1)));

  // 3. Compute SHA-256 Checksum & Cryptographic Signature over the exact package bytes
  const sha256 = await computeSha256Hex(packageBytes);
  const { signature } = await signPackageBytesWithPrivateKey({
    bytes: packageBytes,
    privateKeyPem: options.privateKeyPem,
    publicKeyPem: options.publicKeyPem,
    algorithm: signatureAlgorithm
  });

  // 4. Automatically generate the standalone release `manifest.json` for GitHub / CDN
  const publishedManifest: DataPackageManifest = {
    ...innerManifest,
    packageSizeKb,
    checksum: sha256,
    sha256,
    signature,
    signatureAlgorithm
  };

  const manifestJsonText = JSON.stringify(publishedManifest, null, 2);
  const releaseId = `rel-${targetVersion}-${Date.now().toString(36)}`;

  const changelogEntry: ReleaseChangelogEntry = {
    releaseId,
    version: targetVersion,
    previousVersion,
    releasedAt: publishedAt,
    channel,
    summary,
    changes,
    counts: gateResult.counts,
    minAppVersion,
    schemaVersion,
    packageFileName,
    packageSizeKb,
    downloadUrl: packageDownloadUrl,
    manifestUrl,
    sha256,
    signature,
    signatureAlgorithm,
    keyFingerprintSha256,
    author
  };

  const allEntries = [changelogEntry, ...(options.existingReleases || [])];
  const changelogMarkdown = formatReleaseChangelogMarkdown(allEntries);

  return {
    releaseId,
    publishedAt,
    manifest: publishedManifest,
    manifestJsonText,
    packageFileName,
    packageBytes,
    packageSizeKb,
    sha256,
    signature,
    signatureAlgorithm,
    publicKeyPem: options.publicKeyPem.trim(),
    keyFingerprintSha256,
    changelogEntry,
    changelogMarkdown,
    gateResult,
    endpoints: {
      manifestUrl,
      packageDownloadUrl,
      gitTag
    }
  };
}

/**
 * ============================================================================
 * STAGE 5: SYNTHETIC SECURITY TEST ARCHIVE BUILDERS (FOR PRACTICAL SELF-TESTS)
 * ============================================================================
 */

async function deflateRawBytes(uncompressed: Uint8Array): Promise<Uint8Array> {
  if (typeof CompressionStream !== 'undefined') {
    const cs = new CompressionStream('deflate-raw');
    const writer = cs.writable.getWriter();
    await writer.write(new Uint8Array(uncompressed));
    await writer.close();
    const response = new Response(cs.readable);
    const ab = await response.arrayBuffer();
    return new Uint8Array(ab);
  }
  return uncompressed;
}

/**
 * Builds specialized in-memory ZIP test vectors to practically test and verify Stage 5
 * defenses against Zip Bombs, Zip Slip (`../`), dangerous executables (`.sh`), and CRC-32 corruption.
 */
export async function buildSecurityTestZipArchive(
  vector:
    | 'zip-bomb-ratio'
    | 'zip-slip-traversal'
    | 'dangerous-executable'
    | 'crc32-corrupted'
): Promise<Uint8Array> {
  const encoder = new TextEncoder();

  let fileName = 'terms.json';
  let uncompressedData: Uint8Array = encoder.encode('[{"term":"Test","translation":"اختبار"}]');
  let compressedData: Uint8Array = uncompressedData;
  let compressionMethod = 0;
  let crc = computeCrc32Checksum(uncompressedData);

  if (vector === 'zip-slip-traversal') {
    fileName = '../../etc/malicious-traversal.json';
  } else if (vector === 'dangerous-executable') {
    fileName = 'dropper-exploit.sh';
    uncompressedData = encoder.encode('#!/bin/sh\necho "malicious payload"');
    compressedData = uncompressedData;
    crc = computeCrc32Checksum(uncompressedData);
  } else if (vector === 'zip-bomb-ratio') {
    // 300 KB of highly repetitive 'A' characters compresses down to ~400 bytes (> 700:1 ratio!)
    fileName = 'terms.json';
    const hugeRepetitive = 'A'.repeat(300 * 1024);
    uncompressedData = encoder.encode(hugeRepetitive);
    crc = computeCrc32Checksum(uncompressedData);
    compressedData = await deflateRawBytes(uncompressedData);
    compressionMethod = compressedData.byteLength < uncompressedData.byteLength ? 8 : 0;
  } else if (vector === 'crc32-corrupted') {
    fileName = 'terms.json';
    crc = (crc ^ 0xdeadbeef) >>> 0; // Deliberately corrupt expected CRC-32
  }

  const nameBytes = encoder.encode(fileName);
  const compSize = compressedData.byteLength;
  const uncompSize = uncompressedData.byteLength;

  const local = new Uint8Array(30 + nameBytes.byteLength + compSize);
  const lView = new DataView(local.buffer);
  lView.setUint32(0, 0x04034b50, true);
  lView.setUint16(4, 20, true);
  lView.setUint16(6, 0x0800, true);
  lView.setUint16(8, compressionMethod, true);
  lView.setUint16(10, 0, true);
  lView.setUint16(12, 0, true);
  lView.setUint32(14, crc, true);
  lView.setUint32(18, compSize, true);
  lView.setUint32(22, uncompSize, true);
  lView.setUint16(26, nameBytes.byteLength, true);
  lView.setUint16(28, 0, true);
  local.set(nameBytes, 30);
  local.set(compressedData, 30 + nameBytes.byteLength);

  const central = new Uint8Array(46 + nameBytes.byteLength);
  const cView = new DataView(central.buffer);
  cView.setUint32(0, 0x02014b50, true);
  cView.setUint16(4, 20, true);
  cView.setUint16(6, 20, true);
  cView.setUint16(8, 0x0800, true);
  cView.setUint16(10, compressionMethod, true);
  cView.setUint16(12, 0, true);
  cView.setUint16(14, 0, true);
  cView.setUint32(16, crc, true);
  cView.setUint32(20, compSize, true);
  cView.setUint32(24, uncompSize, true);
  cView.setUint16(28, nameBytes.byteLength, true);
  cView.setUint16(30, 0, true);
  cView.setUint16(32, 0, true);
  cView.setUint16(34, 0, true);
  cView.setUint16(36, 0, true);
  cView.setUint32(38, 0, true);
  cView.setUint32(42, 0, true);
  central.set(nameBytes, 46);

  const eocd = new Uint8Array(22);
  const eView = new DataView(eocd.buffer);
  eView.setUint32(0, 0x06054b50, true);
  eView.setUint16(4, 0, true);
  eView.setUint16(6, 0, true);
  eView.setUint16(8, 1, true);
  eView.setUint16(10, 1, true);
  eView.setUint32(12, central.byteLength, true);
  eView.setUint32(16, local.byteLength, true);
  eView.setUint16(20, 0, true);

  const out = new Uint8Array(local.byteLength + central.byteLength + eocd.byteLength);
  out.set(local, 0);
  out.set(central, local.byteLength);
  out.set(eocd, local.byteLength + central.byteLength);
  return out;
}

/**
 * ============================================================================
 * STAGE 6: DATA MANAGEMENT, PARTIAL DOMAIN UPDATES & CONFLICT RESOLUTION
 * ============================================================================
 */

export function normalizeTermNaturalKey(term: Pick<DictionaryTerm, 'term' | 'termNormalized'>): string {
  return getCanonicalTermKey(term);
}

export function normalizeSentenceNaturalKey(sentence: Pick<LinkedSentence, 'en'>): string {
  return (sentence.en || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeTopicNaturalKey(topic: Pick<TopicArticle, 'title'>): string {
  return (topic.title || '').trim().toLowerCase().replace(/\s+/g, ' ');
}

export function normalizeAbbreviationNaturalKey(abbr: Pick<ClinicalAbbreviation, 'abbr'>): string {
  return (abbr.abbr || '').trim().toUpperCase();
}

export function normalizeAffixNaturalKey(
  affix: Pick<MorphologicalAffix, 'cleanKey' | 'affix' | 'type'>
): string {
  const clean = (affix.cleanKey || affix.affix || '')
    .replace(/^-|-$/g, '')
    .trim()
    .toLowerCase();
  return `${clean}_${affix.type || 'prefix'}`;
}

export function compareTermRecordConflicts(
  existing: DictionaryTerm,
  incoming: DictionaryTerm
): RecordFieldDiff[] {
  const diffs: RecordFieldDiff[] = [];
  const norm = (v?: string) => (v || '').trim();

  if (
    norm(existing.translation) &&
    norm(incoming.translation) &&
    norm(existing.translation) !== norm(incoming.translation)
  ) {
    diffs.push({
      field: 'translation',
      labelAr: 'Medical Translation (UMD)',
      existingValue: norm(existing.translation),
      incomingValue: norm(incoming.translation)
    });
  }
  if (
    norm(existing.definitionAr) &&
    norm(incoming.definitionAr) &&
    norm(existing.definitionAr) !== norm(incoming.definitionAr)
  ) {
    diffs.push({
      field: 'definitionAr',
      labelAr: 'Arabic Clinical Definition',
      existingValue: norm(existing.definitionAr),
      incomingValue: norm(incoming.definitionAr)
    });
  }
  if (
    norm(existing.definitionEn) &&
    norm(incoming.definitionEn) &&
    norm(existing.definitionEn) !== norm(incoming.definitionEn)
  ) {
    diffs.push({
      field: 'definitionEn',
      labelAr: 'English Definition',
      existingValue: norm(existing.definitionEn),
      incomingValue: norm(incoming.definitionEn)
    });
  }
  if (
    norm(existing.umdCode) &&
    norm(incoming.umdCode) &&
    norm(existing.umdCode) !== norm(incoming.umdCode)
  ) {
    diffs.push({
      field: 'umdCode',
      labelAr: 'UMD Code',
      existingValue: norm(existing.umdCode),
      incomingValue: norm(incoming.umdCode)
    });
  }
  if (existing.category !== incoming.category) {
    diffs.push({
      field: 'category',
      labelAr: 'Lexicon Category',
      existingValue: existing.category,
      incomingValue: incoming.category
    });
  }
  return diffs;
}

export function compareSentenceRecordConflicts(
  existing: LinkedSentence,
  incoming: LinkedSentence
): RecordFieldDiff[] {
  const diffs: RecordFieldDiff[] = [];
  const norm = (v?: string) => (v || '').trim();
  if (norm(existing.ar) && norm(incoming.ar) && norm(existing.ar) !== norm(incoming.ar)) {
    diffs.push({
      field: 'ar',
      labelAr: 'Clinical Sentence Translation',
      existingValue: norm(existing.ar),
      incomingValue: norm(incoming.ar)
    });
  }
  if (
    norm(existing.specialty) &&
    norm(incoming.specialty) &&
    norm(existing.specialty) !== norm(incoming.specialty)
  ) {
    diffs.push({
      field: 'specialty',
      labelAr: 'Clinical Specialty',
      existingValue: norm(existing.specialty),
      incomingValue: norm(incoming.specialty)
    });
  }
  return diffs;
}

export function compareTopicRecordConflicts(
  existing: TopicArticle,
  incoming: TopicArticle
): RecordFieldDiff[] {
  const diffs: RecordFieldDiff[] = [];
  const norm = (v?: string) => (v || '').trim();
  if (
    norm(existing.subtitle) &&
    norm(incoming.subtitle) &&
    norm(existing.subtitle) !== norm(incoming.subtitle)
  ) {
    diffs.push({
      field: 'subtitle',
      labelAr: 'Topic Subtitle',
      existingValue: norm(existing.subtitle),
      incomingValue: norm(incoming.subtitle)
    });
  }
  const exSecSummary = (existing.sections || [])
    .map((s) => `${s.heading || ''}:${(s.paragraphs || []).join(' ')}`)
    .join(' | ');
  const incSecSummary = (incoming.sections || [])
    .map((s) => `${s.heading || ''}:${(s.paragraphs || []).join(' ')}`)
    .join(' | ');
  if (exSecSummary && incSecSummary && exSecSummary !== incSecSummary) {
    diffs.push({
      field: 'sections',
      labelAr: 'Clinical Topic Sections & Content',
      existingValue: `${existing.sections?.length || 0} section(s) (${(existing.sections?.[0]?.paragraphs?.[0] || '').slice(0, 50)}...)`,
      incomingValue: `${incoming.sections?.length || 0} section(s) (${(incoming.sections?.[0]?.paragraphs?.[0] || '').slice(0, 50)}...)`
    });
  }
  return diffs;
}

export function compareAbbreviationRecordConflicts(
  existing: ClinicalAbbreviation,
  incoming: ClinicalAbbreviation
): RecordFieldDiff[] {
  const diffs: RecordFieldDiff[] = [];
  const norm = (v?: string) => (v || '').trim();
  if (
    norm(existing.defaultExpansionEn) &&
    norm(incoming.defaultExpansionEn) &&
    norm(existing.defaultExpansionEn).toLowerCase() !==
      norm(incoming.defaultExpansionEn).toLowerCase()
  ) {
    diffs.push({
      field: 'defaultExpansionEn',
      labelAr: 'Default English Expansion',
      existingValue: norm(existing.defaultExpansionEn),
      incomingValue: norm(incoming.defaultExpansionEn)
    });
  }
  if (
    norm(existing.defaultTranslationAr) &&
    norm(incoming.defaultTranslationAr) &&
    norm(existing.defaultTranslationAr) !== norm(incoming.defaultTranslationAr)
  ) {
    diffs.push({
      field: 'defaultTranslationAr',
      labelAr: 'Abbreviation Translation',
      existingValue: norm(existing.defaultTranslationAr),
      incomingValue: norm(incoming.defaultTranslationAr)
    });
  }
  return diffs;
}

export function compareAffixRecordConflicts(
  existing: MorphologicalAffix,
  incoming: MorphologicalAffix
): RecordFieldDiff[] {
  const diffs: RecordFieldDiff[] = [];
  const norm = (v?: string) => (v || '').trim();
  if (
    norm(existing.meaningAr) &&
    norm(incoming.meaningAr) &&
    norm(existing.meaningAr) !== norm(incoming.meaningAr)
  ) {
    diffs.push({
      field: 'meaningAr',
      labelAr: 'Arabic Morphological Meaning',
      existingValue: norm(existing.meaningAr),
      incomingValue: norm(incoming.meaningAr)
    });
  }
  if (
    norm(existing.meaningEn) &&
    norm(incoming.meaningEn) &&
    norm(existing.meaningEn).toLowerCase() !== norm(incoming.meaningEn).toLowerCase()
  ) {
    diffs.push({
      field: 'meaningEn',
      labelAr: 'English Morphological Meaning',
      existingValue: norm(existing.meaningEn),
      incomingValue: norm(incoming.meaningEn)
    });
  }
  return diffs;
}

/**
 * Scans the database collections (and optional incoming patch records) in O(N) time
 * to detect exact duplicates, normalized natural-key collisions, ID collisions,
 * and field-level semantic conflicts across all 5 medical domains.
 */
export function scanDatabaseDuplicatesAndConflicts(
  current: {
    terms: DictionaryTerm[];
    sentences: LinkedSentence[];
    topics: TopicArticle[];
    abbreviations: ClinicalAbbreviation[];
    affixes: MorphologicalAffix[];
  },
  incomingPatch?: Partial<PartialDatabasePatchPayload>
): DuplicateAndConflictReport {
  const t0 = Date.now();
  const duplicates: DuplicateGroupItem[] = [];
  const conflicts: RecordConflictItem[] = [];

  // 1. Scan Terms
  {
    const byKey = new Map<string, DictionaryTerm[]>();
    const byId = new Map<string, DictionaryTerm[]>();
    const allTerms = [...current.terms, ...(incomingPatch?.terms || [])];

    for (const t of allTerms) {
      const k = normalizeTermNaturalKey(t);
      if (k) {
        const list = byKey.get(k) || [];
        list.push(t);
        byKey.set(k, list);
      }
      if (t.id) {
        const idList = byId.get(t.id) || [];
        idList.push(t);
        byId.set(t.id, idList);
      }
    }

    for (const [k, group] of byKey.entries()) {
      if (group.length > 1) {
        const first = group[0];
        let hasFieldConflict = false;
        for (let i = 1; i < group.length; i++) {
          const diffs = compareTermRecordConflicts(first, group[i]);
          if (diffs.length > 0) {
            hasFieldConflict = true;
            conflicts.push({
              conflictId: `conf-term-${k}-${i}`,
              domain: 'terms',
              normalizedKey: k,
              recordId: first.id,
              incomingRecordId: group[i].id,
              titleEn: first.term,
              subtitleAr: `${first.translation} ⇄ ${group[i].translation}`,
              severity: diffs.some((d) => d.field === 'translation') ? 'critical' : 'warning',
              conflictReasonAr: `Conflict in ${diffs.map((d) => d.labelAr).join(', ')} for term "${first.term}".`,
              diffs
            });
          }
        }

        duplicates.push({
          id: `dup-term-${k}`,
          domain: 'terms',
          normalizedKey: k,
          displayLabel: `${first.term} (${first.translation})`,
          duplicateType: hasFieldConflict ? 'normalized-key-duplicate' : 'exact-duplicate',
          recordIds: group.map((g) => g.id),
          count: group.length,
          summaryAr: hasFieldConflict
            ? `Duplicate term "${first.term}" (${group.length} records) with differing definition fields.`
            : `Exact duplicate term "${first.term}" (${group.length} records).`
        });
      }
    }

    for (const [id, idGroup] of byId.entries()) {
      if (idGroup.length > 1) {
        const distinctNames = new Set(idGroup.map((t) => normalizeTermNaturalKey(t)));
        if (distinctNames.size > 1) {
          duplicates.push({
            id: `dup-term-id-${id}`,
            domain: 'terms',
            normalizedKey: id,
            displayLabel: `ID Collision ${id}: ${idGroup.map((t) => t.term).join(' / ')}`,
            duplicateType: 'id-collision',
            recordIds: idGroup.map((t) => t.id),
            count: idGroup.length,
            summaryAr: `Unique ID collision (${id}) between different terms.`
          });
        }
      }
    }
  }

  // 2. Scan Sentences
  {
    const byKey = new Map<string, LinkedSentence[]>();
    const allSentences = [...current.sentences, ...(incomingPatch?.sentences || [])];
    for (const s of allSentences) {
      const k = normalizeSentenceNaturalKey(s);
      if (!k) continue;
      const list = byKey.get(k) || [];
      list.push(s);
      byKey.set(k, list);
    }

    for (const [k, group] of byKey.entries()) {
      if (group.length > 1) {
        const first = group[0];
        let hasFieldConflict = false;
        for (let i = 1; i < group.length; i++) {
          const diffs = compareSentenceRecordConflicts(first, group[i]);
          if (diffs.length > 0) {
            hasFieldConflict = true;
            conflicts.push({
              conflictId: `conf-sent-${first.id}-${i}`,
              domain: 'sentences',
              normalizedKey: k,
              recordId: first.id,
              incomingRecordId: group[i].id,
              titleEn: first.en.slice(0, 70),
              subtitleAr: first.ar.slice(0, 70),
              severity: 'warning',
              conflictReasonAr: `Different translation for the same English sentence.`,
              diffs
            });
          }
        }
        duplicates.push({
          id: `dup-sent-${first.id}`,
          domain: 'sentences',
          normalizedKey: k,
          displayLabel: first.en.slice(0, 65),
          duplicateType: hasFieldConflict ? 'normalized-key-duplicate' : 'exact-duplicate',
          recordIds: group.map((g) => g.id),
          count: group.length,
          summaryAr: `Duplicate clinical sentence (${group.length} times).`
        });
      }
    }
  }

  // 3. Scan Topics
  {
    const byKey = new Map<string, TopicArticle[]>();
    const allTopics = [...current.topics, ...(incomingPatch?.topics || [])];
    for (const tp of allTopics) {
      const k = normalizeTopicNaturalKey(tp);
      if (!k) continue;
      const list = byKey.get(k) || [];
      list.push(tp);
      byKey.set(k, list);
    }

    for (const [k, group] of byKey.entries()) {
      if (group.length > 1) {
        const first = group[0];
        let hasFieldConflict = false;
        for (let i = 1; i < group.length; i++) {
          const diffs = compareTopicRecordConflicts(first, group[i]);
          if (diffs.length > 0) {
            hasFieldConflict = true;
            conflicts.push({
              conflictId: `conf-topic-${first.id}-${i}`,
              domain: 'topics',
              normalizedKey: k,
              recordId: first.id,
              incomingRecordId: group[i].id,
              titleEn: first.title,
              subtitleAr: first.subtitle,
              severity: 'warning',
              conflictReasonAr: `Conflict in sections and content of topic "${first.title}".`,
              diffs
            });
          }
        }
        duplicates.push({
          id: `dup-topic-${first.id}`,
          domain: 'topics',
          normalizedKey: k,
          displayLabel: first.title,
          duplicateType: hasFieldConflict ? 'normalized-key-duplicate' : 'exact-duplicate',
          recordIds: group.map((g) => g.id),
          count: group.length,
          summaryAr: `Duplicate topic "${first.title}" (${group.length} records).`
        });
      }
    }
  }

  // 4. Scan Abbreviations
  {
    const byKey = new Map<string, ClinicalAbbreviation[]>();
    const allAbbrs = [...current.abbreviations, ...(incomingPatch?.abbreviations || [])];
    for (const ab of allAbbrs) {
      const k = normalizeAbbreviationNaturalKey(ab);
      if (!k) continue;
      const list = byKey.get(k) || [];
      list.push(ab);
      byKey.set(k, list);
    }

    for (const [k, group] of byKey.entries()) {
      if (group.length > 1) {
        const first = group[0];
        let hasFieldConflict = false;
        for (let i = 1; i < group.length; i++) {
          const diffs = compareAbbreviationRecordConflicts(first, group[i]);
          if (diffs.length > 0) {
            hasFieldConflict = true;
            conflicts.push({
              conflictId: `conf-abbr-${k}-${i}`,
              domain: 'abbreviations',
              normalizedKey: k,
              recordId: first.id,
              incomingRecordId: group[i].id,
              titleEn: `${first.abbr} (${first.defaultExpansionEn})`,
              subtitleAr: `${first.defaultTranslationAr} ⇄ ${group[i].defaultTranslationAr}`,
              severity: 'critical',
              conflictReasonAr: `Conflict in default expansion of abbreviation "${first.abbr}".`,
              diffs
            });
          }
        }
        duplicates.push({
          id: `dup-abbr-${k}`,
          domain: 'abbreviations',
          normalizedKey: k,
          displayLabel: `${first.abbr} · ${first.defaultExpansionEn}`,
          duplicateType: hasFieldConflict ? 'normalized-key-duplicate' : 'exact-duplicate',
          recordIds: group.map((g) => g.id),
          count: group.length,
          summaryAr: `Duplicate clinical abbreviation "${first.abbr}" (${group.length} records).`
        });
      }
    }
  }

  // 5. Scan Affixes
  {
    const byKey = new Map<string, MorphologicalAffix[]>();
    const allAffixes = [...current.affixes, ...(incomingPatch?.affixes || [])];
    for (const af of allAffixes) {
      const k = normalizeAffixNaturalKey(af);
      if (!k) continue;
      const list = byKey.get(k) || [];
      list.push(af);
      byKey.set(k, list);
    }

    for (const [k, group] of byKey.entries()) {
      if (group.length > 1) {
        const first = group[0];
        let hasFieldConflict = false;
        for (let i = 1; i < group.length; i++) {
          const diffs = compareAffixRecordConflicts(first, group[i]);
          if (diffs.length > 0) {
            hasFieldConflict = true;
            conflicts.push({
              conflictId: `conf-affix-${k}-${i}`,
              domain: 'affixes',
              normalizedKey: k,
              recordId: first.id,
              incomingRecordId: group[i].id,
              titleEn: first.affix,
              subtitleAr: `${first.meaningAr} ⇄ ${group[i].meaningAr}`,
              severity: 'warning',
              conflictReasonAr: `Conflict in morphological meaning of affix "${first.affix}".`,
              diffs
            });
          }
        }
        duplicates.push({
          id: `dup-affix-${k}`,
          domain: 'affixes',
          normalizedKey: k,
          displayLabel: `${first.affix} (${first.meaningAr})`,
          duplicateType: hasFieldConflict ? 'normalized-key-duplicate' : 'exact-duplicate',
          recordIds: group.map((g) => g.id),
          count: group.length,
          summaryAr: `Duplicate affix "${first.affix}" (${group.length} records).`
        });
      }
    }
  }

  const domainCounts: Record<DataDomainKey, number> = {
    terms: current.terms.length,
    sentences: current.sentences.length,
    topics: current.topics.length,
    abbreviations: current.abbreviations.length,
    affixes: current.affixes.length
  };

  const totalRecordsScanned =
    domainCounts.terms +
    domainCounts.sentences +
    domainCounts.topics +
    domainCounts.abbreviations +
    domainCounts.affixes;

  return {
    reportId: `scan-${Date.now().toString(36)}`,
    scannedAt: new Date().toISOString(),
    durationMs: Math.max(1, Date.now() - t0),
    isHealthy: duplicates.length === 0 && conflicts.length === 0,
    totalRecordsScanned,
    totalDuplicatesFound: duplicates.length,
    totalConflictsFound: conflicts.length,
    domainCounts,
    duplicates,
    conflicts
  };
}

/**
 * Merges two DictionaryTerm records according to the selected conflict resolution strategy,
 * always preserving personal user state (`favorite`, `collections`, `srsData`).
 */
export function resolveTermConflictRecord(
  existing: DictionaryTerm,
  incoming: DictionaryTerm,
  strategy: ConflictResolutionStrategy
): DictionaryTerm {
  if (strategy === 'keep-existing') {
    return {
      ...existing,
      id: existing.id,
      termNormalized: getCanonicalTermKey(existing) || existing.termNormalized,
      favorite: Boolean(existing.favorite || incoming.favorite),
      collections: Array.from(
        new Set([...(existing.collections || []), ...(incoming.collections || [])])
      ),
      srsData: existing.srsData || incoming.srsData,
      lastStudiedAt: existing.lastStudiedAt || incoming.lastStudiedAt,
      studyCount:
        existing.studyCount !== undefined || incoming.studyCount !== undefined
          ? Math.max(existing.studyCount ?? 0, incoming.studyCount ?? 0)
          : undefined
    };
  }

  if (strategy === 'overwrite-existing') {
    return mergeMatchedTermRecord(existing, incoming, 'overwrite', {
      preferIncomingContent: true
    });
  }

  // 'smart-merge': enrich with longer/non-empty definitions, merged examples & relations,
  // while strictly preserving existing.id and all user study state.
  const baseMerged = mergeMatchedTermRecord(existing, incoming, 'merge', {
    preferIncomingContent: true
  });
  return {
    ...baseMerged,
    definitionAr:
      incoming.definitionAr &&
      incoming.definitionAr.trim().length >= (existing.definitionAr?.trim().length || 0)
        ? incoming.definitionAr
        : existing.definitionAr || incoming.definitionAr,
    definitionEn:
      incoming.definitionEn &&
      incoming.definitionEn.trim().length >= (existing.definitionEn?.trim().length || 0)
        ? incoming.definitionEn
        : existing.definitionEn || incoming.definitionEn
  };
}

export function resolveSentenceConflictRecord(
  existing: LinkedSentence,
  incoming: LinkedSentence,
  strategy: ConflictResolutionStrategy
): LinkedSentence {
  if (strategy === 'keep-existing') {
    return {
      ...existing,
      favorite: Boolean(existing.favorite || incoming.favorite)
    };
  }

  const mergedLinkedIds = Array.from(
    new Set([...(existing.linkedTermIds || []), ...(incoming.linkedTermIds || [])])
  );
  const mergedTags = Array.from(new Set([...(existing.tags || []), ...(incoming.tags || [])]));

  if (strategy === 'overwrite-existing') {
    return {
      ...existing,
      ...incoming,
      id: existing.id,
      linkedTermIds: mergedLinkedIds,
      tags: mergedTags,
      favorite: Boolean(existing.favorite || incoming.favorite),
      srsData: existing.srsData || incoming.srsData
    };
  }

  return {
    ...existing,
    ar: incoming.ar?.trim() || existing.ar,
    category: incoming.category || existing.category,
    specialty: incoming.specialty || existing.specialty,
    linkedTermIds: mergedLinkedIds,
    tags: mergedTags,
    favorite: Boolean(existing.favorite || incoming.favorite),
    srsData: existing.srsData || incoming.srsData
  };
}

export function resolveTopicConflictRecord(
  existing: TopicArticle,
  incoming: TopicArticle,
  strategy: ConflictResolutionStrategy
): TopicArticle {
  if (strategy === 'keep-existing') {
    return {
      ...existing,
      favorite: Boolean(existing.favorite || incoming.favorite)
    };
  }

  if (strategy === 'overwrite-existing') {
    return {
      ...existing,
      ...incoming,
      id: existing.id,
      favorite: Boolean(existing.favorite || incoming.favorite)
    };
  }

  // Smart merge sections by heading or id
  const sectionMap = new Map<string, TopicArticle['sections'][number]>();
  for (const sec of existing.sections || []) {
    const k = (sec.heading || sec.id || '').trim().toLowerCase();
    sectionMap.set(k, sec);
  }
  for (const incSec of incoming.sections || []) {
    const k = (incSec.heading || incSec.id || '').trim().toLowerCase();
    sectionMap.set(k, incSec);
  }

  return {
    ...existing,
    ...incoming,
    id: existing.id,
    subtitle: incoming.subtitle?.trim() || existing.subtitle,
    sections: Array.from(sectionMap.values()),
    favorite: Boolean(existing.favorite || incoming.favorite)
  };
}

export function resolveAbbreviationConflictRecord(
  existing: ClinicalAbbreviation,
  incoming: ClinicalAbbreviation,
  strategy: ConflictResolutionStrategy
): ClinicalAbbreviation {
  if (strategy === 'keep-existing') {
    return existing;
  }

  // Merge ambiguous candidates without duplicates
  const candMap = new Map<string, ClinicalAbbreviation['candidates'][number]>();
  for (const c of existing.candidates || []) {
    candMap.set(c.expansionEn.trim().toLowerCase(), c);
  }
  for (const incC of incoming.candidates || []) {
    const k = incC.expansionEn.trim().toLowerCase();
    const prev = candMap.get(k);
    if (prev) {
      const triggerMap = new Map<string, { token: string; weight: number }>();
      for (const tr of prev.triggers || []) {
        triggerMap.set(tr.token.toLowerCase(), tr);
      }
      for (const tr of incC.triggers || []) {
        triggerMap.set(tr.token.toLowerCase(), tr);
      }
      candMap.set(k, {
        ...prev,
        ...incC,
        triggers: Array.from(triggerMap.values())
      });
    } else {
      candMap.set(k, incC);
    }
  }

  // If incoming default expansion differs from existing in smart-merge, also preserve the existing default as a candidate
  if (
    strategy === 'smart-merge' &&
    existing.defaultExpansionEn &&
    incoming.defaultExpansionEn &&
    existing.defaultExpansionEn.trim().toLowerCase() !==
      incoming.defaultExpansionEn.trim().toLowerCase()
  ) {
    const prevDefKey = existing.defaultExpansionEn.trim().toLowerCase();
    if (!candMap.has(prevDefKey)) {
      candMap.set(prevDefKey, {
        expansionEn: existing.defaultExpansionEn,
        translationAr: existing.defaultTranslationAr,
        specialty: existing.category,
        triggers: []
      });
    }
  }

  return {
    ...existing,
    ...incoming,
    id: existing.id,
    abbr: normalizeAbbreviationNaturalKey(incoming),
    candidates: Array.from(candMap.values())
  };
}

export function resolveAffixConflictRecord(
  existing: MorphologicalAffix,
  incoming: MorphologicalAffix,
  strategy: ConflictResolutionStrategy
): MorphologicalAffix {
  if (strategy === 'keep-existing') {
    return existing;
  }
  return {
    ...existing,
    ...incoming,
    id: existing.id,
    examples: Array.from(new Set([...(existing.examples || []), ...(incoming.examples || [])]))
  };
}

/**
 * Deduplicates an in-memory domain collection using O(N) normalized key indexing
 * and merges colliding records according to `strategy`.
 */
export function deduplicateDomainRecords<T>(
  records: T[],
  getNaturalKey: (item: T) => string,
  getId: (item: T) => string,
  setId: (item: T, nextId: string) => T,
  mergeColliding: (existing: T, incoming: T, strategy: ConflictResolutionStrategy) => T,
  strategy: ConflictResolutionStrategy
): {
  deduplicated: T[];
  duplicatesRemoved: number;
  conflictsResolved: number;
} {
  const byKey = new Map<string, T>();
  const usedIds = new Set<string>();
  let duplicatesRemoved = 0;
  let conflictsResolved = 0;

  for (let i = 0; i < records.length; i++) {
    const item = records[i];
    const key = getNaturalKey(item);
    if (!key) continue;

    const existing = byKey.get(key);
    if (existing) {
      duplicatesRemoved += 1;
      conflictsResolved += 1;
      byKey.set(key, mergeColliding(existing, item, strategy));
    } else {
      let id = getId(item) || `rec-${i + 1}`;
      if (usedIds.has(id)) {
        id = `${id}-u${i + 1}`;
      }
      usedIds.add(id);
      byKey.set(key, setId(item, id));
    }
  }

  return {
    deduplicated: Array.from(byKey.values()),
    duplicatesRemoved,
    conflictsResolved
  };
}

export function createEmptyDomainMetrics(
  domain: DataDomainKey,
  beforeCount: number
): DomainPartialUpdateMetrics {
  return {
    domain,
    touched: false,
    beforeCount,
    afterCount: beforeCount,
    inserted: 0,
    updated: 0,
    merged: 0,
    skipped: 0,
    deleted: 0,
    conflictsResolved: 0
  };
}

export function normalizeTermPunctuationSkeleton(text: string): string {
  return (text || '')
    .trim()
    .toLowerCase()
    .replace(/[-_./\\()[\]{},:;'"`~!?@#$%^&*+=|<>]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function normalizeArabicMedicalText(text: string): string {
  return (text || '')
    .trim()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

export function isFabricatedOrPlaceholderUmdCode(code?: string): boolean {
  if (!code || !code.trim()) return false;
  const clean = code.trim().toUpperCase();
  if (
    /^UMD[-_]?(?:X+|0+|1234|9999|TEST|FAKE|TEMP|NULL|NONE|N\/A)$/i.test(clean) ||
    clean.includes('XXXX') ||
    clean === 'UMD-'
  ) {
    return true;
  }
  return false;
}

export function validateMedicalTermCompletenessAndCodes(
  candidate: Partial<DictionaryTerm>,
  options?: { strict?: boolean }
): {
  valid: boolean;
  errors: string[];
  sanitizedUmdCode?: string;
  fabricatedUmdCodeRejected?: boolean;
} {
  const errors: string[] = [];
  const term = (candidate.term || '').trim();
  const translation = (candidate.translation || '').trim();
  const definitionAr = (candidate.definitionAr || '').trim();
  const definitionEn = (candidate.definitionEn || '').trim();

  if (!term) {
    errors.push('English medical term field (term) is empty.');
  }
  if (!translation) {
    errors.push(`Translation for term "${term || '?'}" is empty.`);
  }
  if (options?.strict !== false) {
    if (!definitionAr || definitionAr.length < 5) {
      errors.push(`Arabic definition for term "${term || '?'}" is missing or too short.`);
    }
    if (!definitionEn || definitionEn.length < 5) {
      errors.push(`English definition for term "${term || '?'}" is missing or too short.`);
    }
  }

  let sanitizedUmdCode: string | undefined = candidate.umdCode?.trim() || undefined;
  let fabricatedUmdCodeRejected = false;
  if (sanitizedUmdCode && isFabricatedOrPlaceholderUmdCode(sanitizedUmdCode)) {
    fabricatedUmdCodeRejected = true;
    sanitizedUmdCode = undefined;
    if (options?.strict) {
      errors.push(`Unified Medical Dictionary code (${candidate.umdCode}) is placeholder or invalid.`);
    }
  }

  return {
    valid: errors.length === 0,
    errors,
    sanitizedUmdCode,
    fabricatedUmdCodeRejected
  };
}

export function classifyMedicalTermCandidate(
  candidate: Partial<DictionaryTerm>,
  existingTerms: DictionaryTerm[],
  existingAbbreviations: ClinicalAbbreviation[] = [],
  options?: { includeBuiltInAbbreviations?: boolean }
): {
  status: 'New' | 'Possible Duplicate' | 'Duplicate';
  classification: 'New' | 'Possible Duplicate' | 'Duplicate';
  matchedTerm?: DictionaryTerm;
  matchedTermName?: string;
  matchedAbbreviation?: ClinicalAbbreviation;
  similarityScore: number;
  reasonAr: string;
} {
  const candNorm = normalizeTermNaturalKey({
    term: candidate.term || '',
    termNormalized: candidate.termNormalized || ''
  });
  const candSkeleton = normalizeTermPunctuationSkeleton(candidate.term || '');
  const candNoSpace = candSkeleton.replace(/\s+/g, '');
  const candAr = normalizeArabicMedicalText(candidate.translation || '');
  const candUmd =
    candidate.umdCode && !isFabricatedOrPlaceholderUmdCode(candidate.umdCode)
      ? candidate.umdCode.trim().toUpperCase()
      : '';

  if (!candNorm) {
    return {
      status: 'Duplicate',
      classification: 'Duplicate',
      similarityScore: 1,
      reasonAr: 'Term is empty or invalid.'
    };
  }

  for (const existing of existingTerms) {
    const exNorm = normalizeTermNaturalKey(existing);
    const exSkeleton = normalizeTermPunctuationSkeleton(existing.term);
    const exNoSpace = exSkeleton.replace(/\s+/g, '');
    const exAr = normalizeArabicMedicalText(existing.translation);
    const exUmd =
      existing.umdCode && !isFabricatedOrPlaceholderUmdCode(existing.umdCode)
        ? existing.umdCode.trim().toUpperCase()
        : '';

    if (
      candNorm === exNorm ||
      (candSkeleton && candSkeleton === exSkeleton) ||
      (candNoSpace.length >= 4 && candNoSpace === exNoSpace)
    ) {
      return {
        status: 'Duplicate',
        classification: 'Duplicate',
        matchedTerm: existing,
        matchedTermName: existing.term,
        similarityScore: 1,
        reasonAr: `Direct English term match with "${existing.term}".`
      };
    }

    if (candUmd && exUmd && candUmd === exUmd) {
      return {
        status: 'Duplicate',
        classification: 'Duplicate',
        matchedTerm: existing,
        matchedTermName: existing.term,
        similarityScore: 1,
        reasonAr: `Matched UMD code (${candUmd}) with "${existing.term}".`
      };
    }

    const existingSynonyms = (existing.relations?.synonyms || []).map((s) =>
      normalizeTermPunctuationSkeleton(s)
    );
    const candSynonyms = (candidate.relations?.synonyms || []).map((s) =>
      normalizeTermPunctuationSkeleton(s)
    );

    if (
      existingSynonyms.includes(candSkeleton) ||
      candSynonyms.includes(exSkeleton)
    ) {
      return {
        status: 'Possible Duplicate',
        classification: 'Possible Duplicate',
        matchedTerm: existing,
        matchedTermName: existing.term,
        similarityScore: 0.92,
        reasonAr: `Matched via registered synonyms with "${existing.term}".`
      };
    }

    // Check initialism match (e.g. "MI" vs "Myocardial Infarction")
    const exWords = exSkeleton.split(' ').filter(Boolean);
    const exInitials = exWords.map((w) => w[0]).join('');
    const candWords = candSkeleton.split(' ').filter(Boolean);
    const candInitials = candWords.map((w) => w[0]).join('');
    if (
      (candNoSpace.length >= 2 &&
        candNoSpace.length <= 6 &&
        exWords.length >= 2 &&
        candNoSpace === exInitials) ||
      (exNoSpace.length >= 2 &&
        exNoSpace.length <= 6 &&
        candWords.length >= 2 &&
        exNoSpace === candInitials)
    ) {
      return {
        status: 'Possible Duplicate',
        classification: 'Possible Duplicate',
        matchedTerm: existing,
        matchedTermName: existing.term,
        similarityScore: 0.9,
        reasonAr: `Initialism match with term "${existing.term}".`
      };
    }

    if (candAr && exAr && candAr.length >= 4 && candAr === exAr) {
      return {
        status: 'Possible Duplicate',
        classification: 'Possible Duplicate',
        matchedTerm: existing,
        matchedTermName: existing.term,
        similarityScore: 0.88,
        reasonAr: `Exact same translation is already registered for "${existing.term}".`
      };
    }
  }

  if (options?.includeBuiltInAbbreviations !== false && existingAbbreviations.length > 0) {
    for (const abbr of existingAbbreviations) {
      const abbrKey = normalizeTermPunctuationSkeleton(abbr.abbr);
      const expKey = normalizeTermPunctuationSkeleton(abbr.defaultExpansionEn);
      if (candSkeleton === abbrKey || (expKey && candSkeleton === expKey)) {
        return {
          status: 'Possible Duplicate',
          classification: 'Possible Duplicate',
          matchedAbbreviation: abbr,
          matchedTermName: abbr.abbr,
          similarityScore: 0.9,
          reasonAr: `Matches registered clinical abbreviation "${abbr.abbr}" (${abbr.defaultExpansionEn}).`
        };
      }
    }
  }

  return {
    status: 'New',
    classification: 'New',
    similarityScore: 0,
    reasonAr: 'New unique medical term.'
  };
}



