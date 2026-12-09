import { DictionaryTerm, VocabularyCategory } from '../types/lexicon';
import { resolveTermVocabCategory } from './studyStudioEngine';
import {
  prepareAndDownloadFile,
  shareFileWithVerification
} from './downloadHelper';

export type StudySheetThemeId =
  | 'editorial-ivory'
  | 'clinical-slate'
  | 'midnight-ink'
  | 'royal-blueprint';

export type StudySheetLayoutId = 'editorial-2col' | 'cards-grid' | 'mobile-poster';

export interface StudySheetExportOptions {
  terms: DictionaryTerm[];
  title?: string;
  subtitle?: string;
  dateLabel?: string;
  cycleDayIndex?: number;
  dailyNewTarget?: number;
  theme?: StudySheetThemeId;
  layout?: StudySheetLayoutId;
  includePhonetic?: boolean;
  includeCategory?: boolean;
  includeDefinition?: boolean;
  scale?: number;
}

export interface StudySheetThemePalette {
  id: StudySheetThemeId;
  label: string;
  swatchBg: string;
  swatchAccent: string;
  canvasBg: string;
  headerBg: string;
  cardBg: string;
  cardAltBg: string;
  border: string;
  hairline: string;
  titleColor: string;
  subtitleColor: string;
  termColor: string;
  phoneticColor: string;
  translationColor: string;
  definitionColor: string;
  indexColor: string;
  accent: string;
  accentSoft: string;
  categoryColors: Record<VocabularyCategory, string>;
}

export const STUDY_SHEET_THEMES: Record<StudySheetThemeId, StudySheetThemePalette> = {
  'editorial-ivory': {
    id: 'editorial-ivory',
    label: 'Editorial Ivory',
    swatchBg: '#FAF8F4',
    swatchAccent: '#047857',
    canvasBg: '#FAF8F4',
    headerBg: '#F3EFE6',
    cardBg: '#FFFFFF',
    cardAltBg: '#F6F3EC',
    border: '#E5DFD3',
    hairline: '#EAE4D8',
    titleColor: '#111827',
    subtitleColor: '#57534E',
    termColor: '#0F172A',
    phoneticColor: '#78716C',
    translationColor: '#047857',
    definitionColor: '#44403C',
    indexColor: '#A8A29E',
    accent: '#047857',
    accentSoft: 'rgba(4, 120, 87, 0.10)',
    categoryColors: {
      Medical: '#047857',
      General: '#1D4ED8',
      Academic: '#7C3AED',
      Scientific: '#0E7490'
    }
  },
  'clinical-slate': {
    id: 'clinical-slate',
    label: 'Clinical White',
    swatchBg: '#FFFFFF',
    swatchAccent: '#0F766E',
    canvasBg: '#F8FAFC',
    headerBg: '#FFFFFF',
    cardBg: '#FFFFFF',
    cardAltBg: '#F1F5F9',
    border: '#CBD5E1',
    hairline: '#E2E8F0',
    titleColor: '#0F172A',
    subtitleColor: '#475569',
    termColor: '#0F172A',
    phoneticColor: '#64748B',
    translationColor: '#0F766E',
    definitionColor: '#334155',
    indexColor: '#94A3B8',
    accent: '#0F766E',
    accentSoft: 'rgba(15, 118, 110, 0.09)',
    categoryColors: {
      Medical: '#0F766E',
      General: '#2563EB',
      Academic: '#6D28D9',
      Scientific: '#0284C7'
    }
  },
  'midnight-ink': {
    id: 'midnight-ink',
    label: 'Midnight Ink',
    swatchBg: '#0B1120',
    swatchAccent: '#34D399',
    canvasBg: '#0B1120',
    headerBg: '#111A2E',
    cardBg: '#111A2E',
    cardAltBg: '#15223B',
    border: '#1E293B',
    hairline: '#1E293B',
    titleColor: '#F8FAFC',
    subtitleColor: '#94A3B8',
    termColor: '#F8FAFC',
    phoneticColor: '#94A3B8',
    translationColor: '#34D399',
    definitionColor: '#CBD5E1',
    indexColor: '#64748B',
    accent: '#34D399',
    accentSoft: 'rgba(52, 211, 153, 0.14)',
    categoryColors: {
      Medical: '#34D399',
      General: '#60A5FA',
      Academic: '#A78BFA',
      Scientific: '#38BDF8'
    }
  },
  'royal-blueprint': {
    id: 'royal-blueprint',
    label: 'Royal Blueprint',
    swatchBg: '#0C1A33',
    swatchAccent: '#F59E0B',
    canvasBg: '#0C1A33',
    headerBg: '#102344',
    cardBg: '#112649',
    cardAltBg: '#152D55',
    border: '#1E3A6A',
    hairline: '#1C3561',
    titleColor: '#F8FAFC',
    subtitleColor: '#93C5FD',
    termColor: '#FFFFFF',
    phoneticColor: '#93C5FD',
    translationColor: '#FBBF24',
    definitionColor: '#DBEAFE',
    indexColor: '#60A5FA',
    accent: '#F59E0B',
    accentSoft: 'rgba(245, 158, 11, 0.15)',
    categoryColors: {
      Medical: '#34D399',
      General: '#FBBF24',
      Academic: '#C084FC',
      Scientific: '#38BDF8'
    }
  }
};

