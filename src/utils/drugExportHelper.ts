/**
 * UMEDT — Drug Profile & Group Exporter (True-Vector Selectable PDF + High-DPI PNG Cards + ZIP Pack)
 *
 * - PDF output embeds local NotoSansArabic & LiberationSans TrueType fonts with Unicode BiDi
 *   so every Arabic & English line remains razor-sharp and 100% selectable/copyable.
 * - Single Drug or Drug Groups (selected, filtered family, body system, or disease cluster)
 *   can be saved locally or shared directly (Android Native Sheet, Web Share, Telegram).
 */

import { PDFDocument, PDFPage } from 'pdf-lib';
import fontkit from '@pdf-lib/fontkit';
import type { DrugMediaAsset, DrugRecord } from '../types/drug';
import { getDrugMediaRecord } from '../services/drugStorageService';
import {
  buildDrugLearningChain,
  classifyDrugBodySystem,
  detectInnStem
} from '../services/drugStudyOrganizerService';
import { base64ToUint8Array } from './downloadHelper';
import {
  decodeDataUrlBytes,
  drawPdfMixedTextLine,
  drawPdfRoundedRect,
  hexToPdfRgb,
  isTextRtl,
  loadPdfFontBundle,
  wrapCanvasTextLines,
  wrapPdfTextLines
} from './noteExportHelper';

export type DrugReaderTheme = 'light' | 'sepia' | 'mint' | 'dark';

export interface DrugExportOptions {
  titleAr?: string;
  subtitleAr?: string;
  paperTheme?: DrugReaderTheme;
  includeMedia?: boolean;
}

interface PdfSectionBlock {
  heading: string;
  headingAr?: string;
  lines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }>;
  tone?: 'normal' | 'warning' | 'danger' | 'emerald';
}

function getExportPalette(theme: DrugReaderTheme) {
  if (theme === 'sepia') {
    return {
      pageBg: '#faf5e4',
      cardBg: '#fffdf6',
      cardBorder: '#e2d5b3',
      headerBg: '#f3ead0',
      titleColor: '#1e293b',
      bodyColor: '#1f2937',
      metaColor: '#64748b',
      accent: '#059669',
      accentSoft: '#e8f5ee',
      dangerBg: '#fef2f2',
      dangerBorder: '#fca5a5',
      dangerText: '#991b1b',
      warnBg: '#fffbeb',
      warnBorder: '#fcd34d',
      warnText: '#92400e'
    };
  }
  if (theme === 'mint') {
    return {
      pageBg: '#eef7f2',
      cardBg: '#ffffff',
      cardBorder: '#c6e3d3',
      headerBg: '#e1f2e9',
      titleColor: '#0f2920',
      bodyColor: '#17372b',
      metaColor: '#4b6b5d',
      accent: '#047857',
      accentSoft: '#e4f5ec',
      dangerBg: '#fef2f2',
      dangerBorder: '#fca5a5',
      dangerText: '#991b1b',
      warnBg: '#fffbeb',
      warnBorder: '#fcd34d',
      warnText: '#92400e'
    };
  }
  if (theme === 'dark') {
    return {
      pageBg: '#0b1322',
      cardBg: '#111c30',
      cardBorder: '#1f3250',
      headerBg: '#0f1c31',
      titleColor: '#f8fafc',
      bodyColor: '#e2e8f0',
      metaColor: '#94a3b8',
      accent: '#10b981',
      accentSoft: '#0d2922',
      dangerBg: '#2e1118',
      dangerBorder: '#fb7185',
      dangerText: '#fecdd3',
      warnBg: '#2a1f0b',
      warnBorder: '#f59e0b',
      warnText: '#fde68a'
    };
  }
  return {
    pageBg: '#f8fafc',
    cardBg: '#ffffff',
    cardBorder: '#cbd5e1',
    headerBg: '#f1f5f9',
    titleColor: '#0f172a',
    bodyColor: '#1e293b',
    metaColor: '#64748b',
    accent: '#059669',
    accentSoft: '#ecfdf5',
    dangerBg: '#fef2f2',
    dangerBorder: '#f87171',
    dangerText: '#991b1b',
    warnBg: '#fffbeb',
    warnBorder: '#fbbf24',
    warnText: '#92400e'
  };
}

