import {
  AnatomicalStructureMeta,
  InstalledSimulationRecord,
  SimulationAcademicLinks,
  SimulationImportFormat,
  SimulationManifest,
  SimulationZipInspectionResult,
  SimulationZipValidationIssue
} from '../types/simulation';
import {
  createCardiacCycleBenchmarkManifest,
  sampleFullCardiacCycleCurves
} from '../engine/cardiacCyclePhysics';
import {
  getInstalledSimulation,
  saveInstalledSimulationPackage
} from './simulationStorageService';

const MAX_ZIP_FILES = 250;
const MAX_ZIP_UNCOMPRESSED_BYTES = 120 * 1024 * 1024; // 120 MB safety cap for mobile devices
const MAX_SINGLE_FILE_BYTES = 60 * 1024 * 1024; // 60 MB max single GLB/asset
const MAX_COMPRESSION_RATIO = 120; // Zip bomb defense

const TEXT_INSPECTION_EXTENSIONS = [
  '.html',
  '.htm',
  '.js',
  '.mjs',
  '.css',
  '.svg'
];

// Blocks remote CDN/script/fetch/import/link URLs inside imported simulation bundles (100% offline rule).
const FORBIDDEN_EXTERNAL_PATTERNS: Array<{ regex: RegExp; reason: string }> = [
  {
    regex: /(?:src|href)\s*=\s*["']\s*(?:https?:)?\/\/[^"'\s>]+/i,
    reason: 'External resource via src/href (CDNs and internet links are forbidden)'
  },
  {
    regex: /@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:)?\/\//i,
    reason: 'External CSS @import'
  },
  {
    regex: /url\s*\(\s*["']?\s*(?:https?:)?\/\//i,
    reason: 'External resource inside CSS url(...)'
  },
  {
    regex: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b[\s\S]{0,120}(?:https?:|wss?:)\/\//i,
    reason: 'External network request via fetch/XHR/WebSocket'
  },
  {
    regex: /\bimport\s*(?:\([^)]*["']|[^;]*from\s*["'])\s*(?:https?:)?\/\//i,
    reason: 'External JS module import from the internet'
  }
];

const CRC32_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    table[n] = c >>> 0;
  }
  return table;
})();

export function computeCrc32(bytes: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) {
    crc = (crc >>> 8) ^ CRC32_TABLE[(crc ^ bytes[i]) & 0xff];
  }
  return (crc ^ 0xffffffff) >>> 0;
}

