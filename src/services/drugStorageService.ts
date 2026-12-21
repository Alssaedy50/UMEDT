/**
 * UMEDT — Isolated Offline Drug Database Storage & Query Engine
 *
 * Strictly separated from Medical Terms (`DictionaryTerm`) in storage keys,
 * IndexedDB object stores (`drugs`, `drug_media`), search, and barcode lookup.
 */

import type {
  DrugBarcodeLookupResult,
  DrugRecord,
  StoredDrugMediaRecord
} from '../types/drug';
import {
  deleteOneFromStore,
  getAllFromStore,
  getOneFromStore,
  IDB_STORES,
  isIndexedDbSupported,
  putOneInStore,
  replaceAllInStore
} from './indexedDbService';

export const DRUGS_STORAGE_KEY = 'umedt_drugs_database_v1';
export const RECENT_DRUGS_STORAGE_KEY = 'umedt_recent_drug_ids_v1';
export const DRUGS_UPDATED_EVENT = 'umed:drugs-updated';

const memoryDrugsCache = new Map<string, string>();
const memoryMediaStore = new Map<string, StoredDrugMediaRecord>();

function readRawStorage(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      const value = window.localStorage.getItem(key);
      if (value !== null) return value;
    }
  } catch {
    // ignore storage access errors
  }
  return memoryDrugsCache.get(key) ?? null;
}

function writeRawStorage(key: string, value: string): boolean {
  memoryDrugsCache.set(key, value);
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    // Memory cache is only a runtime fallback, never durable persistence.
    return false;
  }
}

export function notifyDrugsUpdated(): void {
  if (typeof window === 'undefined') return;
  try {
    window.dispatchEvent(new Event(DRUGS_UPDATED_EVENT));
  } catch {
    // ignore
  }
}

export function normalizeDrugToken(value: string | undefined | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670]/g, '')
    .replace(/\s+/g, ' ');
}

/**
 * Normalizes a scanned or typed barcode.
 * - Converts Arabic-Indic digits to ASCII digits.
 * - Extracts the 14-digit GTIN if wrapped in GS1 AI `(01)` format.
 * - Strips spaces, hyphens, and control characters.
 */

interface UmedNativeDrugBridge {
  normalizeDrugBarcodeNative?: (raw: string) => string;
  lookupDrugIdsByBarcodeNative?: (drugsJson: string, rawBarcode: string) => string;
  searchDrugIdsNative?: (drugsJson: string, query: string, drugClass: string, favoritesOnly: boolean) => string;
}

function getNativeDrugBridge(): UmedNativeDrugBridge | null {
  try {
    if (typeof window === 'undefined') return null;
    const bridge = (window as unknown as { UMEDAndroidBridge?: UmedNativeDrugBridge }).UMEDAndroidBridge;
    return bridge || null;
  } catch {
    return null;
  }
}

export function normalizeBarcode(raw: string | undefined | null): string {
  if (!raw) return '';
  try {
    const bridge = getNativeDrugBridge();
    if (typeof bridge?.normalizeDrugBarcodeNative === 'function') {
      return bridge.normalizeDrugBarcodeNative(String(raw));
    }
  } catch {
    // fall back to JS implementation
  }
  let text = String(raw).trim();
  // Convert Arabic-Indic and Eastern Arabic digits to ASCII
  text = text.replace(/[\u0660-\u0669]/g, (d) => String(d.charCodeAt(0) - 0x0660));
  text = text.replace(/[\u06F0-\u06F9]/g, (d) => String(d.charCodeAt(0) - 0x06f0));
  // Extract GS1 GTIN when present: e.g. "(01)06281001001012(17)270101" or "]d20106281001001012..."
  const gs1ParenMatch = /\(01\)(\d{8,14})/.exec(text);
  if (gs1ParenMatch) {
    text = gs1ParenMatch[1];
  } else {
    const gs1RawMatch = /^(?:\][A-Za-z]\d)?01(\d{14})(?:17|10|21)/.exec(text);
    if (gs1RawMatch) {
      text = gs1RawMatch[1];
    }
  }
  return text.replace(/[\s\-_]+/g, '').toUpperCase();
}

