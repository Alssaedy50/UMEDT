/**
 * Automated Verification Suite for UMEDT Drug Database Integration
 * Tests:
 * 1. JSON drug import + validation + rejection of incomplete/medical-term records
 * 2. XLSX (Deflate-compressed OpenXML) bulk drug import
 * 3. ZIP drug package import (manifest.json + data/drugs.json + media/*) + offline media storage linkage
 * 4. Duplicate detection & versioned update (preserving user favorite & personal notes)
 * 5. Strict rejection of unsupported formats (.pdf, .docx, .csv)
 * 6. Strict isolation from Medical Terms (storage & search)
 * 7. Offline search & exact barcode lookup (EAN-13, GTIN-14, GS1 AI-01, unknown barcode never guessed)
 * 8. Local external-AI Prompt Generator for JSON, XLSX, and ZIP
 */

import { deflateRawSync } from 'node:zlib';
import { executeAtomicDrugImport } from '../src/services/importManagerService';
import {
  clearAllDrugs,
  getDrugMediaRecord,
  loadDrugs,
  lookupDrugByBarcode,
  saveDrugs,
  searchDrugs,
  toggleFavoriteDrug,
  updateDrugPersonalNotes
} from '../src/services/drugStorageService';
import {
  exportFullDatabaseJson,
  exportFullDatabaseZipBytes,
  executeAtomicPackageImport,
  loadAppState
} from '../src/services/storageService';
import {
  reconcileBidirectionalDrugTopicLinks,
  resolveLinkedDrugsForTopic,
  resolveLinkedTopicsForDrug,
  toggleBidirectionalDrugTopicLink
} from '../src/services/pharmacologyLinkService';
import type { TopicArticle } from '../src/types/lexicon';
import { buildDrugDataPrompt } from '../src/services/drugPromptService';
import { deleteImportGroup, loadImportGroups } from '../src/services/importGroupService';
import {
  buildDrugLearningChain,
  classifyDrugBodySystem,
  detectInnStem,
  findRelatedDrugs,
  groupDrugsByStudyMode
} from '../src/services/drugStudyOrganizerService';
import { renderDrugsAsPdfBytes } from '../src/utils/drugExportHelper';
import {
  createUnifiedBackupPackage,
  createUnifiedZipBackupBytes
} from '../src/services/telegramBackupService';

// Provide a durable localStorage implementation in Node so persistence tests
// exercise the same success path as the browser instead of a memory-only fallback.
if (typeof window === 'undefined') {
  const localValues = new Map<string, string>();
  Object.defineProperty(globalThis, 'window', {
    configurable: true,
    value: {
      localStorage: {
        getItem: (key: string) => localValues.get(key) ?? null,
        setItem: (key: string, value: string) => { localValues.set(key, String(value)); },
        removeItem: (key: string) => { localValues.delete(key); },
        clear: () => { localValues.clear(); }
      },
      dispatchEvent: () => true
    }
  });
}

function assert(cond: unknown, msg: string): void {
  if (!cond) {
    throw new Error(`[FAIL] ${msg}`);
  }
}

/**
 * Minimal real ZIP builder supporting Deflate (method 8) and Store (method 0) for testing real XLSX & ZIP packages.
 */