export const STUDY_SHEET_LAYOUTS: Array<{
  id: StudySheetLayoutId;
  label: string;
  description: string;
}> = [
  {
    id: 'editorial-2col',
    label: 'Editorial Sheet',
    description: '2-column print-ready reference list'
  },
  {
    id: 'cards-grid',
    label: 'Study Cards',
    description: 'Spacious 2-column flashcard poster'
  },
  {
    id: 'mobile-poster',
    label: 'Mobile Vertical',
    description: 'Single-column phone study sheet'
  }
];

const ARABIC_SCRIPT_RE = /[\u0600-\u06FF\u0750-\u077F\u08A0-\u08FF]/;

function hasArabicScript(text: string): boolean {
  return ARABIC_SCRIPT_RE.test(text);
}

const FONT_LATIN_SANS =
  "'Plus Jakarta Sans', 'Cairo', -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif";
const FONT_ARABIC_SANS =
  "'Cairo', 'IBM Plex Sans Arabic', 'Tajawal', 'Noto Sans Arabic', sans-serif";
const FONT_MONO = "'JetBrains Mono', ui-monospace, SFMono-Regular, Menlo, monospace";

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

function wrapCanvasText(
  ctx: CanvasRenderingContext2D,
  text: string,
  maxWidth: number,
  maxLines: number
): string[] {
  const clean = (text || '').replace(/\s+/g, ' ').trim();
  if (!clean) return [];
  if (maxWidth <= 20) return [clean];

  const words = clean.split(' ');
  const lines: string[] = [];
  let current = '';

  const pushCurrent = (val: string) => {
    if (val) lines.push(val);
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (ctx.measureText(candidate).width <= maxWidth) {
      current = candidate;
    } else {
      if (current) {
        pushCurrent(current);
        current = '';
      }
      // Handle exceptionally long single token
      if (ctx.measureText(word).width > maxWidth) {
        let slice = '';
        for (const ch of word) {
          if (ctx.measureText(slice + ch).width > maxWidth && slice) {
            pushCurrent(slice);
            slice = ch;
            if (lines.length >= maxLines) break;
          } else {
            slice += ch;
          }
        }
        current = slice;
      } else {
        current = word;
      }
    }
    if (lines.length >= maxLines) {
      current = '';
      break;
    }
  }
  if (current && lines.length < maxLines) {
    pushCurrent(current);
  }

  // Add ellipsis if original text was truncated
  const joined = lines.join(' ');
  if (lines.length === maxLines && joined.length < clean.length - 1) {
    let last = lines[maxLines - 1];
    while (last.length > 3 && ctx.measureText(`${last}…`).width > maxWidth) {
      last = last.slice(0, -1).trimEnd();
    }
    lines[maxLines - 1] = `${last}…`;
  }

  return lines;
}

function drawAlignedText(
  ctx: CanvasRenderingContext2D,
  text: string,
  x: number,
  y: number,
  align: CanvasTextAlign,
  direction: CanvasDirection
) {
  ctx.save();
  ctx.direction = direction;
  ctx.textAlign = align;
  ctx.textBaseline = 'top';
  ctx.fillText(text, x, y);
  ctx.restore();
}

export interface RenderedStudySheetResult {
  canvas: HTMLCanvasElement;
  dataUrl: string;
  widthPx: number;
  heightPx: number;
  termCount: number;
  theme: StudySheetThemeId;
  layout: StudySheetLayoutId;
}

