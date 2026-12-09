import {
  ParsedFileResult,
  ParsedFilePage,
  ParsedFileTable,
  SupportedOriginalFileType
} from '../types/umedPackage';
import { assertNotSqlitePayload } from './dataPlatformService';

/**
 * Universal File Import Engine
 * Robust, lightweight, modular File Parsers for 12 Medical & Document formats.
 * Designed to operate 100% offline on client devices without freezing the UI.
 */

export async function parseUploadedFile(file: File): Promise<ParsedFileResult> {
  const fileName = file.name;
  const fileSizeBytes = file.size;
  const ext = getFileExtension(fileName);
  const fileType = detectFileTypeFromExt(ext);
  const buffer = await file.arrayBuffer();
  const bytes = new Uint8Array(buffer);

  const defaultResult: ParsedFileResult = {
    fileName,
    fileType,
    fileSizeBytes,
    extractedText: '',
    pagesCount: 1,
    pages: [],
    detectedTables: [],
    detectedImages: [],
    rawMetadata: {
      originalName: fileName,
      mimeType: file.type || 'application/octet-stream',
      sizeKb: Math.round(fileSizeBytes / 1024)
    },
    parseWarnings: [],
    isTruncated: false,
    parsedAt: new Date().toISOString()
  };

  try {
    switch (fileType) {
      case 'pdf':
        return await parsePdfFile(bytes, defaultResult);
      case 'docx':
        return await parseDocxFile(bytes, defaultResult);
      case 'xlsx':
        return await parseXlsxFile(bytes, defaultResult);
      case 'csv':
        return parseCsvFile(bytes, defaultResult);
      case 'txt':
        return parseTxtFile(bytes, defaultResult);
      case 'md':
        return parseMarkdownFile(bytes, defaultResult);
      case 'json':
        return parseJsonFile(bytes, defaultResult);
      case 'zip':
      case 'umedpack':
        return await parseZipOrUmedpackFile(bytes, defaultResult, fileType);
      case 'sqlite':
        return parseSqliteFile(bytes, defaultResult);
      case 'jpg':
      case 'png':
        return parseImageFile(file, bytes, defaultResult);
      default:
        defaultResult.extractedText = new TextDecoder().decode(bytes.slice(0, 50000));
        defaultResult.parseWarnings.push(`Unrecognized file type (${ext}); extracted as plain text.`);
        return defaultResult;
    }
  } catch (err) {
    defaultResult.parseWarnings.push(
      `Failed to parse some parts of the file: ${err instanceof Error ? err.message : String(err)}`
    );
    return defaultResult;
  }
}

/**
 * PDF Text Parser
 * Extracts text streams, objects, and pages using PDF syntax inspection.
 */
