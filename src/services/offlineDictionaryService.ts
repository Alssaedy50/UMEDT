import type { DictionaryTerm, VocabularyCategory } from '../types/lexicon';
import { deriveCompoundTermMorphology } from '../engine/hybridTranslator';
import { getCachedTermExplanation } from './termExplanationService';

export const OFFLINE_MEDICAL_COUNT = 133052;
export const OFFLINE_GENERAL_COUNT = 56813;
export const OFFLINE_TOTAL_COUNT = OFFLINE_MEDICAL_COUNT + OFFLINE_GENERAL_COUNT;

export interface OfflineDictionaryEntry {
  term: string;
  translation: string;
  source: 'who_umd' | 'general_pack';
  vocabCategory: VocabularyCategory;
}

export interface OfflineDictionaryMeta {
  id: string;
  nameEn: string;
  nameAr: string;
  source: string;
  license: string;
  totalEntries: number;
  shards: Record<string, { count: number; bytes: number }>;
}

type RawShardTuple = [string, string];
type IndexedShardRow = [string, string, string, string];

const umdShardCache = new Map<string, RawShardTuple[]>();
const generalShardCache = new Map<string, RawShardTuple[]>();
const umdIndexedShardCache = new Map<string, IndexedShardRow[]>();
const generalIndexedShardCache = new Map<string, IndexedShardRow[]>();
let umdMetaCache: OfflineDictionaryMeta | null = null;
let generalMetaCache: OfflineDictionaryMeta | null = null;

function yieldToMainThread(): Promise<void> {
  return new Promise((resolve) => {
    if (typeof window !== 'undefined' && typeof window.setTimeout === 'function') {
      window.setTimeout(resolve, 0);
    } else {
      resolve();
    }
  });
}

function getIndexedShard(
  cache: Map<string, IndexedShardRow[]>,
  key: string,
  rawRows: RawShardTuple[]
): IndexedShardRow[] {
  const existing = cache.get(key);
  if (existing) return existing;
  const indexed: IndexedShardRow[] = new Array(rawRows.length);
  for (let i = 0; i < rawRows.length; i += 1) {
    const [en, ar] = rawRows[i];
    indexed[i] = [en, ar, en.toLowerCase(), normalizeArabicForSearch(ar)];
  }
  cache.set(key, indexed);
  return indexed;
}

function shardKeyForWord(word: string): string {
  const clean = word.trim().toLowerCase();
  if (!clean) return 'other';
  const first = clean[0];
  return first >= 'a' && first <= 'z' ? first : 'other';
}

function getBasePath(): string {
  if (typeof window === 'undefined') return '';
  const base = (import.meta as unknown as { env?: { BASE_URL?: string } })?.env?.BASE_URL || '/';
  return base.endsWith('/') ? base.slice(0, -1) : base;
}

async function fetchJsonSafe<T>(url: string): Promise<T | null> {
  if (typeof fetch !== 'function') return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return (await res.json()) as T;
  } catch {
    return null;
  }
}

export async function loadOfflineDictionaryMeta(): Promise<{
  umd: OfflineDictionaryMeta | null;
  general: OfflineDictionaryMeta | null;
}> {
  const base = getBasePath();
  if (!umdMetaCache) {
    umdMetaCache = await fetchJsonSafe<OfflineDictionaryMeta>(`${base}/umd/meta.json`);
  }
  if (!generalMetaCache) {
    generalMetaCache = await fetchJsonSafe<OfflineDictionaryMeta>(`${base}/general-dict/meta.json`);
  }
  return { umd: umdMetaCache, general: generalMetaCache };
}

async function loadUmdShard(key: string): Promise<RawShardTuple[]> {
  if (umdShardCache.has(key)) return umdShardCache.get(key)!;
  const base = getBasePath();
  const data = await fetchJsonSafe<RawShardTuple[]>(`${base}/umd/${key}.json`);
  const list = Array.isArray(data) ? data : [];
  umdShardCache.set(key, list);
  return list;
}

async function loadGeneralShard(key: string): Promise<RawShardTuple[]> {
  if (generalShardCache.has(key)) return generalShardCache.get(key)!;
  if (key === 'other') return [];
  const base = getBasePath();
  const data = await fetchJsonSafe<RawShardTuple[]>(`${base}/general-dict/${key}.json`);
  const list = Array.isArray(data) ? data : [];
  generalShardCache.set(key, list);
  return list;
}