export async function computeBytesSha256Hex(bytes: Uint8Array): Promise<string> {
  try {
    if (typeof crypto !== 'undefined' && crypto.subtle) {
      const digest = await crypto.subtle.digest('SHA-256', bytes as BufferSource);
      return Array.from(new Uint8Array(digest))
        .map((b) => b.toString(16).padStart(2, '0'))
        .join('');
    }
  } catch {
    // Fallback deterministic 64-bit hex if subtle crypto unavailable
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (bytes[i] + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
}

function slugifySimId(raw: string, fallbackHash: string): string {
  const ascii = raw
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48);
  return ascii.length >= 3 ? `umedt-sim-${ascii}` : `umedt-sim-${fallbackHash.slice(0, 12)}`;
}

/**
 * Pure TypeScript ZIP builder (Store mode, CRC-32, valid Central Directory & EOCD).
 */
export function buildStandardZipArchive(files: Record<string, Uint8Array>): Uint8Array {
  const encoder = new TextEncoder();
  const entries: Array<{
    nameBytes: Uint8Array;
    data: Uint8Array;
    crc32: number;
    offset: number;
  }> = [];

  let totalSize = 0;
  for (const [rawPath, data] of Object.entries(files)) {
    const cleanPath = rawPath.replace(/\\/g, '/').replace(/^\/+/, '');
    const nameBytes = encoder.encode(cleanPath);
    entries.push({
      nameBytes,
      data,
      crc32: computeCrc32(data),
      offset: 0
    });
    totalSize += 30 + nameBytes.length + data.byteLength;
  }

  let cdSize = 0;
  for (const entry of entries) {
    cdSize += 46 + entry.nameBytes.length;
  }
  totalSize += cdSize + 22;

  const output = new Uint8Array(totalSize);
  const view = new DataView(output.buffer);
  let pos = 0;

  for (const entry of entries) {
    entry.offset = pos;
    view.setUint32(pos, 0x04034b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 0x0800, true);
    view.setUint16(pos + 8, 0, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0, true);
    view.setUint32(pos + 14, entry.crc32, true);
    view.setUint32(pos + 18, entry.data.byteLength, true);
    view.setUint32(pos + 22, entry.data.byteLength, true);
    view.setUint16(pos + 26, entry.nameBytes.length, true);
    view.setUint16(pos + 28, 0, true);
    pos += 30;
    output.set(entry.nameBytes, pos);
    pos += entry.nameBytes.length;
    output.set(entry.data, pos);
    pos += entry.data.byteLength;
  }

  const cdOffset = pos;
  for (const entry of entries) {
    view.setUint32(pos, 0x02014b50, true);
    view.setUint16(pos + 4, 20, true);
    view.setUint16(pos + 6, 20, true);
    view.setUint16(pos + 8, 0x0800, true);
    view.setUint16(pos + 10, 0, true);
    view.setUint16(pos + 12, 0, true);
    view.setUint16(pos + 14, 0, true);
    view.setUint32(pos + 16, entry.crc32, true);
    view.setUint32(pos + 20, entry.data.byteLength, true);
    view.setUint32(pos + 24, entry.data.byteLength, true);
    view.setUint16(pos + 28, entry.nameBytes.length, true);
    view.setUint16(pos + 30, 0, true);
    view.setUint16(pos + 32, 0, true);
    view.setUint16(pos + 34, 0, true);
    view.setUint16(pos + 36, 0, true);
    view.setUint32(pos + 38, 0, true);
    view.setUint32(pos + 42, entry.offset, true);
    pos += 46;
    output.set(entry.nameBytes, pos);
    pos += entry.nameBytes.length;
  }

  view.setUint32(pos, 0x06054b50, true);
  view.setUint16(pos + 4, 0, true);
  view.setUint16(pos + 6, 0, true);
  view.setUint16(pos + 8, entries.length, true);
  view.setUint16(pos + 10, entries.length, true);
  view.setUint32(pos + 12, cdSize, true);
  view.setUint32(pos + 16, cdOffset, true);
  view.setUint16(pos + 20, 0, true);

  return output;
}

async function inflateRawDeflate(compressed: Uint8Array): Promise<Uint8Array> {
  if (typeof DecompressionStream !== 'undefined') {
    const stream = new DecompressionStream('deflate-raw');
    const writer = stream.writable.getWriter();
    writer.write(new Uint8Array(compressed)).catch(() => {});
    writer.close().catch(() => {});

    const reader = stream.readable.getReader();
    const chunks: Uint8Array[] = [];
    let total = 0;
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      if (value) {
        total += value.byteLength;
        if (total > MAX_SINGLE_FILE_BYTES) {
          throw new Error('ZIP_BOMB_LIMIT_EXCEEDED');
        }
        chunks.push(value);
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const c of chunks) {
      merged.set(c, offset);
      offset += c.byteLength;
    }
    return merged;
  }
  throw new Error('DEFLATE_UNSUPPORTED_RUNTIME');
}

function validateSafeArchivePath(rawName: string): { safe: boolean; normalized: string } {
  if (!rawName || rawName.includes('\0')) {
    return { safe: false, normalized: '' };
  }
  if (rawName.startsWith('/') || rawName.startsWith('\\') || /^[a-zA-Z]:/.test(rawName)) {
    return { safe: false, normalized: rawName };
  }
  if (rawName.includes('\\')) {
    return { safe: false, normalized: rawName };
  }
  const segments = rawName.split('/');
  for (const seg of segments) {
    if (seg === '..') {
      return { safe: false, normalized: rawName };
    }
  }
  const normalized = segments.filter((s) => s.length > 0 && s !== '.').join('/');
  return { safe: true, normalized };
}

function findEocdOffset(zipBytes: Uint8Array): number {
  const minOffset = Math.max(0, zipBytes.length - 65557);
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  for (let i = zipBytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

async function unpackZipSecurely(zipBytes: Uint8Array): Promise<{
  files: Record<string, Uint8Array>;
  totalUncompressedBytes: number;
  issues: SimulationZipValidationIssue[];
}> {
  const issues: SimulationZipValidationIssue[] = [];
  const files: Record<string, Uint8Array> = {};

  if (zipBytes.byteLength < 22) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ZIP',
      messageAr: 'File is too small and does not match a valid ZIP archive structure.'
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEocdOffset(zipBytes);
  if (eocdOffset < 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ZIP',
      messageAr: 'Unable to read ZIP archive directory (missing or corrupted EOCD).'
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries > MAX_ZIP_FILES) {
    issues.push({
      severity: 'error',
      code: 'ZIP_BOMB',
      messageAr: `File count in archive (${totalEntries}) exceeds the maximum allowed (${MAX_ZIP_FILES}).`
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  if (cdOffset + cdSize > zipBytes.byteLength) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ZIP',
      messageAr: 'Central directory metadata inside the ZIP file is corrupted or truncated.'
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  const decoder = new TextDecoder();
  let pos = cdOffset;
  let totalUncompressedBytes = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (pos + 46 > zipBytes.byteLength || view.getUint32(pos, true) !== 0x02014b50) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ZIP',
        messageAr: 'ZIP archive parsing stopped due to an invalid file signature.'
      });
      break;
    }

    const compression = view.getUint16(pos + 10, true);
    const compressedSize = view.getUint32(pos + 20, true);
    const uncompressedSize = view.getUint32(pos + 24, true);
    const nameLen = view.getUint16(pos + 28, true);
    const extraLen = view.getUint16(pos + 30, true);
    const commentLen = view.getUint16(pos + 32, true);
    const localHeaderOffset = view.getUint32(pos + 42, true);

    const rawName = decoder.decode(zipBytes.subarray(pos + 46, pos + 46 + nameLen));
    pos += 46 + nameLen + extraLen + commentLen;

    if (rawName.startsWith('__MACOSX/') || rawName.endsWith('/.DS_Store') || rawName === '.DS_Store') {
      continue;
    }

    const pathCheck = validateSafeArchivePath(rawName);
    if (!pathCheck.safe) {
      issues.push({
        severity: 'error',
        code: 'ZIP_SLIP',
        filePath: rawName,
        messageAr: `Rejected unsafe archive path (Zip-Slip protection): ${rawName}`
      });
      continue;
    }

    if (rawName.endsWith('/') || !pathCheck.normalized) {
      continue;
    }

    if (uncompressedSize > MAX_SINGLE_FILE_BYTES) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        filePath: pathCheck.normalized,
        messageAr: `File size exceeds the safe limit: ${pathCheck.normalized}`
      });
      continue;
    }

    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        filePath: pathCheck.normalized,
        messageAr: `Suspicious compression ratio detected (Zip-Bomb protection) in: ${pathCheck.normalized}`
      });
      continue;
    }

    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        messageAr: 'Total uncompressed simulation package size exceeds the safe 120MB limit.'
      });
      break;
    }

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ZIP',
        filePath: pathCheck.normalized,
        messageAr: `Invalid local file header for: ${pathCheck.normalized}`
      });
      continue;
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > zipBytes.byteLength) {
      issues.push({
        severity: 'error',
        code: 'INVALID_ZIP',
        filePath: pathCheck.normalized,
        messageAr: `Truncated file data inside archive: ${pathCheck.normalized}`
      });
      continue;
    }

    const rawSlice = zipBytes.subarray(dataStart, dataEnd);
    if (compression === 0) {
      files[pathCheck.normalized] = rawSlice.slice();
    } else if (compression === 8) {
      try {
        files[pathCheck.normalized] = await inflateRawDeflate(rawSlice);
      } catch (err) {
        issues.push({
          severity: 'error',
          code: err instanceof Error && err.message === 'ZIP_BOMB_LIMIT_EXCEEDED'
            ? 'ZIP_BOMB'
            : 'UNSUPPORTED_COMPRESSION',
          filePath: pathCheck.normalized,
          messageAr: `Failed to decompress (${pathCheck.normalized}): ensure standard ZIP compression (Store/Deflate) is used.`
        });
      }
    } else {
      issues.push({
        severity: 'error',
        code: 'UNSUPPORTED_COMPRESSION',
        filePath: pathCheck.normalized,
        messageAr: `Unsupported compression method (${compression}) in: ${pathCheck.normalized}`
      });
    }
  }

  return { files, totalUncompressedBytes, issues };
}