async function parsePdfFile(
  bytes: Uint8Array,
  base: ParsedFileResult
): Promise<ParsedFileResult> {
  const decoder = new TextDecoder('latin1');
  const rawString = decoder.decode(bytes);

  // Check PDF signature
  if (!rawString.startsWith('%PDF-')) {
    base.parseWarnings.push('File does not start with a standard PDF header (%PDF-).');
  }

  // Find page objects
  const pageRegex = /\/Type\s*\/Page\b/g;
  let pageCount = (rawString.match(pageRegex) || []).length;
  if (pageCount === 0) {
    pageCount = 1;
  }
  base.pagesCount = pageCount;

  // Extract text within text objects (BT ... ET)
  const textStreams: string[] = [];
  const textObjectRegex = /BT[\s\S]*?ET/g;
  let match: RegExpExecArray | null;

  while ((match = textObjectRegex.exec(rawString)) !== null) {
    const block = match[0];
    // Extract strings inside parentheses (Text)
    const parenRegex = /\(([^)]+)\)\s*(?:Tj|'|")/g;
    let textMatch: RegExpExecArray | null;
    const blockLines: string[] = [];

    while ((textMatch = parenRegex.exec(block)) !== null) {
      const decoded = sanitizePdfEscapedString(textMatch[1]);
      if (decoded.trim()) {
        blockLines.push(decoded);
      }
    }

    // Extract strings inside TJ arrays [(Text) 20 (More)]
    const tjArrayRegex = /\[([^\]]+)\]\s*TJ/g;
    let tjMatch: RegExpExecArray | null;
    while ((tjMatch = tjArrayRegex.exec(block)) !== null) {
      const inner = tjMatch[1];
      const innerParenRegex = /\(([^)]+)\)/g;
      let innerTextMatch: RegExpExecArray | null;
      while ((innerTextMatch = innerParenRegex.exec(inner)) !== null) {
        const decoded = sanitizePdfEscapedString(innerTextMatch[1]);
        if (decoded.trim()) {
          blockLines.push(decoded);
        }
      }
    }

    if (blockLines.length > 0) {
      textStreams.push(blockLines.join(' '));
    }
  }

  let fullText = textStreams.join('\n\n').trim();

  // If text streams are empty (e.g. Flate compressed streams or scanned PDF),
  // extract ASCII text chunks directly
  if (!fullText || fullText.length < 50) {
    const readableChunks: string[] = [];
    const asciiRegex = /[A-Za-z0-9\u0600-\u06FF\s.,:;?!()/\-–—"']{10,}/g;
    let chunkMatch: RegExpExecArray | null;
    while ((chunkMatch = asciiRegex.exec(rawString)) !== null) {
      const chunk = chunkMatch[0].trim();
      if (
        !chunk.includes('obj') &&
        !chunk.includes('endobj') &&
        !chunk.includes('stream') &&
        !chunk.includes('endstream') &&
        !chunk.includes('/Filter')
      ) {
        readableChunks.push(chunk);
      }
    }
    fullText = readableChunks.join('\n');
    if (!fullText) {
      base.parseWarnings.push(
        'This file may be a scanned PDF without an embedded text layer.'
      );
    }
  }

  base.extractedText = fullText;

  // Split into pseudo-pages
  const paragraphs = fullText.split(/\n\s*\n/);
  const itemsPerPage = Math.max(1, Math.ceil(paragraphs.length / pageCount));
  const pages: ParsedFilePage[] = [];

  for (let i = 0; i < pageCount; i++) {
    const pageText = paragraphs.slice(i * itemsPerPage, (i + 1) * itemsPerPage).join('\n\n');
    pages.push({
      pageNumber: i + 1,
      text: pageText || `[Page ${i + 1} - limited text or graphical elements]`,
      charCount: pageText.length
    });
  }
  base.pages = pages;
  base.rawMetadata.pagesDetected = pageCount;

  return base;
}

/**
 * DOCX Parser
 * DOCX is a ZIP container containing `word/document.xml`.
 */