function buildDrugSections(drug: DrugRecord): PdfSectionBlock[] {
  const sections: PdfSectionBlock[] = [];
  const system = classifyDrugBodySystem(drug);
  const stem = detectInnStem(drug.genericName);
  const chain = buildDrugLearningChain(drug);

  // 1. Boxed Warning
  if (drug.boxedWarning) {
    sections.push({
      heading: 'Boxed Warning',
      lines: [{ text: drug.boxedWarning, dir: isTextRtl(drug.boxedWarning) ? 'rtl' : 'ltr', bold: true }],
      tone: 'danger'
    });
  }

  // 2. Identity & Study Chain
  const idLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [
    { text: `Drug Class: ${drug.drugClass}${drug.drugClassAr ? ` · ${drug.drugClassAr}` : ''}`, dir: 'ltr', bold: true },
    { text: `Target System: ${system.nameEn}`, dir: 'ltr' }
  ];
  if (stem) {
    idLines.push({ text: `INN Stem (${stem.stem}): ${stem.coreConceptAr}`, dir: isTextRtl(stem.coreConceptAr) ? 'rtl' : 'ltr' });
  }
  if (drug.brandNames.length > 0) {
    idLines.push({ text: `Brand Names: ${drug.brandNames.join(', ')}`, dir: 'ltr' });
  }
  if (drug.strengths.length > 0 || drug.dosageForms.length > 0) {
    idLines.push({
      text: `Strengths & Forms: ${[drug.strengths.join(', '), drug.dosageForms.join(', '), drug.routesOfAdministration?.join(', ')].filter(Boolean).join(' · ')}`,
      dir: 'ltr'
    });
  }
  if (drug.atcCode) {
    idLines.push({ text: `ATC: ${drug.atcCode}`, dir: 'ltr' });
  }
  if (drug.barcodes.length > 0) {
    idLines.push({ text: `Barcodes: ${drug.barcodes.join(', ')}`, dir: 'ltr' });
  }
  sections.push({
    heading: 'Clinical Identity & Classification',
    lines: idLines,
    tone: 'emerald'
  });

  // Beginner Learning Sequence Summary
  sections.push({
    heading: '5-Step Learning Sequence',
    lines: chain.map((s) => ({
      text: `${s.stepNumber}. ${s.titleAr}: ${s.summaryAr}`,
      dir: isTextRtl(s.summaryAr) ? 'rtl' : 'ltr'
    })),
    tone: 'normal'
  });

  // 3. MOA & Pharmacodynamics
  const moaLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
  if (drug.mechanismOfAction) {
    moaLines.push({ text: drug.mechanismOfAction, dir: isTextRtl(drug.mechanismOfAction) ? 'rtl' : 'ltr' });
  }
  if (drug.mechanismOfActionAr) {
    moaLines.push({ text: drug.mechanismOfActionAr, dir: 'rtl' });
  }
  if (drug.pharmacodynamics) {
    moaLines.push({ text: `Pharmacodynamics: ${drug.pharmacodynamics}`, dir: 'ltr' });
  }
  if (drug.pharmacodynamicsAr) {
    moaLines.push({ text: drug.pharmacodynamicsAr, dir: 'rtl' });
  }
  if (moaLines.length > 0) {
    sections.push({
      heading: 'MOA & Pharmacodynamics',
      lines: moaLines,
      tone: 'normal'
    });
  }

  // 4. Pharmacokinetics (ADME)
  const pk = drug.pharmacokinetics;
  const pkLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
  if (pk?.halfLife) pkLines.push({ text: `Half-life (t½): ${pk.halfLife}`, dir: 'ltr' });
  if (pk?.bioavailability) pkLines.push({ text: `Bioavailability: ${pk.bioavailability}`, dir: 'ltr' });
  if (pk?.onsetOfAction) pkLines.push({ text: `Onset: ${pk.onsetOfAction}`, dir: 'ltr' });
  if (pk?.durationOfAction) pkLines.push({ text: `Duration: ${pk.durationOfAction}`, dir: 'ltr' });
  if (pk?.proteinBinding) pkLines.push({ text: `Protein Binding: ${pk.proteinBinding}`, dir: 'ltr' });
  if (pk?.absorption) pkLines.push({ text: `Absorption: ${pk.absorption}`, dir: 'ltr' });
  if (pk?.distribution) pkLines.push({ text: `Distribution: ${pk.distribution}`, dir: 'ltr' });
  if (pk?.metabolism) pkLines.push({ text: `Metabolism: ${pk.metabolism}`, dir: 'ltr' });
  if (pk?.elimination) pkLines.push({ text: `Elimination: ${pk.elimination}`, dir: 'ltr' });
  if (pk?.summaryAr) pkLines.push({ text: pk.summaryAr, dir: isTextRtl(pk.summaryAr) ? 'rtl' : 'ltr' });
  if (pkLines.length > 0) {
    sections.push({
      heading: 'ADME & Pharmacokinetics',
      lines: pkLines,
      tone: 'normal'
    });
  }

  // 5. Indications & Dosage
  const indDoseLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
  if (drug.indications.length > 0) {
    indDoseLines.push({ text: `Indications: ${drug.indications.join(' · ')}`, dir: 'ltr', bold: true });
  }
  if (drug.indicationsAr && drug.indicationsAr.length > 0) {
    const arInd = drug.indicationsAr.join(' · ');
    indDoseLines.push({ text: arInd, dir: isTextRtl(arInd) ? 'rtl' : 'ltr' });
  }
  const dose = drug.dosageAndAdministration;
  if (dose?.adult) indDoseLines.push({ text: `Adult Dose: ${dose.adult}`, dir: 'ltr' });
  if (dose?.pediatric) indDoseLines.push({ text: `Pediatric Dose: ${dose.pediatric}`, dir: 'ltr' });
  if (dose?.renalAdjustment) indDoseLines.push({ text: `Renal Adjustment: ${dose.renalAdjustment}`, dir: 'ltr' });
  if (dose?.hepaticAdjustment) indDoseLines.push({ text: `Hepatic Adjustment: ${dose.hepaticAdjustment}`, dir: 'ltr' });
  if (dose?.maxDailyDose) indDoseLines.push({ text: `Max Daily Dose: ${dose.maxDailyDose}`, dir: 'ltr' });
  if (dose?.administrationNotes) indDoseLines.push({ text: `Administration: ${dose.administrationNotes}`, dir: 'ltr' });
  if (dose?.notesAr) indDoseLines.push({ text: dose.notesAr, dir: isTextRtl(dose.notesAr) ? 'rtl' : 'ltr' });
  if (indDoseLines.length > 0) {
    sections.push({
      heading: 'Indications & Clinical Dosing',
      lines: indDoseLines,
      tone: 'normal'
    });
  }

  // 6. Contraindications, Precautions & Adverse Effects
  const safetyLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
  if (drug.contraindications.length > 0) {
    safetyLines.push({ text: `Contraindications: ${drug.contraindications.join(' · ')}`, dir: 'ltr', bold: true });
  }
  if (drug.contraindicationsAr && drug.contraindicationsAr.length > 0) {
    const arContra = drug.contraindicationsAr.join(' · ');
    safetyLines.push({ text: arContra, dir: isTextRtl(arContra) ? 'rtl' : 'ltr' });
  }
  if (drug.precautions.length > 0) {
    safetyLines.push({ text: `Precautions: ${drug.precautions.join(' · ')}`, dir: 'ltr' });
  }
  if (drug.adverseEffects?.common?.length) {
    safetyLines.push({ text: `Common Adverse Effects: ${drug.adverseEffects.common.join(', ')}`, dir: 'ltr' });
  }
  if (drug.adverseEffects?.serious?.length) {
    safetyLines.push({ text: `Serious Adverse Effects: ${drug.adverseEffects.serious.join(', ')}`, dir: 'ltr', bold: true });
  }
  if (drug.adverseEffects?.rare?.length) {
    safetyLines.push({ text: `Rare Adverse Effects: ${drug.adverseEffects.rare.join(', ')}`, dir: 'ltr' });
  }
  if (drug.adverseEffects?.summaryAr) {
    safetyLines.push({ text: drug.adverseEffects.summaryAr, dir: isTextRtl(drug.adverseEffects.summaryAr) ? 'rtl' : 'ltr' });
  }
  if (safetyLines.length > 0) {
    sections.push({
      heading: 'Contraindications, Precautions & Adverse Effects',
      lines: safetyLines,
      tone: drug.contraindications.length > 0 ? 'warning' : 'normal'
    });
  }

  // 7. Drug Interactions
  if (drug.drugInteractions.length > 0) {
    sections.push({
      heading: `Drug Interactions (${drug.drugInteractions.length})`,
      lines: drug.drugInteractions.map((inter) => ({
        text: `[${inter.severity.toUpperCase()}] ${inter.interactingDrug}: ${inter.clinicalEffect}${inter.management ? ` | Management: ${inter.management}` : ''}`,
        dir: 'ltr' as const
      })),
      tone: 'normal'
    });
  }

  // 8. Special Populations, Toxicity & Monitoring
  const popLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
  const sp = drug.specialPopulations;
  if (sp?.pregnancy) popLines.push({ text: `Pregnancy: ${sp.pregnancy}`, dir: 'ltr' });
  if (sp?.lactation) popLines.push({ text: `Lactation: ${sp.lactation}`, dir: 'ltr' });
  if (sp?.pediatric) popLines.push({ text: `Pediatric: ${sp.pediatric}`, dir: 'ltr' });
  if (sp?.geriatric) popLines.push({ text: `Geriatric: ${sp.geriatric}`, dir: 'ltr' });
  if (sp?.renalImpairment) popLines.push({ text: `Renal Impairment: ${sp.renalImpairment}`, dir: 'ltr' });
  if (sp?.hepaticImpairment) popLines.push({ text: `Hepatic Impairment: ${sp.hepaticImpairment}`, dir: 'ltr' });
  if (drug.toxicityAndOverdose) popLines.push({ text: `Toxicity / Overdose: ${drug.toxicityAndOverdose}`, dir: 'ltr' });
  if (drug.antidote) popLines.push({ text: `Antidote: ${drug.antidote}`, dir: 'ltr', bold: true });
  if (drug.monitoringParameters.length > 0) {
    popLines.push({ text: `Monitoring: ${drug.monitoringParameters.join(', ')}`, dir: 'ltr' });
  }
  if (popLines.length > 0) {
    sections.push({
      heading: 'Special Populations, Toxicity & Monitoring',
      lines: popLines,
      tone: 'normal'
    });
  }

  // 9. Clinical Explanations & Tables (text representation so tables stay selectable/copyable)
  if (drug.medicalExplanations.length > 0 || drug.tables.length > 0) {
    const richLines: Array<{ text: string; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
    for (const block of drug.medicalExplanations) {
      if (block.title || block.titleAr) {
        richLines.push({ text: `${block.title || ''}${block.titleAr ? ` — ${block.titleAr}` : ''}`, dir: isTextRtl(block.titleAr || '') ? 'rtl' : 'ltr', bold: true });
      }
      if (block.content) richLines.push({ text: block.content, dir: isTextRtl(block.content) ? 'rtl' : 'ltr' });
      if (block.contentAr) richLines.push({ text: block.contentAr, dir: isTextRtl(block.contentAr) ? 'rtl' : 'ltr' });
      if (block.items?.length) {
        for (const it of block.items) {
          richLines.push({ text: `• ${it}`, dir: isTextRtl(it) ? 'rtl' : 'ltr' });
        }
      }
    }
    for (const tbl of drug.tables) {
      richLines.push({ text: `${tbl.title}${tbl.titleAr ? ` · ${tbl.titleAr}` : ''}`, dir: 'ltr', bold: true });
      if (tbl.headers.length > 0) {
        richLines.push({ text: tbl.headers.join(' | '), dir: 'ltr', bold: true });
      }
      for (const row of tbl.rows) {
        richLines.push({ text: row.join(' | '), dir: 'ltr' });
      }
    }
    if (richLines.length > 0) {
      sections.push({
        heading: 'Scientific Explanations & Clinical Tables',
        lines: richLines,
        tone: 'normal'
      });
    }
  }

  // 10. Personal Notes & References
  if (drug.personalNotes && drug.personalNotes.trim()) {
    sections.push({
      heading: 'Personal Study Notes',
      lines: [{ text: drug.personalNotes.trim(), dir: isTextRtl(drug.personalNotes) ? 'rtl' : 'ltr' }],
      tone: 'emerald'
    });
  }
  const refLines: Array<{ text: string; dir: 'rtl' | 'ltr' }> = drug.references.map((r) => ({
    text: `• ${r.title}${r.source ? ` — ${r.source}` : ''}${r.year ? ` (${r.year})` : ''}`,
    dir: 'ltr'
  }));
  refLines.push({
    text: `Source: ${drug.dataSource} · Review: ${drug.lastReviewDate} · v${drug.version}`,
    dir: 'ltr'
  });
  sections.push({
    heading: 'References & Documentation',
    lines: refLines,
    tone: 'normal'
  });

  return sections;
}

async function resolveEmbeddableMediaBytes(
  asset: DrugMediaAsset
): Promise<{ bytes: Uint8Array; mime: 'image/png' | 'image/jpeg' } | null> {
  let dataUrl = asset.dataUrl || '';
  if (!dataUrl && asset.mediaRecordId) {
    const rec = await getDrugMediaRecord(asset.mediaRecordId);
    if (rec?.dataUrl) dataUrl = rec.dataUrl;
  }
  if (!dataUrl) return null;

  const direct = decodeDataUrlBytes(dataUrl);
  if (direct && !dataUrl.startsWith('data:image/svg')) {
    return direct;
  }

  // Convert SVG or WebP data URLs to crisp high-res PNG when browser Canvas is available
  if (typeof document !== 'undefined') {
    try {
      const img = await new Promise<HTMLImageElement | null>((resolve) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = () => resolve(null);
        el.src = dataUrl;
      });
      if (img && img.naturalWidth > 0 && img.naturalHeight > 0) {
        const scale = Math.min(2, 1600 / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(200, Math.round(img.naturalWidth * Math.max(1, scale)));
        const h = Math.max(160, Math.round(img.naturalHeight * Math.max(1, scale)));
        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, w, h);
          ctx.drawImage(img, 0, 0, w, h);
          const pngUrl = canvas.toDataURL('image/png');
          const parsed = decodeDataUrlBytes(pngUrl);
          if (parsed) return parsed;
        }
      }
    } catch {
      // ignore fallback conversion error
    }
  }
  return null;
}