export function normalizeArabicForSearch(text: string): string {
  return text
    .replace(/[\u064B-\u065F\u0670\u06D6-\u06ED\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/ؤ/g, 'و')
    .replace(/ئ/g, 'ي')
    .replace(/\s+/g, ' ')
    .trim();
}

function scoreArabicMatch(arNormalized: string, qNormalized: string): number {
  if (!arNormalized || !qNormalized) return 0;
  if (arNormalized === qNormalized) return 1000;
  const segments = arNormalized.split(/[،,;؛/()\[\]]+/).map((s) => s.trim()).filter(Boolean);
  for (const seg of segments) {
    if (seg === qNormalized) return 950;
    if (seg.startsWith(`${qNormalized} `)) return 750;
    if (seg.startsWith(qNormalized)) return 620 - Math.min(180, seg.length);
  }
  if (arNormalized.includes(` ${qNormalized}`)) return 360 - Math.min(120, arNormalized.length);
  if (arNormalized.includes(qNormalized)) return 200 - Math.min(100, arNormalized.length);
  return 0;
}

function scoreMatch(termLower: string, queryLower: string): number {
  if (termLower === queryLower) return 1000;
  if (termLower.startsWith(`${queryLower} `) || termLower.startsWith(`${queryLower}(`)) return 800;
  if (termLower.startsWith(queryLower)) return 600 - Math.min(200, termLower.length);
  if (termLower.includes(` ${queryLower}`)) return 300 - Math.min(150, termLower.length);
  if (termLower.includes(queryLower)) return 150 - Math.min(100, termLower.length);
  return 0;
}

/**
 * Searches the offline WHO Unified Medical Dictionary (132,975 terms) and/or
 * the offline General English pack (56,813 refined words) lazily by shard.
 */
function trySearchOfflineDictionariesNative(
  q: string,
  scope: 'all' | 'Medical' | 'General',
  limit: number
): OfflineDictionaryEntry[] | null {
  if (typeof window === 'undefined') return null;
  const bridge = (window as unknown as {
    UMEDAndroidBridge?: {
      searchOfflineDictionaryNative?: (query: string, scope: string, limit: number) => string;
    };
  }).UMEDAndroidBridge;
  if (!bridge || typeof bridge.searchOfflineDictionaryNative !== 'function') {
    return null;
  }
  try {
    const raw = bridge.searchOfflineDictionaryNative(q, scope, limit);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return null;
    return parsed
      .filter(
        (item): item is OfflineDictionaryEntry =>
          Boolean(item) &&
          typeof item.term === 'string' &&
          typeof item.translation === 'string' &&
          (item.source === 'who_umd' || item.source === 'general_pack') &&
          (item.vocabCategory === 'Medical' || item.vocabCategory === 'General')
      )
      .slice(0, limit);
  } catch {
    return null;
  }
}

export async function searchOfflineDictionaries(
  rawQuery: string,
  scope: 'all' | 'Medical' | 'General' = 'all',
  limit = 25,
  shouldCancel?: () => boolean
): Promise<OfflineDictionaryEntry[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];

  const nativeHits = trySearchOfflineDictionariesNative(q, scope, limit);
  if (nativeHits !== null) {
    return shouldCancel?.() ? [] : nativeHits;
  }
  const qLower = q.toLowerCase();
  const isLatin = /^[a-z]/i.test(qLower);

  const scored: Array<{ score: number; entry: OfflineDictionaryEntry }> = [];

  if (isLatin) {
    const shardKey = shardKeyForWord(qLower);
    const [umdRows, genRows] = await Promise.all([
      scope === 'General' ? Promise.resolve([]) : loadUmdShard(shardKey),
      scope === 'Medical' ? Promise.resolve([]) : loadGeneralShard(shardKey)
    ]);
    if (shouldCancel?.()) return [];

    if (umdRows.length > 0) {
      const indexedUmd = getIndexedShard(umdIndexedShardCache, shardKey, umdRows);
      for (let idx = 0; idx < indexedUmd.length; idx += 1) {
        const [en, ar, enLower] = indexedUmd[idx];
        const s = scoreMatch(enLower, qLower);
        if (s > 0) {
          scored.push({
            score: s + 5,
            entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' }
          });
        }
      }
    }
    if (shouldCancel?.()) return [];

    if (genRows.length > 0) {
      const indexedGen = getIndexedShard(generalIndexedShardCache, shardKey, genRows);
      for (let idx = 0; idx < indexedGen.length; idx += 1) {
        const [en, ar, enLower] = indexedGen[idx];
        const s = scoreMatch(enLower, qLower);
        if (s > 0) {
          scored.push({
            score: s,
            entry: { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' }
          });
        }
      }
    }
  } else {
    // Arabic query: use pre-normalized shard caches and yield between small batches so mobile IME never freezes
    const qNorm = normalizeArabicForSearch(q);
    if (qNorm.length < 2) return [];
    const keys = 'abcdefghijklmnopqrstuvwxyz'.split('');
    const batchSize = 2;
    const maxCandidates = Math.max(limit * 4, 80);

    for (let i = 0; i < keys.length; i += batchSize) {
      if (shouldCancel?.()) return [];
      const batch = keys.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (k) => {
          const [umdRows, genRows] = await Promise.all([
            scope === 'General' ? Promise.resolve([]) : loadUmdShard(k),
            scope === 'Medical' ? Promise.resolve([]) : loadGeneralShard(k)
          ]);
          return { k, umdRows, genRows };
        })
      );
      if (shouldCancel?.()) return [];

      for (const { k, umdRows, genRows } of batchResults) {
        if (shouldCancel?.()) return [];
        if (umdRows.length > 0) {
          const indexedUmd = getIndexedShard(umdIndexedShardCache, k, umdRows);
          for (let idx = 0; idx < indexedUmd.length; idx += 1) {
            const [en, ar, , arNorm] = indexedUmd[idx];
            if (!arNorm.includes(qNorm)) continue;
            const s = scoreArabicMatch(arNorm, qNorm);
            if (s > 0) {
              scored.push({
                score: s + 5,
                entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' }
              });
            }
          }
        }
        if (shouldCancel?.()) return [];
        if (genRows.length > 0) {
          const indexedGen = getIndexedShard(generalIndexedShardCache, k, genRows);
          for (let idx = 0; idx < indexedGen.length; idx += 1) {
            const [en, ar, , arNorm] = indexedGen[idx];
            if (!arNorm.includes(qNorm)) continue;
            const s = scoreArabicMatch(arNorm, qNorm);
            if (s > 0) {
              scored.push({
                score: s,
                entry: { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' }
              });
            }
          }
        }
      }

      if (scored.length >= maxCandidates && scored.some((item) => item.score >= 900)) {
        break;
      }
      await yieldToMainThread();
    }
  }

  scored.sort((a, b) => b.score - a.score || a.entry.term.length - b.entry.term.length);
  const seen = new Set<string>();
  const results: OfflineDictionaryEntry[] = [];
  for (const item of scored) {
    const dedup = `${item.entry.vocabCategory}:${item.entry.term.toLowerCase()}`;
    if (seen.has(dedup)) continue;
    seen.add(dedup);
    results.push(item.entry);
    if (results.length >= limit) break;
  }
  return results;
}