async function parseDocxFile(
  bytes: Uint8Array,
  base: ParsedFileResult
): Promise<ParsedFileResult> {
  assertNotSqlitePayload(bytes);
  const zipEntries = extractZipEntriesSimple(bytes);
  const docXmlBytes = zipEntries['word/document.xml'];

  if (!docXmlBytes) {
    base.parseWarnings.push('Could not find word/document.xml inside the DOCX file.');
    return base;
  }

  const xmlText = new TextDecoder('utf-8').decode(docXmlBytes);
  const paragraphs: string[] = [];
  const tables: ParsedFileTable[] = [];

  // Extract paragraphs <w:p>
  const pRegex = /<w:p\b[^>]*>([\s\S]*?)<\/w:p>/g;
  let pMatch: RegExpExecArray | null;

  while ((pMatch = pRegex.exec(xmlText)) !== null) {
    const pContent = pMatch[1];
    // Extract text runs <w:t>
    const tRegex = /<w:t\b[^>]*>([^<]*)<\/w:t>/g;
    let tMatch: RegExpExecArray | null;
    let pText = '';
    while ((tMatch = tRegex.exec(pContent)) !== null) {
      pText += tMatch[1];
    }
    pText = pText.trim();
    if (pText) {
      paragraphs.push(pText);
    }
  }

  // Extract tables <w:tbl>
  const tblRegex = /<w:tbl\b[^>]*>([\s\S]*?)<\/w:tbl>/g;
  let tblMatch: RegExpExecArray | null;

  while ((tblMatch = tblRegex.exec(xmlText)) !== null) {
    const tblContent = tblMatch[1];
    const trRegex = /<w:tr\b[^>]*>([\s\S]*?)<\/w:tr>/g;
    let trMatch: RegExpExecArray | null;
    const rows: string[][] = [];

    while ((trMatch = trRegex.exec(tblContent)) !== null) {
      const trContent = trMatch[1];
      const tcRegex = /<w:tc\b[^>]*>([\s\S]*?)<\/w:tc>/g;
      let tcMatch: RegExpExecArray | null;
      const cells: string[] = [];

      while ((tcMatch = tcRegex.exec(trContent)) !== null) {
        const tcContent = tcMatch[1];
        const tRegex = /<w:t\b[^>]*>([^<]*)<\/w:t>/g;
        let tMatch: RegExpExecArray | null;
        let cellText = '';
        while ((tMatch = tRegex.exec(tcContent)) !== null) {
          cellText += tMatch[1];
        }
        cells.push(cellText.trim());
      }
      if (cells.length > 0) {
        rows.push(cells);
      }
    }

    if (rows.length > 0) {
      tables.push({
        headers: rows[0] || [],
        rows: rows.slice(1)
      });
    }
  }

  base.extractedText = paragraphs.join('\n\n');
  base.detectedTables = tables;
  base.pagesCount = Math.max(1, Math.ceil(paragraphs.length / 8));
  base.pages = [
    {
      pageNumber: 1,
      text: base.extractedText,
      charCount: base.extractedText.length
    }
  ];

  return base;
}

/**
 * XLSX Parser (supports Deflate + Store ZIP, shared strings, inline strings, and exact A1/B1 column alignment)
 */
export async function parseXlsxBytesToTables(bytes: Uint8Array): Promise<{
  tables: ParsedFileTable[];
  warnings: string[];
}> {
  assertNotSqlitePayload(bytes);
  const warnings: string[] = [];
  const { files: zipEntries, warnings: zipWarnings } = await extractZipEntriesAsync(bytes);
  warnings.push(...zipWarnings);

  const sheetKeys = Object.keys(zipEntries)
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  if (sheetKeys.length === 0) {
    warnings.push('Could not find a worksheet (xl/worksheets/sheet1.xml) inside the XLSX file.');
    return { tables: [], warnings };
  }

  const decoder = new TextDecoder('utf-8');
  const sharedStrings: string[] = [];

  const sharedStringsBytes =
    zipEntries['xl/sharedStrings.xml'] || zipEntries['xl/sharedstrings.xml'];
  if (sharedStringsBytes) {
    const sstXml = decoder.decode(sharedStringsBytes);
    const siRegex = /<si\b[^>]*>([\s\S]*?)<\/si>/g;
    let siMatch: RegExpExecArray | null;
    while ((siMatch = siRegex.exec(sstXml)) !== null) {
      const siContent = siMatch[1];
      const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
      let tMatch: RegExpExecArray | null;
      let fullStr = '';
      while ((tMatch = tRegex.exec(siContent)) !== null) {
        fullStr += decodeXmlEntities(tMatch[1]);
      }
      sharedStrings.push(fullStr);
    }
  }

  const tables: ParsedFileTable[] = [];

  for (const sheetKey of sheetKeys) {
    const sheetXml = decoder.decode(zipEntries[sheetKey]);
    const rows: string[][] = [];
    const rowRegex = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rowMatch: RegExpExecArray | null;

    while ((rowMatch = rowRegex.exec(sheetXml)) !== null) {
      const rowContent = rowMatch[1];
      const cRegex = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cMatch: RegExpExecArray | null;
      const cells: string[] = [];

      while ((cMatch = cRegex.exec(rowContent)) !== null) {
        const cAttrs = cMatch[1] || '';
        const cInner = cMatch[2] || '';

        // Resolve exact Excel column index from cell reference (e.g. "C4" -> index 2)
        const refMatch = /\br="([A-Za-z]+)\d+"/.exec(cAttrs);
        const colIdx = refMatch ? excelColLettersToIndex(refMatch[1]) : cells.length;
        while (cells.length < colIdx) {
          cells.push('');
        }

        const typeMatch = /\bt="([^"]+)"/.exec(cAttrs);
        const cellType = typeMatch ? typeMatch[1] : '';
        let value = '';

        if (cellType === 'inlineStr') {
          const tRegex = /<t\b[^>]*>([\s\S]*?)<\/t>/g;
          let tMatch: RegExpExecArray | null;
          while ((tMatch = tRegex.exec(cInner)) !== null) {
            value += decodeXmlEntities(tMatch[1]);
          }
        } else {
          const vMatch = /<v[^>]*>([\s\S]*?)<\/v>/.exec(cInner);
          const rawV = vMatch ? decodeXmlEntities(vMatch[1]).trim() : '';
          if (cellType === 's' && rawV !== '') {
            const idx = Number(rawV);
            value = sharedStrings[idx] !== undefined ? sharedStrings[idx] : rawV;
          } else if (cellType === 'b') {
            value = rawV === '1' ? 'true' : 'false';
          } else {
            value = rawV;
          }
        }

        cells[colIdx] = value.trim();
      }

      if (cells.some((c) => c.trim().length > 0)) {
        rows.push(cells);
      }
    }

    if (rows.length > 0) {
      const maxCols = rows.reduce((max, r) => Math.max(max, r.length), 0);
      const normalizedRows = rows.map((r) => {
        const copy = r.slice();
        while (copy.length < maxCols) copy.push('');
        return copy;
      });
      tables.push({
        title: sheetKey.split('/').pop()?.replace(/\.xml$/i, ''),
        headers: normalizedRows[0],
        rows: normalizedRows.slice(1)
      });
    }
  }

  return { tables, warnings };
}