function stripSingleCommonRootFolder(
  files: Record<string, Uint8Array>
): Record<string, Uint8Array> {
  const keys = Object.keys(files);
  if (keys.length === 0 || files['manifest.json']) return files;

  const firstSlash = keys[0].indexOf('/');
  if (firstSlash <= 0) return files;
  const prefix = keys[0].slice(0, firstSlash + 1);
  if (!keys.every((k) => k.startsWith(prefix))) return files;
  if (!files[`${prefix}manifest.json`]) return files;

  const normalized: Record<string, Uint8Array> = {};
  for (const [k, v] of Object.entries(files)) {
    const stripped = k.slice(prefix.length);
    if (stripped) normalized[stripped] = v;
  }
  return normalized;
}

function validateManifestSchema(
  raw: unknown,
  issues: SimulationZipValidationIssue[]
): SimulationManifest | null {
  if (!raw || typeof raw !== 'object') {
    issues.push({
      severity: 'error',
      code: 'INVALID_MANIFEST',
      filePath: 'manifest.json',
      messageAr: 'manifest.json is invalid or not a JSON object.'
    });
    return null;
  }

  const obj = raw as Record<string, unknown>;
  const id = String(obj.id || '').trim();
  const title = String(obj.title || '').trim();
  const version = String(obj.version || '1.0.0').trim();
  const runtimeRaw = String(obj.runtime || 'html-sandbox').trim();
  const classificationRaw = String(obj.classification || 'educational_animation').trim();

  if (!id || !/^[a-zA-Z0-9._-]{2,80}$/.test(id)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_MANIFEST',
      filePath: 'manifest.json',
      messageAr: 'Simulation id in manifest.json is missing or contains invalid characters.'
    });
  }
  if (!title) {
    issues.push({
      severity: 'error',
      code: 'INVALID_MANIFEST',
      filePath: 'manifest.json',
      messageAr: 'Simulation title is missing in manifest.json.'
    });
  }

  const runtime: SimulationManifest['runtime'] =
    runtimeRaw === 'cardiac-cycle-v1' ||
    runtimeRaw === 'threejs-glb' ||
    runtimeRaw === 'html-sandbox'
      ? runtimeRaw
      : 'html-sandbox';

  const classification: SimulationManifest['classification'] =
    classificationRaw === 'validated_simulation'
      ? 'validated_simulation'
      : 'educational_animation';

  const entryHtml =
    typeof obj.entryHtml === 'string' && obj.entryHtml.trim()
      ? obj.entryHtml.trim().replace(/^\/+/, '')
      : runtime === 'html-sandbox'
        ? 'index.html'
        : undefined;

  const entryModelGlb =
    typeof obj.entryModelGlb === 'string' && obj.entryModelGlb.trim()
      ? obj.entryModelGlb.trim().replace(/^\/+/, '')
      : undefined;

  const requiredFiles = Array.isArray(obj.requiredFiles)
    ? obj.requiredFiles.map((f) => String(f || '').trim().replace(/^\/+/, '')).filter(Boolean)
    : [];

  return {
    schemaVersion: '1.0',
    id,
    title,
    titleAr: typeof obj.titleAr === 'string' ? obj.titleAr.trim() : undefined,
    version,
    author: typeof obj.author === 'string' ? obj.author.trim() : undefined,
    classification,
    scientificValidationNote:
      typeof obj.scientificValidationNote === 'string'
        ? obj.scientificValidationNote.trim()
        : undefined,
    runtime,
    entryHtml,
    entryModelGlb,
    summaryAr:
      typeof obj.summaryAr === 'string' && obj.summaryAr.trim()
        ? obj.summaryAr.trim()
        : typeof obj.summaryEn === 'string' && obj.summaryEn.trim()
          ? obj.summaryEn.trim()
          : title,
    summaryEn: typeof obj.summaryEn === 'string' ? obj.summaryEn.trim() : undefined,
    specialty: typeof obj.specialty === 'string' ? obj.specialty.trim() : undefined,
    tags: Array.isArray(obj.tags) ? obj.tags.map(String).filter(Boolean) : [],
    educationalObjectivesAr: Array.isArray(obj.educationalObjectivesAr)
      ? obj.educationalObjectivesAr.map(String).filter(Boolean)
      : [],
    equations: Array.isArray(obj.equations) ? obj.equations.map(String).filter(Boolean) : [],
    parameters: Array.isArray(obj.parameters)
      ? (obj.parameters as Array<Record<string, unknown>>).map((p, idx) => ({
          id: String(p.id || `param_${idx + 1}`),
          labelEn: String(p.labelEn || p.labelAr || p.id || `Parameter ${idx + 1}`),
          labelAr: String(p.labelAr || p.labelEn || p.id || `Parameter ${idx + 1}`),
          unit: String(p.unit || ''),
          min: typeof p.min === 'number' ? p.min : 0,
          max: typeof p.max === 'number' ? p.max : 100,
          step: typeof p.step === 'number' ? p.step : 1,
          defaultValue: typeof p.defaultValue === 'number' ? p.defaultValue : 50
        }))
      : [],
    stages: Array.isArray(obj.stages)
      ? (obj.stages as Array<Record<string, unknown>>).map((s, idx) => ({
          id: String(s.id || `stage_${idx + 1}`),
          labelEn: String(s.labelEn || s.labelAr || s.id || `Stage ${idx + 1}`),
          labelAr: String(s.labelAr || s.labelEn || s.id || `Stage ${idx + 1}`),
          startNorm: typeof s.startNorm === 'number' ? s.startNorm : 0,
          endNorm: typeof s.endNorm === 'number' ? s.endNorm : 1,
          descriptionAr: String(s.descriptionAr || s.descriptionEn || ''),
          ...(typeof s.descriptionEn === 'string' ? { descriptionEn: s.descriptionEn } : {})
        }))
      : [],
    structures: Array.isArray(obj.structures)
      ? (obj.structures as Array<Record<string, unknown>>).map((s, idx) => ({
          id: String(s.id || `struct_${idx + 1}`),
          nameEn: String(s.nameEn || s.nameAr || s.id || `Structure ${idx + 1}`),
          nameAr: String(s.nameAr || s.nameEn || s.id || `Structure ${idx + 1}`),
          category: (s.category as AnatomicalStructureMeta['category']) || 'organ',
          termLookupKeys: Array.isArray(s.termLookupKeys)
            ? s.termLookupKeys.map(String)
            : [String(s.nameEn || '')].filter(Boolean),
          physiologicalRoleEn: String(s.physiologicalRoleEn || s.physiologicalRoleAr || ''),
          physiologicalRoleAr: String(s.physiologicalRoleAr || s.physiologicalRoleEn || ''),
          ...(typeof s.clinicalNoteAr === 'string' ? { clinicalNoteAr: s.clinicalNoteAr } : {}),
          ...(typeof s.colorHex === 'string' ? { colorHex: s.colorHex } : {})
        }))
      : [],
    requiredFiles,
    academicDefaults:
      obj.academicDefaults && typeof obj.academicDefaults === 'object'
        ? (obj.academicDefaults as SimulationAcademicLinks)
        : undefined,
    createdAt: typeof obj.createdAt === 'string' ? obj.createdAt : undefined,
    updatedAt: typeof obj.updatedAt === 'string' ? obj.updatedAt : undefined
  };
}