function buildRealZipBytes(
  entries: Array<{ name: string; data: Uint8Array; compress?: boolean }>
): Uint8Array {
  const crcTable = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) {
      c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    }
    crcTable[n] = c >>> 0;
  }
  const crc32 = (buf: Uint8Array): number => {
    let c = 0xffffffff;
    for (let i = 0; i < buf.length; i++) {
      c = crcTable[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
    }
    return (c ^ 0xffffffff) >>> 0;
  };

  const encoder = new TextEncoder();
  const localParts: Uint8Array[] = [];
  const cdParts: Uint8Array[] = [];
  let offset = 0;

  for (const entry of entries) {
    const nameBytes = encoder.encode(entry.name);
    const uncompressed = entry.data;
    const useDeflate = entry.compress !== false;
    const payload = useDeflate ? new Uint8Array(deflateRawSync(uncompressed)) : uncompressed;
    const method = useDeflate ? 8 : 0;
    const crc = crc32(uncompressed);

    // Local File Header (30 bytes + name)
    const lfh = new Uint8Array(30 + nameBytes.length);
    const lv = new DataView(lfh.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(6, 0, true);
    lv.setUint16(8, method, true);
    lv.setUint16(10, 0, true);
    lv.setUint16(12, 0, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, payload.length, true);
    lv.setUint32(22, uncompressed.length, true);
    lv.setUint16(26, nameBytes.length, true);
    lv.setUint16(28, 0, true);
    lfh.set(nameBytes, 30);

    // Central Directory Header (46 bytes + name)
    const cdh = new Uint8Array(46 + nameBytes.length);
    const cv = new DataView(cdh.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(4, 20, true);
    cv.setUint16(6, 20, true);
    cv.setUint16(8, 0, true);
    cv.setUint16(10, method, true);
    cv.setUint16(12, 0, true);
    cv.setUint16(14, 0, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, payload.length, true);
    cv.setUint32(24, uncompressed.length, true);
    cv.setUint16(28, nameBytes.length, true);
    cv.setUint16(30, 0, true);
    cv.setUint16(32, 0, true);
    cv.setUint16(34, 0, true);
    cv.setUint16(36, 0, true);
    cv.setUint32(38, 0, true);
    cv.setUint32(42, offset, true);
    cdh.set(nameBytes, 46);

    localParts.push(lfh, payload);
    cdParts.push(cdh);
    offset += lfh.length + payload.length;
  }

  const cdSize = cdParts.reduce((sum, p) => sum + p.length, 0);
  const eocd = new Uint8Array(22);
  const ev = new DataView(eocd.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(4, 0, true);
  ev.setUint16(6, 0, true);
  ev.setUint16(8, entries.length, true);
  ev.setUint16(10, entries.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  ev.setUint16(20, 0, true);

  const totalLen = offset + cdSize + eocd.length;
  const out = new Uint8Array(totalLen);
  let cursor = 0;
  for (const part of [...localParts, ...cdParts, eocd]) {
    out.set(part, cursor);
    cursor += part.length;
  }
  return out;
}

function buildTestXlsxBytes(headers: string[], rows: string[][]): Uint8Array {
  const sharedStrings: string[] = [];
  const ssIndex = (val: string) => {
    const existing = sharedStrings.indexOf(val);
    if (existing !== -1) return existing;
    sharedStrings.push(val);
    return sharedStrings.length - 1;
  };
  const colLetter = (index: number): string => {
    let n = index + 1;
    let res = '';
    while (n > 0) {
      const rem = (n - 1) % 26;
      res = String.fromCharCode(65 + rem) + res;
      n = Math.floor((n - 1) / 26);
    }
    return res;
  };
  const xmlEsc = (s: string) =>
    s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');

  const allRows = [headers, ...rows];
  const sheetRowsXml = allRows
    .map((r, rIdx) => {
      const cellsXml = r
        .map((cell, cIdx) => {
          if (!cell) return ''; // Leave intentionally sparse to test A1/B1 column alignment!
          const ref = `${colLetter(cIdx)}${rIdx + 1}`;
          const idx = ssIndex(cell);
          return `<c r="${ref}" t="s"><v>${idx}</v></c>`;
        })
        .join('');
      return `<row r="${rIdx + 1}">${cellsXml}</row>`;
    })
    .join('');

  const sheetXml = `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${sheetRowsXml}</sheetData></worksheet>`;
  const sstXml = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" count="${sharedStrings.length}" uniqueCount="${sharedStrings.length}">${sharedStrings
    .map((s) => `<si><t>${xmlEsc(s)}</t></si>`)
    .join('')}</sst>`;

  const enc = new TextEncoder();
  return buildRealZipBytes([
    { name: 'xl/worksheets/sheet1.xml', data: enc.encode(sheetXml), compress: true },
    { name: 'xl/sharedStrings.xml', data: enc.encode(sstXml), compress: true }
  ]);
}

async function main() {
  // Start with clean isolated drug store
  await saveDrugs([]);
  const initialTermsCount = loadAppState().terms.length;

  // 1. Test Strict Rejection of Unsupported Formats (.pdf, .docx, .csv)
  for (const badName of ['monograph.pdf', 'drugs.docx', 'drugs.csv']) {
    const res = await executeAtomicDrugImport({
      fileName: badName,
      bytes: new TextEncoder().encode('dummy')
    });
    assert(!res.success && res.format === 'unsupported', `Must reject unsupported format: ${badName}`);
  }
  console.log('[PASS] 1. Unsupported formats (.pdf, .docx, .csv) strictly rejected');

  // 2. Test JSON Import + Validation + Rejection of Incomplete & Medical-Term Records
  const jsonPayload = {
    contentType: 'drugs',
    schemaVersion: 1,
    version: '1.0.0',
    dataSource: 'UMEDT Test Formulary',
    drugs: [
      {
        id: 'drug-metformin-500mg-tab-merck',
        version: '1.0.0',
        genericName: 'Metformin',
        genericNameAr: 'ميتفورمين',
        brandNames: ['Glucophage', 'Glumetza'],
        drugClass: 'Biguanide Antidiabetic',
        drugClassAr: 'بيغوانيد خافض للسكر',
        atcCode: 'A10BA02',
        strengths: ['500 mg', '850 mg', '1000 mg'],
        dosageForms: ['Film-Coated Tablet'],
        manufacturers: ['Merck'],
        barcodes: ['6281002002011', '6281002002028'],
        mechanismOfAction:
          'Activates hepatic AMPK, decreasing hepatic gluconeogenesis and improving peripheral insulin sensitivity.',
        pharmacokinetics: {
          absorption: 'Absorbed primarily in the small intestine; bioavailability 50–60%.',
          distribution: 'Negligible plasma protein binding.',
          metabolism: 'Not metabolized by the liver.',
          elimination: 'Excreted unchanged in urine via active tubular secretion.',
          halfLife: '4–8.7 hours',
          bioavailability: '50–60%'
        },
        indications: ['Type 2 diabetes mellitus', 'Polycystic ovary syndrome (off-label)'],
        dosageAndAdministration: {
          adult: 'Start 500 mg PO once or twice daily with meals; titrate up to 2000–2550 mg/day.',
          renalAdjustment: 'Contraindicated if eGFR < 30 mL/min/1.73m2.',
          maxDailyDose: '2550 mg/day'
        },
        contraindications: ['eGFR < 30 mL/min/1.73m2', 'Acute or chronic metabolic acidosis'],
        precautions: ['Hold prior to iodinated contrast in high-risk patients'],
        boxedWarning: 'Lactic acidosis risk in severe renal impairment or tissue hypoperfusion.',
        adverseEffects: {
          common: ['Diarrhea', 'Nausea', 'Metallic taste'],
          serious: ['Lactic acidosis', 'Vitamin B12 deficiency']
        },
        drugInteractions: [
          {
            interactingDrug: 'Iodinated Contrast Media',
            severity: 'major',
            clinicalEffect: 'Increased risk of acute kidney injury and lactic acidosis.',
            management: 'Temporarily discontinue metformin at or before procedure.'
          }
        ],
        specialPopulations: {
          pregnancy: 'Insulin preferred; metformin used in select gestational diabetes cases.',
          renalImpairment: 'Avoid when eGFR < 30 mL/min.'
        },
        monitoringParameters: ['HbA1c every 3 months', 'Annual eGFR', 'Periodic Vitamin B12'],
        tables: [
          {
            id: 'tbl-egfr',
            title: 'Renal Dosing Thresholds',
            headers: ['eGFR', 'Action'],
            rows: [
              ['>= 45', 'Full dose'],
              ['30–44', 'Max 1000 mg/day'],
              ['< 30', 'Contraindicated']
            ]
          }
        ],
        references: [{ title: 'ADA Standards of Care', year: '2025' }],
        verificationStatus: 'verified',
        lastReviewDate: '2025-05-01'
      },
      // Invalid incomplete record (missing drugClass & clinical content) -> MUST BE REJECTED
      {
        genericName: 'IncompleteDrug'
      },
      // Medical term record accidentally passed -> MUST BE REJECTED
      {
        term: 'Tachycardia',
        translation: 'تسرع القلب',
        definitionEn: 'Rapid heart rate'
      }
    ]
  };

  const jsonReport = await executeAtomicDrugImport({
    fileName: 'endocrinology-drugs.json',
    bytes: new TextEncoder().encode(JSON.stringify(jsonPayload))
  });
  assert(!jsonReport.success, 'JSON import with rejected rows must be reported as partial, not full success');
  assert(jsonReport.addedCount === 1, `Expected 1 added drug from JSON, got ${jsonReport.addedCount}`);
  assert(jsonReport.rejectedCount === 2, `Expected 2 rejected invalid records, got ${jsonReport.rejectedCount}`);
  assert(jsonReport.summaryMessage.includes('Rejected 2'), 'Partial import summary must disclose rejected records');
  console.log('[PASS] 2. JSON drug import reports partial status (1 valid added, 2 invalid/term records rejected)');

  // 3. Test Real Deflate-Compressed XLSX Bulk Drug Import (with sparse columns)
  const xlsxBytes = buildTestXlsxBytes(
    [
      'id',
      'version',
      'generic_name',
      'generic_name_ar',
      'brand_names',
      'drug_class',
      'strengths',
      'dosage_forms',
      'manufacturers',
      'barcodes',
      'mechanism_of_action',
      'pk_half_life',
      'indications',
      'dosage_adult',
      'drug_interactions',
      'verification_status',
      'last_review_date'
    ],
    [
      [
        'drug-atorvastatin-20mg-tab-pfizer',
        '1.0.0',
        'Atorvastatin',
        'أتورفاستاتين',
        'Lipitor; Atorva',
        'HMG-CoA Reductase Inhibitor (Statin)',
        '20 mg; 40 mg',
        'Film-Coated Tablet',
        'Pfizer',
        '6281003003010',
        'Competitively inhibits HMG-CoA reductase, reducing hepatic cholesterol synthesis and upregulating LDL receptors.',
        '14 hours',
        'Hypercholesterolemia; Primary & secondary ASCVD prevention',
        '10–80 mg PO once daily',
        'Clarithromycin [major]: Increases statin levels -> Limit dose to 20 mg',
        'peer_reviewed',
        '2025-04-10'
      ],
      [
        '', // empty id -> auto-generated stable ID
        '1.0.0',
        'Omeprazole',
        '', // intentionally empty Arabic cell to verify column alignment!
        'Losec; Prilosec',
        'Proton Pump Inhibitor (PPI)',
        '20 mg',
        'Delayed-Release Capsule',
        'AstraZeneca',
        '6281004004019',
        'Irreversibly inhibits gastric parietal cell H+/K+-ATPase proton pump.',
        '0.5–1 hour',
        'GERD; Peptic ulcer disease; H. pylori eradication',
        '20–40 mg PO once daily 30 min before breakfast',
        'Clopidogrel [major]: Inhibits CYP2C19 activation -> Prefer pantoprazole',
        'verified',
        '2025-04-12'
      ]
    ]
  );

  const xlsxReport = await executeAtomicDrugImport({
    fileName: 'bulk-drugs.xlsx',
    bytes: xlsxBytes
  });
  assert(xlsxReport.success, `XLSX import failed: ${xlsxReport.summaryMessage}`);
  assert(xlsxReport.addedCount === 2, `Expected 2 added drugs from XLSX, got ${xlsxReport.addedCount}`);
  const loadedAfterXlsx = loadDrugs();
  const omeprazole = loadedAfterXlsx.find((d) => d.genericName === 'Omeprazole');
  assert(Boolean(omeprazole), 'Omeprazole must exist after XLSX import');
  assert(
    omeprazole!.barcodes.includes('6281004004019') && omeprazole!.drugInteractions.length === 1,
    'XLSX sparse-column alignment & interaction parsing must match exact headers'
  );
  console.log('[PASS] 3. XLSX Deflate spreadsheet bulk drug import & sparse column alignment verified');

  // 4. Test ZIP Drug Package Import (manifest.json + data/drugs.json + media/*) + Offline Media Linkage
  const svgDiagram = '<svg xmlns="http://www.w3.org/2000/svg" width="120" height="60"><rect width="120" height="60" fill="#10b981"/><text x="10" y="35" fill="#fff">PBP Binding</text></svg>';
  const tinyPng = Uint8Array.from([
    0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d,
    0x49, 0x48, 0x44, 0x52, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
    0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53, 0xde
  ]);

  const makeAmoxZip = (version: string, adultDose: string) => {
    const manifest = {
      packageType: 'umedt-drug-package',
      contentType: 'drugs',
      schemaVersion: 1,
      packageId: 'umedt-antibiotics-pack',
      packageName: 'UMEDT Antibiotics Drug Pack',
      version,
      dataFiles: ['data/drugs.json'],
      mediaRoot: 'media/'
    };
    const drugsData = {
      contentType: 'drugs',
      schemaVersion: 1,
      version,
      drugs: [
        {
          id: 'drug-amoxicillin-500mg-capsule-gsk',
          version,
          genericName: 'Amoxicillin',
          genericNameAr: 'أموكسيسيلين',
          brandNames: ['Amoxil'],
          drugClass: 'Aminopenicillin',
          strengths: ['500 mg'],
          dosageForms: ['Capsule'],
          manufacturers: ['GSK'],
          barcodes: ['6281001001012'],
          mechanismOfAction: 'Inhibits bacterial cell wall synthesis via PBP binding.',
          indications: ['Community-acquired pneumonia', 'Streptococcal pharyngitis'],
          dosageAndAdministration: { adult: adultDose },
          media: [
            {
              id: 'moa-svg',
              kind: 'diagram',
              title: 'Mechanism Diagram',
              relativePath: 'media/amoxicillin/mechanism.svg',
              mimeType: 'image/svg+xml'
            },
            {
              id: 'pack-png',
              kind: 'packaging',
              title: 'Package Photo',
              relativePath: 'media/amoxicillin/pack.png',
              mimeType: 'image/png'
            }
          ],
          verificationStatus: 'verified',
          lastReviewDate: '2025-05-15'
        }
      ]
    };
    const enc = new TextEncoder();
    return buildRealZipBytes([
      { name: 'manifest.json', data: enc.encode(JSON.stringify(manifest)), compress: true },
      { name: 'data/drugs.json', data: enc.encode(JSON.stringify(drugsData)), compress: true },
      { name: 'media/amoxicillin/mechanism.svg', data: enc.encode(svgDiagram), compress: true },
      { name: 'media/amoxicillin/pack.png', data: tinyPng, compress: true }
    ]);
  };

  const zipReportV1 = await executeAtomicDrugImport({
    fileName: 'antibiotics-v1.zip',
    bytes: makeAmoxZip('1.0.0', '500 mg PO every 8 hours')
  });
  assert(zipReportV1.success, `ZIP v1 import failed: ${zipReportV1.summaryMessage}`);
  assert(zipReportV1.addedCount === 1, 'ZIP v1 should add 1 drug');
  assert(zipReportV1.mediaStoredCount === 2, `ZIP v1 should store 2 offline media files, got ${zipReportV1.mediaStoredCount}`);

  const amoxV1 = loadDrugs().find((d) => d.id === 'drug-amoxicillin-500mg-capsule-gsk');
  assert(Boolean(amoxV1) && amoxV1!.media.length === 2, 'Amoxicillin must link 2 media records');
  const storedSvg = await getDrugMediaRecord(amoxV1!.media[0].mediaRecordId!);
  assert(Boolean(storedSvg?.dataUrl.startsWith('data:image/svg+xml;base64,')), 'Offline SVG media must be retrievable');

  // Set local user state (favorite + personal notes) to verify preservation across updates
  await toggleFavoriteDrug(amoxV1!.id);
  await updateDrugPersonalNotes(amoxV1!.id, 'High-yield exam pearl: EBV rash');

  // Re-importing same version v1.0.0 -> MUST SKIP as duplicate
  const zipReportDup = await executeAtomicDrugImport({
    fileName: 'antibiotics-v1-dup.zip',
    bytes: makeAmoxZip('1.0.0', '500 mg PO every 8 hours')
  });
  assert(zipReportDup.skippedCount === 1 && zipReportDup.addedCount === 0 && zipReportDup.updatedCount === 0, 'Duplicate v1.0.0 must be skipped');

  // Importing newer valid version v2.0.0 -> MUST UPDATE existing record & preserve favorite + notes
  const zipReportV2 = await executeAtomicDrugImport({
    fileName: 'antibiotics-v2.zip',
    bytes: makeAmoxZip('2.0.0', '500 mg PO q8h or 875 mg PO q12h')
  });
  assert(zipReportV2.success && zipReportV2.updatedCount === 1 && zipReportV2.addedCount === 0, 'Newer v2.0.0 must update existing record');
  const amoxV2 = loadDrugs().find((d) => d.id === 'drug-amoxicillin-500mg-capsule-gsk')!;
  assert(amoxV2.version === '2.0.0', 'Drug version must be updated to 2.0.0');
  assert(amoxV2.dosageAndAdministration.adult === '500 mg PO q8h or 875 mg PO q12h', 'Updated clinical dosage must be saved');
  assert(amoxV2.favorite === true && amoxV2.personalNotes === 'High-yield exam pearl: EBV rash', 'User favorite and notes must be preserved across version updates');
  console.log('[PASS] 4. ZIP package import, offline media linkage, duplicate skip, and newer-version update verified');

  // 5. Strict Isolation from Medical Terms
  const termsAfterDrugImports = loadAppState().terms;
  assert(
    termsAfterDrugImports.length === initialTermsCount,
    'Drug imports must NEVER modify or pollute Medical Terms storage'
  );
  assert(
    loadDrugs().length === 4,
    `Expected exactly 4 local drugs (Metformin, Atorvastatin, Omeprazole, Amoxicillin), got ${loadDrugs().length}`
  );
  console.log('[PASS] 5. Strict isolation between Drug Database and Medical Terms verified');

  // 6. Offline Search & Exact Barcode Lookup (Zero Guessing)
  const allDrugs = loadDrugs();
  assert(searchDrugs(allDrugs, { query: 'ميتفورمين' })[0]?.genericName === 'Metformin', 'Arabic generic search failed');
  assert(searchDrugs(allDrugs, { query: 'Lipitor' })[0]?.genericName === 'Atorvastatin', 'Brand name search failed');
  assert(searchDrugs(allDrugs, { query: 'Proton Pump' })[0]?.genericName === 'Omeprazole', 'Drug class search failed');

  const exactBc = lookupDrugByBarcode(allDrugs, '6281002002028');
  assert(exactBc.matched && exactBc.drug?.genericName === 'Metformin', 'Secondary barcode must match exact drug');

  const gs1Bc = lookupDrugByBarcode(allDrugs, '(01)06281001001012(17)270501');
  assert(gs1Bc.matched && gs1Bc.drug?.genericName === 'Amoxicillin', 'GS1 (01) GTIN-14 must match EAN-13 drug');

  const unknownBc = lookupDrugByBarcode(allDrugs, '9999999999999');
  assert(!unknownBc.matched && unknownBc.drug === undefined && unknownBc.matches.length === 0, 'Unknown barcode must NEVER guess a drug');
  console.log('[PASS] 6. Offline search & strict exact barcode lookup (EAN-13, GS1 GTIN-14, unknown reject) verified');

  // 7. Local External-AI Prompt Generator (JSON / XLSX / ZIP)
  for (const fmt of ['json', 'xlsx', 'zip'] as const) {
    const prompt = buildDrugDataPrompt({
      therapeuticClass: 'Beta-Blockers',
      drugCount: 15,
      detailLevel: 'comprehensive',
      outputFormat: fmt,
      languageMode: 'bilingual',
      includeBarcodes: true,
      includeClinicalTables: true
    });
    assert(prompt.includes('Beta-Blockers') && prompt.includes('15'), `Prompt (${fmt}) missing user config`);
    assert(prompt.includes('UMEDT'), `Prompt (${fmt}) missing UMEDT schema rules`);
    assert(!prompt.includes('6281001001012'), `Prompt (${fmt}) must not invent a product barcode`);
    assert(prompt.includes('verificationStatus'), `Prompt (${fmt}) must include an honest verification-status field`);
    if (fmt === 'json') {
      assert(prompt.includes('"verificationStatus": "draft"'), 'JSON prompt example must default generated records to draft');
      assert(prompt.includes('"dimension": "therapeutic"'), 'JSON prompt must demonstrate a therapeutic classification hierarchy');
    } else if (fmt === 'xlsx') {
      assert(prompt.includes('verification_status') && prompt.includes('classification_hierarchies'), 'XLSX prompt must expose verification and hierarchical classification columns');
    } else {
      assert(prompt.includes('`verificationStatus`') && prompt.includes('`classifications`'), 'ZIP prompt must expose verification and multi-axis classification fields');
    }
    assert(
      prompt.includes('NEVER medical dictionary terms, full textbook topics, quizzes, or flashcards') &&
        prompt.includes('relatedTopicIds'),
      `Prompt (${fmt}) must enforce concise practical drug records without essays/quizzes/flashcards`
    );
  }
  console.log('[PASS] 7. Local external-AI Drug Prompt Generator (JSON/XLSX/ZIP) verified');

  // 8. Clinical Pharmacology Study Organizer & Beginner Learning Chain
  assert(
    detectInnStem('Atorvastatin')?.stem === '-statin',
    'INN stem detector must recognize -statin'
  );
  assert(
    classifyDrugBodySystem(amoxV2).id === 'antiinfective',
    'Body system classifier must classify Amoxicillin as antiinfective'
  );
  assert(
    classifyDrugBodySystem(omeprazole!).id === 'gi_metabolic',
    'Body system classifier must classify Omeprazole as gi_metabolic'
  );
  const byFamily = groupDrugsByStudyMode(allDrugs, 'family');
  const bySystem = groupDrugsByStudyMode(allDrugs, 'system');
  const byDisease = groupDrugsByStudyMode(allDrugs, 'disease');
  assert(byFamily.length >= 4, 'Family grouping should separate distinct drug classes');
  assert(bySystem.length >= 3, 'System grouping should separate distinct body systems');
  assert(byDisease.length >= 3, 'Disease grouping should organize by clinical indications');
  const chain = buildDrugLearningChain(amoxV2);
  assert(chain.length === 5 && chain[1].subtitleEn === 'Aminopenicillin', '5-step beginner chain failed');
  const related = findRelatedDrugs(amoxV2, allDrugs);
  assert(Array.isArray(related.sameFamily) && Array.isArray(related.sameSystem), 'Related drugs lookup failed');
  console.log('[PASS] 8. Clinical drug study organizer (Families/Systems/Diseases/5-Step Chain) verified');

  // 9. Vector PDF Generation (Single + Multi-Drug, Copyable Text with Arabic + Latin TrueType Fonts)
  const singlePdf = await renderDrugsAsPdfBytes([amoxV2], { paperTheme: 'sepia' });
  const singlePdfHeader = new TextDecoder().decode(singlePdf.slice(0, 8));
  assert(singlePdfHeader.startsWith('%PDF-1.'), `Invalid single drug PDF header: ${singlePdfHeader}`);
  assert(singlePdf.byteLength > 5000, `Single drug PDF suspiciously small: ${singlePdf.byteLength}`);

  const multiPdf = await renderDrugsAsPdfBytes(allDrugs, {
    titleAr: 'مراجعة الأدوية الأساسية',
    paperTheme: 'mint'
  });
  const multiPdfHeader = new TextDecoder().decode(multiPdf.slice(0, 8));
  assert(multiPdfHeader.startsWith('%PDF-1.'), `Invalid group drug PDF header: ${multiPdfHeader}`);
  assert(multiPdf.byteLength > singlePdf.byteLength, 'Group PDF should exceed single-drug PDF size');
  console.log('[PASS] 9. Vector PDF export for single & group drugs verified');

  // 10. Local JSON/ZIP + Telegram Backup & Atomic Restore Roundtrip for Drugs
  const stBeforeBackup = loadAppState();
  const fullJsonStr = exportFullDatabaseJson(stBeforeBackup);
  const parsedJsonBackup = JSON.parse(fullJsonStr);
  assert(
    Array.isArray(parsedJsonBackup.drugs) && parsedJsonBackup.drugs.length === 4,
    'exportFullDatabaseJson must include all 4 local drugs'
  );
  const fullZipBytes = exportFullDatabaseZipBytes(stBeforeBackup);
  const tgJson = createUnifiedBackupPackage(
    stBeforeBackup.terms,
    stBeforeBackup.sentences,
    stBeforeBackup.topics,
    'Test Backup',
    stBeforeBackup.studyStats,
    stBeforeBackup.versionMetadata
  );
  assert(tgJson.summary.drugsCount === 4, `Telegram summary drugsCount must be 4, got ${tgJson.summary.drugsCount}`);
  const tgZip = createUnifiedZipBackupBytes(
    stBeforeBackup.terms,
    stBeforeBackup.sentences,
    stBeforeBackup.topics,
    'Test Zip Backup',
    stBeforeBackup.studyStats,
    stBeforeBackup.versionMetadata
  );
  assert(tgZip.summary.drugsCount === 4 && tgZip.zipBytes.byteLength > 200, 'Telegram ZIP backup must include drugs');

  // Clear drugs locally, then atomically restore from fullZipBytes
  await saveDrugs([]);
  assert(loadDrugs().length === 0, 'Drugs store should be empty before atomic restore test');
  const restoreRes = await executeAtomicPackageImport(fullZipBytes, { mode: 'merge' });
  assert(restoreRes.result.success, `Atomic restore from backup ZIP failed: ${restoreRes.result.errors.join(', ')}`);
  assert(
    loadDrugs().length === 4 && restoreRes.result.summary.drugsImported === 4,
    `Atomic restore must recover all 4 drugs (got ${loadDrugs().length}, summary ${restoreRes.result.summary.drugsImported})`
  );
  const restoredAmox = loadDrugs().find((d) => d.id === amoxV2.id);
  assert(
    restoredAmox?.favorite === true && restoredAmox?.personalNotes === 'High-yield exam pearl: EBV rash',
    'Restored drugs must preserve favorite and personalNotes'
  );
  console.log('[PASS] 10. Local JSON/ZIP + Telegram backup & atomic restore roundtrip for drugs verified');

  // 11. Selective Import Group Deletion for Drugs
  const groups = loadImportGroups();
  const xlsxGroup = groups.find((g) => g.sourceType === 'drugs_xlsx');
  assert(Boolean(xlsxGroup), 'Drug XLSX import group must be registered in ImportGroups');
  const delRes = await deleteImportGroup(xlsxGroup!.id);
  assert(delRes.success, `Selective drug group deletion failed: ${delRes.message}`);
  assert(loadDrugs().length === 2, `Expected 2 drugs remaining after deleting XLSX group, got ${loadDrugs().length}`);
  console.log('[PASS] 11. Selective import group deletion for drugs verified');

  // 12. Bidirectional Drug <-> Topic Linking, Backup Reconciliation & Reset Wipe
  const sampleTopic: TopicArticle = {
    id: 'topic-pharma-beta-lactams',
    title: 'Beta-Lactam Pharmacology',
    titleEn: 'Beta-Lactam Pharmacology',
    titleAr: 'فارماكولوجي البيتا لاكتام',
    category: 'Medical',
    author: 'Clinical Pharmacology Team',
    publishedAt: '2025-05-01',
    readingTimeMinutes: 10,
    favorite: false,
    subtitle: 'Mechanism, spectrum, resistance, and clinical pearls of penicillins and cephalosporins.',
    sections: [],
    images: [],
    links: [],
    attachments: []
  };
  let savedTopicState: TopicArticle = { ...sampleTopic };

  await toggleBidirectionalDrugTopicLink({
    drugId: amoxV2.id,
    topicId: sampleTopic.id,
    topics: [savedTopicState],
    onSaveTopic: (nextTopic) => {
      savedTopicState = nextTopic;
    }
  });

  const linkedDrugsAfterOn = resolveLinkedDrugsForTopic(savedTopicState, loadDrugs());
  const linkedTopicsAfterOn = resolveLinkedTopicsForDrug(
    loadDrugs().find((d) => d.id === amoxV2.id)!,
    [savedTopicState]
  );
  assert(
    linkedDrugsAfterOn.some((item) => item.drug.id === amoxV2.id && item.isExplicit) &&
      linkedTopicsAfterOn.some((item) => item.topic.id === sampleTopic.id && item.isExplicit),
    'Bidirectional link toggle ON must connect drug and topic from both sides'
  );

  // Reconcile one-sided link imported from external source
  const orphanTopic: TopicArticle = {
    ...savedTopicState,
    relatedDrugIds: []
  };
  const reconciled = reconcileBidirectionalDrugTopicLinks(loadDrugs(), [orphanTopic]);
  assert(
    reconciled.changed && reconciled.topics[0].relatedDrugIds?.includes(amoxV2.id),
    'reconcileBidirectionalDrugTopicLinks must backfill missing topic.relatedDrugIds from drug.relatedTopicIds'
  );

  // Toggle OFF removes both sides
  await toggleBidirectionalDrugTopicLink({
    drugId: amoxV2.id,
    topicId: sampleTopic.id,
    topics: reconciled.topics,
    onSaveTopic: (nextTopic) => {
      savedTopicState = nextTopic;
    }
  });
  assert(
    resolveLinkedDrugsForTopic(savedTopicState, loadDrugs()).length === 0 &&
      resolveLinkedTopicsForDrug(loadDrugs().find((d) => d.id === amoxV2.id)!, [savedTopicState]).length === 0,
    'Bidirectional link toggle OFF must unlink both sides cleanly'
  );

  // clearAllDrugs wipes store completely (for Reset to Defaults)
  await clearAllDrugs();
  assert(loadDrugs().length === 0, 'clearAllDrugs must wipe all local drug records');
  console.log('[PASS] 12. Bidirectional Drug<->Topic integration & clearAllDrugs reset wipe verified');

  console.log('\nALL 12/12 DRUG DATABASE & READER CHECKS PASSED!');
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