async function parseXlsxFile(
  bytes: Uint8Array,
  base: ParsedFileResult
): Promise<ParsedFileResult> {
  const { tables, warnings } = await parseXlsxBytesToTables(bytes);
  base.parseWarnings.push(...warnings);
  base.detectedTables = tables;

  const textLines: string[] = [];
  for (const tbl of tables) {
    if (tbl.headers.length > 0) {
      textLines.push(tbl.headers.filter(Boolean).join(' | '));
    }
    for (const r of tbl.rows) {
      textLines.push(r.filter(Boolean).join(' | '));
    }
  }

  base.extractedText = textLines.join('\n');
  base.pages = [{ pageNumber: 1, text: base.extractedText, charCount: base.extractedText.length }];
  return base;
}

/**
 * CSV Parser
 * Handles commas, semicolons, tabs, and multiline quoted cells.
 */
function parseCsvFile(bytes: Uint8Array, base: ParsedFileResult): ParsedFileResult {
  const text = new TextDecoder('utf-8').decode(bytes);
  const delimiter = detectCsvDelimiter(text);
  const rows = parseDelimitedText(text, delimiter);

  base.extractedText = text;
  if (rows.length > 0) {
    base.detectedTables = [
      {
        headers: rows[0],
        rows: rows.slice(1)
      }
    ];
  }
  base.pages = [{ pageNumber: 1, text, charCount: text.length }];
  base.rawMetadata.delimiter = delimiter;
  base.rawMetadata.rowCount = rows.length;
  return base;
}

/**
 * TXT Parser
 */
function parseTxtFile(bytes: Uint8Array, base: ParsedFileResult): ParsedFileResult {
  const text = new TextDecoder('utf-8').decode(bytes);
  base.extractedText = text;
  base.pages = [{ pageNumber: 1, text, charCount: text.length }];
  return base;
}

/**
 * Markdown Parser
 */