function scanBundleForExternalDependencies(
  files: Record<string, Uint8Array>,
  issues: SimulationZipValidationIssue[]
): void {
  const decoder = new TextDecoder();
  for (const [filePath, bytes] of Object.entries(files)) {
    const lower = filePath.toLowerCase();
    if (!TEXT_INSPECTION_EXTENSIONS.some((ext) => lower.endsWith(ext))) {
      continue;
    }
    const content = decoder.decode(bytes);
    for (const rule of FORBIDDEN_EXTERNAL_PATTERNS) {
      if (rule.regex.test(content)) {
        issues.push({
          severity: 'error',
          code: 'EXTERNAL_NETWORK_FORBIDDEN',
          filePath,
          messageAr: `Rejected file due to external network dependency in (${filePath}): ${rule.reason}. Simulations must run 100% offline.`
        });
        break;
      }
    }
  }
}

async function attachDuplicateCheck(
  manifest: SimulationManifest | null,
  checksumSha256: string,
  issues: SimulationZipValidationIssue[]
): Promise<SimulationZipInspectionResult['existingMatch']> {
  if (!manifest?.id) return null;
  const existing = await getInstalledSimulation(manifest.id);
  if (!existing) return null;

  const sameChecksum = existing.checksumSha256 === checksumSha256;
  issues.push({
    severity: 'warning',
    code: sameChecksum ? 'DUPLICATE_EXACT' : 'DUPLICATE_UPDATE',
    messageAr: sameChecksum
      ? `Version (${manifest.version}) is already installed with the same checksum.`
      : `Simulation is already installed at version (${existing.version}) and can be safely updated to (${manifest.version}).`
  });
  return {
    id: existing.id,
    version: existing.version,
    sameChecksum
  };
}

/**
 * Generates a self-contained offline interactive 3D Canvas viewer HTML for pure JSON
 * simulation specs that define anatomical structures, stages, equations, and parameters
 * without bundling custom HTML.
 */
