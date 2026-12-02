import { PDFDocument, PDFFont, PDFPage, RGB, rgb } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import bidiFactory from 'bidi-js';
import {
  MedicalDrawingDocument,
  buildMedicalStampSvgMarkup,
  resolveDrawingFontCss
} from '../services/medicalDrawingService';
import { base64ToUint8Array } from './downloadHelper';

export interface NoteExportRenderOptions {
  paperTheme?: 'dark' | 'sepia' | 'light';
  fontFamily?: string;
  fontSize?: number;
}

interface FormattedParagraph {
  text: string;
  isRtl: boolean;
}

interface EntryBlock {
  header: string;
  paragraphs: FormattedParagraph[];
  fontCss: string;
  fontSize: number;
  screenFontSize: number;
  textColor?: string;
  cardColor?: string;
}

interface HighResDrawingResult {
  bytes: Uint8Array;
  mime: 'image/png' | 'image/jpeg';
  width: number;
  height: number;
  dataUrl: string;
}

interface LoadedPdfFontBundle {
  arRegularBytes: Uint8Array;
  arBoldBytes: Uint8Array;
  latRegularBytes: Uint8Array;
  latBoldBytes: Uint8Array;
  arRegularGlyphSet: (cp: number) => boolean;
  arBoldGlyphSet: (cp: number) => boolean;
  latRegularGlyphSet: (cp: number) => boolean;
  latBoldGlyphSet: (cp: number) => boolean;
}

interface VisualTextRun {
  text: string;
  isRtl: boolean;
  fontKind: 'ar' | 'lat';
}

const bidi = bidiFactory();

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF\uFB50-\uFDFF\uFE70-\uFEFF]/;
const ARABIC_PUNCT_IN_RTL_REGEX = /^[:.,\-!؛،؟\u0660-\u0669]$/;

const PDF_FONT_PATHS = {
  arRegular: '/fonts/NotoSansArabic-Regular.ttf',
  arBold: '/fonts/NotoSansArabic-Bold.ttf',
  latRegular: '/fonts/LiberationSans-Regular.ttf',
  latBold: '/fonts/LiberationSans-Bold.ttf'
} as const;

let cachedPdfFontsPromise: Promise<LoadedPdfFontBundle> | null = null;

export function isTextRtl(text: string): boolean {
  return ARABIC_CHAR_REGEX.test(text);
}

function formatExportTimestamp(iso?: string): string {
  if (!iso) return '';
  try {
    return new Date(iso).toLocaleString('ar-EG', {
      year: 'numeric',
      month: 'short',
      day: 'numeric',
      hour: '2-digit',
      minute: '2-digit'
    });
  } catch {
    return iso.slice(0, 16);
  }
}

function loadImageElement(src: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    if (!src) {
      resolve(null);
      return;
    }
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = src;
  });
}

function parseHexToRgbTuple(hex: string): [number, number, number] | null {
  const clean = (hex || '').trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    const r = parseInt(clean[0] + clean[0], 16) / 255;
    const g = parseInt(clean[1] + clean[1], 16) / 255;
    const b = parseInt(clean[2] + clean[2], 16) / 255;
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    const r = parseInt(clean.slice(0, 2), 16) / 255;
    const g = parseInt(clean.slice(2, 4), 16) / 255;
    const b = parseInt(clean.slice(4, 6), 16) / 255;
    return [r, g, b];
  }
  return null;
}

export function hexToPdfRgb(hex: string, fallbackHex = '#0f172a'): RGB {
  const tuple = parseHexToRgbTuple(hex) || parseHexToRgbTuple(fallbackHex) || [0.06, 0.09, 0.16];
  return rgb(tuple[0], tuple[1], tuple[2]);
}

function isVeryLightColor(hex?: string): boolean {
  if (!hex) return false;
  const tuple = parseHexToRgbTuple(hex);
  if (!tuple) return false;
  const luminance = 0.2126 * tuple[0] + 0.7152 * tuple[1] + 0.0722 * tuple[2];
  return luminance > 0.78;
}

function resolveLegibleTextColor(
  customHex: string | undefined,
  theme: 'dark' | 'sepia' | 'light',
  fallbackHex: string
): string {
  if (!customHex) return fallbackHex;
  if (theme !== 'dark' && isVeryLightColor(customHex)) {
    return fallbackHex;
  }
  return customHex;
}