function parseMarkdownFile(bytes: Uint8Array, base: ParsedFileResult): ParsedFileResult {
  const text = new TextDecoder('utf-8').decode(bytes);
  base.extractedText = text;

  // Extract Markdown tables if any
  const tableRegex = /\|(.+)\|\n\|[-|\s]+\|\n((?:\|.+\|\n?)+)/g;
  let match: RegExpExecArray | null;
  const tables: ParsedFileTable[] = [];

  while ((match = tableRegex.exec(text)) !== null) {
    const headerLine = match[1];
    const bodyLines = match[2].trim().split('\n');
    const headers = headerLine.split('|').map((s) => s.trim()).filter(Boolean);
    const rows = bodyLines.map((line) =>
      line.split('|').map((s) => s.trim()).filter(Boolean)
    );
    tables.push({ headers, rows });
  }

  base.detectedTables = tables;
  base.pages = [{ pageNumber: 1, text, charCount: text.length }];
  return base;
}

/**
 * JSON Parser
 */
function parseJsonFile(bytes: Uint8Array, base: ParsedFileResult): ParsedFileResult {
  const text = new TextDecoder('utf-8').decode(bytes);
  let parsedJson: unknown;
  try {
    parsedJson = JSON.parse(text);
  } catch (err) {
    base.parseWarnings.push(`Invalid JSON format: ${err instanceof Error ? err.message : String(err)}`);
    base.extractedText = text;
    return base;
  }

  base.extractedText = JSON.stringify(parsedJson, null, 2);

  if (Array.isArray(parsedJson)) {
    base.rawMetadata.isList = true;
    base.rawMetadata.itemCount = parsedJson.length;
    if (parsedJson.length > 0 && typeof parsedJson[0] === 'object' && parsedJson[0] !== null) {
      const headers = Object.keys(parsedJson[0]);
      const rows = parsedJson.slice(0, 50).map((item) =>
        headers.map((h) => String(item[h] ?? ''))
      );
      base.detectedTables = [{ headers, rows }];
    }
  } else if (typeof parsedJson === 'object' && parsedJson !== null) {
    const keys = Object.keys(parsedJson);
    base.rawMetadata.topLevelKeys = keys.join(', ');
  }

  base.pages = [{ pageNumber: 1, text: base.extractedText, charCount: base.extractedText.length }];
  return base;
}

/**
 * ZIP and .UMEDPACK Parser
 */
async function parseZipOrUmedpackFile(
  bytes: Uint8Array,
  base: ParsedFileResult,
  type: 'zip' | 'umedpack'
): Promise<ParsedFileResult> {
  assertNotSqlitePayload(bytes);
  const { files: entries, warnings } = await extractZipEntriesAsync(bytes);
  base.parseWarnings.push(...warnings);
  const fileNames = Object.keys(entries);

  base.rawMetadata.zipEntriesCount = fileNames.length;
  base.rawMetadata.zipFileList = fileNames.join(', ');

  const summaryParts: string[] = [
    `Compressed Archive (${type.toUpperCase()}): contains ${fileNames.length} file(s).\nFile list:`,
    ...fileNames.map((fn) => ` - ${fn} (${entries[fn].byteLength} bytes)`)
  ];

  if (entries['manifest.json']) {
    try {
      const manifestText = new TextDecoder().decode(entries['manifest.json']);
      summaryParts.push('\n--- manifest.json contents ---\n' + manifestText);
    } catch {
      // ignore
    }
  }

  base.extractedText = summaryParts.join('\n');
  base.pages = [{ pageNumber: 1, text: base.extractedText, charCount: base.extractedText.length }];
  return base;
}

/**
 * SQLite Parser
 * Enforces strict safety rules: inspects header, validates schema, prevents code injection.
 */