interface MeasuredTermEntry {
  index: number;
  term: DictionaryTerm;
  category: VocabularyCategory;
  termLines: string[];
  phoneticText: string;
  translationLines: string[];
  translationIsRtl: boolean;
  definitionLines: string[];
  definitionIsRtl: boolean;
  height: number;
}

async function ensureFontsReady(): Promise<void> {
  if (typeof document !== 'undefined' && document.fonts && document.fonts.ready) {
    try {
      await Promise.race([
        document.fonts.ready,
        new Promise((resolve) => setTimeout(resolve, 1200))
      ]);
    } catch {
      // Proceed gracefully with system fallbacks
    }
  }
}

export async function renderTargetedTermsStudySheet(
  options: StudySheetExportOptions
): Promise<RenderedStudySheetResult> {
  await ensureFontsReady();

  const themeId: StudySheetThemeId = options.theme ?? 'editorial-ivory';
  const layoutId: StudySheetLayoutId = options.layout ?? 'editorial-2col';
  const palette = STUDY_SHEET_THEMES[themeId] ?? STUDY_SHEET_THEMES['editorial-ivory'];
  const includePhonetic = options.includePhonetic !== false;
  const includeCategory = options.includeCategory !== false;
  const includeDefinition = Boolean(options.includeDefinition);
  const terms = options.terms || [];

  const isMobilePoster = layoutId === 'mobile-poster';
  const isCardsGrid = layoutId === 'cards-grid';
  const cols = isMobilePoster || terms.length <= 4 ? 1 : 2;

  // Logical coordinate system (high-res physical pixels = logical * scale)
  const logicalWidth = isMobilePoster ? 820 : 1240;
  const desiredScale = options.scale ?? (isMobilePoster ? 2.5 : 2);
  const outerPadX = isMobilePoster ? 44 : 56;
  const outerPadY = isMobilePoster ? 44 : 52;
  const colGap = isCardsGrid ? 24 : 36;
  const contentWidth = logicalWidth - outerPadX * 2;
  const colWidth = cols === 2 ? (contentWidth - colGap) / 2 : contentWidth;

  // Scratch canvas for accurate text measurement
  const measureCanvas = document.createElement('canvas');
  const mCtx = measureCanvas.getContext('2d');
  if (!mCtx) {
    throw new Error('Could not initialize 2D canvas context.');
  }

  // Font metrics per layout
  const termFontSize = isMobilePoster ? 22 : isCardsGrid ? 21 : 19;
  const termLineHeight = Math.round(termFontSize * 1.28);
  const transFontSize = isMobilePoster ? 22 : isCardsGrid ? 21 : 19;
  const transLineHeight = Math.round(transFontSize * 1.48);
  const phoneticFontSize = isMobilePoster ? 13 : 12.5;
  const defFontSize = isMobilePoster ? 14 : 13;
  const defLineHeight = Math.round(defFontSize * 1.48);

  // Measure every term so no row or card EVER overflows or overlaps
  const measuredEntries: MeasuredTermEntry[] = terms.map((term, idx) => {
    const category = resolveTermVocabCategory(term);
    const phoneticText = includePhonetic && term.phonetic?.trim() ? term.phonetic.trim() : '';
    const transText = (term.translation || '').trim();
    const translationIsRtl = hasArabicScript(transText);

    const rawDef = includeDefinition
      ? (term.definitionAr?.trim() || term.definitionEn?.trim() || '')
      : '';
    const definitionIsRtl = hasArabicScript(rawDef);

    if (isCardsGrid || isMobilePoster) {
      const innerPadX = isMobilePoster ? 26 : 24;
      const innerPadY = isMobilePoster ? 22 : 20;
      const innerWidth = colWidth - innerPadX * 2;
      const headerWidth = innerWidth - 44; // leave space for index number

      mCtx.font = `700 ${termFontSize}px ${FONT_LATIN_SANS}`;
      const termLines = wrapCanvasText(mCtx, term.term, headerWidth, 2);

      mCtx.font = `700 ${transFontSize}px ${translationIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS}`;
      const translationLines = wrapCanvasText(mCtx, transText, innerWidth, 3);

      let definitionLines: string[] = [];
      if (rawDef) {
        mCtx.font = `500 ${defFontSize}px ${definitionIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS}`;
        definitionLines = wrapCanvasText(mCtx, rawDef, innerWidth, 2);
      }

      let h = innerPadY; // top pad
      h += Math.max(1, termLines.length) * termLineHeight;
      if (phoneticText || includeCategory) {
        h += 6 + 18;
      }
      h += 14; // divider breathing space
      h += Math.max(1, translationLines.length) * transLineHeight;
      if (definitionLines.length > 0) {
        h += 10 + definitionLines.length * defLineHeight;
      }
      h += innerPadY; // bottom pad

      return {
        index: idx + 1,
        term,
        category,
        termLines,
        phoneticText,
        translationLines,
        translationIsRtl,
        definitionLines,
        definitionIsRtl,
        height: Math.max(isMobilePoster ? 132 : 126, h)
      };
    } else {
      // Editorial 2-column side-by-side table row (Left: Index + English term + phonetic | Right: Arabic translation)
      const rowPadY = 16;
      const idxColW = 36;
      const usableW = colWidth - idxColW - 18;
      const leftW = Math.floor(usableW * 0.50);
      const rightW = usableW - leftW - 16;

      mCtx.font = `700 ${termFontSize}px ${FONT_LATIN_SANS}`;
      const termLines = wrapCanvasText(mCtx, term.term, leftW, 2);

      mCtx.font = `700 ${transFontSize}px ${translationIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS}`;
      const translationLines = wrapCanvasText(mCtx, transText, rightW, 3);

      let definitionLines: string[] = [];
      if (rawDef) {
        mCtx.font = `500 ${defFontSize}px ${definitionIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS}`;
        definitionLines = wrapCanvasText(mCtx, rawDef, usableW, 2);
      }

      const leftH =
        Math.max(1, termLines.length) * termLineHeight +
        (phoneticText || includeCategory ? 22 : 0);
      const rightH = Math.max(1, translationLines.length) * transLineHeight;
      const defH = definitionLines.length > 0 ? 10 + definitionLines.length * defLineHeight : 0;

      return {
        index: idx + 1,
        term,
        category,
        termLines,
        phoneticText,
        translationLines,
        translationIsRtl,
        definitionLines,
        definitionIsRtl,
        height: Math.max(76, Math.max(leftH, rightH) + defH + rowPadY * 2)
      };
    }
  });

  // Compute balanced rows across columns
  const rowGap = isCardsGrid ? 18 : isMobilePoster ? 14 : 0;
  const rows: MeasuredTermEntry[][] = [];
  if (cols === 1) {
    for (const entry of measuredEntries) rows.push([entry]);
  } else {
    for (let i = 0; i < measuredEntries.length; i += 2) {
      const pair = [measuredEntries[i]];
      if (i + 1 < measuredEntries.length) pair.push(measuredEntries[i + 1]);
      rows.push(pair);
    }
  }

  const rowHeights = rows.map((row) => Math.max(...row.map((item) => item.height)));
  const totalBodyHeight =
    rowHeights.reduce((acc, h) => acc + h, 0) + Math.max(0, rows.length - 1) * rowGap;

  // Header & Footer heights
  const headerHeight = isMobilePoster ? 168 : 156;
  const headerBottomGap = isMobilePoster ? 24 : 28;
  const footerTopGap = 28;
  const footerHeight = 56;
  const editorialColHeaderHeight = !isCardsGrid && !isMobilePoster ? 38 : 0;

  const logicalHeight =
    outerPadY * 2 +
    headerHeight +
    headerBottomGap +
    editorialColHeaderHeight +
    Math.max(160, totalBodyHeight) +
    footerTopGap +
    footerHeight;

  // Cap physical canvas dimensions cleanly for mobile WebView memory safety (max ~12,000px)
  const MAX_CANVAS_PX = 12000;
  const safeScale = Math.min(
    desiredScale,
    MAX_CANVAS_PX / Math.max(1, logicalHeight),
    MAX_CANVAS_PX / Math.max(1, logicalWidth)
  );
  const finalScale = Math.max(1.25, Number(safeScale.toFixed(2)));

  const canvas = document.createElement('canvas');
  canvas.width = Math.round(logicalWidth * finalScale);
  canvas.height = Math.round(logicalHeight * finalScale);
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    throw new Error('Could not initialize 2D rendering context.');
  }

  ctx.scale(finalScale, finalScale);
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';

  // 1. Canvas Background
  ctx.fillStyle = palette.canvasBg;
  ctx.fillRect(0, 0, logicalWidth, logicalHeight);

  // Subtle architectural grid texture on Royal Blueprint
  if (themeId === 'royal-blueprint') {
    ctx.save();
    ctx.strokeStyle = 'rgba(147, 197, 253, 0.05)';
    ctx.lineWidth = 1;
    const step = 40;
    for (let gx = 0; gx < logicalWidth; gx += step) {
      ctx.beginPath();
      ctx.moveTo(gx, 0);
      ctx.lineTo(gx, logicalHeight);
      ctx.stroke();
    }
    for (let gy = 0; gy < logicalHeight; gy += step) {
      ctx.beginPath();
      ctx.moveTo(0, gy);
      ctx.lineTo(logicalWidth, gy);
      ctx.stroke();
    }
    ctx.restore();
  }

  // 2. Top Editorial Accent Bar (clean 6px strip across full width)
  ctx.fillStyle = palette.accent;
  ctx.fillRect(0, 0, logicalWidth, 6);

  // 3. Header Block
  const headerY = outerPadY;
  drawRoundedRect(ctx, outerPadX, headerY, contentWidth, headerHeight, 20);
  ctx.fillStyle = palette.headerBg;
  ctx.fill();
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1.25;
  ctx.stroke();

  const headerInnerX = outerPadX + (isMobilePoster ? 28 : 34);
  const headerInnerRight = outerPadX + contentWidth - (isMobilePoster ? 28 : 34);

  // Kicker line (clean unboxed typographic metadata)
  const dateText =
    options.dateLabel ||
    new Date().toLocaleDateString('en-US', {
      month: 'short',
      day: 'numeric',
      year: 'numeric'
    });
  const dayText = options.cycleDayIndex ? `Day ${options.cycleDayIndex} of 7` : 'Daily Target';
  const kicker = `UMED-2 STUDY SHEET  ·  ${dateText}  ·  ${dayText}`;
  ctx.font = `700 12px ${FONT_MONO}`;
  ctx.fillStyle = palette.accent;
  drawAlignedText(ctx, kicker, headerInnerX, headerY + 26, 'left', 'ltr');

  // Main Poster Title (supports both English LTR and optional Arabic custom titles cleanly)
  const rawTitle = options.title || 'Targeted New Terms';
  const mainTitleIsRtl = hasArabicScript(rawTitle);
  ctx.font = `800 ${isMobilePoster ? 32 : 36}px ${mainTitleIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS}`;
  const mainTitle =
    wrapCanvasText(ctx, rawTitle, contentWidth - (isMobilePoster ? 165 : 240), 1)[0] || rawTitle;
  ctx.fillStyle = palette.titleColor;
  drawAlignedText(
    ctx,
    mainTitle,
    headerInnerX,
    headerY + 52,
    'left',
    mainTitleIsRtl ? 'rtl' : 'ltr'
  );

  // Subtitle + category breakdown line
  const catCounts = terms.reduce<Record<VocabularyCategory, number>>(
    (acc, t) => {
      const c = resolveTermVocabCategory(t);
      acc[c] = (acc[c] || 0) + 1;
      return acc;
    },
    { Medical: 0, General: 0, Academic: 0, Scientific: 0 }
  );
  const activeCatSummary = (['Medical', 'General', 'Academic', 'Scientific'] as VocabularyCategory[])
    .filter((c) => catCounts[c] > 0)
    .map((c) => `${c}: ${catCounts[c]}`)
    .join('  ·  ');

  const subtitleText =
    options.subtitle ||
    (activeCatSummary || `${terms.length} focused terms ready for active recall`);

  ctx.font = `600 14px ${FONT_LATIN_SANS}`;
  ctx.fillStyle = palette.subtitleColor;
  const subLines = wrapCanvasText(
    ctx,
    subtitleText,
    contentWidth - (isMobilePoster ? 160 : 240),
    1
  );
  if (subLines[0]) {
    drawAlignedText(ctx, subLines[0], headerInnerX, headerY + (isMobilePoster ? 102 : 104), 'left', 'ltr');
  }

  // Right-side clean numerical metric (total terms)
  const metricText = String(terms.length);
  ctx.font = `800 ${isMobilePoster ? 40 : 46}px ${FONT_MONO}`;
  ctx.fillStyle = palette.accent;
  drawAlignedText(ctx, metricText, headerInnerRight, headerY + 42, 'right', 'ltr');

  ctx.font = `700 11.5px ${FONT_MONO}`;
  ctx.fillStyle = palette.subtitleColor;
  const targetMeta =
    options.dailyNewTarget && options.dailyNewTarget > 0
      ? `TERMS · GOAL ${options.dailyNewTarget}`
      : 'NEW TERMS';
  drawAlignedText(ctx, targetMeta, headerInnerRight, headerY + (isMobilePoster ? 94 : 100), 'right', 'ltr');

  // 4. Column Headers (Editorial 2-Col mode only)
  let cursorY = headerY + headerHeight + headerBottomGap;

  if (!isCardsGrid && !isMobilePoster) {
    for (let c = 0; c < cols; c++) {
      const cx = outerPadX + c * (colWidth + colGap);
      ctx.font = `700 11px ${FONT_MONO}`;
      ctx.fillStyle = palette.indexColor;
      drawAlignedText(ctx, '#', cx + 4, cursorY + 8, 'left', 'ltr');
      drawAlignedText(ctx, 'TERM / PHONETIC', cx + 40, cursorY + 8, 'left', 'ltr');
      drawAlignedText(ctx, 'TRANSLATION', cx + colWidth - 6, cursorY + 8, 'right', 'ltr');

      ctx.strokeStyle = palette.border;
      ctx.lineWidth = 1.5;
      ctx.beginPath();
      ctx.moveTo(cx, cursorY + 30);
      ctx.lineTo(cx + colWidth, cursorY + 30);
      ctx.stroke();
    }
    cursorY += editorialColHeaderHeight;
  }

  // 5. Render Entries
  if (terms.length === 0) {
    ctx.font = `600 18px ${FONT_LATIN_SANS}`;
    ctx.fillStyle = palette.subtitleColor;
    drawAlignedText(
      ctx,
      'No targeted new terms available for this view.',
      logicalWidth / 2,
      cursorY + 60,
      'center',
      'ltr'
    );
  } else {
    rows.forEach((row, rowIdx) => {
      const rowH = rowHeights[rowIdx];

      row.forEach((entry, colIdx) => {
        const cellX = outerPadX + colIdx * (colWidth + colGap);
        const cellY = cursorY;
        const catColor = palette.categoryColors[entry.category] || palette.accent;
        const idxLabel = String(entry.index).padStart(2, '0');

        if (isCardsGrid || isMobilePoster) {
          // Card Surface
          drawRoundedRect(ctx, cellX, cellY, colWidth, rowH, 16);
          ctx.fillStyle = palette.cardBg;
          ctx.fill();
          ctx.strokeStyle = palette.border;
          ctx.lineWidth = 1.25;
          ctx.stroke();

          const padX = isMobilePoster ? 26 : 24;
          const padY = isMobilePoster ? 22 : 20;
          const innerX = cellX + padX;
          const innerRight = cellX + colWidth - padX;
          let y = cellY + padY;

          // Index numeral (top right subtle tabular number)
          ctx.font = `700 13px ${FONT_MONO}`;
          ctx.fillStyle = palette.indexColor;
          drawAlignedText(ctx, idxLabel, innerRight, y + 3, 'right', 'ltr');

          // Term lines (English LTR)
          ctx.font = `800 ${termFontSize}px ${FONT_LATIN_SANS}`;
          ctx.fillStyle = palette.termColor;
          for (const line of entry.termLines) {
            drawAlignedText(ctx, line, innerX, y, 'left', 'ltr');
            y += termLineHeight;
          }

          // Phonetic + Category clean unboxed metadata line
          if (entry.phoneticText || includeCategory) {
            y += 6;
            let metaX = innerX;
            if (includeCategory) {
              ctx.font = `700 12px ${FONT_LATIN_SANS}`;
              ctx.fillStyle = catColor;
              drawAlignedText(ctx, entry.category, metaX, y, 'left', 'ltr');
              metaX += ctx.measureText(entry.category).width + 10;
              if (entry.phoneticText) {
                ctx.fillStyle = palette.indexColor;
                drawAlignedText(ctx, '·', metaX, y, 'left', 'ltr');
                metaX += 14;
              }
            }
            if (entry.phoneticText) {
              ctx.font = `500 ${phoneticFontSize}px ${FONT_MONO}`;
              ctx.fillStyle = palette.phoneticColor;
              const maxPhonW = Math.max(80, innerRight - metaX);
              const phonLine = wrapCanvasText(ctx, entry.phoneticText, maxPhonW, 1)[0] || '';
              drawAlignedText(ctx, phonLine, metaX, y, 'left', 'ltr');
            }
            y += 18;
          }

          // Subtle hairline divider
          y += 7;
          ctx.strokeStyle = palette.hairline;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(innerX, y);
          ctx.lineTo(innerRight, y);
          ctx.stroke();
          y += 11;

          // Translation (RTL right-aligned if Arabic, LTR left-aligned otherwise)
          ctx.font = `700 ${transFontSize}px ${
            entry.translationIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS
          }`;
          ctx.fillStyle = palette.translationColor;
          for (const line of entry.translationLines) {
            drawAlignedText(
              ctx,
              line,
              entry.translationIsRtl ? innerRight : innerX,
              y,
              entry.translationIsRtl ? 'right' : 'left',
              entry.translationIsRtl ? 'rtl' : 'ltr'
            );
            y += transLineHeight;
          }

          // Optional definition
          if (entry.definitionLines.length > 0) {
            y += 8;
            ctx.font = `500 ${defFontSize}px ${
              entry.definitionIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS
            }`;
            ctx.fillStyle = palette.definitionColor;
            for (const line of entry.definitionLines) {
              drawAlignedText(
                ctx,
                line,
                entry.definitionIsRtl ? innerRight : innerX,
                y,
                entry.definitionIsRtl ? 'right' : 'left',
                entry.definitionIsRtl ? 'rtl' : 'ltr'
              );
              y += defLineHeight;
            }
          }
        } else {
          // Editorial 2-Column Clean Table Row
          if (rowIdx % 2 === 1) {
            drawRoundedRect(ctx, cellX - 6, cellY + 2, colWidth + 12, rowH - 4, 10);
            ctx.fillStyle = palette.cardAltBg;
            ctx.fill();
          }

          const padY = 16;
          const idxX = cellX + 4;
          const termX = cellX + 40;
          const rightEdge = cellX + colWidth - 6;
          const topY = cellY + padY;

          // Row Index
          ctx.font = `700 13px ${FONT_MONO}`;
          ctx.fillStyle = palette.indexColor;
          drawAlignedText(ctx, idxLabel, idxX, topY + 4, 'left', 'ltr');

          // Left block: English Term + Phonetic/Category
          let leftY = topY;
          ctx.font = `800 ${termFontSize}px ${FONT_LATIN_SANS}`;
          ctx.fillStyle = palette.termColor;
          for (const line of entry.termLines) {
            drawAlignedText(ctx, line, termX, leftY, 'left', 'ltr');
            leftY += termLineHeight;
          }

          if (entry.phoneticText || includeCategory) {
            leftY += 4;
            let metaX = termX;
            if (includeCategory) {
              ctx.font = `700 11.5px ${FONT_LATIN_SANS}`;
              ctx.fillStyle = catColor;
              drawAlignedText(ctx, entry.category, metaX, leftY, 'left', 'ltr');
              metaX += ctx.measureText(entry.category).width + 8;
              if (entry.phoneticText) {
                ctx.fillStyle = palette.indexColor;
                drawAlignedText(ctx, '·', metaX, leftY, 'left', 'ltr');
                metaX += 12;
              }
            }
            if (entry.phoneticText) {
              ctx.font = `500 ${phoneticFontSize}px ${FONT_MONO}`;
              ctx.fillStyle = palette.phoneticColor;
              const maxPhonW = Math.max(70, Math.floor((colWidth - 54) * 0.5) - (metaX - termX));
              const phonLine = wrapCanvasText(ctx, entry.phoneticText, maxPhonW, 1)[0] || '';
              drawAlignedText(ctx, phonLine, metaX, leftY, 'left', 'ltr');
            }
            leftY += 18;
          }

          // Right block: Translation (right-aligned for crisp bilingual alignment)
          let rightY = topY - 1;
          ctx.font = `700 ${transFontSize}px ${
            entry.translationIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS
          }`;
          ctx.fillStyle = palette.translationColor;
          for (const line of entry.translationLines) {
            drawAlignedText(
              ctx,
              line,
              rightEdge,
              rightY,
              'right',
              entry.translationIsRtl ? 'rtl' : 'ltr'
            );
            rightY += transLineHeight;
          }

          // Optional Definition across full inner width below term/translation
          if (entry.definitionLines.length > 0) {
            let defY = Math.max(leftY, rightY) + 8;
            ctx.font = `500 ${defFontSize}px ${
              entry.definitionIsRtl ? FONT_ARABIC_SANS : FONT_LATIN_SANS
            }`;
            ctx.fillStyle = palette.definitionColor;
            for (const line of entry.definitionLines) {
              drawAlignedText(
                ctx,
                line,
                entry.definitionIsRtl ? rightEdge : termX,
                defY,
                entry.definitionIsRtl ? 'right' : 'left',
                entry.definitionIsRtl ? 'rtl' : 'ltr'
              );
              defY += defLineHeight;
            }
          }

          // Hairline row separator
          ctx.strokeStyle = palette.hairline;
          ctx.lineWidth = 1;
          ctx.beginPath();
          ctx.moveTo(cellX, cellY + rowH);
          ctx.lineTo(cellX + colWidth, cellY + rowH);
          ctx.stroke();
        }
      });

      cursorY += rowH + rowGap;
    });
  }

  // 6. Quiet Editorial Footer
  const footerY = logicalHeight - outerPadY - footerHeight;
  ctx.strokeStyle = palette.border;
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.moveTo(outerPadX, footerY);
  ctx.lineTo(outerPadX + contentWidth, footerY);
  ctx.stroke();

  ctx.font = `600 12.5px ${FONT_LATIN_SANS}`;
  ctx.fillStyle = palette.subtitleColor;
  drawAlignedText(
    ctx,
    'UMED-2 DictEngine · Active Recall & Spaced Repetition',
    outerPadX,
    footerY + 18,
    'left',
    'ltr'
  );

  ctx.font = `600 12px ${FONT_MONO}`;
  ctx.fillStyle = palette.indexColor;
  drawAlignedText(
    ctx,
    `${canvas.width} × ${canvas.height} px · High-Resolution PNG`,
    outerPadX + contentWidth,
    footerY + 18,
    'right',
    'ltr'
  );

  const dataUrl = canvas.toDataURL('image/png', 1.0);

  return {
    canvas,
    dataUrl,
    widthPx: canvas.width,
    heightPx: canvas.height,
    termCount: terms.length,
    theme: themeId,
    layout: layoutId
  };
}