/**
 * Generates a TRUE-VECTOR A4 PDF (`Uint8Array`) for either a single Drug or a curated Drug Group.
 * All Arabic & English text is selectable and copyable inside any PDF viewer.
 */
export async function renderDrugsAsPdfBytes(
  drugs: DrugRecord[],
  options?: DrugExportOptions
): Promise<Uint8Array> {
  const safeDrugs = drugs.filter(Boolean);
  if (safeDrugs.length === 0) {
    throw new Error('No drugs selected for PDF export.');
  }

  const theme: DrugReaderTheme =
    options?.paperTheme === 'sepia' || options?.paperTheme === 'mint' ? options.paperTheme : 'light';
  const palette = getExportPalette(theme);

  const fontBundle = await loadPdfFontBundle();
  const pdfDoc = await PDFDocument.create();
  pdfDoc.registerFontkit(fontkit);

  const isMulti = safeDrugs.length > 1;
  const docTitle =
    options?.titleAr ||
    (isMulti
      ? `Clinical Drug Guide (${safeDrugs.length} drugs)`
      : `${safeDrugs[0].genericName}${safeDrugs[0].genericNameAr ? ` — ${safeDrugs[0].genericNameAr}` : ''}`);

  pdfDoc.setTitle(docTitle);
  pdfDoc.setCreator('UMEDT Pharmacology Studio');
  pdfDoc.setProducer('UMEDT Vector PDF Engine');

  const [arRegular, arBold, latRegular, latBold] = await Promise.all([
    pdfDoc.embedFont(fontBundle.arRegularBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.arBoldBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.latRegularBytes, { subset: true }),
    pdfDoc.embedFont(fontBundle.latBoldBytes, { subset: true })
  ]);

  const pageW = 595.28;
  const pageH = 841.89;
  const padX = 34;
  const padTop = 34;
  const padBottom = 42;
  const contentW = pageW - padX * 2;
  const cardPadX = 14;
  const cardPadY = 10;
  const innerW = contentW - cardPadX * 2;

  const pageBgRgb = hexToPdfRgb(palette.pageBg);
  const headerBgRgb = hexToPdfRgb(palette.headerBg);
  const cardBgRgb = hexToPdfRgb(palette.cardBg);
  const cardBorderRgb = hexToPdfRgb(palette.cardBorder);
  const titleRgb = hexToPdfRgb(palette.titleColor);
  const bodyRgb = hexToPdfRgb(palette.bodyColor);
  const metaRgb = hexToPdfRgb(palette.metaColor);
  const accentRgb = hexToPdfRgb(palette.accent);
  const accentSoftRgb = hexToPdfRgb(palette.accentSoft);
  const dangerBgRgb = hexToPdfRgb(palette.dangerBg);
  const dangerBorderRgb = hexToPdfRgb(palette.dangerBorder);
  const dangerTextRgb = hexToPdfRgb(palette.dangerText);
  const warnBgRgb = hexToPdfRgb(palette.warnBg);
  const warnBorderRgb = hexToPdfRgb(palette.warnBorder);
  const warnTextRgb = hexToPdfRgb(palette.warnText);

  const pages: PDFPage[] = [];
  const createPage = (): PDFPage => {
    const p = pdfDoc.addPage([pageW, pageH]);
    p.drawRectangle({ x: 0, y: 0, width: pageW, height: pageH, color: pageBgRgb });
    pages.push(p);
    return p;
  };

  let page = createPage();
  let cursorY = padTop;

  // Group Index Page Header if exporting multiple drugs
  if (isMulti) {
    const headLines = wrapPdfTextLines(
      docTitle,
      isTextRtl(docTitle) ? 'rtl' : 'ltr',
      contentW - 24,
      16,
      arBold,
      latBold,
      fontBundle.arBoldGlyphSet,
      fontBundle.latBoldGlyphSet
    );
    const hdrH = 18 + headLines.length * 22 + 22;
    drawPdfRoundedRect(page, padX, cursorY, pageH, contentW, hdrH, 10, headerBgRgb, cardBorderRgb, 1);
    let ty = cursorY + 14;
    for (const l of headLines) {
      drawPdfMixedTextLine({
        page,
        text: l,
        baseDir: isTextRtl(l) ? 'rtl' : 'ltr',
        align: isTextRtl(l) ? 'right' : 'left',
        xLeft: padX + 12,
        xRight: padX + contentW - 12,
        yBaseline: pageH - (ty + 14),
        fontSize: 16,
        color: titleRgb,
        arFont: arBold,
        latFont: latBold,
        arHasGlyph: fontBundle.arBoldGlyphSet,
        latHasGlyph: fontBundle.latBoldGlyphSet
      });
      ty += 22;
    }
    const sub = options?.subtitleAr || `Exported from UMEDT · ${new Date().toLocaleDateString('en-US')}`;
    drawPdfMixedTextLine({
      page,
      text: sub,
      baseDir: isTextRtl(sub) ? 'rtl' : 'ltr',
      align: isTextRtl(sub) ? 'right' : 'left',
      xLeft: padX + 12,
      xRight: padX + contentW - 12,
      yBaseline: pageH - (cursorY + hdrH - 9),
      fontSize: 9.5,
      color: metaRgb,
      arFont: arRegular,
      latFont: latRegular,
      arHasGlyph: fontBundle.arRegularGlyphSet,
      latHasGlyph: fontBundle.latRegularGlyphSet
    });
    cursorY += hdrH + 12;

    // Quick index list
    for (let idx = 0; idx < safeDrugs.length; idx++) {
      const d = safeDrugs[idx];
      const sys = classifyDrugBodySystem(d);
      const rowText = `${idx + 1}. ${d.genericName}${d.genericNameAr ? ` (${d.genericNameAr})` : ''} — ${d.drugClass} · ${sys.shortAr}`;
      const wrapped = wrapPdfTextLines(
        rowText,
        'ltr',
        innerW,
        9.5,
        arRegular,
        latRegular,
        fontBundle.arRegularGlyphSet,
        fontBundle.latRegularGlyphSet
      );
      const rh = wrapped.length * 14 + 8;
      if (cursorY + rh > pageH - padBottom) {
        page = createPage();
        cursorY = padTop;
      }
      drawPdfRoundedRect(page, padX, cursorY, pageH, contentW, rh, 6, cardBgRgb, cardBorderRgb, 0.7);
      let ry = cursorY + 6;
      for (const line of wrapped) {
        drawPdfMixedTextLine({
          page,
          text: line,
          baseDir: 'ltr',
          align: 'left',
          xLeft: padX + 10,
          xRight: padX + contentW - 10,
          yBaseline: pageH - (ry + 8.5),
          fontSize: 9.5,
          color: bodyRgb,
          arFont: arRegular,
          latFont: latRegular,
          arHasGlyph: fontBundle.arRegularGlyphSet,
          latHasGlyph: fontBundle.latRegularGlyphSet
        });
        ry += 14;
      }
      cursorY += rh + 4;
    }
  }

  // Render full monograph for each drug
  for (let dIdx = 0; dIdx < safeDrugs.length; dIdx++) {
    const drug = safeDrugs[dIdx];
    if (isMulti) {
      page = createPage();
      cursorY = padTop;
    }

    // Drug Header Banner
    const bannerTitle = `${drug.genericName}${drug.genericNameAr ? ` — ${drug.genericNameAr}` : ''}`;
    const titleLines = wrapPdfTextLines(
      bannerTitle,
      'ltr',
      contentW - 28,
      15.5,
      arBold,
      latBold,
      fontBundle.arBoldGlyphSet,
      fontBundle.latBoldGlyphSet
    );
    const sys = classifyDrugBodySystem(drug);
    const subtitleStr = `${drug.drugClass} · ${sys.nameEn}`;
    const bannerH = 14 + titleLines.length * 21 + 20;

    drawPdfRoundedRect(page, padX, cursorY, pageH, contentW, bannerH, 10, headerBgRgb, cardBorderRgb, 1);
    drawPdfRoundedRect(page, padX + 2, cursorY + 8, pageH, 3.5, bannerH - 16, 2, accentRgb);

    let yTitle = cursorY + 12;
    for (const tl of titleLines) {
      drawPdfMixedTextLine({
        page,
        text: tl,
        baseDir: 'ltr',
        align: 'left',
        xLeft: padX + 14,
        xRight: padX + contentW - 12,
        yBaseline: pageH - (yTitle + 13),
        fontSize: 15.5,
        color: titleRgb,
        arFont: arBold,
        latFont: latBold,
        arHasGlyph: fontBundle.arBoldGlyphSet,
        latHasGlyph: fontBundle.latBoldGlyphSet
      });
      yTitle += 21;
    }
    drawPdfMixedTextLine({
      page,
      text: subtitleStr,
      baseDir: 'ltr',
      align: 'left',
      xLeft: padX + 14,
      xRight: padX + contentW - 12,
      yBaseline: pageH - (cursorY + bannerH - 8),
      fontSize: 9.5,
      color: accentRgb,
      arFont: arBold,
      latFont: latBold,
      arHasGlyph: fontBundle.arBoldGlyphSet,
      latHasGlyph: fontBundle.latBoldGlyphSet
    });
    cursorY += bannerH + 10;

    // Sections
    const sections = buildDrugSections(drug);
    for (const sec of sections) {
      const headFontSize = 10.5;
      const bodyFontSize = 9.5;
      const lineH = 14.2;

      const wrappedEntries: Array<{
        lines: string[];
        dir: 'rtl' | 'ltr';
        bold: boolean;
      }> = [];

      for (const item of sec.lines) {
        const useBold = Boolean(item.bold);
        const wLines = wrapPdfTextLines(
          item.text,
          item.dir,
          innerW,
          bodyFontSize,
          useBold ? arBold : arRegular,
          useBold ? latBold : latRegular,
          useBold ? fontBundle.arBoldGlyphSet : fontBundle.arRegularGlyphSet,
          useBold ? fontBundle.latBoldGlyphSet : fontBundle.latRegularGlyphSet
        );
        wrappedEntries.push({ lines: wLines, dir: item.dir, bold: useBold });
      }

      const totalBodyLines = wrappedEntries.reduce((acc, e) => acc + e.lines.length, 0);
      const cardH = cardPadY * 2 + 18 + totalBodyLines * lineH;

      const fillRgb =
        sec.tone === 'danger'
          ? dangerBgRgb
          : sec.tone === 'warning'
          ? warnBgRgb
          : sec.tone === 'emerald'
          ? accentSoftRgb
          : cardBgRgb;
      const borderRgb =
        sec.tone === 'danger'
          ? dangerBorderRgb
          : sec.tone === 'warning'
          ? warnBorderRgb
          : cardBorderRgb;
      const textRgb =
        sec.tone === 'danger' ? dangerTextRgb : sec.tone === 'warning' ? warnTextRgb : bodyRgb;

      // Chunk onto pages cleanly if section is taller than remaining page height
      if (cursorY + Math.min(cardH, 76) > pageH - padBottom) {
        page = createPage();
        cursorY = padTop;
      }

      if (cursorY + cardH <= pageH - padBottom) {
        drawPdfRoundedRect(page, padX, cursorY, pageH, contentW, cardH, 8, fillRgb, borderRgb, 0.85);
        drawPdfMixedTextLine({
          page,
          text: sec.heading,
          baseDir: 'ltr',
          align: 'left',
          xLeft: padX + cardPadX,
          xRight: padX + contentW - cardPadX,
          yBaseline: pageH - (cursorY + cardPadY + 9),
          fontSize: headFontSize,
          color: sec.tone === 'danger' ? dangerTextRgb : accentRgb,
          arFont: arBold,
          latFont: latBold,
          arHasGlyph: fontBundle.arBoldGlyphSet,
          latHasGlyph: fontBundle.latBoldGlyphSet
        });

        let ly = cursorY + cardPadY + 19;
        for (const entry of wrappedEntries) {
          for (const wl of entry.lines) {
            drawPdfMixedTextLine({
              page,
              text: wl,
              baseDir: entry.dir,
              align: entry.dir === 'rtl' ? 'right' : 'left',
              xLeft: padX + cardPadX,
              xRight: padX + contentW - cardPadX,
              yBaseline: pageH - (ly + bodyFontSize * 0.85),
              fontSize: bodyFontSize,
              color: textRgb,
              arFont: entry.bold ? arBold : arRegular,
              latFont: entry.bold ? latBold : latRegular,
              arHasGlyph: entry.bold ? fontBundle.arBoldGlyphSet : fontBundle.arRegularGlyphSet,
              latHasGlyph: entry.bold ? fontBundle.latBoldGlyphSet : fontBundle.latRegularGlyphSet
            });
            ly += lineH;
          }
        }
        cursorY += cardH + 8;
      } else {
        // Multi-page section flow
        drawPdfMixedTextLine({
          page,
          text: sec.heading,
          baseDir: 'ltr',
          align: 'left',
          xLeft: padX + 4,
          xRight: padX + contentW - 4,
          yBaseline: pageH - (cursorY + 10),
          fontSize: headFontSize,
          color: accentRgb,
          arFont: arBold,
          latFont: latBold,
          arHasGlyph: fontBundle.arBoldGlyphSet,
          latHasGlyph: fontBundle.latBoldGlyphSet
        });
        cursorY += 18;

        for (const entry of wrappedEntries) {
          for (const wl of entry.lines) {
            if (cursorY + lineH > pageH - padBottom) {
              page = createPage();
              cursorY = padTop;
            }
            drawPdfMixedTextLine({
              page,
              text: wl,
              baseDir: entry.dir,
              align: entry.dir === 'rtl' ? 'right' : 'left',
              xLeft: padX + 6,
              xRight: padX + contentW - 6,
              yBaseline: pageH - (cursorY + bodyFontSize * 0.85),
              fontSize: bodyFontSize,
              color: textRgb,
              arFont: entry.bold ? arBold : arRegular,
              latFont: entry.bold ? latBold : latRegular,
              arHasGlyph: entry.bold ? fontBundle.arBoldGlyphSet : fontBundle.arRegularGlyphSet,
              latHasGlyph: entry.bold ? fontBundle.latBoldGlyphSet : fontBundle.latRegularGlyphSet
            });
            cursorY += lineH;
          }
        }
        cursorY += 8;
      }
    }

    // Embedded offline scientific diagrams / images (if present and requested)
    if (options?.includeMedia !== false && drug.media && drug.media.length > 0) {
      for (const asset of drug.media.slice(0, 4)) {
        const mediaBytes = await resolveEmbeddableMediaBytes(asset);
        if (!mediaBytes) continue;
        try {
          const img =
            mediaBytes.mime === 'image/jpeg'
              ? await pdfDoc.embedJpg(mediaBytes.bytes)
              : await pdfDoc.embedPng(mediaBytes.bytes);
          const dims = img.scale(1);
          const ratio = Math.min(innerW / dims.width, 260 / dims.height);
          const drawW = dims.width * ratio;
          const drawH = dims.height * ratio;
          const boxH = drawH + 34;

          if (cursorY + boxH > pageH - padBottom) {
            page = createPage();
            cursorY = padTop;
          }
          drawPdfRoundedRect(page, padX, cursorY, pageH, contentW, boxH, 8, cardBgRgb, cardBorderRgb, 0.9);
          const caption = asset.titleAr || asset.title;
          drawPdfMixedTextLine({
            page,
            text: caption,
            baseDir: isTextRtl(caption) ? 'rtl' : 'ltr',
            align: isTextRtl(caption) ? 'right' : 'left',
            xLeft: padX + cardPadX,
            xRight: padX + contentW - cardPadX,
            yBaseline: pageH - (cursorY + 15),
            fontSize: 9.5,
            color: metaRgb,
            arFont: arBold,
            latFont: latBold,
            arHasGlyph: fontBundle.arBoldGlyphSet,
            latHasGlyph: fontBundle.latBoldGlyphSet
          });
          page.drawImage(img, {
            x: padX + (contentW - drawW) / 2,
            y: pageH - (cursorY + 24 + drawH),
            width: drawW,
            height: drawH
          });
          cursorY += boxH + 8;
        } catch {
          // ignore malformed embedded image
        }
      }
    }
  }

  // Vector Page Numbers
  const totalPages = pages.length;
  for (let i = 0; i < totalPages; i++) {
    const footerStr = `UMEDT Pharmacology · Page ${i + 1} of ${totalPages}`;
    drawPdfMixedTextLine({
      page: pages[i],
      text: footerStr,
      baseDir: 'ltr',
      align: 'center',
      xLeft: padX,
      xRight: padX + contentW,
      yBaseline: 18,
      fontSize: 8.5,
      color: metaRgb,
      arFont: arRegular,
      latFont: latRegular,
      arHasGlyph: fontBundle.arRegularGlyphSet,
      latHasGlyph: fontBundle.latRegularGlyphSet
    });
  }

  return pdfDoc.save();
}