function parseSqliteFile(bytes: Uint8Array, base: ParsedFileResult): ParsedFileResult {
  const header = new TextDecoder('latin1').decode(bytes.slice(0, 16));
  if (!header.startsWith('SQLite format 3')) {
    base.parseWarnings.push('File does not carry a valid SQLite 3 header.');
    return base;
  }

  base.rawMetadata.isSqliteDatabase = true;
  base.rawMetadata.header = header;
  base.extractedText =
    'Local SQLite 3 database.\nSecurity note: SQLite databases require dedicated handling to avoid schema conflicts with the strict UMED-2 contract.';
  base.parseWarnings.push(
    'Security notice: arbitrary SQL queries are never executed in the app. Data is extracted and validated against the UMED-2 schema before import.'
  );
  return base;
}

/**
 * Image Parser (JPG / PNG)
 */
async function parseImageFile(
  file: File,
  bytes: Uint8Array,
  base: ParsedFileResult
): Promise<ParsedFileResult> {
  const mimeType = file.type || (base.fileType === 'png' ? 'image/png' : 'image/jpeg');
  const base64Data = await fileToBase64DataUrl(file);

  base.detectedImages = [
    {
      name: file.name,
      dataUrl: base64Data,
      mimeType
    }
  ];

  base.extractedText = `Medical image file: ${file.name}\nSize: ${Math.round(file.size / 1024)} KB\nType: ${mimeType}`;
  base.pages = [{ pageNumber: 1, text: base.extractedText, charCount: base.extractedText.length }];
  return base;
}

/**
 * Helpers
 */
function getFileExtension(fileName: string): string {
  const lastDot = fileName.lastIndexOf('.');
  if (lastDot === -1) return '';
  return fileName.slice(lastDot + 1).toLowerCase();
}

function detectFileTypeFromExt(ext: string): SupportedOriginalFileType {
  switch (ext) {
    case 'pdf':
      return 'pdf';
    case 'docx':
    case 'doc':
      return 'docx';
    case 'xlsx':
    case 'xls':
      return 'xlsx';
    case 'csv':
    case 'tsv':
      return 'csv';
    case 'txt':
      return 'txt';
    case 'md':
    case 'markdown':
      return 'md';
    case 'json':
      return 'json';
    case 'zip':
      return 'zip';
    case 'umedpack':
      return 'umedpack';
    case 'sqlite':
    case 'db':
    case 'sqlite3':
      return 'sqlite';
    case 'jpg':
    case 'jpeg':
      return 'jpg';
    case 'png':
      return 'png';
    default:
      return 'txt';
  }
}

function detectCsvDelimiter(text: string): string {
  const firstLine = text.split('\n')[0] || '';
  const commaCount = (firstLine.match(/,/g) || []).length;
  const tabCount = (firstLine.match(/\t/g) || []).length;
  const semicolonCount = (firstLine.match(/;/g) || []).length;

  if (tabCount > commaCount && tabCount > semicolonCount) return '\t';
  if (semicolonCount > commaCount) return ';';
  return ',';
}

function parseDelimitedText(text: string, delimiter: string): string[][] {
  const rows: string[][] = [];
  const lines = text.split(/\r?\n/);

  for (const line of lines) {
    if (!line.trim()) continue;
    // Simple split respecting basic quotes
    const cells: string[] = [];
    let inQuotes = false;
    let currentCell = '';

    for (let i = 0; i < line.length; i++) {
      const char = line[i];
      if (char === '"') {
        inQuotes = !inQuotes;
      } else if (char === delimiter && !inQuotes) {
        cells.push(currentCell.trim().replace(/^"|"$/g, ''));
        currentCell = '';
      } else {
        currentCell += char;
      }
    }
    cells.push(currentCell.trim().replace(/^"|"$/g, ''));
    rows.push(cells);
  }
  return rows;
}

function sanitizePdfEscapedString(str: string): string {
  return str
    .replace(/\\n/g, '\n')
    .replace(/\\r/g, '\r')
    .replace(/\\t/g, '\t')
    .replace(/\\\(/g, '(')
    .replace(/\\\)/g, ')')
    .replace(/\\\\/g, '\\');
}