export function decodeDataUrlBytes(
  dataUrl: string
): { bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null {
  if (!dataUrl || !dataUrl.startsWith('data:')) return null;
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(5, commaIdx).toLowerCase();
  const mime: 'image/png' | 'image/jpeg' =
    header.includes('image/jpeg') || header.includes('image/jpg') ? 'image/jpeg' : 'image/png';
  try {
    const bytes = base64ToUint8Array(dataUrl.slice(commaIdx + 1));
    if (bytes.byteLength === 0) return null;
    return { bytes, mime };
  } catch {
    return null;
  }
}

async function fetchFontBytes(relativeUrl: string): Promise<Uint8Array> {
  if (typeof window !== 'undefined' && typeof fetch === 'function') {
    const candidates = [relativeUrl, `.${relativeUrl}`, relativeUrl.replace(/^\//, '')];
    for (const url of candidates) {
      try {
        const res = await fetch(url, { cache: 'force-cache' });
        if (res.ok) {
          const buf = await res.arrayBuffer();
          if (buf.byteLength > 1000) {
            return new Uint8Array(buf);
          }
        }
      } catch {
        // Try next candidate
      }
    }
  }

  // Node / test fallback: read directly from public/fonts/
  try {
    const fsMod = await import(/* @vite-ignore */ 'fs');
    const pathMod = await import(/* @vite-ignore */ 'path');
    const diskPath = pathMod.resolve(process.cwd(), 'public', relativeUrl.replace(/^\//, ''));
    if (fsMod.existsSync(diskPath)) {
      return new Uint8Array(fsMod.readFileSync(diskPath));
    }
  } catch {
    // Ignore outside Node
  }

  throw new Error(`تعذر تحميل ملف الخط المحلي لتوليد PDF: ${relativeUrl}`);
}

function createGlyphChecker(fontBytes: Uint8Array): (cp: number) => boolean {
  const fk = fontkit.create(fontBytes as unknown as Parameters<typeof fontkit.create>[0]);
  const cache = new Map<number, boolean>();
  return (cp: number) => {
    const cached = cache.get(cp);
    if (cached !== undefined) return cached;
    let supported = false;
    try {
      supported = Boolean(fk.hasGlyphForCodePoint(cp));
    } catch {
      supported = false;
    }
    cache.set(cp, supported);
    return supported;
  };
}

export async function loadPdfFontBundle(): Promise<LoadedPdfFontBundle> {
  if (!cachedPdfFontsPromise) {
    cachedPdfFontsPromise = (async () => {
      const [arRegularBytes, arBoldBytes, latRegularBytes, latBoldBytes] = await Promise.all([
        fetchFontBytes(PDF_FONT_PATHS.arRegular),
        fetchFontBytes(PDF_FONT_PATHS.arBold),
        fetchFontBytes(PDF_FONT_PATHS.latRegular),
        fetchFontBytes(PDF_FONT_PATHS.latBold)
      ]);
      return {
        arRegularBytes,
        arBoldBytes,
        latRegularBytes,
        latBoldBytes,
        arRegularGlyphSet: createGlyphChecker(arRegularBytes),
        arBoldGlyphSet: createGlyphChecker(arBoldBytes),
        latRegularGlyphSet: createGlyphChecker(latRegularBytes),
        latBoldGlyphSet: createGlyphChecker(latBoldBytes)
      };
    })().catch((err) => {
      cachedPdfFontsPromise = null;
      throw err;
    });
  }
  return cachedPdfFontsPromise;
}

function sanitizePdfLineText(str: string): string {
  return String(str || '')
    .replace(/[\uFE0E\uFE0F\u200B\u200E\u200F\u202A-\u202E\u2066-\u2069]/g, '')
    .replace(/\t/g, '    ');
}

function reverseUnicodeString(s: string): string {
  return Array.from(s).reverse().join('');
}

/**
 * Splits a single visual line into ordered left-to-right vector text runs using
 * Unicode BiDi (UAX #9 L2/L4) and dual-font selection (NotoSansArabic + LiberationSans).
 * Preserves full OpenType Arabic contextual shaping & canonical `/ToUnicode` copyability.
 */
function buildVisualPdfRuns(
  rawLine: string,
  baseDir: 'rtl' | 'ltr',
  arHasGlyph: (cp: number) => boolean,
  latHasGlyph: (cp: number) => boolean
): VisualTextRun[] {
  const line = sanitizePdfLineText(rawLine);
  if (!line) return [];

  const embedding = bidi.getEmbeddingLevels(line, baseDir);
  const levels = embedding.levels;

  interface LevelRun {
    start: number;
    end: number;
    level: number;
  }

  const levelRuns: LevelRun[] = [];
  let runStart = 0;
  for (let i = 1; i <= line.length; i++) {
    if (i === line.length || levels[i] !== levels[runStart]) {
      levelRuns.push({ start: runStart, end: i, level: levels[runStart] });
      runStart = i;
    }
  }

  // UAX #9 Rule L2: Reverse contiguous runs from maxLevel down to lowest odd level
  let maxLevel = 0;
  let minOddLevel = Infinity;
  for (const r of levelRuns) {
    if (r.level > maxLevel) maxLevel = r.level;
    if ((r.level & 1) === 1 && r.level < minOddLevel) minOddLevel = r.level;
  }
  if (minOddLevel !== Infinity) {
    for (let lvl = maxLevel; lvl >= minOddLevel; lvl--) {
      let i = 0;
      while (i < levelRuns.length) {
        if (levelRuns[i].level >= lvl) {
          let j = i;
          while (j < levelRuns.length && levelRuns[j].level >= lvl) j++;
          for (let a = i, b = j - 1; a < b; a++, b--) {
            const tmp = levelRuns[a];
            levelRuns[a] = levelRuns[b];
            levelRuns[b] = tmp;
          }
          i = j;
        } else {
          i++;
        }
      }
    }
  }

  const out: VisualTextRun[] = [];
  for (const lr of levelRuns) {
    const isRtl = (lr.level & 1) === 1;
    const subRuns: VisualTextRun[] = [];
    let curKind: 'ar' | 'lat' | null = null;
    let curText = '';

    for (let idx = lr.start; idx < lr.end; ) {
      const cp = line.codePointAt(idx)!;
      const charLen = cp > 0xffff ? 2 : 1;
      let ch = line.slice(idx, idx + charLen);

      // UAX #9 Rule L4: Mirror paired brackets/operators in RTL runs
      let wasMirrored = false;
      if (isRtl) {
        const mirrored = bidi.getMirroredCharacter(ch);
        if (mirrored) {
          ch = mirrored;
          wasMirrored = true;
        }
      }

      const chCp = ch.codePointAt(0)!;
      const arOk = arHasGlyph(chCp);
      const latOk = latHasGlyph(chCp);

      if (!arOk && !latOk) {
        // Unsupported glyph (e.g. color emoji): skip cleanly instead of drawing .notdef box
        idx += charLen;
        continue;
      }

      let kind: 'ar' | 'lat';
      if (wasMirrored && latOk) {
        kind = 'lat';
      } else if (ARABIC_CHAR_REGEX.test(ch) && arOk) {
        kind = 'ar';
      } else if (ch === ' ') {
        kind = isRtl && arOk ? 'ar' : 'lat';
      } else if (isRtl && arOk && !latOk) {
        kind = 'ar';
      } else if (isRtl && arOk && ARABIC_PUNCT_IN_RTL_REGEX.test(ch)) {
        kind = 'ar';
      } else if (latOk) {
        kind = 'lat';
      } else {
        kind = 'ar';
      }

      if (curKind === null) {
        curKind = kind;
        curText = ch;
      } else if (curKind === kind) {
        curText += ch;
      } else {
        subRuns.push({
          text: isRtl && curKind === 'lat' ? reverseUnicodeString(curText) : curText,
          isRtl,
          fontKind: curKind
        });
        curKind = kind;
        curText = ch;
      }
      idx += charLen;
    }

    if (curKind && curText) {
      subRuns.push({
        text: isRtl && curKind === 'lat' ? reverseUnicodeString(curText) : curText,
        isRtl,
        fontKind: curKind
      });
    }

    // Reverse sub-runs inside an RTL level run so visual order is left-to-right
    if (isRtl) {
      subRuns.reverse();
    }
    out.push(...subRuns);
  }

  return out;
}

function measurePdfMixedTextWidth(
  text: string,
  baseDir: 'rtl' | 'ltr',
  fontSize: number,
  arFont: PDFFont,
  latFont: PDFFont,
  arHasGlyph: (cp: number) => boolean,
  latHasGlyph: (cp: number) => boolean
): number {
  const runs = buildVisualPdfRuns(text, baseDir, arHasGlyph, latHasGlyph);
  let total = 0;
  for (const run of runs) {
    const f = run.fontKind === 'ar' ? arFont : latFont;
    total += f.widthOfTextAtSize(run.text, fontSize);
  }
  return total;
}

export function wrapPdfTextLines(
  rawText: string,
  baseDir: 'rtl' | 'ltr',
  maxWidth: number,
  fontSize: number,
  arFont: PDFFont,
  latFont: PDFFont,
  arHasGlyph: (cp: number) => boolean,
  latHasGlyph: (cp: number) => boolean
): string[] {
  const measure = (s: string) =>
    measurePdfMixedTextWidth(s, baseDir, fontSize, arFont, latFont, arHasGlyph, latHasGlyph);

  const out: string[] = [];
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      out.push('');
      continue;
    }
    const tokens = rawLine.split(/(\s+)/);
    let current = '';

    for (const token of tokens) {
      const candidate = current + token;
      if (measure(candidate) <= maxWidth) {
        current = candidate;
      } else if (current.trim()) {
        out.push(current.trimEnd());
        const nextToken = token.trimStart();
        if (measure(nextToken) <= maxWidth) {
          current = nextToken;
        } else {
          // Break single very long word/URL by code points
          let piece = '';
          for (const ch of Array.from(nextToken)) {
            if (measure(piece + ch) > maxWidth && piece.length > 0) {
              out.push(piece);
              piece = ch;
            } else {
              piece += ch;
            }
          }
          current = piece;
        }
      } else {
        let piece = '';
        for (const ch of Array.from(token)) {
          if (measure(piece + ch) > maxWidth && piece.length > 0) {
            out.push(piece);
            piece = ch;
          } else {
            piece += ch;
          }
        }
        current = piece;
      }
    }

    if (current.length > 0) {
      out.push(current.trimEnd());
    }
  }

  return out.length > 0 ? out : [''];
}

export function drawPdfMixedTextLine(options: {
  page: PDFPage;
  text: string;
  baseDir: 'rtl' | 'ltr';
  align: 'left' | 'right' | 'center';
  xLeft: number;
  xRight: number;
  yBaseline: number;
  fontSize: number;
  color: RGB;
  arFont: PDFFont;
  latFont: PDFFont;
  arHasGlyph: (cp: number) => boolean;
  latHasGlyph: (cp: number) => boolean;
}) {
  const {
    page,
    text,
    baseDir,
    align,
    xLeft,
    xRight,
    yBaseline,
    fontSize,
    color,
    arFont,
    latFont,
    arHasGlyph,
    latHasGlyph
  } = options;

  const runs = buildVisualPdfRuns(text, baseDir, arHasGlyph, latHasGlyph);
  if (runs.length === 0) return;

  let totalW = 0;
  const measured = runs.map((run) => {
    const f = run.fontKind === 'ar' ? arFont : latFont;
    const w = f.widthOfTextAtSize(run.text, fontSize);
    totalW += w;
    return { run, font: f, width: w };
  });

  let cursorX: number;
  if (align === 'right') {
    cursorX = xRight - totalW;
  } else if (align === 'center') {
    cursorX = xLeft + (xRight - xLeft - totalW) / 2;
  } else {
    cursorX = xLeft;
  }

  for (const seg of measured) {
    if (seg.run.text) {
      page.drawText(seg.run.text, {
        x: cursorX,
        y: yBaseline,
        size: fontSize,
        font: seg.font,
        color
      });
    }
    cursorX += seg.width;
  }
}

function buildRoundedRectSvgPath(w: number, h: number, r: number): string {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  return [
    `M ${rad} 0`,
    `L ${w - rad} 0`,
    `Q ${w} 0 ${w} ${rad}`,
    `L ${w} ${h - rad}`,
    `Q ${w} ${h} ${w - rad} ${h}`,
    `L ${rad} ${h}`,
    `Q 0 ${h} 0 ${h - rad}`,
    `L 0 ${rad}`,
    `Q 0 0 ${rad} 0`,
    'Z'
  ].join(' ');
}

export function drawPdfRoundedRect(
  page: PDFPage,
  x: number,
  topYFromTop: number,
  pageH: number,
  w: number,
  h: number,
  radius: number,
  fillColor: RGB,
  borderColor?: RGB,
  borderWidth = 0
) {
  const pdfTopY = pageH - topYFromTop;
  page.drawSvgPath(buildRoundedRectSvgPath(w, h, radius), {
    x,
    y: pdfTopY,
    color: fillColor,
    ...(borderColor && borderWidth > 0 ? { borderColor, borderWidth } : {})
  });
}

export function wrapCanvasTextLines(
  ctx: CanvasRenderingContext2D,
  rawText: string,
  maxWidth: number
): string[] {
  const out: string[] = [];
  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');

  for (const rawLine of rawLines) {
    if (!rawLine.trim()) {
      out.push('');
      continue;
    }
    const words = rawLine.split(/(\s+)/);
    let current = '';

    for (const token of words) {
      const candidate = current + token;
      if (ctx.measureText(candidate).width <= maxWidth) {
        current = candidate;
      } else {
        if (current.trim()) {
          out.push(current.trimEnd());
          const nextToken = token.trimStart();
          if (ctx.measureText(nextToken).width <= maxWidth) {
            current = nextToken;
          } else {
            let piece = '';
            for (const ch of Array.from(nextToken)) {
              if (ctx.measureText(piece + ch).width > maxWidth && piece.length > 0) {
                out.push(piece);
                piece = ch;
              } else {
                piece += ch;
              }
            }
            current = piece;
          }
        } else {
          let piece = '';
          for (const ch of Array.from(token)) {
            if (ctx.measureText(piece + ch).width > maxWidth && piece.length > 0) {
              out.push(piece);
              piece = ch;
            } else {
              piece += ch;
            }
          }
          current = piece;
        }
      }
    }
    if (current.length > 0) {
      out.push(current.trimEnd());
    }
  }
  return out.length > 0 ? out : [''];
}

function getThemePalette(theme: 'dark' | 'sepia' | 'light') {
  if (theme === 'dark') {
    return {
      pageBg: '#0b1322',
      cardBg: '#111d32',
      cardBorder: '#1f3250',
      headerBg: '#0f1c31',
      titleColor: '#f8fafc',
      metaColor: '#94a3b8',
      bodyColor: '#e2e8f0',
      accent: '#10b981',
      divider: '#1e293b'
    };
  }
  if (theme === 'sepia') {
    return {
      pageBg: '#faf5e4',
      cardBg: '#fffdf5',
      cardBorder: '#e5d9b6',
      headerBg: '#f3ead0',
      titleColor: '#1e293b',
      metaColor: '#64748b',
      bodyColor: '#1f2937',
      accent: '#059669',
      divider: '#e2d5b0'
    };
  }
  return {
    pageBg: '#f8fafc',
    cardBg: '#ffffff',
    cardBorder: '#e2e8f0',
    headerBg: '#f1f5f9',
    titleColor: '#0f172a',
    metaColor: '#64748b',
    bodyColor: '#1e293b',
    accent: '#059669',
    divider: '#e2e8f0'
  };
}

function resolveExportCardColors(
  cardColor: string | undefined,
  theme: 'dark' | 'sepia' | 'light',
  fallbackBg: string,
  fallbackBorder: string
): { bg: string; border: string } {
  if (!cardColor || cardColor === 'default') {
    return { bg: fallbackBg, border: fallbackBorder };
  }
  const map: Record<
    string,
    Record<'dark' | 'sepia' | 'light', { bg: string; border: string }>
  > = {
    emerald: {
      dark: { bg: '#0c2720', border: '#10b981' },
      sepia: { bg: '#e9f6ee', border: '#34d399' },
      light: { bg: '#ecfdf5', border: '#34d399' }
    },
    sky: {
      dark: { bg: '#0c2036', border: '#38bdf8' },
      sepia: { bg: '#eaf3fb', border: '#38bdf8' },
      light: { bg: '#f0f9ff', border: '#38bdf8' }
    },
    amber: {
      dark: { bg: '#281e0c', border: '#f59e0b' },
      sepia: { bg: '#fbf1d6', border: '#f59e0b' },
      light: { bg: '#fffbeb', border: '#f59e0b' }
    },
    rose: {
      dark: { bg: '#2b121c', border: '#fb7185' },
      sepia: { bg: '#fcedf0', border: '#fb7185' },
      light: { bg: '#fff1f2', border: '#fb7185' }
    },
    violet: {
      dark: { bg: '#1e1635', border: '#a78bfa' },
      sepia: { bg: '#f3effd', border: '#a78bfa' },
      light: { bg: '#f5f3ff', border: '#a78bfa' }
    },
    teal: {
      dark: { bg: '#0c2629', border: '#2dd4bf' },
      sepia: { bg: '#e9f6f5', border: '#2dd4bf' },
      light: { bg: '#f0fdfa', border: '#2dd4bf' }
    }
  };
  return map[cardColor]?.[theme] || { bg: fallbackBg, border: fallbackBorder };
}

function buildEntryBlocks(
  doc: MedicalDrawingDocument,
  defaultFontFamily: string,
  defaultFontSize: number
): EntryBlock[] {
  const entries = Array.isArray(doc.noteEntries) ? doc.noteEntries : [];
  if (entries.length > 0) {
    return entries.map((entry, idx) => {
      const stamp = formatExportTimestamp(entry.createdAt);
      const edited = entry.updatedAt ? ` • عُدّلت ${formatExportTimestamp(entry.updatedAt)}` : '';
      const fontCss = resolveDrawingFontCss(entry.fontFamily || defaultFontFamily);
      const screenFontSize = entry.fontSize || defaultFontSize;
      const fontSize = Math.min(34, Math.max(18, Math.round(screenFontSize * 1.35)));
      const paragraphs = entry.text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => ({ text: line, isRtl: isTextRtl(line) }));
      return {
        header: `#${idx + 1}  •  ${stamp}${edited}`,
        paragraphs,
        fontCss,
        fontSize,
        screenFontSize,
        textColor: entry.textColor,
        cardColor: entry.cardColor
      };
    });
  }

  const fallbackText = (doc.writtenNotes || '').trim();
  if (!fallbackText) return [];
  const fontCss = resolveDrawingFontCss(doc.writtenFontFamily || defaultFontFamily);
  const fontSize = Math.min(34, Math.max(18, Math.round(defaultFontSize * 1.35)));
  return [
    {
      header: formatExportTimestamp(doc.updatedAt),
      paragraphs: fallbackText
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => ({ text: line, isRtl: isTextRtl(line) })),
      fontCss,
      fontSize,
      screenFontSize: defaultFontSize
    }
  ];
}

function drawRoundedRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

function loadSvgMarkupAsImage(svgMarkup: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    try {
      const svgBlob = new Blob([svgMarkup], { type: 'image/svg+xml;charset=utf-8' });
      const url = URL.createObjectURL(svgBlob);
      const img = new Image();
      img.onload = () => {
        URL.revokeObjectURL(url);
        resolve(img);
      };
      img.onerror = () => {
        URL.revokeObjectURL(url);
        resolve(null);
      };
      img.src = url;
    } catch {
      resolve(null);
    }
  });
}