function drawRoundedRectCanvas(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number,
  fill: string,
  stroke?: string
) {
  const rad = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
  ctx.fillStyle = fill;
  ctx.fill();
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

/**
 * Renders a single Drug Monograph into a crisp high-resolution PNG card (`Uint8Array`).
 */
export async function renderSingleDrugAsPngBytes(
  drug: DrugRecord,
  options?: DrugExportOptions
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    throw new Error('Image generation requires a browser environment.');
  }

  const palette = getExportPalette(options?.paperTheme || 'light');
  const sections = buildDrugSections(drug).slice(0, 8);
  const width = 1240;
  const padX = 52;
  const innerW = width - padX * 2;
  const cardPad = 26;

  // Measure height pass
  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d')!;
  let totalHeight = 190; // Top header + margin

  const measuredSections = sections.map((sec) => {
    const wrapped: Array<{ lines: string[]; dir: 'rtl' | 'ltr'; bold?: boolean }> = [];
    pCtx.font = '600 22px system-ui, "Noto Sans Arabic", sans-serif';
    for (const item of sec.lines) {
      const lines = wrapCanvasTextLines(pCtx, item.text, innerW - cardPad * 2);
      wrapped.push({ lines, dir: item.dir, bold: item.bold });
    }
    const lineCount = wrapped.reduce((s, w) => s + w.lines.length, 0);
    const cardH = cardPad * 2 + 38 + lineCount * 32;
    totalHeight += cardH + 18;
    return { sec, wrapped, cardH };
  });

  totalHeight += 60;
  const finalHeight = Math.min(6400, Math.max(720, totalHeight));

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = finalHeight;
  const ctx = canvas.getContext('2d')!;

  // Background
  ctx.fillStyle = palette.pageBg;
  ctx.fillRect(0, 0, width, finalHeight);

  // Header Card
  drawRoundedRectCanvas(ctx, padX, 40, innerW, 128, 22, palette.headerBg, palette.cardBorder);
  drawRoundedRectCanvas(ctx, padX + 4, 56, 6, 96, 3, palette.accent);

  ctx.textBaseline = 'top';
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.titleColor;
  ctx.font = '800 34px system-ui, sans-serif';
  ctx.fillText(drug.genericName, padX + 26, 60, innerW - 60);

  const sys = classifyDrugBodySystem(drug);
  ctx.direction = 'ltr';
  ctx.textAlign = 'left';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 22px system-ui, "Noto Sans Arabic", sans-serif';
  const arSubtitle = `${drug.genericNameAr ? `${drug.genericNameAr} · ` : ''}${drug.drugClass} · ${sys.nameEn}`;
  ctx.fillText(arSubtitle, padX + 26, 112, innerW - 60);

  let cursorY = 188;
  for (const item of measuredSections) {
    if (cursorY + item.cardH > finalHeight - 50) break;
    const fill =
      item.sec.tone === 'danger'
        ? palette.dangerBg
        : item.sec.tone === 'warning'
        ? palette.warnBg
        : item.sec.tone === 'emerald'
        ? palette.accentSoft
        : palette.cardBg;
    const border =
      item.sec.tone === 'danger'
        ? palette.dangerBorder
        : item.sec.tone === 'warning'
        ? palette.warnBorder
        : palette.cardBorder;
    const textCol =
      item.sec.tone === 'danger'
        ? palette.dangerText
        : item.sec.tone === 'warning'
        ? palette.warnText
        : palette.bodyColor;

    drawRoundedRectCanvas(ctx, padX, cursorY, innerW, item.cardH, 18, fill, border);

    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = item.sec.tone === 'danger' ? palette.dangerText : palette.accent;
    ctx.font = '800 24px system-ui, "Noto Sans Arabic", sans-serif';
    ctx.fillText(item.sec.heading, padX + cardPad, cursorY + cardPad);

    let ly = cursorY + cardPad + 40;
    for (const block of item.wrapped) {
      ctx.direction = block.dir;
      ctx.textAlign = block.dir === 'rtl' ? 'right' : 'left';
      ctx.fillStyle = textCol;
      ctx.font = `${block.bold ? '700' : '500'} 21px system-ui, "Noto Sans Arabic", sans-serif`;
      const xPos = block.dir === 'rtl' ? width - padX - cardPad : padX + cardPad;
      for (const line of block.lines) {
        ctx.fillText(line, xPos, ly, innerW - cardPad * 2);
        ly += 32;
      }
    }
    cursorY += item.cardH + 18;
  }

  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.metaColor;
  ctx.font = '600 18px system-ui, "Noto Sans Arabic", sans-serif';
  ctx.fillText('UMEDT Pharmacology Reference · Clinical Drug Guide', width / 2, finalHeight - 36);

  const dataUrl = canvas.toDataURL('image/png');
  return base64ToUint8Array(dataUrl.slice(dataUrl.indexOf(',') + 1));
}