/**
 * Computes the canonical product identity key combining:
 * genericName + primaryStrength + primaryDosageForm + primaryManufacturer
 */
export function buildDrugProductKey(input: {
  genericName: string;
  strengths?: string[];
  dosageForms?: string[];
  manufacturers?: string[];
}): string {
  const generic = normalizeDrugToken(input.genericName);
  const strength = normalizeDrugToken(input.strengths?.[0] || '');
  const form = normalizeDrugToken(input.dosageForms?.[0] || '');
  const manufacturer = normalizeDrugToken(input.manufacturers?.[0] || '');
  return [generic, strength, form, manufacturer].join('|');
}

export function generateStableDrugId(input: {
  genericName: string;
  strengths?: string[];
  dosageForms?: string[];
  manufacturers?: string[];
}): string {
  const slugify = (s: string) =>
    s
      .normalize('NFKD')
      .toLowerCase()
      .replace(/[^a-z0-9\u0600-\u06FF]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 32);

  const parts = [
    slugify(input.genericName || 'drug'),
    slugify(input.strengths?.[0] || ''),
    slugify(input.dosageForms?.[0] || ''),
    slugify(input.manufacturers?.[0] || '')
  ].filter(Boolean);

  return `drug-${parts.join('-') || Date.now().toString(36)}`;
}

/**
 * Strips heavy inline base64 dataUrls from DrugRecord metadata before localStorage caching,
 * while preserving `mediaRecordId` links to IndexedDB `drug_media`.
 */
function stripInlineMediaForCache(drugs: DrugRecord[]): DrugRecord[] {
  return drugs.map((drug) => ({
    ...drug,
    media: (drug.media || []).map((asset) => {
      if (asset.mediaRecordId && asset.dataUrl && asset.dataUrl.length > 2048) {
        const { dataUrl: _omitted, ...rest } = asset;
        return rest;
      }
      return asset;
    })
  }));
}