/**
 * Instant exact lookup for an English or Arabic word/phrase across WHO UMD first, then General English.
 * Supports full English & Greco-Latin medical inflections, hyphen/space normalization, and phrase stemming.
 */
export async function lookupOfflineExactTerm(
  rawWord: string,
  medicalOnly = false
): Promise<OfflineDictionaryEntry | null> {
  const trimmedRaw = (rawWord || '').trim();
  if (!trimmedRaw) return null;

  // Support Arabic word taps as well via pre-indexed offline Arabic search (with prefix stripping)
  if (/[\u0600-\u06FF]/.test(trimmedRaw) && !/[A-Za-z]/.test(trimmedRaw)) {
    const arScope = medicalOnly ? 'Medical' : 'all';
    const directMatches = await searchOfflineDictionaries(trimmedRaw, arScope, 1);
    if (directMatches[0]) return directMatches[0];
    const normAr = trimmedRaw
      .replace(/[\u064B-\u065F\u0670]/g, '')
      .replace(/[أإآ]/g, 'ا')
      .replace(/ة/g, 'ه')
      .replace(/ى/g, 'ي')
      .trim();
    for (const prefix of ['وال', 'بال', 'كال', 'فال', 'ال', 'لل']) {
      if (normAr.startsWith(prefix) && normAr.length - prefix.length >= 2) {
        const stripped = normAr.slice(prefix.length);
        const arMatches = await searchOfflineDictionaries(stripped, arScope, 1);
        if (arMatches[0]) return arMatches[0];
      }
    }
    return null;
  }

  const clean = trimmedRaw
    .toLowerCase()
    .replace(/['’]s$/g, '')
    .replace(/^[^a-z]+|[^a-z]+$/g, '')
    .replace(/\s+/g, ' ');
  if (clean.length < 2 || !/^[a-z]/.test(clean)) return null;

  const generateWordStems = (w: string): string[] => {
    const out = new Set<string>([w]);
    if (w.length > 4 && w.endsWith('ies')) out.add(`${w.slice(0, -3)}y`);
    if (w.length > 4 && w.endsWith('ied')) out.add(`${w.slice(0, -3)}y`);
    if (w.length > 4 && w.endsWith('ves')) {
      out.add(`${w.slice(0, -3)}f`);
      out.add(`${w.slice(0, -3)}fe`);
    }
    // Greco-Latin medical plurals & inflections (matches Android UMEDTDictionaryPopupEngine)
    if (w.length > 7 && w.endsWith('itides')) out.add(`${w.slice(0, -6)}itis`);
    if (w.length > 4 && w.endsWith('ae')) out.add(`${w.slice(0, -2)}a`);
    if (w.length > 5 && w.endsWith('ices')) {
      const base = w.slice(0, -4);
      out.add(`${base}ix`);
      out.add(`${base}ex`);
    }
    if (w.length > 5 && w.endsWith('ata')) out.add(`${w.slice(0, -3)}a`);
    if (w.length > 5 && (w.endsWith('oses') || w.endsWith('ases') || w.endsWith('ises'))) {
      out.add(`${w.slice(0, -2)}is`);
    }
    if (w.length > 4 && w.endsWith('i')) out.add(`${w.slice(0, -1)}us`);
    if (w.length > 4 && w.endsWith('a')) {
      const base = w.slice(0, -1);
      out.add(`${base}um`);
      out.add(`${base}on`);
    }
    if (w.length > 4 && w.endsWith('es')) {
      out.add(w.slice(0, -2));
      out.add(w.slice(0, -1));
    }
    if (w.length > 3 && w.endsWith('s') && !w.endsWith('ss') && !w.endsWith('is') && !w.endsWith('us')) {
      out.add(w.slice(0, -1));
    }
    if (w.length > 5 && w.endsWith('ing')) {
      const stem = w.slice(0, -3);
      out.add(stem);
      out.add(`${stem}e`);
      if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
        out.add(stem.slice(0, -1));
      }
    }
    if (w.length > 4 && w.endsWith('ed')) {
      const stem = w.slice(0, -2);
      out.add(stem);
      out.add(w.slice(0, -1));
      if (stem.length > 2 && stem[stem.length - 1] === stem[stem.length - 2]) {
        out.add(stem.slice(0, -1));
      }
    }
    if (w.length > 4 && w.endsWith('ly')) {
      out.add(w.slice(0, -2));
    }
    if (w.includes('-')) {
      out.add(w.replace(/-/g, ' '));
      out.add(w.replace(/-/g, ''));
    }
    return Array.from(out);
  };

  const candidateSet = new Set<string>();
  for (const s of generateWordStems(clean)) {
    candidateSet.add(s);
  }
  // For multi-word phrases (e.g., "fatty streaks", "coronary plaques"), also stem the final word
  if (clean.includes(' ')) {
    const parts = clean.split(' ');
    const last = parts[parts.length - 1];
    const prefix = parts.slice(0, -1).join(' ');
    for (const lastStem of generateWordStems(last)) {
      candidateSet.add(`${prefix} ${lastStem}`);
    }
    candidateSet.add(clean.replace(/\s+/g, '-'));
  }

  const candidates = Array.from(candidateSet).filter((c) => c.length >= 2);
  const key = shardKeyForWord(clean);
  const [umdRows, genRows] = await Promise.all([
    loadUmdShard(key),
    medicalOnly ? Promise.resolve([] as [string, string][]) : loadGeneralShard(key)
  ]);

  const matchesDictKey = (enLower: string, cand: string): boolean => {
    if (
      enLower === cand ||
      enLower.startsWith(`${cand} (`) ||
      enLower.startsWith(`${cand},`) ||
      enLower.startsWith(`${cand};`) ||
      enLower.startsWith(`${cand} [`)
    ) {
      return true;
    }
    if (cand.includes('-') || enLower.includes('-')) {
      const enNorm = enLower.replace(/-/g, ' ');
      const candNorm = cand.replace(/-/g, ' ');
      if (enNorm === candNorm || enNorm.startsWith(`${candNorm} (`)) {
        return true;
      }
    }
    return false;
  };

  for (const cand of candidates) {
    for (const [en, ar] of umdRows) {
      if (matchesDictKey(en.toLowerCase(), cand)) {
        return { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' };
      }
    }
    if (!medicalOnly) {
      for (const [en, ar] of genRows) {
        if (matchesDictKey(en.toLowerCase(), cand)) {
          return { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' };
        }
      }
    }
  }
  return null;
}

export function offlineEntryToDictionaryTerm(entry: OfflineDictionaryEntry): DictionaryTerm {
  const cleanTerm = entry.term.trim();
  const cleanAr = entry.translation.trim();
  const isMedical = entry.vocabCategory === 'Medical';
  const morph = isMedical ? deriveCompoundTermMorphology(cleanTerm) : null;
  const parts = morph?.parts && morph.parts.length > 0 ? morph.parts : [];
  const cachedExp = getCachedTermExplanation(cleanTerm);

  const definitionAr =
    cachedExp?.definitionAr ||
    (isMedical
      ? parts.length > 0
        ? `التحليل الطبي للمصطلح: ${parts.map((p) => `${p.affix} (${p.meaningAr})`).join(' + ')} — المعنى: ${cleanAr}.`
        : `مصطلح طبي معتمد في القاموس الطبي الموحد (WHO): ${cleanAr}.`
      : '');

  const definitionEn =
    cachedExp?.definitionEn ||
    (isMedical
      ? parts.length > 0
        ? `Medical term composed of ${parts.map((p) => `${p.affix} (${p.meaningEn})`).join(' + ')}.`
        : `WHO Unified Medical Dictionary clinical term.`
      : '');

  const cachedExamples =
    cachedExp?.exampleEn
      ? [{ en: cachedExp.exampleEn, ar: cachedExp.exampleAr || '' }]
      : [];

  return {
    id: `offline-${entry.source}-${cleanTerm.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${Date.now().toString(36)}`,
    term: cleanTerm,
    termNormalized: cleanTerm.toLowerCase(),
    translation: cleanAr,
    phonetic: '',
    pos: cleanTerm.includes(' ') ? 'phrase' : 'noun',
    category: isMedical ? 'Medical' : 'General',
    vocabCategory: isMedical ? 'Medical' : 'General',
    keepEnglish: true,
    favorite: false,
    collections: [isMedical ? 'WHO UMD' : 'General English'],
    ingestedAt: new Date().toISOString().slice(0, 10),
    definitionAr,
    definitionEn,
    ...(morph ? { morphology: morph } : {}),
    examples: cachedExamples,
    relations: { synonyms: [], broader: [], related: [] }
  };
}

/**
 * Lazily browses built-in offline dictionary entries by category (e.g. when filtering
 * by Medical or General with an empty search query).
 */
export async function browseOfflineDictionary(
  scope: 'all' | 'Medical' | 'General' = 'all',
  limit = 60
): Promise<OfflineDictionaryEntry[]> {
  const results: OfflineDictionaryEntry[] = [];
  const half = scope === 'all' ? Math.ceil(limit / 2) : limit;

  if (scope === 'all' || scope === 'Medical') {
    const umdList = await loadUmdShard('a');
    for (let i = 0; i < umdList.length && results.length < half; i += 1) {
      const [term, translation] = umdList[i];
      if (!term || !translation) continue;
      results.push({
        term,
        translation,
        source: 'who_umd',
        vocabCategory: 'Medical'
      });
    }
  }

  if (scope === 'all' || scope === 'General') {
    const genList = await loadGeneralShard('a');
    for (let i = 0; i < genList.length && results.length < limit; i += 1) {
      const [term, translation] = genList[i];
      if (!term || !translation) continue;
      results.push({
        term,
        translation,
        source: 'general_pack',
        vocabCategory: 'General'
      });
    }
  }

  return results;
}

const TOPIC_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'are', 'was', 'were', 'have', 'has', 'had',
  'not', 'but', 'can', 'may', 'also', 'into', 'than', 'then', 'when', 'where', 'which', 'who',
  'what', 'while', 'such', 'more', 'most', 'some', 'many', 'each', 'other', 'both', 'all', 'any',
  'only', 'very', 'just', 'over', 'under', 'between', 'after', 'before', 'during', 'through',
  'about', 'above', 'below', 'their', 'there', 'these', 'those', 'they', 'them', 'been', 'being',
  'will', 'would', 'could', 'should', 'must', 'does', 'did', 'done', 'its', 'our', 'your', 'you',
  'she', 'her', 'his', 'him', 'out', 'off', 'per', 'via', 'due', 'two', 'one', 'three', 'four',
  'five', 'six', 'seven', 'eight', 'nine', 'ten', 'often', 'usually', 'commonly', 'typically',
  'including', 'include', 'includes', 'included', 'within', 'without', 'along', 'across', 'upon',
  'rather', 'whereas', 'however', 'therefore', 'because', 'since', 'although', 'though', 'even',
  'well', 'much', 'less', 'same', 'own', 'new', 'old', 'high', 'low', 'large', 'small', 'long',
  'short', 'early', 'late', 'first', 'second', 'third', 'major', 'minor', 'main', 'key', 'type',
  'types', 'form', 'forms', 'part', 'parts', 'area', 'areas', 'case', 'cases', 'size', 'side',
  'wall', 'walls', 'layer', 'layers', 'show', 'shows', 'shown', 'seen', 'found', 'known', 'called',
  'defined', 'associated', 'related', 'caused', 'causes', 'cause', 'leads', 'lead', 'result',
  'results', 'resulting', 'characterized', 'presents', 'present', 'occurs', 'occur', 'develop',
  'develops', 'involving', 'involve', 'involves', 'affecting', 'affect', 'affects', 'affected',
  'using', 'used', 'use', 'make', 'makes', 'made', 'take', 'takes', 'give', 'gives', 'given',
  'left', 'right', 'upper', 'lower', 'inner', 'outer', 'central', 'middle', 'front', 'back',
  'white', 'black', 'red', 'blue', 'yellow', 'brown', 'gray', 'grey', 'pale', 'dark', 'pink', 'green',
  'true', 'false', 'normal', 'abnormal', 'common', 'rare', 'severe', 'mild', 'moderate', 'marked',
  'multiple', 'single', 'double', 'total', 'partial', 'complete', 'incomplete', 'general', 'local',
  'visible', 'prominent', 'present', 'absent', 'positive', 'negative', 'active', 'passive',
  'surface', 'weight', 'thickness', 'length', 'width', 'depth', 'height', 'volume', 'level', 'rate',
  'appearance', 'feature', 'features', 'finding', 'findings', 'change', 'changes', 'sign', 'signs',
  'stage', 'stages', 'phase', 'grade', 'degree', 'level', 'range', 'number', 'amount', 'group',
  'enlarge', 'enlarged', 'heal', 'healed', 'healing', 'complicate', 'complicated', 'complication',
  'narrow', 'narrowed', 'narrowing', 'thick', 'thickened', 'thin', 'soft', 'hard', 'firm', 'smooth',
  'rough', 'round', 'flat', 'open', 'closed', 'free', 'fixed', 'clear', 'dense', 'loose',
  'core', 'cap', 'base', 'apex', 'edge', 'margin', 'border', 'center', 'centre', 'line', 'band',
  'layer', 'zone', 'region', 'site', 'spot', 'patch', 'area', 'space', 'cavity', 'channel',
  'gross', 'specimen', 'slide', 'section', 'view', 'image', 'figure', 'table', 'note', 'notes',
  'patient', 'patients', 'person', 'people', 'adult', 'child', 'male', 'female', 'age', 'year', 'years',
  'day', 'days', 'week', 'weeks', 'month', 'months', 'hour', 'hours', 'time', 'period', 'course',
  'clinical', 'medical', 'study', 'test', 'exam', 'history', 'report', 'summary', 'review'
]);

function lemmatizeCandidate(word: string): string[] {
  const out = [word];
  if (word.length > 4 && word.endsWith('ies')) out.push(`${word.slice(0, -3)}y`);
  if (word.length > 5 && word.endsWith('ices')) {
    out.push(`${word.slice(0, -4)}ex`);
    out.push(`${word.slice(0, -4)}ix`);
  }
  if (word.length > 5 && word.endsWith('ata')) out.push(`${word.slice(0, -2)}`);
  if (word.length > 4 && word.endsWith('ae')) out.push(`${word.slice(0, -1)}`);
  if (word.length > 4 && word.endsWith('es')) {
    out.push(word.slice(0, -2));
    out.push(`${word.slice(0, -2)}is`);
  }
  if (word.length > 3 && word.endsWith('i') && !word.endsWith('ii')) {
    out.push(`${word.slice(0, -1)}us`);
  }
  if (word.length > 4 && word.endsWith('a') && !word.endsWith('ia') && !word.endsWith('ma')) {
    out.push(`${word.slice(0, -1)}um`);
    out.push(`${word.slice(0, -1)}on`);
  }
  if (word.length > 3 && word.endsWith('s') && !word.endsWith('ss') && !word.endsWith('is') && !word.endsWith('us')) {
    out.push(word.slice(0, -1));
  }
  if (word.length > 5 && word.endsWith('ed')) {
    out.push(word.slice(0, -2));
    out.push(word.slice(0, -1));
  }
  return out;
}

/**
 * Extracts and resolves medical & academic terms present in a topic's text
 * directly from the built-in 189k+ offline dictionaries (single, 2-word, and 3-word compound terms).
 */
export async function extractOfflineTermsFromText(
  rawText: string,
  excludeLower: Set<string>,
  maxResults = 1000,
  medicalOnly = true
): Promise<DictionaryTerm[]> {
  if (!rawText || !rawText.trim()) return [];

  const tokens = rawText.toLowerCase().match(/[a-z][a-z'-]{1,}/g) || [];
  if (tokens.length === 0) return [];

  const wordFreq = new Map<string, number>();
  const bigramFreq = new Map<string, number>();
  const trigramFreq = new Map<string, number>();

  const BRIDGE_WORDS = new Set(['of', 'in', 'the', 'to', 'on', 'by']);

  for (let i = 0; i < tokens.length; i += 1) {
    const w = tokens[i].replace(/^['-]+|['-]+$/g, '');
    if (w.length < 3 || TOPIC_STOP_WORDS.has(w)) continue;
    wordFreq.set(w, (wordFreq.get(w) || 0) + 1);

    if (i + 1 < tokens.length) {
      const next = tokens[i + 1].replace(/^['-]+|['-]+$/g, '');
      if (next.length >= 3 && !TOPIC_STOP_WORDS.has(next)) {
        const bg = `${w} ${next}`;
        bigramFreq.set(bg, (bigramFreq.get(bg) || 0) + 1);

        if (i + 2 < tokens.length) {
          const third = tokens[i + 2].replace(/^['-]+|['-]+$/g, '');
          if (third.length >= 3 && !TOPIC_STOP_WORDS.has(third)) {
            const tg = `${w} ${next} ${third}`;
            trigramFreq.set(tg, (trigramFreq.get(tg) || 0) + 1);
          }
        }
      } else if (BRIDGE_WORDS.has(next) && i + 2 < tokens.length) {
        const third = tokens[i + 2].replace(/^['-]+|['-]+$/g, '');
        if (third.length >= 3 && !TOPIC_STOP_WORDS.has(third)) {
          const tg = `${w} ${next} ${third}`;
          trigramFreq.set(tg, (trigramFreq.get(tg) || 0) + 1);
        }
      }
    }
  }

  // Collect needed shards
  const neededShards = new Set<string>();
  const candidateSingleMap = new Map<string, number>();
  for (const [w, freq] of wordFreq.entries()) {
    const key = shardKeyForWord(w);
    if (key !== 'other') neededShards.add(key);
    for (const lemma of lemmatizeCandidate(w)) {
      if (lemma.length >= 3 && !TOPIC_STOP_WORDS.has(lemma) && !excludeLower.has(lemma)) {
        candidateSingleMap.set(lemma, Math.max(candidateSingleMap.get(lemma) || 0, freq));
      }
    }
  }
  const candidateBigramMap = new Map<string, number>();
  for (const [bg, freq] of bigramFreq.entries()) {
    const parts = bg.split(' ');
    const lastLemmas = parts.length === 2 ? lemmatizeCandidate(parts[1]) : [parts[1]];
    for (const tail of lastLemmas) {
      const cand = `${parts[0]} ${tail}`;
      if (!excludeLower.has(cand)) {
        candidateBigramMap.set(cand, Math.max(candidateBigramMap.get(cand) || 0, freq));
      }
    }
    const key = shardKeyForWord(bg);
    if (key !== 'other') neededShards.add(key);
  }
  const candidateTrigramMap = new Map<string, number>();
  for (const [tg, freq] of trigramFreq.entries()) {
    const parts = tg.split(' ');
    const lastLemmas = parts.length === 3 ? lemmatizeCandidate(parts[2]) : [parts[2]];
    for (const tail of lastLemmas) {
      const cand = `${parts[0]} ${parts[1]} ${tail}`;
      if (!excludeLower.has(cand)) {
        candidateTrigramMap.set(cand, Math.max(candidateTrigramMap.get(cand) || 0, freq));
      }
    }
    const key = shardKeyForWord(tg);
    if (key !== 'other') neededShards.add(key);
  }

  const shardKeys = Array.from(neededShards);
  const shardData = await Promise.all(
    shardKeys.map(async (k) => {
      const umd = await loadUmdShard(k);
      const gen = medicalOnly ? [] : await loadGeneralShard(k);
      return { umd, gen };
    })
  );

  const matched = new Map<string, { entry: OfflineDictionaryEntry; score: number }>();

  for (const { umd, gen } of shardData) {
    for (const [en, ar] of umd) {
      if (!en || !ar) continue;
      const enLow = en.toLowerCase().trim();
      const baseLow = enLow.includes(' (') ? enLow.slice(0, enLow.indexOf(' (')).trim() : enLow;
      if (excludeLower.has(baseLow)) continue;

      const tgFreq = candidateTrigramMap.get(baseLow);
      if (tgFreq) {
        const score = 2800 + tgFreq * 30 + Math.min(50, baseLow.length);
        const prev = matched.get(baseLow);
        if (!prev || score > prev.score) {
          matched.set(baseLow, {
            entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' },
            score
          });
        }
        continue;
      }

      const bgFreq = candidateBigramMap.get(baseLow);
      if (bgFreq) {
        const score = 2000 + bgFreq * 25 + Math.min(40, baseLow.length);
        const prev = matched.get(baseLow);
        if (!prev || score > prev.score) {
          matched.set(baseLow, {
            entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' },
            score
          });
        }
        continue;
      }

      const wFreq = candidateSingleMap.get(baseLow);
      if (wFreq) {
        const score = 1200 + wFreq * 20 + Math.min(35, baseLow.length * 2);
        const prev = matched.get(baseLow);
        if (!prev || score > prev.score) {
          matched.set(baseLow, {
            entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' },
            score
          });
        }
      }
    }

    for (const [en, ar] of gen) {
      if (!en || !ar) continue;
      const enLow = en.toLowerCase().trim();
      if (excludeLower.has(enLow) || matched.has(enLow)) continue;
      const wFreq = candidateSingleMap.get(enLow);
      if (wFreq && enLow.length >= 4) {
        const score = 400 + wFreq * 10 + Math.min(20, enLow.length);
        matched.set(enLow, {
          entry: { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' },
          score
        });
      }
    }
  }

  return Array.from(matched.values())
    .sort((a, b) => b.score - a.score)
    .slice(0, maxResults)
    .map((m) => offlineEntryToDictionaryTerm(m.entry));
}