async function canvasToPngBytes(canvas: HTMLCanvasElement): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    canvas.toBlob(
      (blob) => {
        if (!blob) {
          reject(new Error('Failed to encode high-resolution PNG image.'));
          return;
        }
        blob
          .arrayBuffer()
          .then((buf) => resolve(new Uint8Array(buf)))
          .catch(reject);
      },
      'image/png',
      1.0
    );
  });
}

export async function downloadStudySheetImage(
  rendered: RenderedStudySheetResult,
  filePrefix = 'umed-target-terms'
): Promise<{ ok: boolean; filename: string; message: string }> {
  const bytes = await canvasToPngBytes(rendered.canvas);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `${filePrefix}-${stamp}-${rendered.termCount}terms.png`;
  const res = await prepareAndDownloadFile({
    filename,
    content: bytes,
    mime: 'image/png'
  });
  return {
    ok: res.initiated,
    filename: res.filename,
    message: res.messageAr || `Downloaded ${res.filename}`
  };
}

export async function shareStudySheetImage(
  rendered: RenderedStudySheetResult,
  filePrefix = 'umed-target-terms'
): Promise<{ ok: boolean; filename: string; message: string }> {
  const bytes = await canvasToPngBytes(rendered.canvas);
  const stamp = new Date().toISOString().slice(0, 10);
  const filename = `${filePrefix}-${stamp}-${rendered.termCount}terms.png`;
  const res = await shareFileWithVerification({
    filename,
    content: bytes,
    mime: 'image/png',
    title: `Targeted New Terms (${rendered.termCount})`,
    text: `High-resolution study sheet with ${rendered.termCount} targeted terms and translations.`
  });
  return {
    ok: res.initiated,
    filename: res.record.filename,
    message: res.messageAr || `Shared ${res.record.filename}`
  };
}