/**
 * Renders the attached drawing of a `MedicalDrawingDocument` at full high resolution
 * (up to 3x retina scale / 3600px lossless PNG), preserving native pixel clarity of
 * embedded gallery images and crisp vector paths/shapes/text. Falls back to the
 * original full-resolution `snapshotDataUrl` if live vector elements are absent.
 */
export async function renderHighResDrawingPngBytes(
  doc: MedicalDrawingDocument,
  options?: { scale?: number; maxDimension?: number; requireSnapshot?: boolean }
): Promise<HighResDrawingResult | null> {
  const requireSnapshot = options?.requireSnapshot !== false;
  if (requireSnapshot && !doc.snapshotDataUrl) {
    return null;
  }

  const rawClean = Array.isArray(doc.elements)
    ? doc.elements.filter((el) => el && !el.isEraser)
    : [];

  // Prefer re-rendering directly from live vector elements + native-res images when available in browser
  if (typeof document !== 'undefined' && rawClean.length > 0) {
    try {
      const ordered = [
        ...rawClean.filter((el) => el.locked && (el.kind === 'shape' || el.kind === 'image')),
        ...rawClean.filter((el) => !(el.locked && (el.kind === 'shape' || el.kind === 'image')))
      ];

      let maxRight = 1000;
      let maxBottom = 750;
      for (const el of ordered) {
        if (el.kind === 'stroke' && el.points) {
          for (const p of el.points) {
            if (p.x + 80 > maxRight) maxRight = p.x + 80;
            if (p.y + 80 > maxBottom) maxBottom = p.y + 80;
          }
        } else {
          const r = Math.max(el.x + (el.width || 120), el.x2 || 0) + 80;
          const b = Math.max(el.y + (el.height || 100), el.y2 || 0) + 80;
          if (r > maxRight) maxRight = r;
          if (b > maxBottom) maxBottom = b;
        }
      }

      const logicalW = Math.min(2600, Math.max(900, Math.round(maxRight)));
      const logicalH = Math.min(2200, Math.max(700, Math.round(maxBottom)));
      const requestedScale = options?.scale ?? 2.8;
      const maxDim = options?.maxDimension ?? 3600;
      const safeScale = Math.max(
        1,
        Math.min(requestedScale, maxDim / Math.max(logicalW, logicalH))
      );

      const canvasW = Math.round(logicalW * safeScale);
      const canvasH = Math.round(logicalH * safeScale);

      const canvas = document.createElement('canvas');
      canvas.width = canvasW;
      canvas.height = canvasH;
      const ctx = canvas.getContext('2d');

      if (ctx) {
        ctx.imageSmoothingEnabled = true;
        ctx.imageSmoothingQuality = 'high';
        ctx.scale(safeScale, safeScale);

        const isLight =
          doc.backgroundMode === 'light_grid' ||
          doc.backgroundMode === 'plain_light' ||
          doc.backgroundMode === 'lined';
        const bgFill =
          doc.backgroundMode === 'lined'
            ? '#fffbeb'
            : isLight
              ? '#f8fafc'
              : '#0b111e';
        ctx.fillStyle = bgFill;
        ctx.fillRect(0, 0, logicalW, logicalH);

        // Draw subtle grid or notebook lines to match the drawing board background
        if (doc.backgroundMode === 'dark_grid' || doc.backgroundMode === 'light_grid') {
          ctx.save();
          ctx.strokeStyle =
            doc.backgroundMode === 'dark_grid'
              ? 'rgba(148, 163, 184, 0.08)'
              : 'rgba(15, 23, 42, 0.06)';
          ctx.lineWidth = 1;
          const step = 40;
          for (let gx = step; gx < logicalW; gx += step) {
            ctx.beginPath();
            ctx.moveTo(gx, 0);
            ctx.lineTo(gx, logicalH);
            ctx.stroke();
          }
          for (let gy = step; gy < logicalH; gy += step) {
            ctx.beginPath();
            ctx.moveTo(0, gy);
            ctx.lineTo(logicalW, gy);
            ctx.stroke();
          }
          ctx.restore();
        } else if (doc.backgroundMode === 'lined') {
          ctx.save();
          ctx.strokeStyle = 'rgba(217, 119, 6, 0.14)';
          ctx.lineWidth = 1;
          for (let ly = 44; ly < logicalH; ly += 40) {
            ctx.beginPath();
            ctx.moveTo(0, ly);
            ctx.lineTo(logicalW, ly);
            ctx.stroke();
          }
          ctx.restore();
        }

        for (const el of ordered) {
          ctx.save();
          ctx.globalAlpha = el.opacity ?? 1;

          if (el.kind === 'image' && el.imageDataUrl) {
            const img = await loadImageElement(el.imageDataUrl);
            if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
              ctx.imageSmoothingEnabled = true;
              ctx.imageSmoothingQuality = 'high';
              ctx.drawImage(img, el.x, el.y, el.width, el.height);
            }
          } else if (el.kind === 'stroke' && el.points && el.points.length > 0) {
            ctx.beginPath();
            ctx.strokeStyle = el.strokeColor;
            ctx.lineWidth = el.strokeWidth;
            ctx.lineCap = 'round';
            ctx.lineJoin = 'round';
            ctx.moveTo(el.points[0].x, el.points[0].y);
            if (el.points.length === 1) {
              ctx.lineTo(el.points[0].x + 0.1, el.points[0].y + 0.1);
            } else {
              for (let i = 1; i < el.points.length; i++) {
                ctx.lineTo(el.points[i].x, el.points[i].y);
              }
            }
            ctx.stroke();
          } else if (el.kind === 'line' || el.kind === 'arrow') {
            const x2 = el.x2 ?? el.x + 80;
            const y2 = el.y2 ?? el.y + 80;
            ctx.strokeStyle = el.strokeColor;
            ctx.fillStyle = el.strokeColor;
            ctx.lineWidth = el.strokeWidth;
            ctx.lineCap = 'round';
            ctx.beginPath();
            ctx.moveTo(el.x, el.y);
            ctx.lineTo(x2, y2);
            ctx.stroke();

            if (el.kind === 'arrow') {
              const angle = Math.atan2(y2 - el.y, x2 - el.x);
              const headLen = Math.max(12, el.strokeWidth * 3.8);
              ctx.beginPath();
              ctx.moveTo(x2, y2);
              ctx.lineTo(
                x2 - headLen * Math.cos(angle - Math.PI / 6),
                y2 - headLen * Math.sin(angle - Math.PI / 6)
              );
              ctx.lineTo(
                x2 - headLen * Math.cos(angle + Math.PI / 6),
                y2 - headLen * Math.sin(angle + Math.PI / 6)
              );
              ctx.closePath();
              ctx.fill();
            }
          } else if (el.kind === 'shape' && el.stampId) {
            const pad = Math.max(16, Math.ceil(el.strokeWidth * 2));
            const shapeSvg = buildMedicalStampSvgMarkup(
              el.stampId,
              pad,
              pad,
              el.width,
              el.height,
              el.strokeColor,
              el.fillColor,
              el.strokeWidth
            );
            const svgW = Math.ceil(el.width + pad * 2);
            const svgH = Math.ceil(el.height + pad * 2);
            const renderW = Math.max(1, Math.round(svgW * safeScale));
            const renderH = Math.max(1, Math.round(svgH * safeScale));
            const fullSvg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${svgW} ${svgH}" width="${renderW}" height="${renderH}">${shapeSvg}</svg>`;
            const shapeImg = await loadSvgMarkupAsImage(fullSvg);
            if (shapeImg) {
              ctx.drawImage(shapeImg, el.x - pad, el.y - pad, svgW, svgH);
            }
          } else if (el.kind === 'text' && el.text) {
            const lines = el.text.replace(/\r\n/g, '\n').split('\n');
            const fs = el.fontSize || 20;
            const fontCss = resolveDrawingFontCss(el.fontFamily);
            ctx.font = `700 ${fs}px ${fontCss}`;
            ctx.fillStyle = el.strokeColor;
            ctx.textBaseline = 'top';
            lines.forEach((line, idx) => {
              const rtl = isTextRtl(line);
              ctx.direction = rtl ? 'rtl' : 'ltr';
              ctx.textAlign = rtl ? 'right' : 'left';
              const tx = rtl ? el.x + Math.max(el.width - 12, 24) : el.x + 12;
              ctx.fillText(line, tx, el.y + 8 + idx * (fs * 1.38));
            });
          }

          ctx.restore();
        }

        const dataUrl = canvas.toDataURL('image/png');
        const decoded = decodeDataUrlBytes(dataUrl);
        if (decoded) {
          return {
            bytes: decoded.bytes,
            mime: 'image/png',
            width: canvasW,
            height: canvasH,
            dataUrl
          };
        }
      }
    } catch {
      // Fall through to snapshotDataUrl
    }
  }

  // Fallback: embed the stored snapshotDataUrl at its full native lossless bytes
  if (doc.snapshotDataUrl) {
    const decoded = decodeDataUrlBytes(doc.snapshotDataUrl);
    if (decoded) {
      let width = 1200;
      let height = 900;
      if (typeof document !== 'undefined') {
        const img = await loadImageElement(doc.snapshotDataUrl);
        if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
          width = img.naturalWidth;
          height = img.naturalHeight;
        }
      }
      return {
        bytes: decoded.bytes,
        mime: decoded.mime,
        width,
        height,
        dataUrl: doc.snapshotDataUrl
      };
    }
  }

  return null;
}