function synthesizeInteractiveHtmlFromJsonManifest(manifest: SimulationManifest): string {
  const safeJson = JSON.stringify({
    title: manifest.title || manifest.titleAr,
    structures: manifest.structures,
    stages: manifest.stages,
    parameters: manifest.parameters
  }).replace(/</g, '\\u003c');

  return `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
<meta charset="UTF-8" />
<meta name="viewport" content="width=device-width,initial-scale=1.0" />
<title>${(manifest.titleAr || manifest.title).replace(/</g, '&lt;')}</title>
<style>
  *{box-sizing:border-box;margin:0;padding:0}
  html,body{width:100%;height:100%;overflow:hidden;background:#071318;color:#ecfdf5;font-family:system-ui,sans-serif}
  canvas{display:block;width:100%;height:100%;touch-action:none;cursor:grab}
  canvas:active{cursor:grabbing}
  #stage-pill{position:fixed;bottom:14px;right:14px;background:#091920;border:1px solid #059669;border-radius:12px;padding:8px 12px;font-size:12px;font-weight:700;max-width:75vw}
</style>
</head>
<body>
<canvas id="c"></canvas>
<div id="stage-pill"></div>
<script>
(function(){
  var spec = ${safeJson};
  var canvas = document.getElementById('c');
  var ctx = canvas.getContext('2d');
  var stageEl = document.getElementById('stage-pill');
  var rotY = 0.4, rotX = 0.28, zoom = 1.0, playing = true, phase = 0;
  var dragging = false, lx = 0, ly = 0, downX = 0, downY = 0;
  var structs = (spec.structures && spec.structures.length) ? spec.structures : [
    { id: 'core_1', nameAr: spec.title, nameEn: spec.title, colorHex: '#10b981' }
  ];
  var nodes = structs.map(function(s, i){
    var a = (i / Math.max(1, structs.length)) * Math.PI * 2;
    var r = structs.length === 1 ? 0 : 120;
    var y = ((i % 3) - 1) * 52;
    return {
      id: s.id,
      label: s.nameEn || s.nameAr || s.id,
      color: s.colorHex || ['#10b981','#38bdf8','#f59e0b','#fb7185','#a78bfa','#22d3ee'][i % 6],
      x: Math.cos(a) * r,
      y: y,
      z: Math.sin(a) * r,
      radius: structs.length === 1 ? 46 : 26
    };
  });
  var projected = [];
  function resize(){
    var dpr = Math.min(window.devicePixelRatio || 1, 1.75);
    canvas.width = Math.floor(window.innerWidth * dpr);
    canvas.height = Math.floor(window.innerHeight * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  resize();
  window.addEventListener('resize', resize);
  canvas.addEventListener('pointerdown', function(e){ dragging = true; lx = downX = e.clientX; ly = downY = e.clientY; });
  window.addEventListener('pointermove', function(e){
    if(!dragging) return;
    rotY += (e.clientX - lx) * 0.009;
    rotX = Math.max(-1.2, Math.min(1.2, rotX + (e.clientY - ly) * 0.009));
    lx = e.clientX; ly = e.clientY;
  });
  window.addEventListener('pointerup', function(e){
    if(!dragging) return;
    dragging = false;
    if(Math.hypot(e.clientX - downX, e.clientY - downY) < 8){
      for(var i = projected.length - 1; i >= 0; i--){
        var p = projected[i];
        if(Math.hypot(e.clientX - p.sx, e.clientY - p.sy) <= p.sr + 8){
          window.parent.postMessage({ type: 'umedt:sim:selectStructure', structureId: p.node.id }, '*');
          break;
        }
      }
    }
  });
  canvas.addEventListener('wheel', function(e){ zoom = Math.max(0.55, Math.min(2.1, zoom - e.deltaY * 0.001)); }, { passive: true });
  window.addEventListener('message', function(e){
    var m = e.data;
    if(!m || m.type !== 'umedt:host:control') return;
    if(m.action === 'play') playing = true;
    if(m.action === 'pause') playing = false;
    if(m.action === 'reset'){ rotY = 0.4; rotX = 0.28; zoom = 1.0; phase = 0; playing = true; }
  });
  window.parent.postMessage({ type: 'umedt:sim:ready', version: '1.0.0' }, '*');
  var last = performance.now();
  function draw(now){
    var dt = Math.min((now - last) / 1000, 0.05);
    last = now;
    if(playing){ phase = (phase + dt * 0.16) % 1; rotY += dt * 0.24; }
    var w = window.innerWidth, h = window.innerHeight;
    ctx.fillStyle = '#071318';
    ctx.fillRect(0, 0, w, h);
    var cy = Math.cos(rotY), sy = Math.sin(rotY), cx = Math.cos(rotX), sx = Math.sin(rotX);
    var pulse = 1 + Math.sin(phase * Math.PI * 2) * 0.08;
    projected = nodes.map(function(n, idx){
      var px = n.x * pulse, py = n.y, pz = n.z * pulse;
      var x1 = px * cy - pz * sy, z1 = px * sy + pz * cy;
      var y2 = py * cx - z1 * sx, z2 = py * sx + z1 * cx;
      var scale = (420 / (420 + z2 + 120)) * zoom;
      return { node: n, idx: idx, sx: w/2 + x1 * scale, sy: h/2 + y2 * scale, z: z2, sr: n.radius * scale };
    }).sort(function(a,b){ return b.z - a.z; });
    // Connect anatomical relationships
    ctx.strokeStyle = 'rgba(16,185,129,0.32)';
    ctx.lineWidth = 2;
    for(var i=0;i<projected.length;i++){
      var a = projected[i], b = projected[(i+1)%projected.length];
      ctx.beginPath(); ctx.moveTo(a.sx, a.sy); ctx.lineTo(b.sx, b.sy); ctx.stroke();
    }
    projected.forEach(function(p){
      var grad = ctx.createRadialGradient(p.sx - p.sr*0.3, p.sy - p.sr*0.3, p.sr*0.15, p.sx, p.sy, p.sr);
      grad.addColorStop(0, '#ffffff');
      grad.addColorStop(0.28, p.node.color);
      grad.addColorStop(1, '#091920');
      ctx.beginPath();
      ctx.arc(p.sx, p.sy, p.sr, 0, Math.PI * 2);
      ctx.fillStyle = grad;
      ctx.fill();
      ctx.strokeStyle = 'rgba(255,255,255,0.35)';
      ctx.lineWidth = 1.2;
      ctx.stroke();
      ctx.fillStyle = '#f8fafc';
      ctx.font = '700 11px system-ui, sans-serif';
      ctx.textAlign = 'center';
      ctx.fillText(p.node.label, p.sx, p.sy + p.sr + 14);
    });
    if(spec.stages && spec.stages.length){
      var st = spec.stages.find(function(s){ return phase >= s.startNorm && phase <= s.endNorm; }) || spec.stages[0];
      stageEl.textContent = (st.labelEn || st.labelAr || '') + ' (' + Math.round(phase*100) + '%)';
    } else {
      stageEl.textContent = spec.title + ' • Tap a structure';
    }
    requestAnimationFrame(draw);
  }
  requestAnimationFrame(draw);
})();
</script>
</body>
</html>`;
}

export function detectSimulationInputFormat(
  bytes: Uint8Array,
  fileName?: string
): SimulationImportFormat {
  const lower = (fileName || '').toLowerCase();
  if (lower.endsWith('.zip')) return 'zip';
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return 'html';
  if (lower.endsWith('.json')) return 'json';

  // Magic-byte sniffing: PK\x03\x04 -> ZIP
  if (bytes.byteLength >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b) {
    return 'zip';
  }
  const headText = new TextDecoder().decode(bytes.subarray(0, Math.min(bytes.byteLength, 512))).trim();
  if (headText.startsWith('{') || headText.startsWith('[')) {
    return 'json';
  }
  return 'html';
}

/**
 * Inspects a standalone offline `.html` simulation file.
 * Extracts optional embedded `<script type="application/json" id="umedt-manifest">` metadata
 * or builds a clean manifest automatically from `<title>`, while enforcing strict offline checks.
 */