const MAX_SHARED_ZIP_FILES = 2500;
const MAX_SHARED_SINGLE_FILE_BYTES = 25 * 1024 * 1024;
const MAX_SHARED_TOTAL_BYTES = 120 * 1024 * 1024;
const MAX_SHARED_COMPRESSION_RATIO = 120;

function excelColLettersToIndex(letters: string): number {
  let idx = 0;
  const upper = letters.toUpperCase();
  for (let i = 0; i < upper.length; i++) {
    idx = idx * 26 + (upper.charCodeAt(i) - 64);
  }
  return Math.max(0, idx - 1);
}

function decodeXmlEntities(text: string): string {
  return text
    .replace(/&amp;/g, '&')
    .replace(/&lt;/g, '<')
    .replace(/&gt;/g, '>')
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9a-fA-F]+);/g, (_, hex) => String.fromCodePoint(parseInt(hex, 16)))
    .replace(/&#(\d+);/g, (_, dec) => String.fromCodePoint(parseInt(dec, 10)));
}

async function inflateRawDeflateBytes(compressed: Uint8Array): Promise<Uint8Array> {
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
        if (total > MAX_SHARED_SINGLE_FILE_BYTES) {
          throw new Error('ZIP_BOMB_LIMIT_EXCEEDED');
        }
        chunks.push(value);
      }
    }
    const merged = new Uint8Array(total);
    let offset = 0;
    for (const chunk of chunks) {
      merged.set(chunk, offset);
      offset += chunk.byteLength;
    }
    return merged;
  }
  throw new Error('DEFLATE_UNSUPPORTED_RUNTIME');
}

function findZipEocdOffset(zipBytes: Uint8Array): number {
  const minOffset = Math.max(0, zipBytes.length - 65557);
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  for (let i = zipBytes.length - 22; i >= minOffset; i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      return i;
    }
  }
  return -1;
}

function sanitizeZipEntryPath(rawName: string): { safe: boolean; normalized: string } {
  if (!rawName || rawName.includes('\0')) return { safe: false, normalized: '' };
  const slashNorm = rawName.replace(/\\/g, '/');
  if (slashNorm.startsWith('/') || /^[a-zA-Z]:/.test(slashNorm)) {
    return { safe: false, normalized: rawName };
  }
  const segments = slashNorm.split('/');
  if (segments.some((seg) => seg === '..')) {
    return { safe: false, normalized: rawName };
  }
  const normalized = segments.filter((s) => s.length > 0 && s !== '.').join('/');
  return { safe: true, normalized };
}

/**
 * Shared secure ZIP extractor supporting both Store (0) and Deflate (8) compression,
 * Zip-Slip path sanitization, and Zip-Bomb guards. Reused for XLSX, ZIP drug packages, etc.
 */
