import {
  InstalledSimulationRecord,
  SimulationAcademicLinks,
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
    reason: 'مورد خارجي عبر src/href (يُمنع استخدام CDN أو روابط إنترنت)'
  },
  {
    regex: /@import\s+(?:url\s*\(\s*)?["']?\s*(?:https?:)?\/\//i,
    reason: 'استيراد CSS خارجي عبر @import'
  },
  {
    regex: /url\s*\(\s*["']?\s*(?:https?:)?\/\//i,
    reason: 'مورد خارجي داخل CSS url(...)'
  },
  {
    regex: /\b(?:fetch|XMLHttpRequest|WebSocket|EventSource)\b[\s\S]{0,120}(?:https?:|wss?:)\/\//i,
    reason: 'اتصال شبكي خارجي عبر fetch/XHR/WebSocket'
  },
  {
    regex: /\bimport\s*(?:\([^)]*["']|[^;]*from\s*["'])\s*(?:https?:)?\/\//i,
    reason: 'استيراد وحدة JS خارجية من الإنترنت'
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
    // Fallback deterministic FNV-like 64-bit hex if subtle crypto unavailable
  }
  let h1 = 0x811c9dc5;
  let h2 = 0x9e3779b9;
  for (let i = 0; i < bytes.length; i++) {
    h1 = Math.imul(h1 ^ bytes[i], 0x01000193) >>> 0;
    h2 = Math.imul(h2 ^ (bytes[i] + i), 0x85ebca6b) >>> 0;
  }
  return `${h1.toString(16).padStart(8, '0')}${h2.toString(16).padStart(8, '0')}`;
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
    view.setUint16(pos + 6, 0x0800, true); // UTF-8 filename flag
    view.setUint16(pos + 8, 0, true); // Store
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

/**
 * Unpacks a standard ZIP archive (supporting Store=0 and Deflate=8 via Central Directory)
 * while enforcing strict Zip-Slip and Zip-Bomb protections.
 */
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
      messageAr: 'الملف صغير جداً ولا يطابق بنية أرشيف ZIP الصالحة.'
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findEocdOffset(zipBytes);
  if (eocdOffset < 0) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ZIP',
      messageAr: 'تعذر قراءة فهرس أرشيف ZIP (EOCD مفقود أو تالف).'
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
      messageAr: `عدد الملفات داخل الحزمة (${totalEntries}) يتجاوز الحد الأقصى المسموح (${MAX_ZIP_FILES}).`
    });
    return { files, totalUncompressedBytes: 0, issues };
  }

  if (cdOffset + cdSize > zipBytes.byteLength) {
    issues.push({
      severity: 'error',
      code: 'INVALID_ZIP',
      messageAr: 'بيانات الفهرس المركزي داخل ملف ZIP تالفة أو مقطوعة.'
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
        messageAr: 'توقف تحليل أرشيف ZIP بسبب توقيع ملف غير صالح.'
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

    // Ignore macOS metadata folders safely
    if (rawName.startsWith('__MACOSX/') || rawName.endsWith('/.DS_Store') || rawName === '.DS_Store') {
      continue;
    }

    const pathCheck = validateSafeArchivePath(rawName);
    if (!pathCheck.safe) {
      issues.push({
        severity: 'error',
        code: 'ZIP_SLIP',
        filePath: rawName,
        messageAr: `تم رفض المسار غير الآمن داخل الأرشيف (حماية Zip-Slip): ${rawName}`
      });
      continue;
    }

    // Skip pure directory entries
    if (rawName.endsWith('/') || !pathCheck.normalized) {
      continue;
    }

    if (uncompressedSize > MAX_SINGLE_FILE_BYTES) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        filePath: pathCheck.normalized,
        messageAr: `حجم الملف يتجاوز الحد الآمن المسموح: ${pathCheck.normalized}`
      });
      continue;
    }

    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_COMPRESSION_RATIO) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        filePath: pathCheck.normalized,
        messageAr: `تم رصد نسبة ضغط مشبوهة (حماية Zip-Bomb) في الملف: ${pathCheck.normalized}`
      });
      continue;
    }

    totalUncompressedBytes += uncompressedSize;
    if (totalUncompressedBytes > MAX_ZIP_UNCOMPRESSED_BYTES) {
      issues.push({
        severity: 'error',
        code: 'ZIP_BOMB',
        messageAr: 'إجمالي حجم حزمة المحاكاة بعد فك الضغط يتجاوز الحد الأقصى الآمن (120MB).'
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
        messageAr: `ترويسة الملف المحلية غير صالحة للملف: ${pathCheck.normalized}`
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
        messageAr: `بيانات الملف مقطوعة داخل الأرشيف: ${pathCheck.normalized}`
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
          messageAr: `تعذر فك ضغط الملف (${pathCheck.normalized}): تأكد من استخدام ضغط ZIP قياسي (Store/Deflate).`
        });
      }
    } else {
      issues.push({
        severity: 'error',
        code: 'UNSUPPORTED_COMPRESSION',
        filePath: pathCheck.normalized,
        messageAr: `خوارزمية الضغط (${compression}) غير مدعومة في الملف: ${pathCheck.normalized}`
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

  // If every file sits inside a single top-level folder (e.g. "my-sim/manifest.json"), strip it cleanly.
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
      messageAr: 'ملف manifest.json غير صالح أو ليس كائن JSON.'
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
      messageAr: 'معرّف المحاكاة (id) في manifest.json مفقود أو يحتوي على رموز غير صالحة.'
    });
  }
  if (!title) {
    issues.push({
      severity: 'error',
      code: 'INVALID_MANIFEST',
      filePath: 'manifest.json',
      messageAr: 'عنوان المحاكاة (title) مفقود في manifest.json.'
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
        : title,
    summaryEn: typeof obj.summaryEn === 'string' ? obj.summaryEn.trim() : undefined,
    specialty: typeof obj.specialty === 'string' ? obj.specialty.trim() : undefined,
    tags: Array.isArray(obj.tags) ? obj.tags.map(String).filter(Boolean) : [],
    educationalObjectivesAr: Array.isArray(obj.educationalObjectivesAr)
      ? obj.educationalObjectivesAr.map(String).filter(Boolean)
      : [],
    equations: Array.isArray(obj.equations) ? obj.equations.map(String).filter(Boolean) : [],
    parameters: Array.isArray(obj.parameters) ? (obj.parameters as SimulationManifest['parameters']) : [],
    stages: Array.isArray(obj.stages) ? (obj.stages as SimulationManifest['stages']) : [],
    structures: Array.isArray(obj.structures) ? (obj.structures as SimulationManifest['structures']) : [],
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
          messageAr: `تم رفض الحزمة لأنها تحتوي على اعتماد خارجي على الإنترنت في (${filePath}): ${rule.reason}. يجب أن تكون الحزمة محلية 100% دون CDN.`
        });
        break;
      }
    }
  }
}