export async function inspectStandaloneHtmlSimulation(
  htmlBytes: Uint8Array,
  fileName = 'simulation.html'
): Promise<SimulationZipInspectionResult> {
  const checksumSha256 = await computeBytesSha256Hex(htmlBytes);
  const issues: SimulationZipValidationIssue[] = [];
  const htmlText = new TextDecoder().decode(htmlBytes).trim();

  if (htmlText.length < 20 || !/<[a-z][\s\S]*>/i.test(htmlText)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_HTML',
      filePath: fileName,
      messageAr: 'File does not contain valid HTML markup for an interactive simulation.'
    });
    return {
      valid: false,
      detectedFormat: 'html',
      manifest: null,
      files: {},
      totalUncompressedBytes: htmlBytes.byteLength,
      fileCount: 0,
      checksumSha256,
      issues,
      existingMatch: null
    };
  }

  let manifest: SimulationManifest | null = null;
  const embeddedManifestMatch = htmlText.match(
    /<script[^>]*id\s*=\s*["']umedt-manifest["'][^>]*>([\s\S]*?)<\/script>/i
  );
  if (embeddedManifestMatch?.[1]) {
    try {
      const parsed = JSON.parse(embeddedManifestMatch[1].trim());
      manifest = validateManifestSchema(parsed, issues);
    } catch {
      issues.push({
        severity: 'warning',
        code: 'INVALID_MANIFEST',
        filePath: fileName,
        messageAr: 'Failed to parse embedded manifest in HTML; automatic metadata will be generated.'
      });
    }
  }

  if (!manifest) {
    const titleMatch = htmlText.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
    const baseName = fileName.replace(/\.(html|htm)$/i, '').replace(/[_-]+/g, ' ').trim();
    const extractedTitle = (titleMatch?.[1] || baseName || 'Interactive 3D Simulation').trim();
    manifest = {
      schemaVersion: '1.0',
      id: slugifySimId(extractedTitle, checksumSha256),
      title: extractedTitle,
      titleAr: extractedTitle,
      version: '1.0.0',
      classification: 'validated_simulation',
      runtime: 'html-sandbox',
      entryHtml: 'index.html',
      summaryAr: `Interactive 3D medical simulation imported from local HTML file (${fileName}).`,
      tags: ['3D', 'HTML', 'Offline'],
      educationalObjectivesAr: [],
      equations: [],
      parameters: [],
      stages: [],
      structures: [],
      requiredFiles: ['manifest.json', 'index.html']
    };
  } else {
    manifest = {
      ...manifest,
      runtime: manifest.runtime === 'cardiac-cycle-v1' ? 'cardiac-cycle-v1' : 'html-sandbox',
      entryHtml: 'index.html',
      requiredFiles: ['manifest.json', 'index.html']
    };
  }

  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array> = {
    'manifest.json': encoder.encode(JSON.stringify(manifest, null, 2)),
    'index.html': new Uint8Array(htmlBytes)
  };

  scanBundleForExternalDependencies(files, issues);
  const existingMatch = await attachDuplicateCheck(manifest, checksumSha256, issues);
  const hasErrors = issues.some((i) => i.severity === 'error');

  return {
    valid: !hasErrors && Boolean(manifest),
    detectedFormat: 'html',
    manifest,
    files,
    totalUncompressedBytes: files['manifest.json'].byteLength + files['index.html'].byteLength,
    fileCount: 2,
    checksumSha256,
    issues,
    existingMatch
  };
}

/**
 * Inspects a `.json` simulation package or specification file.
 * Supports:
 * 1) Full JSON package with `manifest` + `html` / `files` map
 * 2) Pure structured JSON simulation spec (title, structures, stages, equations, parameters) -> auto-synthesizes an offline interactive 3D Canvas viewer!
 */
export async function inspectJsonSimulation(
  jsonBytes: Uint8Array,
  fileName = 'simulation.json'
): Promise<SimulationZipInspectionResult> {
  const checksumSha256 = await computeBytesSha256Hex(jsonBytes);
  const issues: SimulationZipValidationIssue[] = [];
  const rawText = new TextDecoder().decode(jsonBytes).trim();

  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    issues.push({
      severity: 'error',
      code: 'INVALID_JSON',
      filePath: fileName,
      messageAr: 'Invalid JSON file or syntax error.'
    });
    return {
      valid: false,
      detectedFormat: 'json',
      manifest: null,
      files: {},
      totalUncompressedBytes: jsonBytes.byteLength,
      fileCount: 0,
      checksumSha256,
      issues,
      existingMatch: null
    };
  }

  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    issues.push({
      severity: 'error',
      code: 'INVALID_JSON',
      filePath: fileName,
      messageAr: 'The JSON root must be an object containing simulation metadata.'
    });
    return {
      valid: false,
      detectedFormat: 'json',
      manifest: null,
      files: {},
      totalUncompressedBytes: jsonBytes.byteLength,
      fileCount: 0,
      checksumSha256,
      issues,
      existingMatch: null
    };
  }

  const rootObj = parsed as Record<string, unknown>;
  const rawManifestCandidate =
    rootObj.manifest && typeof rootObj.manifest === 'object'
      ? (rootObj.manifest as Record<string, unknown>)
      : rootObj;

  const baseName = fileName.replace(/\.json$/i, '').replace(/[_-]+/g, ' ').trim();
  const normalizedCandidate: Record<string, unknown> = {
    ...rawManifestCandidate,
    id:
      typeof rawManifestCandidate.id === 'string' && rawManifestCandidate.id.trim()
        ? rawManifestCandidate.id.trim()
        : slugifySimId(
            String(rawManifestCandidate.title || rawManifestCandidate.titleAr || baseName),
            checksumSha256
          ),
    title:
      typeof rawManifestCandidate.title === 'string' && rawManifestCandidate.title.trim()
        ? rawManifestCandidate.title.trim()
        : typeof rawManifestCandidate.titleAr === 'string' && rawManifestCandidate.titleAr.trim()
          ? rawManifestCandidate.titleAr.trim()
          : baseName || 'Interactive Medical Simulation',
    runtime:
      rawManifestCandidate.runtime === 'cardiac-cycle-v1'
        ? 'cardiac-cycle-v1'
        : 'html-sandbox',
    entryHtml: 'index.html'
  };

  // Normalize simplified structure items if AI used short keys
  if (Array.isArray(normalizedCandidate.structures)) {
    normalizedCandidate.structures = (normalizedCandidate.structures as Array<Record<string, unknown>>).map(
      (s, idx): AnatomicalStructureMeta => ({
        id: String(s.id || `struct_${idx + 1}`).trim(),
        nameEn: String(s.nameEn || s.name || s.nameAr || `Structure ${idx + 1}`).trim(),
        nameAr: String(s.nameAr || s.name || s.nameEn || `Structure ${idx + 1}`).trim(),
        category: (s.category as AnatomicalStructureMeta['category']) || 'organ',
        termLookupKeys: Array.isArray(s.termLookupKeys)
          ? s.termLookupKeys.map(String)
          : [String(s.nameEn || s.name || '')].filter(Boolean),
        physiologicalRoleAr: String(
          s.physiologicalRoleAr || s.descriptionAr || s.roleAr || s.description || ''
        ).trim(),
        physiologicalRoleEn: String(
          s.physiologicalRoleEn || s.descriptionEn || s.roleEn || ''
        ).trim(),
        clinicalNoteAr: typeof s.clinicalNoteAr === 'string' ? s.clinicalNoteAr : undefined,
        colorHex: typeof s.colorHex === 'string' ? s.colorHex : undefined
      })
    );
  }

  const manifest = validateManifestSchema(normalizedCandidate, issues);
  const encoder = new TextEncoder();
  const files: Record<string, Uint8Array> = {};

  // Support embedded string files map (e.g. { files: { "index.html": "...", "styles.css": "..." } })
  if (rootObj.files && typeof rootObj.files === 'object' && !Array.isArray(rootObj.files)) {
    for (const [rawPath, content] of Object.entries(rootObj.files as Record<string, unknown>)) {
      const check = validateSafeArchivePath(rawPath);
      if (!check.safe || !check.normalized) {
        issues.push({
          severity: 'error',
          code: 'ZIP_SLIP',
          filePath: rawPath,
          messageAr: `Unsafe file path inside JSON bundle: ${rawPath}`
        });
        continue;
      }
      if (typeof content === 'string') {
        files[check.normalized] = encoder.encode(content);
      }
    }
  }

  if (typeof rootObj.html === 'string' && rootObj.html.trim()) {
    files['index.html'] = encoder.encode(rootObj.html);
  }

  if (manifest && !files['index.html']) {
    files['index.html'] = encoder.encode(synthesizeInteractiveHtmlFromJsonManifest(manifest));
  }

  if (manifest) {
    files['data/spec.json'] = new Uint8Array(jsonBytes);
    const updatedManifest: SimulationManifest = {
      ...manifest,
      entryHtml: 'index.html',
      requiredFiles: Object.keys(files).includes('manifest.json')
        ? Object.keys(files)
        : ['manifest.json', ...Object.keys(files)]
    };
    files['manifest.json'] = encoder.encode(JSON.stringify(updatedManifest, null, 2));

    scanBundleForExternalDependencies(files, issues);
    const existingMatch = await attachDuplicateCheck(updatedManifest, checksumSha256, issues);
    const totalUncompressedBytes = Object.values(files).reduce((sum, b) => sum + b.byteLength, 0);
    const hasErrors = issues.some((i) => i.severity === 'error');

    return {
      valid: !hasErrors,
      detectedFormat: 'json',
      manifest: updatedManifest,
      files,
      totalUncompressedBytes,
      fileCount: Object.keys(files).length,
      checksumSha256,
      issues,
      existingMatch
    };
  }

  return {
    valid: false,
    detectedFormat: 'json',
    manifest: null,
    files: {},
    totalUncompressedBytes: jsonBytes.byteLength,
    fileCount: 0,
    checksumSha256,
    issues,
    existingMatch: null
  };
}