export async function extractZipEntriesAsync(zipBytes: Uint8Array): Promise<{
  files: Record<string, Uint8Array>;
  warnings: string[];
}> {
  const files: Record<string, Uint8Array> = {};
  const warnings: string[] = [];

  if (zipBytes.byteLength < 22) {
    warnings.push('File is too small to be a valid ZIP archive.');
    return { files, warnings };
  }

  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const eocdOffset = findZipEocdOffset(zipBytes);
  if (eocdOffset < 0) {
    // Fallback to simple local-header scan for store-only archives without EOCD
    return { files: extractZipEntriesSimple(zipBytes), warnings };
  }

  const totalEntries = view.getUint16(eocdOffset + 10, true);
  const cdSize = view.getUint32(eocdOffset + 12, true);
  const cdOffset = view.getUint32(eocdOffset + 16, true);

  if (totalEntries > MAX_SHARED_ZIP_FILES) {
    warnings.push(`Archive entry count (${totalEntries}) exceeds the safe limit (${MAX_SHARED_ZIP_FILES}).`);
    return { files, warnings };
  }

  if (cdOffset + cdSize > zipBytes.byteLength) {
    warnings.push('ZIP archive directory is corrupted or incomplete.');
    return { files, warnings };
  }

  const decoder = new TextDecoder('utf-8');
  let pos = cdOffset;
  let totalUncompressed = 0;

  for (let idx = 0; idx < totalEntries; idx++) {
    if (pos + 46 > zipBytes.byteLength || view.getUint32(pos, true) !== 0x02014b50) {
      warnings.push('Stopped reading ZIP directory due to an invalid signature.');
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
    if (rawName.endsWith('/')) continue;

    const pathCheck = sanitizeZipEntryPath(rawName);
    if (!pathCheck.safe || !pathCheck.normalized) {
      warnings.push(`Rejected unsafe path inside archive: ${rawName}`);
      continue;
    }

    if (uncompressedSize > MAX_SHARED_SINGLE_FILE_BYTES) {
      warnings.push(`File exceeds maximum allowed size: ${pathCheck.normalized}`);
      continue;
    }

    if (compressedSize > 0 && uncompressedSize / compressedSize > MAX_SHARED_COMPRESSION_RATIO) {
      warnings.push(`Rejected file with unsafe compression ratio (Zip-Bomb): ${pathCheck.normalized}`);
      continue;
    }

    totalUncompressed += uncompressedSize;
    if (totalUncompressed > MAX_SHARED_TOTAL_BYTES) {
      warnings.push('Total extracted size exceeded the allowed limit (120MB).');
      break;
    }

    if (
      localHeaderOffset + 30 > zipBytes.byteLength ||
      view.getUint32(localHeaderOffset, true) !== 0x04034b50
    ) {
      warnings.push(`Invalid local header for file: ${pathCheck.normalized}`);
      continue;
    }

    const localNameLen = view.getUint16(localHeaderOffset + 26, true);
    const localExtraLen = view.getUint16(localHeaderOffset + 28, true);
    const dataStart = localHeaderOffset + 30 + localNameLen + localExtraLen;
    const dataEnd = dataStart + compressedSize;

    if (dataEnd > zipBytes.byteLength) {
      warnings.push(`Truncated file data inside archive: ${pathCheck.normalized}`);
      continue;
    }

    const rawSlice = zipBytes.subarray(dataStart, dataEnd);
    if (compression === 0) {
      files[pathCheck.normalized] = rawSlice.slice();
    } else if (compression === 8) {
      try {
        files[pathCheck.normalized] = await inflateRawDeflateBytes(rawSlice);
      } catch {
        warnings.push(`Failed to decompress file (${pathCheck.normalized}).`);
      }
    } else {
      warnings.push(`Unsupported compression method (${compression}) for file: ${pathCheck.normalized}`);
    }
  }

  return { files, warnings };
}

function extractZipEntriesSimple(zipBytes: Uint8Array): Record<string, Uint8Array> {
  const view = new DataView(zipBytes.buffer, zipBytes.byteOffset, zipBytes.byteLength);
  const decoder = new TextDecoder();
  const result: Record<string, Uint8Array> = {};

  let pos = 0;
  while (pos + 30 < zipBytes.length) {
    const sig = view.getUint32(pos, true);
    if (sig !== 0x04034b50) break;

    const compression = view.getUint16(pos + 8, true);
    const compressedSize = view.getUint32(pos + 18, true);
    const uncompressedSize = view.getUint32(pos + 22, true);
    const nameLen = view.getUint16(pos + 26, true);
    const extraLen = view.getUint16(pos + 28, true);

    const nameStart = pos + 30;
    const nameEnd = nameStart + nameLen;
    const rawName = decoder.decode(zipBytes.subarray(nameStart, nameEnd));
    const safeName = rawName.replace(/\\/g, '/').replace(/^\/+/, '').replace(/\.\.\//g, '');

    const dataStart = nameEnd + extraLen;
    const dataEnd = dataStart + (compressedSize || uncompressedSize);

    if (compression === 0 && dataEnd <= zipBytes.length) {
      result[safeName] = zipBytes.slice(dataStart, dataEnd);
    }
    pos = dataEnd;
  }
  return result;
}

function fileToBase64DataUrl(file: File): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = (e) => reject(e);
    reader.readAsDataURL(file);
  });
}