/**
 * Inspects and validates an uploaded or generated simulation `.zip` package
 * without installing it yet. Detects missing manifest/files, Zip-Slip, Zip-Bomb,
 * external CDN/network references, and existing installed duplicates.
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
      messageAr: 'ملف manifest.json مفقود داخل حزمة المحاكاة.'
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
        messageAr: 'تعذر تحليل JSON داخل manifest.json.'
      });
    }
  }

  if (manifest) {
    // Check declared required files
    for (const reqFile of manifest.requiredFiles) {
      if (!files[reqFile]) {
        issues.push({
          severity: 'error',
          code: 'MISSING_FILE',
          filePath: reqFile,
          messageAr: `ملف مطلوب مذكور في manifest.json غير موجود داخل الحزمة: ${reqFile}`
        });
      }
    }

    if (manifest.runtime === 'html-sandbox' && manifest.entryHtml && !files[manifest.entryHtml]) {
      issues.push({
        severity: 'error',
        code: 'MISSING_FILE',
        filePath: manifest.entryHtml,
        messageAr: `ملف التشغيل الرئيسي (${manifest.entryHtml}) غير موجود داخل الحزمة.`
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
        messageAr: `ملف النموذج ثلاثي الأبعاد (${manifest.entryModelGlb}) غير موجود داخل الحزمة.`
      });
    }
  }

  // Enforce 100% offline rule across all HTML/JS/CSS/SVG files
  scanBundleForExternalDependencies(files, issues);

  // Check duplicate / update against currently installed simulations
  let existingMatch: SimulationZipInspectionResult['existingMatch'] = null;
  if (manifest?.id) {
    const existing = await getInstalledSimulation(manifest.id);
    if (existing) {
      const sameChecksum = existing.checksumSha256 === checksumSha256;
      existingMatch = {
        id: existing.id,
        version: existing.version,
        sameChecksum
      };
      issues.push({
        severity: 'warning',
        code: sameChecksum ? 'DUPLICATE_EXACT' : 'DUPLICATE_UPDATE',
        messageAr: sameChecksum
          ? `هذه النسخة (${manifest.version}) مثبّتة مسبقاً بنفس البصمة الرقمية.`
          : `المحاكاة مثبّتة مسبقاً بإصدار (${existing.version}) ويمكن تحديثها بأمان إلى (${manifest.version}).`
      });
    }
  }

  const hasErrors = issues.some((issue) => issue.severity === 'error');
  return {
    valid: !hasErrors && Boolean(manifest),
    manifest,
    files,
    totalUncompressedBytes: unpacked.totalUncompressedBytes,
    fileCount,
    checksumSha256,
    issues,
    existingMatch
  };
}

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
  const inspection = await inspectSimulationZipPackage(params.zipBytes);
  if (!inspection.valid || !inspection.manifest) {
    return { status: 'rejected', inspection };
  }

  if (inspection.existingMatch) {
    if (inspection.existingMatch.sameChecksum && !params.allowUpdate) {
      const existing = await getInstalledSimulation(inspection.manifest.id);
      return {
        status: 'skipped_duplicate',
        record: existing || undefined,
        inspection
      };
    }
    if (!params.allowUpdate) {
      return { status: 'skipped_duplicate', inspection };
    }
  }

  const existing = await getInstalledSimulation(inspection.manifest.id);
  const now = new Date().toISOString();

  const mergedLinks: SimulationAcademicLinks = {
    academicLevel:
      params.academicLinks?.academicLevel ??
      existing?.academicLinks?.academicLevel ??
      inspection.manifest.academicDefaults?.academicLevel ??
      '',
    academicTerm:
      params.academicLinks?.academicTerm ??
      existing?.academicLinks?.academicTerm ??
      inspection.manifest.academicDefaults?.academicTerm ??
      '',
    blockId:
      params.academicLinks?.blockId ??
      existing?.academicLinks?.blockId ??
      inspection.manifest.academicDefaults?.blockId ??
      '',
    subjectId:
      params.academicLinks?.subjectId ??
      existing?.academicLinks?.subjectId ??
      inspection.manifest.academicDefaults?.subjectId ??
      '',
    topicId:
      params.academicLinks?.topicId ??
      existing?.academicLinks?.topicId ??
      inspection.manifest.academicDefaults?.topicId ??
      ''
  };

  const record: InstalledSimulationRecord = {
    id: inspection.manifest.id,
    title: inspection.manifest.title,
    titleAr: inspection.manifest.titleAr,
    version: inspection.manifest.version,
    classification: inspection.manifest.classification,
    runtime: inspection.manifest.runtime,
    checksumSha256: inspection.checksumSha256,
    totalSizeBytes: inspection.totalUncompressedBytes,
    fileCount: inspection.fileCount,
    manifest: inspection.manifest,
    academicLinks: mergedLinks,
    source: params.source || 'zip_import',
    sourceFileName: params.sourceFileName,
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
 * Generates the official, 100% offline, self-contained Cardiac Cycle 3D Simulation `.zip` package.
 * Passes the exact same ZIP validation, offline security scan, and IndexedDB installer used for
 * external AI-generated simulation packages.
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
<html lang="ar" dir="rtl">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${manifest.title}</title>
  <link rel="stylesheet" href="styles.css" />
</head>
<body>
  <main id="sim-root">
    <h1>${manifest.titleAr || manifest.title}</h1>
    <p>${manifest.summaryAr}</p>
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