/**
 * Inspects and validates a `.zip` simulation archive.
 */
export async function inspectSimulationZipPackage(
  zipBytes: Uint8Array
): Promise<SimulationZipInspectionResult> {
  const checksumSha256 = await computeBytesSha256Hex(zipBytes);
  const unpacked = await unpackZipSecurely(zipBytes);
  const issues: SimulationZipValidationIssue[] = [...unpacked.issues];

  const files = stripSingleCommonRootFolder(unpacked.files);
  const fileCount = Object.keys(files).length;

  let manifest: SimulationManifest | null = null;
  const manifestBytes = files['manifest.json'];
  if (!manifestBytes) {
    issues.push({
      severity: 'error',
      code: 'MISSING_MANIFEST',
      filePath: 'manifest.json',
      messageAr: 'manifest.json is missing from the simulation package.'
    });
  } else {
    try {
      const parsed = JSON.parse(new TextDecoder().decode(manifestBytes));
      manifest = validateManifestSchema(parsed, issues);
    } catch {
      issues.push({
        severity: 'error',
        code: 'INVALID_MANIFEST',
        filePath: 'manifest.json',
        messageAr: 'Failed to parse JSON inside manifest.json.'
      });
    }
  }

  if (manifest) {
    for (const reqFile of manifest.requiredFiles) {
      if (!files[reqFile]) {
        issues.push({
          severity: 'error',
          code: 'MISSING_FILE',
          filePath: reqFile,
          messageAr: `Required file listed in manifest.json is missing from the package: ${reqFile}`
        });
      }
    }

    if (manifest.runtime === 'html-sandbox' && manifest.entryHtml && !files[manifest.entryHtml]) {
      issues.push({
        severity: 'error',
        code: 'MISSING_FILE',
        filePath: manifest.entryHtml,
        messageAr: `Main entry file (${manifest.entryHtml}) is missing from the package.`
      });
    }

    if (
      manifest.runtime === 'threejs-glb' &&
      manifest.entryModelGlb &&
      !files[manifest.entryModelGlb]
    ) {
      issues.push({
        severity: 'error',
        code: 'MISSING_FILE',
        filePath: manifest.entryModelGlb,
        messageAr: `3D model file (${manifest.entryModelGlb}) is missing from the package.`
      });
    }
  }

  scanBundleForExternalDependencies(files, issues);
  const existingMatch = await attachDuplicateCheck(manifest, checksumSha256, issues);

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return {
    valid: !hasErrors && Boolean(manifest),
    detectedFormat: 'zip',
    manifest,
    files,
    totalUncompressedBytes: unpacked.totalUncompressedBytes,
    fileCount,
    checksumSha256,
    issues,
    existingMatch
  };
}

/**
 * Unified multi-format inspector supporting `.zip`, standalone `.html`/`.htm`, and `.json`.
 */
export async function inspectSimulationImportInput(
  bytes: Uint8Array,
  fileName?: string
): Promise<SimulationZipInspectionResult> {
  const fmt = detectSimulationInputFormat(bytes, fileName);
  if (fmt === 'zip') return inspectSimulationZipPackage(bytes);
  if (fmt === 'html') return inspectStandaloneHtmlSimulation(bytes, fileName || 'simulation.html');
  return inspectJsonSimulation(bytes, fileName || 'simulation.json');
}