export function loadDrugs(): DrugRecord[] {
  try {
    const raw = readRawStorage(DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? (parsed as DrugRecord[]) : [];
  } catch {
    return [];
  }
}

export async function hydrateDrugsFromIndexedDb(): Promise<DrugRecord[]> {
  const cached = loadDrugs();
  if (!isIndexedDbSupported()) {
    return cached;
  }
  try {
    const idbDrugs = await getAllFromStore<DrugRecord>(IDB_STORES.DRUGS);
    if (idbDrugs.length > 0) {
      writeRawStorage(DRUGS_STORAGE_KEY, JSON.stringify(stripInlineMediaForCache(idbDrugs)));
      notifyDrugsUpdated();
      return idbDrugs;
    }
    if (cached.length > 0) {
      await replaceAllInStore(IDB_STORES.DRUGS, cached);
    }
  } catch (err) {
    console.warn('[DrugStorage] IndexedDB hydration fallback to cache:', err);
  }
  return cached;
}

export async function saveDrugs(drugs: DrugRecord[]): Promise<boolean> {
  const cleanDrugs = stripInlineMediaForCache(drugs);
  const serialized = JSON.stringify(cleanDrugs);
  const previousMemoryValue = memoryDrugsCache.get(DRUGS_STORAGE_KEY);
  const cacheOk = writeRawStorage(DRUGS_STORAGE_KEY, serialized);
  let idbOk = false;
  if (isIndexedDbSupported()) {
    try {
      idbOk = await replaceAllInStore(IDB_STORES.DRUGS, cleanDrugs);
    } catch {
      idbOk = false;
    }
  }
  const persisted = cacheOk || idbOk;
  if (persisted) {
    notifyDrugsUpdated();
  } else if (previousMemoryValue === undefined) {
    memoryDrugsCache.delete(DRUGS_STORAGE_KEY);
  } else {
    memoryDrugsCache.set(DRUGS_STORAGE_KEY, previousMemoryValue);
  }
  return persisted;
}

export async function saveDrugMediaRecord(record: StoredDrugMediaRecord): Promise<boolean> {
  if (!record?.id || !record.dataUrl) return false;
  memoryMediaStore.set(record.id, record);
  if (isIndexedDbSupported()) {
    const stored = await putOneInStore(IDB_STORES.DRUG_MEDIA, record);
    return stored;
  }
  return true;
}

export async function getDrugMediaRecord(mediaRecordId: string): Promise<StoredDrugMediaRecord | null> {
  if (!mediaRecordId) return null;
  const cached = memoryMediaStore.get(mediaRecordId);
  if (cached) return cached;
  if (isIndexedDbSupported()) {
    const fromIdb = await getOneFromStore<StoredDrugMediaRecord>(
      IDB_STORES.DRUG_MEDIA,
      mediaRecordId
    );
    if (fromIdb) {
      memoryMediaStore.set(mediaRecordId, fromIdb);
      return fromIdb;
    }
  }
  return null;
}

export async function getAllDrugMediaRecords(): Promise<StoredDrugMediaRecord[]> {
  const map = new Map<string, StoredDrugMediaRecord>(memoryMediaStore);
  if (isIndexedDbSupported()) {
    try {
      const fromIdb = await getAllFromStore<StoredDrugMediaRecord>(IDB_STORES.DRUG_MEDIA);
      for (const rec of fromIdb) {
        if (rec?.id && rec.dataUrl) {
          map.set(rec.id, rec);
        }
      }
    } catch {
      // ignore fallback
    }
  }
  return Array.from(map.values());
}

/**
 * Strips oversized inline binary dataUrls while keeping IndexedDB linkage keys
 * (`mediaRecordId`, `relativePath`) so backups remain fast and valid.
 */
export function exportDrugsForBackup(): DrugRecord[] {
  return stripInlineMediaForCache(loadDrugs());
}

export async function mergeRestoredDrugs(
  incomingDrugs: DrugRecord[],
  incomingMedia: StoredDrugMediaRecord[] = [],
  mode: 'merge' | 'replace' | 'ignore' = 'merge'
): Promise<{ drugs: DrugRecord[]; importedCount: number }> {
  const existing = loadDrugs();
  const nextMap = new Map<string, DrugRecord>(
    mode === 'replace' && incomingDrugs.length > 0 ? [] : existing.map((d) => [d.id, d])
  );
  const existingByKey = new Map<string, DrugRecord>(
    existing.map((d) => [d.productKey || buildDrugProductKey(d), d])
  );

  let importedCount = 0;
  for (const rawDrug of incomingDrugs) {
    if (!rawDrug?.id || !rawDrug.genericName) continue;
    const pKey = rawDrug.productKey || buildDrugProductKey(rawDrug);
    const prevById = nextMap.get(rawDrug.id);
    const prevByKey = existingByKey.get(pKey);
    const prev = prevById || prevByKey;

    if (mode === 'ignore' && prev) {
      continue;
    }

    const mergedRelatedTopicIds = prev
      ? Array.from(new Set([...(prev.relatedTopicIds || []), ...(rawDrug.relatedTopicIds || [])]))
      : rawDrug.relatedTopicIds;

    const merged: DrugRecord = prev
      ? {
          ...rawDrug,
          id: prev.id,
          productKey: pKey,
          classifications: rawDrug.classifications ?? prev.classifications,
          atcClassification: rawDrug.atcClassification ?? prev.atcClassification,
          drugProperties: rawDrug.drugProperties ?? prev.drugProperties,
          relatedTopicIds:
            mergedRelatedTopicIds && mergedRelatedTopicIds.length > 0
              ? mergedRelatedTopicIds
              : undefined,
          favorite: prev.favorite ?? rawDrug.favorite,
          personalNotes: prev.personalNotes ?? rawDrug.personalNotes
        }
      : { ...rawDrug, productKey: pKey };

    nextMap.set(merged.id, merged);
    importedCount++;
  }

  for (const mediaRec of incomingMedia) {
    if (mediaRec?.id && mediaRec.dataUrl) {
      await saveDrugMediaRecord(mediaRec);
    }
  }

  const finalList = Array.from(nextMap.values());
  if (!(await saveDrugs(finalList))) throw new Error('Failed to save drug database locally. Import was not committed.');
  return { drugs: finalList, importedCount };
}

export async function deleteDrugMediaForDrug(drugId: string): Promise<void> {
  for (const [key, rec] of Array.from(memoryMediaStore.entries())) {
    if (rec.drugId === drugId) {
      memoryMediaStore.delete(key);
    }
  }
  if (!isIndexedDbSupported()) return;
  try {
    const allMedia = await getAllFromStore<StoredDrugMediaRecord>(IDB_STORES.DRUG_MEDIA);
    for (const item of allMedia) {
      if (item.drugId === drugId) {
        await deleteOneFromStore(IDB_STORES.DRUG_MEDIA, item.id);
      }
    }
  } catch {
    // ignore cleanup error
  }
}

export async function toggleFavoriteDrug(drugId: string): Promise<DrugRecord[]> {
  const drugs = loadDrugs();
  const next = drugs.map((d) =>
    d.id === drugId
      ? { ...d, favorite: !d.favorite, updatedAt: new Date().toISOString() }
      : d
  );
  if (!(await saveDrugs(next))) throw new Error('Failed to save favorite status locally.');
  return next;
}

export async function updateDrugPersonalNotes(
  drugId: string,
  personalNotes: string
): Promise<DrugRecord[]> {
  const drugs = loadDrugs();
  const next = drugs.map((d) =>
    d.id === drugId
      ? { ...d, personalNotes, updatedAt: new Date().toISOString() }
      : d
  );
  if (!(await saveDrugs(next))) throw new Error('Failed to save notes locally.');
  return next;
}

export async function attachMediaToDrug(
  drugId: string,
  file: {
    fileName: string;
    mimeType: string;
    dataUrl: string;
    sizeBytes: number;
    title: string;
    caption?: string;
    kind?: DrugRecord['media'][number]['kind'];
  }
): Promise<DrugRecord | null> {
  const drugs = loadDrugs();
  const target = drugs.find((d) => d.id === drugId);
  if (!target) return null;

  const mediaRecordId = `drug-media-${drugId}-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;
  const saved = await saveDrugMediaRecord({
    id: mediaRecordId,
    drugId,
    fileName: file.fileName,
    mimeType: file.mimeType,
    dataUrl: file.dataUrl,
    sizeBytes: file.sizeBytes,
    createdAt: new Date().toISOString()
  });
  if (!saved) return null;

  const nextAsset = {
    id: mediaRecordId,
    drugId,
    kind: file.kind || 'image',
    title: file.title.trim() || file.fileName,
    caption: file.caption?.trim() || undefined,
    mimeType: file.mimeType,
    mediaRecordId,
    sizeBytes: file.sizeBytes,
    section: 'media' as const
  };

  const updatedDrug: DrugRecord = {
    ...target,
    media: [...(target.media || []), nextAsset],
    updatedAt: new Date().toISOString()
  };

  const nextDrugs = drugs.map((d) => (d.id === drugId ? updatedDrug : d));
  if (!(await saveDrugs(nextDrugs))) {
    if (isIndexedDbSupported()) await deleteOneFromStore(IDB_STORES.DRUG_MEDIA, mediaRecordId).catch(() => undefined);
    memoryMediaStore.delete(mediaRecordId);
    return null;
  }
  return updatedDrug;
}

export async function removeMediaFromDrug(
  drugId: string,
  mediaAssetId: string
): Promise<DrugRecord | null> {
  const drugs = loadDrugs();
  const target = drugs.find((d) => d.id === drugId);
  if (!target) return null;
  const asset = (target.media || []).find((m) => m.id === mediaAssetId);
  const updatedDrug: DrugRecord = {
    ...target,
    media: (target.media || []).filter((m) => m.id !== mediaAssetId),
    updatedAt: new Date().toISOString()
  };
  if (!(await saveDrugs(drugs.map((d) => (d.id === drugId ? updatedDrug : d))))) return null;
  if (asset?.mediaRecordId) {
    memoryMediaStore.delete(asset.mediaRecordId);
    if (isIndexedDbSupported()) await deleteOneFromStore(IDB_STORES.DRUG_MEDIA, asset.mediaRecordId);
  }
  return updatedDrug;
}

export async function deleteDrugById(drugId: string): Promise<DrugRecord[]> {
  const drugs = loadDrugs();
  const next = drugs.filter((d) => d.id !== drugId);
  if (!(await saveDrugs(next))) throw new Error('Failed to save drug deletion locally.');
  await deleteDrugMediaForDrug(drugId);
  return next;
}

/**
 * Completely wipes all local Drugs, Recent Drug IDs, and Drug Media (localStorage + IndexedDB).
 * Used when the user triggers a full Reset to Defaults.
 */
export async function clearAllDrugs(): Promise<void> {
  memoryDrugsCache.clear();
  memoryMediaStore.clear();
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.removeItem(DRUGS_STORAGE_KEY);
      window.localStorage.removeItem(RECENT_DRUGS_STORAGE_KEY);
    }
  } catch {
    // ignore storage access errors
  }
  if (isIndexedDbSupported()) {
    await replaceAllInStore<DrugRecord>(IDB_STORES.DRUGS, []);
    await replaceAllInStore<StoredDrugMediaRecord>(IDB_STORES.DRUG_MEDIA, []);
  }
  notifyDrugsUpdated();
}

export async function updateDrugRelatedTopicIds(
  drugId: string,
  relatedTopicIds: string[]
): Promise<DrugRecord | null> {
  const drugs = loadDrugs();
  const target = drugs.find((d) => d.id === drugId);
  if (!target) return null;
  const cleaned = Array.from(new Set(relatedTopicIds.map((id) => id.trim()).filter(Boolean)));
  const updated: DrugRecord = {
    ...target,
    relatedTopicIds: cleaned.length > 0 ? cleaned : undefined,
    updatedAt: new Date().toISOString()
  };
  if (!(await saveDrugs(drugs.map((d) => (d.id === drugId ? updated : d))))) return null;
  return updated;
}

export function loadRecentDrugIds(): string[] {
  try {
    const raw = readRawStorage(RECENT_DRUGS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed.filter((x): x is string => typeof x === 'string') : [];
  } catch {
    return [];
  }
}

export function recordRecentDrugId(drugId: string): string[] {
  const next = [drugId, ...loadRecentDrugIds().filter((id) => id !== drugId)].slice(0, 15);
  writeRawStorage(RECENT_DRUGS_STORAGE_KEY, JSON.stringify(next));
  return next;
}

export function clearRecentDrugIds(): void {
  writeRawStorage(RECENT_DRUGS_STORAGE_KEY, JSON.stringify([]));
}

export interface DrugSearchOptions {
  query?: string;
  drugClass?: string;
  favoritesOnly?: boolean;
}

/**
 * Pure offline drug search across generic name, Arabic name, brand names, drug class,
 * therapeutic category, strengths, dosage forms, manufacturers, indications, ATC code, and barcodes.
 */
export function searchDrugs(drugs: DrugRecord[], options: DrugSearchOptions = {}): DrugRecord[] {
  try {
    const bridge = getNativeDrugBridge();
    if (drugs.length > 0 && typeof bridge?.searchDrugIdsNative === 'function') {
      const idsJson = bridge.searchDrugIdsNative(
        JSON.stringify(drugs),
        options.query || '',
        options.drugClass || '',
        Boolean(options.favoritesOnly)
      );
      const parsedIds = JSON.parse(idsJson);
      if (Array.isArray(parsedIds)) {
        const byId = new Map(drugs.map((d) => [d.id, d]));
        const matched: DrugRecord[] = [];
        for (const id of parsedIds) {
          const item = byId.get(String(id));
          if (item) matched.push(item);
        }
        return matched;
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const q = normalizeDrugToken(options.query || '');
  const barcodeQ = normalizeBarcode(options.query || '');
  const classFilter = (options.drugClass || '').trim();
  const favoritesOnly = Boolean(options.favoritesOnly);

  const scored: Array<{ drug: DrugRecord; score: number }> = [];

  for (const drug of drugs) {
    if (favoritesOnly && !drug.favorite) continue;
    if (classFilter && classFilter !== 'All') {
      const allDrugClasses = [
        drug.drugClass,
        drug.therapeuticCategory,
        ...(drug.classifications?.therapeuticClasses || []),
        ...(drug.classifications?.pharmacologicalClasses || []),
        ...(drug.classifications?.chemicalClasses || []),
        ...((drug.classifications?.hierarchies || []).flatMap((h) => h.levels || []))
      ].filter(Boolean);
      if (!allDrugClasses.includes(classFilter)) continue;
    }

    if (!q) {
      scored.push({ drug, score: drug.favorite ? 2 : 1 });
      continue;
    }

    const genericNorm = normalizeDrugToken(drug.genericName);
    const genericArNorm = normalizeDrugToken(drug.genericNameAr);
    const classNorm = normalizeDrugToken(drug.drugClass);
    const classArNorm = normalizeDrugToken(drug.drugClassAr);
    const catNorm = normalizeDrugToken(drug.therapeuticCategory);
    const atcNorm = normalizeDrugToken(drug.atcCode || drug.atcClassification?.code);
    const multiClassNorms = [
      ...(drug.classifications?.therapeuticClasses || []),
      ...(drug.classifications?.pharmacologicalClasses || []),
      ...(drug.classifications?.chemicalClasses || []),
      ...((drug.classifications?.hierarchies || []).flatMap((h) => [
        ...(h.levels || []),
        ...(h.levelsAr || [])
      ]))
    ].map(normalizeDrugToken);
    const atcLevelNorms = [
      drug.atcClassification?.level1Anatomical?.code,
      drug.atcClassification?.level1Anatomical?.name,
      drug.atcClassification?.level2Therapeutic?.code,
      drug.atcClassification?.level2Therapeutic?.name,
      drug.atcClassification?.level3Pharmacological?.code,
      drug.atcClassification?.level3Pharmacological?.name,
      drug.atcClassification?.level4Chemical?.code,
      drug.atcClassification?.level4Chemical?.name,
      drug.atcClassification?.level5Substance?.code,
      drug.atcClassification?.level5Substance?.name
    ]
      .filter(Boolean)
      .map(normalizeDrugToken);
    const propertyNorms = [
      ...(drug.drugProperties?.clinical?.targetReceptors || []),
      ...(drug.drugProperties?.clinical?.spectrumOfActivity || []),
      ...(drug.drugProperties?.pharmacokinetic?.cypSubstrates || []),
      ...(drug.drugProperties?.pharmacokinetic?.cypInhibitors || []),
      ...(drug.drugProperties?.pharmacokinetic?.cypInducers || []),
      drug.drugProperties?.safety?.pregnancyCategory
    ]
      .filter(Boolean)
      .map(normalizeDrugToken);
    const brandNorms = (drug.brandNames || []).map(normalizeDrugToken);
    const strengthNorms = (drug.strengths || []).map(normalizeDrugToken);
    const formNorms = (drug.dosageForms || []).map(normalizeDrugToken);
    const mfgNorms = (drug.manufacturers || []).map(normalizeDrugToken);
    const indicationNorms = [...(drug.indications || []), ...(drug.indicationsAr || [])].map(
      normalizeDrugToken
    );
    const barcodesNorm = (drug.barcodes || []).map(normalizeBarcode);

    let score = 0;
    if (barcodeQ && barcodesNorm.includes(barcodeQ)) score = 120;
    else if (genericNorm === q || genericArNorm === q) score = 110;
    else if (brandNorms.some((b) => b === q)) score = 105;
    else if (genericNorm.startsWith(q) || genericArNorm.startsWith(q)) score = 95;
    else if (brandNorms.some((b) => b.startsWith(q))) score = 90;
    else if (genericNorm.includes(q) || genericArNorm.includes(q)) score = 80;
    else if (brandNorms.some((b) => b.includes(q))) score = 75;
    else if (atcNorm && atcNorm === q) score = 70;
    else if (
      classNorm.includes(q) ||
      classArNorm.includes(q) ||
      catNorm.includes(q) ||
      multiClassNorms.some((c) => c.includes(q)) ||
      atcLevelNorms.some((a) => a.includes(q))
    ) {
      score = 60;
    } else if (indicationNorms.some((ind) => ind.includes(q))) score = 50;
    else if (
      strengthNorms.some((s) => s.includes(q)) ||
      formNorms.some((f) => f.includes(q)) ||
      mfgNorms.some((m) => m.includes(q))
    ) {
      score = 40;
    } else if (
      normalizeDrugToken(drug.mechanismOfAction).includes(q) ||
      propertyNorms.some((p) => p.includes(q))
    ) {
      score = 30;
    }

    if (score > 0) {
      scored.push({ drug, score });
    }
  }

  return scored
    .sort((a, b) => {
      if (b.score !== a.score) return b.score - a.score;
      return a.drug.genericName.localeCompare(b.drug.genericName);
    })
    .map((entry) => entry.drug);
}

/**
 * Exact local barcode lookup.
 * NEVER guesses a drug identity from an unknown barcode.
 * Supports exact match and GTIN-13 <-> GTIN-14 leading-zero equivalence (exact product code).
 */
export function lookupDrugByBarcode(
  drugs: DrugRecord[],
  rawBarcode: string
): DrugBarcodeLookupResult {
  try {
    const bridge = getNativeDrugBridge();
    if (drugs.length > 0 && typeof bridge?.lookupDrugIdsByBarcodeNative === 'function') {
      const resJson = bridge.lookupDrugIdsByBarcodeNative(JSON.stringify(drugs), rawBarcode || '');
      const parsed = JSON.parse(resJson) as {
        matched?: boolean;
        normalizedBarcode?: string;
        drugIds?: string[];
      };
      if (parsed && Array.isArray(parsed.drugIds)) {
        const byId = new Map(drugs.map((d) => [d.id, d]));
        const matches = parsed.drugIds
          .map((id) => byId.get(String(id)))
          .filter((d): d is DrugRecord => Boolean(d));
        return {
          matched: matches.length > 0,
          rawBarcode,
          normalizedBarcode: String(parsed.normalizedBarcode || ''),
          drug: matches[0],
          matches
        };
      }
    }
  } catch {
    // fall back to JS implementation
  }
  const normalized = normalizeBarcode(rawBarcode);
  if (!normalized || normalized.length < 4) {
    return {
      matched: false,
      rawBarcode,
      normalizedBarcode: normalized,
      matches: []
    };
  }

  // Build exact-equivalence candidates only (GTIN-14 leading-0 pad of EAN-13/UPC-A)
  const exactVariants = new Set<string>([normalized]);
  if (/^\d{12,13}$/.test(normalized)) {
    exactVariants.add(normalized.padStart(14, '0'));
  } else if (/^0\d{13}$/.test(normalized)) {
    exactVariants.add(normalized.slice(1));
  } else if (/^00\d{12}$/.test(normalized)) {
    exactVariants.add(normalized.slice(2));
  }

  const matches = drugs.filter((drug) =>
    (drug.barcodes || []).some((bc) => {
      const normBc = normalizeBarcode(bc);
      if (!normBc) return false;
      if (exactVariants.has(normBc)) return true;
      if (/^\d{12,13}$/.test(normBc) && exactVariants.has(normBc.padStart(14, '0'))) return true;
      return false;
    })
  );

  return {
    matched: matches.length > 0,
    rawBarcode,
    normalizedBarcode: normalized,
    drug: matches[0],
    matches
  };
}