/**
 * Renders a group of drugs as a crisp high-resolution PNG clinical comparison sheet (`Uint8Array`).
 */
export async function renderDrugGroupSheetAsPngBytes(
  drugs: DrugRecord[],
  options?: DrugExportOptions
): Promise<Uint8Array> {
  if (typeof document === 'undefined') {
    throw new Error('Image generation requires a browser environment.');
  }
  const safeDrugs = drugs.slice(0, 20);
  const palette = getExportPalette(options?.paperTheme || 'light');
  const width = 1280;
  const padX = 48;
  const innerW = width - padX * 2;

  const probe = document.createElement('canvas');
  const pCtx = probe.getContext('2d')!;
  pCtx.font = '500 20px system-ui, "Noto Sans Arabic", sans-serif';

  const rowBlocks = safeDrugs.map((drug, idx) => {
    const sys = classifyDrugBodySystem(drug);
    const moaText = drug.mechanismOfActionAr || drug.mechanismOfAction || '';
    const moaLines = wrapCanvasTextLines(
      pCtx,
      `MOA: ${moaText.slice(0, 180)}`,
      innerW - 44
    );
    const indText = drug.indications.slice(0, 3).join(' · ') || drug.indicationsAr?.join(' · ') || '';
    const indLines = indText
      ? wrapCanvasTextLines(pCtx, `Indications: ${indText}`, innerW - 44)
      : [];
    const doseStr = drug.dosageAndAdministration?.adult
      ? `Dose: ${drug.dosageAndAdministration.adult}`
      : '';
    const doseLines = doseStr ? wrapCanvasTextLines(pCtx, doseStr, innerW - 44) : [];
    const totalLines = moaLines.length + indLines.length + doseLines.length;
    const h = 68 + totalLines * 28 + 20;
    return { drug, idx, sys, moaLines, indLines, doseLines, h };
  });

  const totalH = Math.min(
    7200,
    Math.max(540, 175 + rowBlocks.reduce((acc, r) => acc + r.h + 14, 0) + 55)
  );

  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = totalH;
  const ctx = canvas.getContext('2d')!;
  ctx.fillStyle = palette.pageBg;
  ctx.fillRect(0, 0, width, totalH);

  drawRoundedRectCanvas(ctx, padX, 34, innerW, 108, 20, palette.headerBg, palette.cardBorder);
  const groupTitle = options?.titleAr || `Drug Group Summary (${safeDrugs.length} drugs)`;
  const groupSub = options?.subtitleAr || 'UMEDT Clinical Pharmacology · Drug Overview';
  ctx.direction = isTextRtl(groupTitle) ? 'rtl' : 'ltr';
  ctx.textAlign = isTextRtl(groupTitle) ? 'right' : 'left';
  ctx.textBaseline = 'top';
  ctx.fillStyle = palette.titleColor;
  ctx.font = '800 30px system-ui, "Noto Sans Arabic", sans-serif';
  ctx.fillText(
    groupTitle,
    isTextRtl(groupTitle) ? width - padX - 24 : padX + 24,
    52,
    innerW - 48
  );
  ctx.direction = isTextRtl(groupSub) ? 'rtl' : 'ltr';
  ctx.textAlign = isTextRtl(groupSub) ? 'right' : 'left';
  ctx.fillStyle = palette.accent;
  ctx.font = '700 20px system-ui, "Noto Sans Arabic", sans-serif';
  ctx.fillText(
    groupSub,
    isTextRtl(groupSub) ? width - padX - 24 : padX + 24,
    98,
    innerW - 48
  );

  let y = 160;
  for (const row of rowBlocks) {
    if (y + row.h > totalH - 44) break;
    drawRoundedRectCanvas(ctx, padX, y, innerW, row.h, 16, palette.cardBg, palette.cardBorder);

    ctx.direction = 'ltr';
    ctx.textAlign = 'left';
    ctx.fillStyle = palette.titleColor;
    ctx.font = '800 24px system-ui, sans-serif';
    ctx.fillText(
      `${row.idx + 1}. ${row.drug.genericName}${row.drug.strengths[0] ? ` (${row.drug.strengths[0]})` : ''}`,
      padX + 22,
      y + 18,
      innerW - 360
    );

    ctx.direction = 'ltr';
    ctx.textAlign = 'right';
    ctx.fillStyle = palette.accent;
    ctx.font = '700 19px system-ui, "Noto Sans Arabic", sans-serif';
    ctx.fillText(`${row.drug.drugClass} · ${row.sys.nameEn}`, width - padX - 22, y + 20, 340);

    let ly = y + 58;
    ctx.font = '500 20px system-ui, "Noto Sans Arabic", sans-serif';
    ctx.fillStyle = palette.bodyColor;
    for (const line of row.moaLines) {
      const rtl = isTextRtl(line);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillText(line, rtl ? width - padX - 22 : padX + 22, ly, innerW - 44);
      ly += 28;
    }
    for (const line of row.indLines) {
      const rtl = isTextRtl(line);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillStyle = palette.accent;
      ctx.fillText(line, rtl ? width - padX - 22 : padX + 22, ly, innerW - 44);
      ly += 28;
    }
    for (const line of row.doseLines) {
      const rtl = isTextRtl(line);
      ctx.direction = rtl ? 'rtl' : 'ltr';
      ctx.textAlign = rtl ? 'right' : 'left';
      ctx.fillStyle = palette.metaColor;
      ctx.fillText(line, rtl ? width - padX - 22 : padX + 22, ly, innerW - 44);
      ly += 28;
    }

    y += row.h + 14;
  }

  ctx.direction = 'ltr';
  ctx.textAlign = 'center';
  ctx.fillStyle = palette.metaColor;
  ctx.font = '600 17px system-ui, "Noto Sans Arabic", sans-serif';
  ctx.fillText(
    drugs.length > 20
      ? `Showing first 20 drugs · Use PDF or Images ZIP to export all ${drugs.length} drugs`
      : 'UMEDT Pharmacology Studio',
    width / 2,
    totalH - 32
  );

  const dataUrl = canvas.toDataURL('image/png');
  return base64ToUint8Array(dataUrl.slice(dataUrl.indexOf(',') + 1));
}