/**
 * Renders an entire MedicalDrawingDocument (title, timestamp, full-resolution drawing snapshot,
 * and all timestamped note entries) into a crisp, ultra-high-resolution Retina PNG Uint8Array.
 * Dynamically adapts DPI scale (up to 2.5x = 2700px wide) so long notes are NEVER truncated
 * while staying safely within mobile/WebView GPU canvas limits.
 */
export async function renderNoteAsPngBytes(
  doc: MedicalDrawingDocument,
  options?: NoteExportRenderOptions
): Promise<Uint8Array> {
  const theme = options?.paperTheme || 'light';
  const palette = getThemePalette(theme);
  const defaultFont = options?.fontFamily || doc.writtenFontFamily || 'cairo';
  const defaultFontSize = options?.fontSize || 18;
  const baseFontCss = resolveDrawingFontCss(defaultFont);

  const width = 1080;
  const padX = 56;
  const contentWidth = width - padX * 2;
  const cardPadX = 34;
  const cardPadY = 26;
  const innerWidth = contentWidth - cardPadX * 2;

  const measureCanvas = document.createElement('canvas');
  measureCanvas.width = width;
  measureCanvas.height = 100;
  const mctx = measureCanvas.getContext('2d')!;

  const highResDrawing = doc.snapshotDataUrl
    ? await renderHighResDrawingPngBytes(doc, { scale: 2.8, maxDimension: 3600 })
    : null;
  const snapshotImg = highResDrawing
    ? await loadImageElement(highResDrawing.dataUrl)
    : doc.snapshotDataUrl
      ? await loadImageElement(doc.snapshotDataUrl)
      : null;

  const blocks = buildEntryBlocks(doc, defaultFont, defaultFontSize);

  const titleText = (doc.title || 'مذكرة طبية').trim();
  const dateText = formatExportTimestamp(doc.updatedAt || doc.createdAt);

  // Measure title lines
  mctx.font = `800 36px ${baseFontCss}`;
  const titleLines = wrapCanvasTextLines(mctx, titleText, contentWidth - 40);
  const headerHeight = 64 + titleLines.length * 48 + 32;

  // Measure high-res drawing snapshot block (generous aspect-preserving sizing)
  let snapDrawW = 0;
  let snapDrawH = 0;
  if (snapshotImg && snapshotImg.width > 0 && snapshotImg.height > 0) {
    const ratio = Math.min(innerWidth / snapshotImg.width, 860 / snapshotImg.height);
    snapDrawW = Math.round(snapshotImg.width * ratio);
    snapDrawH = Math.round(snapshotImg.height * ratio);
  }
  const snapBlockHeight = snapshotImg && snapDrawH > 0 ? snapDrawH + cardPadY * 2 + 24 : 0;

  // Measure all text blocks
  const measuredBlocks = blocks.map((block) => {
    mctx.font = `600 ${block.fontSize}px ${block.fontCss}`;
    const lineHeight = Math.round(block.fontSize * 1.62);
    const wrappedLines: Array<{ text: string; isRtl: boolean }> = [];
    for (const para of block.paragraphs) {
      if (!para.text.trim()) {
        wrappedLines.push({ text: '', isRtl: para.isRtl });
        continue;
      }
      const lines = wrapCanvasTextLines(mctx, para.text, innerWidth);
      for (const l of lines) {
        wrappedLines.push({ text: l, isRtl: para.isRtl });
      }
    }
    const blockHeight = cardPadY * 2 + 34 + wrappedLines.length * lineHeight;
    return {
      block,
      lineHeight,
      wrappedLines,
      blockHeight
    };
  });

  const blocksTotalHeight = measuredBlocks.reduce((acc, b) => acc + b.blockHeight + 22, 0);
  const footerHeight = 64;
  const rawHeight = Math.max(
    520,
    44 + headerHeight + 24 + snapBlockHeight + blocksTotalHeight + footerHeight + 36
  );

  // Safe max GPU canvas height across Android WebView / Chrome / iOS Safari (16,384px limit)
  const MAX_SAFE_CANVAS_HEIGHT = 15200;
  const renderScale =
    rawHeight <= MAX_SAFE_CANVAS_HEIGHT
      ? Math.min(2.5, Math.max(1, Math.floor((MAX_SAFE_CANVAS_HEIGHT / rawHeight) * 100) / 100))
      : MAX_SAFE_CANVAS_HEIGHT / rawHeight;

  const canvas = document.createElement('canvas');
  canvas.width = Math.max(720, Math.round(width * renderScale));
  canvas.height = Math.max(520, Math.round(rawHeight * renderScale));
  const ctx = canvas.getContext('2d')!;
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  ctx.scale(renderScale, renderScale);

  // Page background
  ctx.fillStyle = palette.pageBg;
  ctx.fillRect(0, 0, width, rawHeight);

  // Header card
  let cursorY = 44;
  drawRoundedRect(ctx, padX, cursorY, contentWidth, headerHeight, 26);
  ctx.fillStyle = palette.headerBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  // Accent bar on right
  drawRoundedRect(ctx, padX + contentWidth - 10, cursorY + 18, 6, headerHeight - 36, 3);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  const titleIsRtl = isTextRtl(titleText);
  ctx.fillStyle = palette.titleColor;
  ctx.font = `800 36px ${baseFontCss}`;
  ctx.direction = titleIsRtl ? 'rtl' : 'ltr';
  ctx.textAlign = titleIsRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';
  let ty = cursorY + 26;
  for (const line of titleLines) {
    ctx.fillText(line, titleIsRtl ? padX + contentWidth - 28 : padX + 28, ty);
    ty += 48;
  }

  ctx.fillStyle = palette.metaColor;
  ctx.font = `600 20px ${baseFontCss}`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillText(`${dateText}  •  UMEDT`, padX + contentWidth - 28, cursorY + headerHeight - 38);

  cursorY += headerHeight + 24;

  // High-resolution drawing snapshot card if present
  if (snapshotImg && snapDrawW > 0 && snapDrawH > 0) {
    drawRoundedRect(ctx, padX, cursorY, contentWidth, snapDrawH + cardPadY * 2, 24);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const imgX = Math.round(padX + (contentWidth - snapDrawW) / 2);
    const imgY = cursorY + cardPadY;
    ctx.drawImage(snapshotImg, imgX, imgY, snapDrawW, snapDrawH);
    cursorY += snapBlockHeight;
  }

  // Note entry cards (render ALL entries without arbitrary truncation)
  for (const mb of measuredBlocks) {
    const cardColors = resolveExportCardColors(
      mb.block.cardColor,
      theme,
      palette.cardBg,
      palette.cardBorder
    );
    drawRoundedRect(ctx, padX, cursorY, contentWidth, mb.blockHeight, 22);
    ctx.fillStyle = cardColors.bg;
    ctx.fill();
    ctx.strokeStyle = cardColors.border;
    ctx.lineWidth = 1.8;
    ctx.stroke();

    ctx.fillStyle = palette.accent;
    ctx.font = `700 18px ${baseFontCss}`;
    ctx.direction = 'rtl';
    ctx.textAlign = 'right';
    ctx.textBaseline = 'top';
    ctx.fillText(mb.block.header, padX + contentWidth - cardPadX, cursorY + cardPadY);

    let ly = cursorY + cardPadY + 34;
    ctx.fillStyle = resolveLegibleTextColor(mb.block.textColor, theme, palette.bodyColor);
    ctx.font = `600 ${mb.block.fontSize}px ${mb.block.fontCss}`;
    for (const line of mb.wrappedLines) {
      if (line.text) {
        ctx.direction = line.isRtl ? 'rtl' : 'ltr';
        ctx.textAlign = line.isRtl ? 'right' : 'left';
        const tx = line.isRtl ? padX + contentWidth - cardPadX : padX + cardPadX;
        ctx.fillText(line.text, tx, ly);
      }
      ly += mb.lineHeight;
    }

    cursorY += mb.blockHeight + 22;
  }

  // Footer
  ctx.fillStyle = palette.metaColor;
  ctx.font = `600 17px ${baseFontCss}`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'center';
  ctx.fillText('UMEDT Medical Notes', width / 2, rawHeight - 40);

  const dataUrl = canvas.toDataURL('image/png');
  const commaIdx = dataUrl.indexOf(',');
  return base64ToUint8Array(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
}

/**
 * Generates a TRUE-VECTOR, standards-compliant multi-page A4 PDF (`Uint8Array`) where:
 * - ALL Arabic & English text is embedded as real subsetted TrueType vector glyphs with full
 *   `/ToUnicode` CMaps — razor sharp at any zoom level and 100% selectable & copyable!
 * - ALL drawings and embedded images are preserved at FULL HIGH RESOLUTION (lossless PNG/JPEG)
 *   without lossy downscaling or text rasterization.
 * - Works 100% offline on Web, PWA, and Android Capacitor APK using bundled local TTF fonts.
 */
export async function renderNoteAsPdfBytes(
  doc: MedicalDrawingDocument,
  options?: NoteExportRenderOptions
): Promise<Uint8Array> {
  // Always default PDF to crisp printable light theme unless user explicitly chose sepia
  const theme: 'sepia' | 'light' = options?.paperTheme === 'sepia' ? 'sepia' : 'light';
  const palette = getThemePalette(theme);
  const defaultFont = options?.fontFamily || doc.writtenFontFamily || 'cairo';
  const defaultFontSize = options?.fontSize || 18;

  const fontBundle = await loadPdfFontBundle();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const titleText = (doc.title || 'مذكرة طبية').trim();
  const dateText = formatExportTimestamp(doc.updatedAt || doc.createdAt);

  pdfDoc.setTitle(titleText);
  pdfDoc.setCreator('UMEDT Medical Notes');
  pdfDoc.setProducer('UMEDT Vector PDF Engine');

  const [arRegular, arBold, latRegular, latBold] = await Promise.all([
    pdfDoc.embedFont(fontBundle.arRegularBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.arBoldBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.latRegularBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.latBoldBytes, { subset: true })
  ]);

  // A4 dimensions in PDF points (72 pt/in)
  const pageW = 595.28;
  const pageH = 841.89;
  const padX = 36;
  const padTop = 36;
  const padBottom = 46;
  const contentW = pageW - padX * 2;
  const cardPadX = 16;
  const cardPadY = 12;
  const innerW = contentW - cardPadX * 2;

  const pageBgRgb = hexToPdfRgb(palette.pageBg);
  const headerBgRgb = hexToPdfRgb(palette.headerBg);
  const cardBgRgb = hexToPdfRgb(palette.cardBg);
  const cardBorderRgb = hexToPdfRgb(palette.cardBorder);
  const titleRgb = hexToPdfRgb(palette.titleColor);
  const metaRgb = hexToPdfRgb(palette.metaColor);
  const accentRgb = hexToPdfRgb(palette.accent);

  const pages: PDFPage[] = [];
  const createNewPage = (): PDFPage => {
    const p = pdfDoc.addPage([pageW, pageH]);
    p.drawRectangle({
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
      color: pageBgRgb
    });
    pages.push(p);
    return p;
  };

  let page = createNewPage();
  let cursorY = padTop; // Distance from TOP of page in PDF points

  // 1. Vector Document Header Card on Page 1
  const titleFontSize = 18;
  const titleLineH = 26;
  const titleIsRtl = isTextRtl(titleText);
  const titleDir: 'rtl' | 'ltr' = titleIsRtl ? 'rtl' : 'ltr';
  const titleLines = wrapPdfTextLines(
    titleText,
    titleDir,
    contentW - 28,
    titleFontSize,
    arBold,
    latBold,
    fontBundle.arBoldGlyphSet,
    fontBundle.latBoldGlyphSet
  );
  const headerH = 16 + titleLines.length * titleLineH + 22;

  drawPdfRoundedRect(
    page,
    padX,
    cursorY,
    pageH,
    contentW,
    headerH,
    12,
    headerBgRgb,
    cardBorderRgb,
    1
  );

  // Right emerald accent bar
  drawPdfRoundedRect(
    page,
    padX + contentW - 6,
    cursorY + 9,
    pageH,
    3.5,
    headerH - 18,
    2,
    accentRgb
  );

  let titleY = cursorY + 13;
  for (const line of titleLines) {
    drawPdfMixedTextLine({
      page,
      text: line,
      baseDir: titleDir,
      align: titleIsRtl ? 'right' : 'left',
      xLeft: padX + 14,
      xRight: padX + contentW - 15,
      yBaseline: pageH - (titleY + titleFontSize * 0.85),
      fontSize: titleFontSize,
      color: titleRgb,
      arFont: arBold,
      latFont: latBold,
      arHasGlyph: fontBundle.arBoldGlyphSet,
      latHasGlyph: fontBundle.latBoldGlyphSet
    });
    titleY += titleLineH;
  }

  // Date + brand subtitle
  const metaFontSize = 9.5;
  drawPdfMixedTextLine({
    page,
    text: `${dateText}  •  UMEDT`,
    baseDir: 'rtl',
    align: 'right',
    xLeft: padX + 14,
    xRight: padX + contentW - 15,
    yBaseline: pageH - (cursorY + headerH - 10),
    fontSize: metaFontSize,
    color: metaRgb,
    arFont: arRegular,
    latFont: latRegular,
    arHasGlyph: fontBundle.arRegularGlyphSet,
    latHasGlyph: fontBundle.latRegularGlyphSet
  });

  cursorY += headerH + 14;

  // 2. High-Resolution Lossless Drawing / Image Card (when attached to note)
  if (doc.snapshotDataUrl) {
    const highResDrawing = await renderHighResDrawingPngBytes(doc, {
      scale: 3,
      maxDimension: 3600
    });
    if (highResDrawing) {
      const embeddedImg =
        highResDrawing.mime === 'image/jpeg'
          ? await pdfDoc.embedJpg(highResDrawing.bytes)
          : await pdfDoc.embedPng(highResDrawing.bytes);

      const imgDims = embeddedImg.scale(1);
      const maxImgH = 500;
      const ratio = Math.min(innerW / imgDims.width, maxImgH / imgDims.height);
      const drawW = imgDims.width * ratio;
      const drawH = imgDims.height * ratio;
      const cardH = drawH + cardPadY * 2;

      if (cursorY + cardH > pageH - padBottom) {
        page = createNewPage();
        cursorY = padTop;
      }

      drawPdfRoundedRect(
        page,
        padX,
        cursorY,
        pageH,
        contentW,
        cardH,
        11,
        cardBgRgb,
        cardBorderRgb,
        1
      );

      const imgX = padX + (contentW - drawW) / 2;
      const imgBottomY = pageH - (cursorY + cardPadY + drawH);
      page.drawImage(embeddedImg, {
        x: imgX,
        y: imgBottomY,
        width: drawW,
        height: drawH
      });

      cursorY += cardH + 14;
    }
  }

  // 3. Vector Selectable/Copyable Note Entry Cards with Seamless Multi-Page Pagination
  const blocks = buildEntryBlocks(doc, defaultFont, defaultFontSize);
  const entryHeaderSize = 9;

  for (const block of blocks) {
    // Map screen px (13..48) to clean print PDF points (9.5..17.5 pt)
    const pdfFontSize = Math.min(17.5, Math.max(9.5, Number((block.screenFontSize * 0.65).toFixed(1))));
    const lineHeight = pdfFontSize * 1.58;

    const wrappedLines: Array<{ text: string; isRtl: boolean }> = [];
    for (const para of block.paragraphs) {
      if (!para.text.trim()) {
        wrappedLines.push({ text: '', isRtl: para.isRtl });
        continue;
      }
      const pDir: 'rtl' | 'ltr' = para.isRtl ? 'rtl' : 'ltr';
      const lines = wrapPdfTextLines(
        para.text,
        pDir,
        innerW,
        pdfFontSize,
        arRegular,
        latRegular,
        fontBundle.arRegularGlyphSet,
        fontBundle.latRegularGlyphSet
      );
      for (const l of lines) {
        wrappedLines.push({ text: l, isRtl: para.isRtl });
      }
    }

    const pdfCardColors = resolveExportCardColors(
      block.cardColor,
      theme,
      palette.cardBg,
      palette.cardBorder
    );
    const fillRgb = hexToPdfRgb(pdfCardColors.bg, palette.cardBg);
    const borderRgb = hexToPdfRgb(pdfCardColors.border, palette.cardBorder);
    const bodyTextHex = resolveLegibleTextColor(block.textColor, theme, palette.bodyColor);
    const bodyTextRgb = hexToPdfRgb(bodyTextHex, palette.bodyColor);

    let lineIdx = 0;
    let isContinuation = false;

    while (lineIdx < wrappedLines.length || (!isContinuation && wrappedLines.length === 0)) {
      const headerBandH = isContinuation ? 4 : 19;
      const minNeeded = cardPadY * 2 + headerBandH + lineHeight;
      if (cursorY + minNeeded > pageH - padBottom) {
        page = createNewPage();
        cursorY = padTop;
      }

      const maxAvailableH = pageH - padBottom - cursorY;
      const linesCapacity = Math.max(
        1,
        Math.floor((maxAvailableH - cardPadY * 2 - headerBandH) / lineHeight)
      );
      const slice = wrappedLines.slice(lineIdx, lineIdx + linesCapacity);
      const cardH = cardPadY * 2 + headerBandH + Math.max(1, slice.length) * lineHeight;

      drawPdfRoundedRect(
        page,
        padX,
        cursorY,
        pageH,
        contentW,
        cardH,
        10,
        fillRgb,
        borderRgb,
        0.9
      );

      let ly = cursorY + cardPadY;
      if (!isContinuation) {
        drawPdfMixedTextLine({
          page,
          text: block.header,
          baseDir: 'rtl',
          align: 'right',
          xLeft: padX + cardPadX,
          xRight: padX + contentW - cardPadX,
          yBaseline: pageH - (ly + entryHeaderSize * 0.9),
          fontSize: entryHeaderSize,
          color: accentRgb,
          arFont: arBold,
          latFont: latBold,
          arHasGlyph: fontBundle.arBoldGlyphSet,
          latHasGlyph: fontBundle.latBoldGlyphSet
        });
        ly += headerBandH;
      } else {
        ly += headerBandH;
      }

      for (const ln of slice) {
        if (ln.text) {
          drawPdfMixedTextLine({
            page,
            text: ln.text,
            baseDir: ln.isRtl ? 'rtl' : 'ltr',
            align: ln.isRtl ? 'right' : 'left',
            xLeft: padX + cardPadX,
            xRight: padX + contentW - cardPadX,
            yBaseline: pageH - (ly + pdfFontSize * 0.9),
            fontSize: pdfFontSize,
            color: bodyTextRgb,
            arFont: arRegular,
            latFont: latRegular,
            arHasGlyph: fontBundle.arRegularGlyphSet,
            latHasGlyph: fontBundle.latRegularGlyphSet
          });
        }
        ly += lineHeight;
      }

      cursorY += cardH + 11;
      lineIdx += slice.length;
      if (wrappedLines.length === 0) break;
      isContinuation = true;
    }
  }

  // 4. Crisp Vector Page Numbers on Every Page Footer
  const totalPages = pages.length;
  pages.forEach((pg, idx) => {
    drawPdfMixedTextLine({
      page: pg,
      text: `صفحة ${idx + 1} من ${totalPages}  •  UMEDT`,
      baseDir: 'rtl',
      align: 'center',
      xLeft: padX,
      xRight: pageW - padX,
      yBaseline: 18,
      fontSize: 9,
      color: metaRgb,
      arFont: arRegular,
      latFont: latRegular,
      arHasGlyph: fontBundle.arRegularGlyphSet,
      latHasGlyph: fontBundle.latRegularGlyphSet
    });
  });

  return pdfDoc.save();
}
