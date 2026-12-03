/**
 * UMEDT — Bidirectional Pharmacology Link Service (Topics <-> Drug Library)
 *
 * Keeps Topics (deep pharmacology study + Quiz Center + Flashcards) and
 * Drug Library (concise clinical reference) cleanly separated in purpose while
 * guaranteeing reliable, persisted bidirectional navigation and sync integrity.
 */

import type { DrugRecord } from '../types/drug';
import type { TopicArticle } from '../types/lexicon';
import { loadDrugs, saveDrugs } from './drugStorageService';

export interface ResolvedLinkedTopic {
  topic: TopicArticle;
  isExplicit: boolean;
  matchReason?: string;
}

export interface ResolvedLinkedDrug {
  drug: DrugRecord;
  isExplicit: boolean;
  matchReason?: string;
}

function normalizeToken(value: string | undefined | null): string {
  return (value || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9\u0600-\u06FF]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function buildTopicSearchHaystack(topic: TopicArticle): string {
  const parts: string[] = [
    topic.title,
    topic.titleEn || '',
    topic.titleAr || '',
    topic.subtitle || ''
  ];
  for (const sec of topic.sections || []) {
    if (sec.heading) parts.push(sec.heading);
    if (sec.headingEn) parts.push(sec.headingEn);
    if (sec.headingAr) parts.push(sec.headingAr);
  }
  return ` ${normalizeToken(parts.join(' '))} `;
}

function hasWholePhraseMatch(haystack: string, needle: string): boolean {
  const norm = normalizeToken(needle);
  if (norm.length < 4) return false;
  return haystack.includes(` ${norm} `);
}

/**
 * Resolves all Topics linked to a Drug (explicit bidirectional IDs first, then reliable automatic matches).
 */
export function resolveLinkedTopicsForDrug(
  drug: DrugRecord,
  topics: TopicArticle[]
): ResolvedLinkedTopic[] {
  const explicitIds = new Set<string>(drug.relatedTopicIds || []);
  const explicit: ResolvedLinkedTopic[] = [];
  const suggested: ResolvedLinkedTopic[] = [];

  const drugTokens = [
    drug.genericName,
    drug.genericNameAr || '',
    drug.drugClass,
    drug.therapeuticCategory || ''
  ]
    .map(normalizeToken)
    .filter((t) => t.length >= 4);

  for (const topic of topics) {
    const isExplicit =
      explicitIds.has(topic.id) || (topic.relatedDrugIds || []).includes(drug.id);
    if (isExplicit) {
      explicit.push({ topic, isExplicit: true });
      continue;
    }

    const haystack = buildTopicSearchHaystack(topic);
    const matched = drugTokens.find((tok) => hasWholePhraseMatch(haystack, tok));
    if (matched) {
      suggested.push({ topic, isExplicit: false, matchReason: matched });
    }
  }

  return [...explicit, ...suggested.slice(0, 6)];
}

/**
 * Resolves all Drugs linked to a Topic (explicit bidirectional IDs first, then reliable automatic matches).
 */
export function resolveLinkedDrugsForTopic(
  topic: TopicArticle,
  drugs: DrugRecord[]
): ResolvedLinkedDrug[] {
  const explicitIds = new Set<string>(topic.relatedDrugIds || []);
  const haystack = buildTopicSearchHaystack(topic);
  const explicit: ResolvedLinkedDrug[] = [];
  const suggested: ResolvedLinkedDrug[] = [];

  for (const drug of drugs) {
    const isExplicit =
      explicitIds.has(drug.id) || (drug.relatedTopicIds || []).includes(topic.id);
    if (isExplicit) {
      explicit.push({ drug, isExplicit: true });
      continue;
    }

    const candidates = [drug.genericName, drug.drugClass, drug.therapeuticCategory || ''];
    const matched = candidates.find((c) => hasWholePhraseMatch(haystack, c));
    if (matched) {
      suggested.push({ drug, isExplicit: false, matchReason: matched });
    }
  }

  return [...explicit, ...suggested.slice(0, 12)];
}

/**
 * Symmetrizes bidirectional links in-memory so if either side references the other,
 * both `drug.relatedTopicIds` and `topic.relatedDrugIds` remain consistent across imports & sync.
 */
export function reconcileBidirectionalDrugTopicLinks(
  drugs: DrugRecord[],
  topics: TopicArticle[]
): { drugs: DrugRecord[]; topics: TopicArticle[]; changed: boolean } {
  const validDrugIds = new Set(drugs.map((d) => d.id));
  const validTopicIds = new Set(topics.map((t) => t.id));

  const drugToTopics = new Map<string, Set<string>>();
  const topicToDrugs = new Map<string, Set<string>>();

  for (const d of drugs) {
    const set = new Set<string>();
    for (const tid of d.relatedTopicIds || []) {
      if (tid) set.add(tid);
    }
    drugToTopics.set(d.id, set);
  }

  for (const t of topics) {
    const set = new Set<string>();
    for (const did of t.relatedDrugIds || []) {
      if (did) set.add(did);
    }
    topicToDrugs.set(t.id, set);
  }

  // Mirror Drug -> Topic onto Topic -> Drug (only when target exists locally)
  for (const [drugId, tids] of drugToTopics.entries()) {
    for (const tid of tids) {
      if (validTopicIds.has(tid)) {
        topicToDrugs.get(tid)?.add(drugId);
      }
    }
  }

  // Mirror Topic -> Drug onto Drug -> Topic (only when target exists locally)
  for (const [topicId, dids] of topicToDrugs.entries()) {
    for (const did of dids) {
      if (validDrugIds.has(did)) {
        drugToTopics.get(did)?.add(topicId);
      }
    }
  }

  let changed = false;

  const nextDrugs = drugs.map((d) => {
    const merged = Array.from(drugToTopics.get(d.id) || []);
    const prev = d.relatedTopicIds || [];
    if (merged.length !== prev.length || merged.some((id, idx) => prev[idx] !== id)) {
      changed = true;
      return {
        ...d,
        relatedTopicIds: merged.length > 0 ? merged : undefined
      };
    }
    return d;
  });

  const nextTopics = topics.map((t) => {
    const merged = Array.from(topicToDrugs.get(t.id) || []);
    const prev = t.relatedDrugIds || [];
    if (merged.length !== prev.length || merged.some((id, idx) => prev[idx] !== id)) {
      changed = true;
      return {
        ...t,
        relatedDrugIds: merged.length > 0 ? merged : undefined
      };
    }
    return t;
  });

  return { drugs: nextDrugs, topics: nextTopics, changed };
}

/**
 * Toggles an explicit bidirectional link between a Drug and a Topic,
 * persisting both Drug storage and Topic state atomically.
 */
export async function toggleBidirectionalDrugTopicLink(params: {
  drugId: string;
  topicId: string;
  topics: TopicArticle[];
  onSaveTopic?: (topic: TopicArticle, isEdit: boolean) => void;
  onSaveTopics?: (nextTopics: TopicArticle[]) => void;
  linked?: boolean;
}): Promise<{ linked: boolean; updatedDrug?: DrugRecord; updatedTopics: TopicArticle[] }> {
  const { drugId, topicId, topics, onSaveTopic, onSaveTopics } = params;
  const drugs = loadDrugs();
  const targetDrug = drugs.find((d) => d.id === drugId);
  const targetTopic = topics.find((t) => t.id === topicId);

  const currentlyLinked = Boolean(
    targetDrug?.relatedTopicIds?.includes(topicId) ||
      targetTopic?.relatedDrugIds?.includes(drugId)
  );
  const nextLinked = params.linked !== undefined ? params.linked : !currentlyLinked;

  const nowIso = new Date().toISOString();
  let updatedDrug: DrugRecord | undefined;

  if (targetDrug) {
    const nextTopicIds = nextLinked
      ? Array.from(new Set([...(targetDrug.relatedTopicIds || []), topicId]))
      : (targetDrug.relatedTopicIds || []).filter((id) => id !== topicId);

    updatedDrug = {
      ...targetDrug,
      relatedTopicIds: nextTopicIds.length > 0 ? nextTopicIds : undefined,
      updatedAt: nowIso
    };
    await saveDrugs(drugs.map((d) => (d.id === drugId ? updatedDrug! : d)));
  }

  let updatedTopic: TopicArticle | undefined;
  const updatedTopics = topics.map((t) => {
    if (t.id !== topicId) return t;
    const nextDrugIds = nextLinked
      ? Array.from(new Set([...(t.relatedDrugIds || []), drugId]))
      : (t.relatedDrugIds || []).filter((id) => id !== drugId);
    updatedTopic = {
      ...t,
      relatedDrugIds: nextDrugIds.length > 0 ? nextDrugIds : undefined
    };
    return updatedTopic;
  });

  if (updatedTopic && onSaveTopic) {
    onSaveTopic(updatedTopic, true);
  }
  if (onSaveTopics) {
    onSaveTopics(updatedTopics);
  }
  return { linked: nextLinked, updatedDrug, updatedTopics };
}
