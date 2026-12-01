import {
  MedicalDrawingDocument,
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
  textColor?: string;
  cardColor?: string;
}

const ARABIC_CHAR_REGEX = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function isTextRtl(text: string): boolean {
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

function wrapCanvasTextLines(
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
          current = token.trimStart();
        } else {
          // Single very long word/URL: break by characters
          let piece = '';
          for (const ch of token) {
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
      const fontSize = Math.min(34, Math.max(18, Math.round((entry.fontSize || defaultFontSize) * 1.35)));
      const paragraphs = entry.text
        .replace(/\r\n/g, '\n')
        .split('\n')
        .map((line) => ({ text: line, isRtl: isTextRtl(line) }));
      return {
        header: `#${idx + 1}  •  ${stamp}${edited}`,
        paragraphs,
        fontCss,
        fontSize,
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
      fontSize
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

/**
 * Renders an entire MedicalDrawingDocument (title, timestamp, optional drawing snapshot,
 * and all timestamped note entries) into a clean, high-resolution PNG Uint8Array.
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

  const snapshotImg = doc.snapshotDataUrl
    ? await loadImageElement(doc.snapshotDataUrl)
    : null;
  const blocks = buildEntryBlocks(doc, defaultFont, defaultFontSize);

  const titleText = (doc.title || 'مذكرة طبية').trim();
  const dateText = formatExportTimestamp(doc.updatedAt || doc.createdAt);

  // Measure title lines
  mctx.font = `800 36px ${baseFontCss}`;
  const titleLines = wrapCanvasTextLines(mctx, titleText, contentWidth - 40);
  const headerHeight = 64 + titleLines.length * 48 + 32;

  // Measure snapshot block
  let snapDrawW = 0;
  let snapDrawH = 0;
  if (snapshotImg && snapshotImg.width > 0 && snapshotImg.height > 0) {
    const ratio = Math.min(innerWidth / snapshotImg.width, 620 / snapshotImg.height);
    snapDrawW = Math.round(snapshotImg.width * ratio);
    snapDrawH = Math.round(snapshotImg.height * ratio);
  }
  const snapBlockHeight = snapshotImg ? snapDrawH + cardPadY * 2 + 24 : 0;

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
  const rawHeight = 44 + headerHeight + 24 + snapBlockHeight + blocksTotalHeight + footerHeight + 36;
  const finalHeight = Math.min(12500, Math.max(520, rawHeight));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d')!;

  // Page background
  ctx.fillStyle = palette.pageBg;
  ctx.fillRect(0, 0, width, finalHeight);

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

  // Snapshot card if present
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

  // Note entry cards
  for (const mb of measuredBlocks) {
    if (cursorY + 60 > finalHeight - footerHeight) break;
    const drawH = Math.min(mb.blockHeight, finalHeight - footerHeight - cursorY);

    const cardColors = resolveExportCardColors(
      mb.block.cardColor,
      theme,
      palette.cardBg,
      palette.cardBorder
    );
    drawRoundedRect(ctx, padX, cursorY, contentWidth, drawH, 22);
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
    ctx.fillStyle = mb.block.textColor || palette.bodyColor;
    ctx.font = `600 ${mb.block.fontSize}px ${mb.block.fontCss}`;
    for (const line of mb.wrappedLines) {
      if (ly + mb.lineHeight > cursorY + drawH - 12) break;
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
  ctx.fillText('UMEDT Medical Notes', width / 2, finalHeight - 40);

  const dataUrl = canvas.toDataURL('image/png');
  const commaIdx = dataUrl.indexOf(',');
  return base64ToUint8Array(commaIdx >= 0 ? dataUrl.slice(commaIdx + 1) : dataUrl);
}

/**
 * Pure-JS, zero-dependency, standards-compliant multi-page PDF-1.4 builder
 * embedding JPEG A4 canvas pages (`/Filter /DCTDecode`) with exact byte-offset xref.
 */
function buildPdfFromJpegPages(
  pages: Array<{ jpegBytes: Uint8Array; widthPx: number; heightPx: number }>
): Uint8Array {
  const encoder = new TextEncoder();
  const chunks: Uint8Array[] = [];
  let offset = 0;

  const pushStr = (s: string) => {
    const bytes = encoder.encode(s);
    chunks.push(bytes);
    offset += bytes.byteLength;
  };
  const pushBytes = (b: Uint8Array) => {
    chunks.push(b);
    offset += b.byteLength;
  };

  // A4 dimensions in PDF points (72 pt/in)
  const pagePtW = 595.28;
  const pagePtH = 841.89;

  // Object numbering:
  // 1: Catalog
  // 2: Pages
  // For each page i (0..N-1):
  //   imgObj = 3 + i * 3
  //   contentObj = 4 + i * 3
  //   pageObj = 5 + i * 3
  const totalObjects = 2 + pages.length * 3;
  const objectOffsets = new Array<number>(totalObjects + 1).fill(0);

  pushStr('%PDF-1.4\n%\xFF\xFF\xFF\xFF\n');

  // 1: Catalog
  objectOffsets[1] = offset;
  pushStr('1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n');

  // 2: Pages
  const kidsRefs = pages.map((_, idx) => `${5 + idx * 3} 0 R`).join(' ');
  objectOffsets[2] = offset;
  pushStr(`2 0 obj\n<< /Type /Pages /Count ${pages.length} /Kids [ ${kidsRefs} ] >>\nendobj\n`);

  pages.forEach((pg, idx) => {
    const imgObjId = 3 + idx * 3;
    const contentObjId = 4 + idx * 3;
    const pageObjId = 5 + idx * 3;
    const imgName = `Im${idx + 1}`;

    // Image XObject
    objectOffsets[imgObjId] = offset;
    pushStr(
      `${imgObjId} 0 obj\n<< /Type /XObject /Subtype /Image /Width ${pg.widthPx} /Height ${pg.heightPx} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${pg.jpegBytes.byteLength} >>\nstream\n`
    );
    pushBytes(pg.jpegBytes);
    pushStr('\nendstream\nendobj\n');

    // Content Stream (draw image full page A4)
    const contentStream = `q\n${pagePtW.toFixed(2)} 0 0 ${pagePtH.toFixed(2)} 0 0 cm\n/${imgName} Do\nQ\n`;
    const contentBytes = encoder.encode(contentStream);
    objectOffsets[contentObjId] = offset;
    pushStr(`${contentObjId} 0 obj\n<< /Length ${contentBytes.byteLength} >>\nstream\n`);
    pushBytes(contentBytes);
    pushStr('endstream\nendobj\n');

    // Page Object
    objectOffsets[pageObjId] = offset;
    pushStr(
      `${pageObjId} 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 ${pagePtW.toFixed(2)} ${pagePtH.toFixed(2)}] /Resources << /XObject << /${imgName} ${imgObjId} 0 R >> >> /Contents ${contentObjId} 0 R >>\nendobj\n`
    );
  });

  // Cross-reference table
  const xrefOffset = offset;
  pushStr(`xref\n0 ${totalObjects + 1}\n`);
  pushStr('0000000000 65535 f \n');
  for (let id = 1; id <= totalObjects; id++) {
    const padded = String(objectOffsets[id]).padStart(10, '0');
    pushStr(`${padded} 00000 n \n`);
  }

  pushStr(
    `trailer\n<< /Size ${totalObjects + 1} /Root 1 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`
  );

  // Merge chunks
  const result = new Uint8Array(offset);
  let pos = 0;
  for (const ch of chunks) {
    result.set(ch, pos);
    pos += ch.byteLength;
  }
  return result;
}

/**
 * Renders an entire MedicalDrawingDocument into a crisp, multi-page A4 PDF binary (`Uint8Array`).
 * Works 100% offline with full Arabic RTL/English LTR shaping and embedded drawing snapshots.
 */
export async function renderNoteAsPdfBytes(
  doc: MedicalDrawingDocument,
  options?: NoteExportRenderOptions
): Promise<Uint8Array> {
  // Always default PDF to crisp printable light theme unless user explicitly chose sepia/dark
  const theme = options?.paperTheme === 'sepia' ? 'sepia' : 'light';
  const palette = getThemePalette(theme);
  const defaultFont = options?.fontFamily || doc.writtenFontFamily || 'cairo';
  const defaultFontSize = options?.fontSize || 18;
  const baseFontCss = resolveDrawingFontCss(defaultFont);

  // A4 at 150 DPI
  const pageW = 1240;
  const pageH = 1754;
  const padX = 76;
  const padTop = 74;
  const padBottom = 86;
  const contentW = pageW - padX * 2;
  const cardPadX = 34;
  const cardPadY = 24;
  const innerW = contentW - cardPadX * 2;

  const snapshotImg = doc.snapshotDataUrl
    ? await loadImageElement(doc.snapshotDataUrl)
    : null;
  const blocks = buildEntryBlocks(doc, defaultFont, defaultFontSize);

  const titleText = (doc.title || 'مذكرة طبية').trim();
  const dateText = formatExportTimestamp(doc.updatedAt || doc.createdAt);

  const pageCanvases: HTMLCanvasElement[] = [];

  const createNewPage = (): { canvas: HTMLCanvasElement; ctx: CanvasRenderingContext2D } => {
    const canvas = document.createElement('canvas');
    canvas.width = pageW;
    canvas.height = pageH;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = palette.pageBg;
    ctx.fillRect(0, 0, pageW, pageH);
    pageCanvases.push(canvas);
    return { canvas, ctx };
  };

  let { ctx } = createNewPage();
  let cursorY = padTop;

  // Draw Document Header on Page 1
  ctx.font = `800 38px ${baseFontCss}`;
  const titleLines = wrapCanvasTextLines(ctx, titleText, contentW - 44);
  const headerH = 56 + titleLines.length * 50 + 34;

  drawRoundedRect(ctx, padX, cursorY, contentW, headerH, 24);
  ctx.fillStyle = palette.headerBg;
  ctx.fill();
  ctx.strokeStyle = palette.cardBorder;
  ctx.lineWidth = 2;
  ctx.stroke();

  drawRoundedRect(ctx, padX + contentW - 10, cursorY + 18, 6, headerH - 36, 3);
  ctx.fillStyle = palette.accent;
  ctx.fill();

  const titleIsRtl = isTextRtl(titleText);
  ctx.fillStyle = palette.titleColor;
  ctx.font = `800 38px ${baseFontCss}`;
  ctx.direction = titleIsRtl ? 'rtl' : 'ltr';
  ctx.textAlign = titleIsRtl ? 'right' : 'left';
  ctx.textBaseline = 'top';
  let ty = cursorY + 24;
  for (const line of titleLines) {
    ctx.fillText(line, titleIsRtl ? padX + contentW - 30 : padX + 30, ty);
    ty += 50;
  }

  ctx.fillStyle = palette.metaColor;
  ctx.font = `600 20px ${baseFontCss}`;
  ctx.direction = 'rtl';
  ctx.textAlign = 'right';
  ctx.fillText(`${dateText}  •  UMEDT`, padX + contentW - 30, cursorY + headerH - 38);

  cursorY += headerH + 28;

  // Draw Snapshot Card if present
  if (snapshotImg && snapshotImg.width > 0 && snapshotImg.height > 0) {
    const ratio = Math.min(innerW / snapshotImg.width, 640 / snapshotImg.height);
    const snapW = Math.round(snapshotImg.width * ratio);
    const snapH = Math.round(snapshotImg.height * ratio);
    const cardH = snapH + cardPadY * 2;
    if (cursorY + cardH > pageH - padBottom) {
      ({ ctx } = createNewPage());
      cursorY = padTop;
    }

    drawRoundedRect(ctx, padX, cursorY, contentW, cardH, 22);
    ctx.fillStyle = palette.cardBg;
    ctx.fill();
    ctx.strokeStyle = palette.cardBorder;
    ctx.lineWidth = 2;
    ctx.stroke();

    const imgX = Math.round(padX + (contentW - snapW) / 2);
    ctx.drawImage(snapshotImg, imgX, cursorY + cardPadY, snapW, snapH);
    cursorY += cardH + 26;
  }

  // Paginate Note Entry Blocks line-by-line so arbitrarily long texts split cleanly across A4 pages
  for (const block of blocks) {
    ctx.font = `600 ${block.fontSize}px ${block.fontCss}`;
    const lineHeight = Math.round(block.fontSize * 1.62);
    const wrappedLines: Array<{ text: string; isRtl: boolean }> = [];
    for (const para of block.paragraphs) {
      if (!para.text.trim()) {
        wrappedLines.push({ text: '', isRtl: para.isRtl });
        continue;
      }
      const lines = wrapCanvasTextLines(ctx, para.text, innerW);
      for (const l of lines) {
        wrappedLines.push({ text: l, isRtl: para.isRtl });
      }
    }

    let lineIdx = 0;
    let isContinuation = false;

    while (lineIdx < wrappedLines.length || (!isContinuation && wrappedLines.length === 0)) {
      const headerBandH = isContinuation ? 12 : 38;
      const minNeeded = cardPadY * 2 + headerBandH + lineHeight;
      if (cursorY + minNeeded > pageH - padBottom) {
        ({ ctx } = createNewPage());
        cursorY = padTop;
      }

      const maxAvailableH = pageH - padBottom - cursorY;
      const linesCapacity = Math.max(
        1,
        Math.floor((maxAvailableH - cardPadY * 2 - headerBandH) / lineHeight)
      );
      const slice = wrappedLines.slice(lineIdx, lineIdx + linesCapacity);
      const cardH = cardPadY * 2 + headerBandH + Math.max(1, slice.length) * lineHeight;

      const pdfCardColors = resolveExportCardColors(
        block.cardColor,
        theme,
        palette.cardBg,
        palette.cardBorder
      );
      drawRoundedRect(ctx, padX, cursorY, contentW, cardH, 20);
      ctx.fillStyle = pdfCardColors.bg;
      ctx.fill();
      ctx.strokeStyle = pdfCardColors.border;
      ctx.lineWidth = 1.8;
      ctx.stroke();

      let ly = cursorY + cardPadY;
      if (!isContinuation) {
        ctx.fillStyle = palette.accent;
        ctx.font = `700 18px ${baseFontCss}`;
        ctx.direction = 'rtl';
        ctx.textAlign = 'right';
        ctx.textBaseline = 'top';
        ctx.fillText(block.header, padX + contentW - cardPadX, ly);
        ly += 38;
      } else {
        ly += 12;
      }

      ctx.fillStyle = block.textColor || palette.bodyColor;
      ctx.font = `600 ${block.fontSize}px ${block.fontCss}`;
      ctx.textBaseline = 'top';
      for (const ln of slice) {
        if (ln.text) {
          ctx.direction = ln.isRtl ? 'rtl' : 'ltr';
          ctx.textAlign = ln.isRtl ? 'right' : 'left';
          const tx = ln.isRtl ? padX + contentW - cardPadX : padX + cardPadX;
          ctx.fillText(ln.text, tx, ly);
        }
        ly += lineHeight;
      }

      cursorY += cardH + 20;
      lineIdx += slice.length;
      if (wrappedLines.length === 0) break;
      isContinuation = true;
    }
  }

  // Stamp page numbers on every page footer & encode to JPEG
  const totalPages = pageCanvases.length;
  const jpegPages = pageCanvases.map((canvas, idx) => {
    const pctx = canvas.getContext('2d')!;
    pctx.fillStyle = palette.metaColor;
    pctx.font = `600 18px ${baseFontCss}`;
    pctx.direction = 'rtl';
    pctx.textAlign = 'center';
    pctx.textBaseline = 'bottom';
    pctx.fillText(
      `صفحة ${idx + 1} من ${totalPages}  •  UMEDT`,
      pageW / 2,
      pageH - 32
    );

    const jpegDataUrl = canvas.toDataURL('image/jpeg', 0.9);
    const commaIdx = jpegDataUrl.indexOf(',');
    const jpegBytes = base64ToUint8Array(
      commaIdx >= 0 ? jpegDataUrl.slice(commaIdx + 1) : jpegDataUrl
    );
    return {
      jpegBytes,
      widthPx: pageW,
      heightPx: pageH
    };
  });

  return buildPdfFromJpegPages(jpegPages);
}