export async function installSimulationFromInput(params: {
  bytes: Uint8Array;
  fileName?: string;
  customTitleAr?: string;
  academicLinks?: SimulationAcademicLinks;
  source?: InstalledSimulationRecord['source'];
  allowUpdate?: boolean;
}): Promise<{
  status: 'installed' | 'updated' | 'skipped_duplicate' | 'rejected';
  record?: InstalledSimulationRecord;
  inspection: SimulationZipInspectionResult;
}> {
  const inspection = await inspectSimulationImportInput(params.bytes, params.fileName);
  if (!inspection.valid || !inspection.manifest) {
    return { status: 'rejected', inspection };
  }

  if (inspection.existingMatch && !params.allowUpdate) {
    const existing = await getInstalledSimulation(inspection.manifest.id);
    return {
      status: 'skipped_duplicate',
      record: existing || undefined,
      inspection
    };
  }

  const existing = await getInstalledSimulation(inspection.manifest.id);
  const now = new Date().toISOString();
  const fmt = inspection.detectedFormat || 'zip';
  const manifestToSave: SimulationManifest = params.customTitleAr?.trim()
    ? {
        ...inspection.manifest,
        titleAr: params.customTitleAr.trim()
      }
    : inspection.manifest;

  const mergedLinks: SimulationAcademicLinks = {
    academicLevel:
      params.academicLinks?.academicLevel ??
      existing?.academicLinks?.academicLevel ??
      manifestToSave.academicDefaults?.academicLevel ??
      '',
    academicTerm:
      params.academicLinks?.academicTerm ??
      existing?.academicLinks?.academicTerm ??
      manifestToSave.academicDefaults?.academicTerm ??
      '',
    blockId:
      params.academicLinks?.blockId ??
      existing?.academicLinks?.blockId ??
      manifestToSave.academicDefaults?.blockId ??
      '',
    subjectId:
      params.academicLinks?.subjectId ??
      existing?.academicLinks?.subjectId ??
      manifestToSave.academicDefaults?.subjectId ??
      '',
    topicId:
      params.academicLinks?.topicId ??
      existing?.academicLinks?.topicId ??
      manifestToSave.academicDefaults?.topicId ??
      ''
  };

  const defaultSource: InstalledSimulationRecord['source'] =
    fmt === 'html' ? 'html_import' : fmt === 'json' ? 'json_import' : 'zip_import';

  const record: InstalledSimulationRecord = {
    id: manifestToSave.id,
    title: manifestToSave.title,
    titleAr: manifestToSave.titleAr,
    version: manifestToSave.version,
    classification: manifestToSave.classification,
    runtime: manifestToSave.runtime,
    checksumSha256: inspection.checksumSha256,
    totalSizeBytes: inspection.totalUncompressedBytes,
    fileCount: inspection.fileCount,
    manifest: manifestToSave,
    academicLinks: mergedLinks,
    source: params.source || defaultSource,
    sourceFormat: fmt,
    sourceFileName: params.fileName,
    installedAt: existing?.installedAt || now,
    updatedAt: now
  };

  const saved = await saveInstalledSimulationPackage(record, inspection.files);
  return {
    status: existing ? 'updated' : 'installed',
    record: saved,
    inspection
  };
}

/**
 * Backward-compatible ZIP installation wrapper.
 */
export async function installSimulationFromZipBytes(params: {
  zipBytes: Uint8Array;
  academicLinks?: SimulationAcademicLinks;
  source?: InstalledSimulationRecord['source'];
  sourceFileName?: string;
  allowUpdate?: boolean;
}): Promise<{
  status: 'installed' | 'updated' | 'skipped_duplicate' | 'rejected';
  record?: InstalledSimulationRecord;
  inspection: SimulationZipInspectionResult;
}> {
  return installSimulationFromInput({
    bytes: params.zipBytes,
    fileName: params.sourceFileName || 'simulation.zip',
    academicLinks: params.academicLinks,
    source: params.source || 'zip_import',
    allowUpdate: params.allowUpdate
  });
}

/**
 * Generates the official, 100% offline, self-contained Cardiac Cycle 3D Simulation `.zip` package.
 */
export function buildCardiacCycleBenchmarkZip(): {
  fileName: string;
  zipBytes: Uint8Array;
  manifest: SimulationManifest;
} {
  const encoder = new TextEncoder();
  const manifest = createCardiacCycleBenchmarkManifest();
  const physiologyDataset = {
    model: 'UMEDT-Cardiac-Cycle-Wiggers-v1',
    defaultHeartRateBpm: 72,
    normalRanges: {
      heartRateBpm: [60, 100],
      lvSystolicMmHg: [100, 140],
      lvDiastolicMmHg: [4, 12],
      aorticSystolicMmHg: [100, 130],
      aorticDiastolicMmHg: [65, 85],
      edvMl: [110, 130],
      esvMl: [45, 55],
      ejectionFractionPct: [55, 70]
    },
    wiggersSamples72Bpm: sampleFullCardiacCycleCurves(72, 120)
  };

  const fallbackOfflineHtml = `<!DOCTYPE html>
<html lang="en" dir="ltr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${manifest.title}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main id="sim-root">
    <h1 dir="auto">${manifest.title || manifest.titleAr}</h1>
    <p dir="auto">${manifest.summaryEn || manifest.summaryAr}</p>
    <div id="status">UMEDT Offline Cardiac Cycle Package v${manifest.version}</div>
  </main>
  <script src="simulation.js"></script>
</body>
</html>`;

  const fallbackOfflineCss = `body{margin:0;background:#071318;color:#ecfdf5;font-family:system-ui,sans-serif;padding:16px;}
#sim-root{max-width:720px;margin:0 auto;border:1px solid #065f46;border-radius:16px;padding:16px;background:#0b1f26;}`;

  const fallbackOfflineJs = `(function(){
  if (window.parent && window.parent !== window) {
    window.parent.postMessage({ type: 'umedt:sim:ready', version: '${manifest.version}' }, '*');
  }
})();`;

  const files: Record<string, Uint8Array> = {
    'manifest.json': encoder.encode(JSON.stringify(manifest, null, 2)),
    'index.html': encoder.encode(fallbackOfflineHtml),
    'styles.css': encoder.encode(fallbackOfflineCss),
    'simulation.js': encoder.encode(fallbackOfflineJs),
    'data/cardiac_physiology.json': encoder.encode(JSON.stringify(physiologyDataset, null, 2))
  };

  const zipBytes = buildStandardZipArchive(files);
  return {
    fileName: `UMEDT-Cardiac-Cycle-3D-v${manifest.version}.zip`,
    zipBytes,
    manifest
  };
}
