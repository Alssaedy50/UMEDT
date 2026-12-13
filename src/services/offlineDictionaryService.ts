import type { DictionaryTerm, VocabularyCategory } from '../types/lexicon';

export const OFFLINE_MEDICAL_COUNT = 132975;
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

const umdShardCache = new Map<string, RawShardTuple[]>();
const generalShardCache = new Map<string, RawShardTuple[]>();
let umdMetaCache: OfflineDictionaryMeta | null = null;
let generalMetaCache: OfflineDictionaryMeta | null = null;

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
export async function searchOfflineDictionaries(
  rawQuery: string,
  scope: 'all' | 'Medical' | 'General' = 'all',
  limit = 25
): Promise<OfflineDictionaryEntry[]> {
  const q = rawQuery.trim();
  if (q.length < 2) return [];
  const qLower = q.toLowerCase();
  const isLatin = /^[a-z]/i.test(qLower);

  const scored: Array<{ score: number; entry: OfflineDictionaryEntry }> = [];

  if (isLatin) {
    const shardKey = shardKeyForWord(qLower);
    const [umdRows, genRows] = await Promise.all([
      scope === 'General' ? Promise.resolve([]) : loadUmdShard(shardKey),
      scope === 'Medical' ? Promise.resolve([]) : loadGeneralShard(shardKey)
    ]);

    for (const [en, ar] of umdRows) {
      const s = scoreMatch(en.toLowerCase(), qLower);
      if (s > 0) {
        scored.push({
          score: s + 5,
          entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' }
        });
      }
    }
    for (const [en, ar] of genRows) {
      const s = scoreMatch(en.toLowerCase(), qLower);
      if (s > 0) {
        scored.push({
          score: s,
          entry: { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' }
        });
      }
    }
  } else {
    // Arabic query: normalize diacritics/hamzas and scan shards in parallel batches
    const qNorm = normalizeArabicForSearch(q);
    if (qNorm.length < 2) return [];
    const keys = 'abcdefghijklmnopqrstuvwxyz'.split('');
    const batchSize = 6;
    const maxCandidates = Math.max(limit * 4, 80);

    for (let i = 0; i < keys.length; i += batchSize) {
      const batch = keys.slice(i, i + batchSize);
      const batchResults = await Promise.all(
        batch.map(async (k) => {
          const [umdRows, genRows] = await Promise.all([
            scope === 'General' ? Promise.resolve([]) : loadUmdShard(k),
            scope === 'Medical' ? Promise.resolve([]) : loadGeneralShard(k)
          ]);
          return { umdRows, genRows };
        })
      );

      for (const { umdRows, genRows } of batchResults) {
        for (const [en, ar] of umdRows) {
          const arNorm = normalizeArabicForSearch(ar);
          if (!arNorm.includes(qNorm)) continue;
          const s = scoreArabicMatch(arNorm, qNorm);
          if (s > 0) {
            scored.push({
              score: s + 5,
              entry: { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' }
            });
          }
        }
        for (const [en, ar] of genRows) {
          const arNorm = normalizeArabicForSearch(ar);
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

      if (scored.length >= maxCandidates && scored.some((item) => item.score >= 900)) {
        break;
      }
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
 * Instant exact lookup for a single English word or phrase across WHO UMD first, then General English.
 */
export async function lookupOfflineExactTerm(rawWord: string): Promise<OfflineDictionaryEntry | null> {
  const clean = rawWord.trim().toLowerCase().replace(/^[^a-z]+|[^a-z]+$/g, '');
  if (clean.length < 2 || !/^[a-z]/.test(clean)) return null;

  const candidates: string[] = [clean];
  if (clean.length > 4 && clean.endsWith('ies')) candidates.push(`${clean.slice(0, -3)}y`);
  if (clean.length > 4 && clean.endsWith('es')) candidates.push(clean.slice(0, -2));
  if (clean.length > 3 && clean.endsWith('s') && !clean.endsWith('ss') && !clean.endsWith('is') && !clean.endsWith('us')) {
    candidates.push(clean.slice(0, -1));
  }
  if (clean.length > 5 && clean.endsWith('ing')) {
    candidates.push(clean.slice(0, -3));
    candidates.push(`${clean.slice(0, -3)}e`);
  }
  if (clean.length > 4 && clean.endsWith('ed')) {
    candidates.push(clean.slice(0, -2));
    candidates.push(clean.slice(0, -1));
  }

  const key = shardKeyForWord(clean);
  const [umdRows, genRows] = await Promise.all([loadUmdShard(key), loadGeneralShard(key)]);

  for (const cand of candidates) {
    for (const [en, ar] of umdRows) {
      const enLower = en.toLowerCase();
      if (enLower === cand || enLower.startsWith(`${cand} (`)) {
        return { term: en, translation: ar, source: 'who_umd', vocabCategory: 'Medical' };
      }
    }
    for (const [en, ar] of genRows) {
      if (en.toLowerCase() === cand) {
        return { term: en, translation: ar, source: 'general_pack', vocabCategory: 'General' };
      }
    }
  }
  return null;
}

export function offlineEntryToDictionaryTerm(entry: OfflineDictionaryEntry): DictionaryTerm {
  const cleanTerm = entry.term.trim();
  const isMedical = entry.vocabCategory === 'Medical';
  return {
    id: `offline-${entry.source}-${cleanTerm.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 48)}-${Date.now().toString(36)}`,
    term: cleanTerm,
    termNormalized: cleanTerm.toLowerCase(),
    translation: entry.translation.trim(),
    phonetic: '',
    pos: cleanTerm.includes(' ') ? 'phrase' : 'noun',
    category: isMedical ? 'Medical' : 'General',
    vocabCategory: isMedical ? 'Medical' : 'General',
    keepEnglish: true,
    favorite: false,
    collections: [isMedical ? 'WHO UMD' : 'General English'],
    ingestedAt: new Date().toISOString().slice(0, 10),
    definitionAr: '',
    definitionEn: '',
    examples: [],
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