function crc32Bytes(data: Uint8Array): number {
  let crc = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    crc ^= data[i];
    for (let j = 0; j < 8; j++) {
      crc = (crc >>> 1) ^ (crc & 1 ? 0xedb88320 : 0);
    }
  }
  return (crc ^ 0xffffffff) >>> 0;
}

function buildZipFromFiles(entries: Array<{ name: string; data: Uint8Array }>): Uint8Array {
  const encoder = new TextEncoder();
  const localChunks: Uint8Array[] = [];
  const centralChunks: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const crc = crc32Bytes(entry.data);
    const localHeader = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(localHeader.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0x0800, true);
    lv.setUint16(8, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, entry.data.byteLength, true);
    lv.setUint32(22, entry.data.byteLength, true);
    lv.setUint16(26, nameBytes.length, true);
    localHeader.set(nameBytes, 30);

    localChunks.push(localHeader, entry.data);

    const central = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(central.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0x0800, true);
    cv.setUint16(10, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, entry.data.byteLength, true);
    cv.setUint32(24, entry.data.byteLength, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint32(42, offset, true);
    central.set(nameBytes, 46);
    centralChunks.push(central);

    offset += localHeader.byteLength + entry.data.byteLength;
  }

  const centralSize = centralChunks.reduce((s, c) => s + c.byteLength, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, centralSize, true);
  ev.setUint32(16, offset, true);

  const totalLen = offset + centralSize + 22;
  const out = new Uint8Array(totalLen);
  let pos = 0;
  for (const c of localChunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  for (const c of centralChunks) {
    out.set(c, pos);
    pos += c.byteLength;
  }
  out.set(eocd, pos);
  return out;
}

/**
 * Generates a ZIP archive containing an individual high-res PNG study card per drug
 * plus the combined group sheet PNG.
 */
export async function renderDrugGroupImagesZipBytes(
  drugs: DrugRecord[],
  options?: DrugExportOptions
): Promise<Uint8Array> {
  const safeDrugs = drugs.filter(Boolean).slice(0, 40);
  const files: Array<{ name: string; data: Uint8Array }> = [];

  const summarySheet = await renderDrugGroupSheetAsPngBytes(safeDrugs, options);
  files.push({ name: '00-Group-Summary-Sheet.png', data: summarySheet });

  for (let i = 0; i < safeDrugs.length; i++) {
    const d = safeDrugs[i];
    const cardPng = await renderSingleDrugAsPngBytes(d, options);
    const slug = (d.genericName || `drug-${i + 1}`)
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 36);
    const prefix = String(i + 1).padStart(2, '0');
    files.push({ name: `${prefix}-${slug || 'drug'}.png`, data: cardPng });
  }

  return buildZipFromFiles(files);
}
