import {
  DictionaryTerm,
  LinkedSentence,
  SpacedRepetitionData,
  TopicArticle,
  UnifiedQuizQuestion,
  QuizAttemptRecord
} from '../types/lexicon';
import { normalizeMedicalTermKey } from './termIdentity';

export type MemorizationMode = 'flashcards' | 'mcq' | 'spelling' | 'adaptive';
export type MemorizationScope = 'due' | 'favorites' | 'custom' | 'all';
export type MemorizationDirection = 'en-ar' | 'ar-en';
export type Sm2RatingGrade = 'again' | 'hard' | 'mastered';
export type StudySessionSize = 15 | 35 | 50 | 100 | 'all';

export type StudyItemKind = 'term' | 'sentence' | 'topic_quiz';

export interface StudyQueueItem {
  key: string; // e.g. 'term:123' | 'sentence:456' | 'topic_quiz:789'
  kind: StudyItemKind;
  id: string;
}

export interface SavedStudyDeck {
  id: string;
  name: string;
  termIds: string[];
  sentenceIds: string[];
  topicQuizIds: string[];
  createdAt: string;
}

export interface StudyStudioPersistedPrefs {
  selectedTermIds: string[];
  selectedSentenceIds: string[];
  selectedTopicQuizIds: string[];
  includeFavoriteTerms: boolean;
  includeFavoriteSentences: boolean;
  autoIncludeMatchedTopicQuizzes: boolean;
  maxAutoTopicQuizzes: number;
  savedDecks: SavedStudyDeck[];
  topicQuizSrs: Record<string, SpacedRepetitionData>;
}

export const STUDY_STUDIO_STORAGE_KEY = 'umed_study_studio_prefs_v2';

export const DEFAULT_STUDY_STUDIO_PREFS: StudyStudioPersistedPrefs = {
  selectedTermIds: [],
  selectedSentenceIds: [],
  selectedTopicQuizIds: [],
  includeFavoriteTerms: true,
  includeFavoriteSentences: true,
  autoIncludeMatchedTopicQuizzes: true,
  maxAutoTopicQuizzes: 8,
  savedDecks: [],
  topicQuizSrs: {}
};

export function makeStudyItemKey(kind: StudyItemKind, id: string): string {
  return `${kind}:${id}`;
}

export function loadStudyStudioPrefs(): StudyStudioPersistedPrefs {
  if (typeof window === 'undefined' || !window.localStorage) {
    return { ...DEFAULT_STUDY_STUDIO_PREFS };
  }
  try {
    const raw = window.localStorage.getItem(STUDY_STUDIO_STORAGE_KEY);
    if (!raw) return { ...DEFAULT_STUDY_STUDIO_PREFS };
    const parsed = JSON.parse(raw) as Partial<StudyStudioPersistedPrefs>;
    return {
      selectedTermIds: Array.isArray(parsed.selectedTermIds)
        ? parsed.selectedTermIds.filter((x): x is string => typeof x === 'string')
        : [],
      selectedSentenceIds: Array.isArray(parsed.selectedSentenceIds)
        ? parsed.selectedSentenceIds.filter((x): x is string => typeof x === 'string')
        : [],
      selectedTopicQuizIds: Array.isArray(parsed.selectedTopicQuizIds)
        ? parsed.selectedTopicQuizIds.filter((x): x is string => typeof x === 'string')
        : [],
      includeFavoriteTerms:
        typeof parsed.includeFavoriteTerms === 'boolean' ? parsed.includeFavoriteTerms : true,
      includeFavoriteSentences:
        typeof parsed.includeFavoriteSentences === 'boolean'
          ? parsed.includeFavoriteSentences
          : true,
      autoIncludeMatchedTopicQuizzes:
        typeof parsed.autoIncludeMatchedTopicQuizzes === 'boolean'
          ? parsed.autoIncludeMatchedTopicQuizzes
          : true,
      maxAutoTopicQuizzes:
        typeof parsed.maxAutoTopicQuizzes === 'number' && parsed.maxAutoTopicQuizzes > 0
          ? Math.min(50, Math.round(parsed.maxAutoTopicQuizzes))
          : 8,
      savedDecks: Array.isArray(parsed.savedDecks) ? parsed.savedDecks.slice(0, 30) : [],
      topicQuizSrs:
        parsed.topicQuizSrs && typeof parsed.topicQuizSrs === 'object' ? parsed.topicQuizSrs : {}
    };
  } catch {
    return { ...DEFAULT_STUDY_STUDIO_PREFS };
  }
}

export function saveStudyStudioPrefs(prefs: StudyStudioPersistedPrefs): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  try {
    window.localStorage.setItem(STUDY_STUDIO_STORAGE_KEY, JSON.stringify(prefs));
  } catch {
    // Ignore storage quota issues gracefully
  }
}

export function computeNextSm2Rated(
  current: SpacedRepetitionData | undefined,
  grade: Sm2RatingGrade
): SpacedRepetitionData {
  const prevInterval = Math.max(1, current?.interval ?? 1);
  const prevEase = current?.easeFactor ?? 2.5;
  const prevReps = current?.repetitions ?? 0;

  if (grade === 'again') {
    return {
      interval: 1,
      easeFactor: Math.max(1.3, Number((prevEase - 0.2).toFixed(2))),
      repetitions: 0,
      nextReviewAt: Date.now() + 10 * 60 * 1000
    };
  }

  if (grade === 'hard') {
    const nextInterval = prevReps === 0 ? 1 : Math.max(1, Math.round(prevInterval * 1.25));
    return {
      interval: nextInterval,
      easeFactor: Math.max(1.3, Number((prevEase - 0.1).toFixed(2))),
      repetitions: Math.max(1, prevReps),
      nextReviewAt: Date.now() + nextInterval * 24 * 60 * 60 * 1000
    };
  }

  // mastered
  const nextReps = prevReps + 1;
  let nextInterval = 1;
  if (nextReps === 1) nextInterval = 2;
  else if (nextReps === 2) nextInterval = 6;
  else nextInterval = Math.max(3, Math.round(prevInterval * prevEase));

  const nextEase = Math.min(2.8, Number((prevEase + 0.1).toFixed(2)));
  return {
    interval: nextInterval,
    easeFactor: nextEase,
    repetitions: nextReps,
    nextReviewAt: Date.now() + nextInterval * 24 * 60 * 60 * 1000
  };
}

export function formatNextIntervalAr(srs: SpacedRepetitionData, grade: Sm2RatingGrade): string {
  if (grade === 'again') return 'خلال 10 د';
  const days = srs.interval;
  if (days <= 1) return 'غداً';
  if (days === 2) return 'بعد يومين';
  if (days <= 10) return `بعد ${days} أيام`;
  return `بعد ${days} يوماً`;
}

export function shuffleCopy<T>(items: T[]): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i -= 1) {
    const j = Math.floor(Math.random() * (i + 1));
    const tmp = arr[i];
    arr[i] = arr[j];
    arr[j] = tmp;
  }
  return arr;
}

export function buildSmartTermDistractors(
  target: DictionaryTerm,
  allTerms: DictionaryTerm[],
  direction: MemorizationDirection
): DictionaryTerm[] {
  const targetKey = normalizeMedicalTermKey(target.term);
  const targetTrans = (target.translation || '').trim().toLowerCase();
  const targetLen = direction === 'en-ar' ? target.translation.length : target.term.length;

  const total = allTerms.length;
  if (total <= 1) return [target];

  const sameSpecSample: DictionaryTerm[] = [];
  const sameCatSample: DictionaryTerm[] = [];
  const generalSample: DictionaryTerm[] = [];
  const maxProbes = Math.min(total, 180);
  const startOffset = Math.floor(Math.random() * total);
  const step = total > maxProbes ? Math.max(1, Math.floor(total / maxProbes)) : 1;

  for (let probe = 0; probe < maxProbes; probe += 1) {
    const t = allTerms[(startOffset + probe * step) % total];
    if (!t || t.id === target.id) continue;
    if (!t.term?.trim() || !t.translation?.trim()) continue;
    if (t.translation.trim().toLowerCase() === targetTrans) continue;
    if (normalizeMedicalTermKey(t.term) === targetKey) continue;

    if (target.specialty && t.specialty === target.specialty && sameSpecSample.length < 24) {
      sameSpecSample.push(t);
    } else if (t.category === target.category && sameCatSample.length < 32) {
      sameCatSample.push(t);
    } else if (generalSample.length < 40) {
      generalSample.push(t);
    }
    if (sameSpecSample.length >= 16 && sameCatSample.length >= 24) break;
  }

  const poolPrimary =
    sameSpecSample.length >= 5
      ? sameSpecSample
      : sameSpecSample.length + sameCatSample.length >= 6
      ? [...sameSpecSample, ...sameCatSample]
      : [...sameSpecSample, ...sameCatSample, ...generalSample];

  const scored = poolPrimary
    .map((t) => {
      const len = direction === 'en-ar' ? t.translation.length : t.term.length;
      const lenDiff = Math.abs(len - targetLen);
      return { t, jitter: lenDiff + Math.random() * 14 };
    })
    .sort((a, b) => a.jitter - b.jitter)
    .slice(0, 12)
    .map((x) => x.t);

  const picked: DictionaryTerm[] = [];
  const usedDisplay = new Set<string>([direction === 'en-ar' ? targetTrans : targetKey]);

  for (const cand of shuffleCopy(scored.length >= 3 ? scored : poolPrimary)) {
    const dispKey =
      direction === 'en-ar'
        ? cand.translation.trim().toLowerCase()
        : normalizeMedicalTermKey(cand.term);
    if (usedDisplay.has(dispKey)) continue;
    usedDisplay.add(dispKey);
    picked.push(cand);
    if (picked.length === 3) break;
  }

  return shuffleCopy([target, ...picked]);
}

export function buildSmartSentenceDistractors(
  target: LinkedSentence,
  allSentences: LinkedSentence[],
  direction: MemorizationDirection
): LinkedSentence[] {
  const targetEn = target.en.trim().toLowerCase();
  const targetAr = target.ar.trim().toLowerCase();
  const targetLen = direction === 'en-ar' ? target.ar.length : target.en.length;

  const candidates = allSentences.filter((s) => {
    if (!s || s.id === target.id) return false;
    if (!s.en?.trim() || !s.ar?.trim()) return false;
    if (s.en.trim().toLowerCase() === targetEn) return false;
    if (s.ar.trim().toLowerCase() === targetAr) return false;
    return true;
  });

  if (candidates.length === 0) return [target];

  const sameCat = candidates.filter((s) => s.category === target.category);
  const pool = sameCat.length >= 3 ? sameCat : candidates;

  const scored = pool
    .map((s) => {
      const len = direction === 'en-ar' ? s.ar.length : s.en.length;
      return { s, jitter: Math.abs(len - targetLen) + Math.random() * 25 };
    })
    .sort((a, b) => a.jitter - b.jitter)
    .slice(0, 12)
    .map((x) => x.s);

  const picked: LinkedSentence[] = [];
  const used = new Set<string>([direction === 'en-ar' ? targetAr : targetEn]);
  for (const cand of shuffleCopy(scored.length >= 3 ? scored : pool)) {
    const disp = direction === 'en-ar' ? cand.ar.trim().toLowerCase() : cand.en.trim().toLowerCase();
    if (used.has(disp)) continue;
    used.add(disp);
    picked.push(cand);
    if (picked.length === 3) break;
  }

  return shuffleCopy([target, ...picked]);
}

export interface SentenceClozeChallenge {
  maskedSentenceEn: string;
  targetWord: string;
  matchedTermId?: string;
  matchedTermTranslation?: string;
}

const ENGLISH_STOP_WORDS = new Set([
  'the', 'and', 'for', 'with', 'that', 'this', 'from', 'have', 'has', 'had', 'were', 'was',
  'are', 'been', 'being', 'will', 'would', 'should', 'could', 'about', 'after', 'before',
  'during', 'between', 'under', 'above', 'their', 'there', 'which', 'where', 'when', 'while',
  'patient', 'patients', 'shows', 'presents', 'history', 'years', 'daily', 'often', 'usually'
]);

function escapeRegexLiteral(text: string): string {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

export function buildSentenceClozeTarget(
  sentence: LinkedSentence,
  termById: Map<string, DictionaryTerm>
): SentenceClozeChallenge {
  const enText = sentence.en.trim();

  // 1. Prefer an explicitly linked medical term that appears in the English sentence
  const linkedTerms = (sentence.linkedTermIds || [])
    .map((id) => termById.get(id))
    .filter((t): t is DictionaryTerm => Boolean(t && t.term?.trim()))
    .sort((a, b) => b.term.length - a.term.length);

  for (const lt of linkedTerms) {
    const escaped = escapeRegexLiteral(lt.term.trim());
    const regex = new RegExp(`\\b${escaped}\\b`, 'i');
    const match = enText.match(regex);
    if (match && match[0]) {
      return {
        maskedSentenceEn: enText.replace(regex, '______'),
        targetWord: match[0],
        matchedTermId: lt.id,
        matchedTermTranslation: lt.translation
      };
    }
  }

  // 2. Fallback: pick the longest meaningful English medical word in the sentence
  const tokens: string[] = enText.match(/[A-Za-z][A-Za-z-]{3,}/g) ?? [];
  const filtered = tokens
    .filter((w) => !ENGLISH_STOP_WORDS.has(w.toLowerCase()))
    .sort((a, b) => b.length - a.length);

  const chosen = filtered[0] || tokens[0] || enText.split(/\s+/)[0] || enText;
  const escapedChosen = escapeRegexLiteral(chosen);
  const regex = new RegExp(`\\b${escapedChosen}\\b`, 'i');

  return {
    maskedSentenceEn: regex.test(enText) ? enText.replace(regex, '______') : '______',
    targetWord: chosen
  };
}

export function buildSpellingHint(term: string, level: number): string {
  const clean = term.trim();
  if (!clean || level <= 0) return '';
  const words = clean.split(/\s+/);
  if (level === 1) {
    return words
      .map((w) => {
        if (w.length <= 2) return `${w[0]}_`;
        return `${w[0]}${'_'.repeat(Math.min(10, w.length - 1))} (${w.length})`;
      })
      .join('  ');
  }
  return words
    .map((w) => {
      if (w.length <= 3) return w;
      const prefix = w.slice(0, Math.ceil(w.length * 0.45));
      const suffix = w.slice(-1);
      const mid = '_'.repeat(Math.max(1, w.length - prefix.length - 1));
      return `${prefix}${mid}${suffix}`;
    })
    .join('  ');
}

export function extractQuizCenterMistakeIds(attempts: QuizAttemptRecord[]): Set<string> {
  const mistakeIds = new Set<string>();
  const latestResultByQ = new Map<string, boolean>();
  // Attempts are newest-first; only record questions whose most recent answer was wrong
  for (const att of attempts) {
    for (const ans of att.answers || []) {
      if (!latestResultByQ.has(ans.questionId)) {
        latestResultByQ.set(ans.questionId, Boolean(ans.isCorrect));
      }
    }
  }
  for (const [qId, isCorrect] of latestResultByQ.entries()) {
    if (!isCorrect) mistakeIds.add(qId);
  }
  return mistakeIds;
}

/**
 * Intelligently finds Topic Quiz Center questions connected to the active study pool:
 * 1) Direct `linkedTermIds` overlap
 * 2) Direct `topicId` overlap with terms' `linkedTopicIds`
 * 3) Lightweight normalized text match of focus terms inside `questionEn` / `explanationEn`
 */
export function findSmartMatchedTopicQuestions(params: {
  questions: UnifiedQuizQuestion[];
  focusTerms: DictionaryTerm[];
  focusSentences: LinkedSentence[];
  maxResults?: number;
}): UnifiedQuizQuestion[] {
  const { questions, focusTerms, focusSentences, maxResults = 50 } = params;
  if (questions.length === 0) return [];

  const termIdSet = new Set<string>();
  const topicIdSet = new Set<string>();
  const termKeywordList: string[] = [];

  for (const t of focusTerms) {
    termIdSet.add(t.id);
    if (Array.isArray(t.linkedTopicIds)) {
      for (const tid of t.linkedTopicIds) topicIdSet.add(tid);
    }
    const clean = t.term.trim().toLowerCase();
    if (clean.length >= 4 && termKeywordList.length < 180) {
      termKeywordList.push(clean);
    }
  }

  for (const s of focusSentences) {
    for (const tid of s.linkedTermIds || []) {
      termIdSet.add(tid);
    }
  }

  if (termIdSet.size === 0 && topicIdSet.size === 0 && termKeywordList.length === 0) {
    return [];
  }

  const scored: Array<{ q: UnifiedQuizQuestion; score: number }> = [];

  for (const q of questions) {
    let score = 0;

    if (Array.isArray(q.linkedTermIds) && q.linkedTermIds.length > 0) {
      for (const lid of q.linkedTermIds) {
        if (termIdSet.has(lid)) score += 10;
      }
    }

    if (q.topicId && topicIdSet.has(q.topicId)) {
      score += 5;
    }

    if (score === 0 && termKeywordList.length > 0) {
      const hay = `${q.questionEn || ''} ${q.explanationEn || ''}`.toLowerCase();
      for (const kw of termKeywordList) {
        if (hay.includes(kw)) {
          score += 4;
          break;
        }
      }
    }

    if (score > 0) {
      scored.push({ q, score });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, maxResults).map((x) => x.q);
}

/**
 * Evenly interleaves secondary items (e.g. Topic Quiz Center questions) into primary study items
 * so the student gets an engaging clinical rhythm instead of all topic questions stacked at the end.
 */
export function interleaveStudyItems(
  primary: StudyQueueItem[],
  secondary: StudyQueueItem[]
): StudyQueueItem[] {
  if (secondary.length === 0) return primary;
  if (primary.length === 0) return secondary;

  const result: StudyQueueItem[] = [];
  const step = Math.max(1, Math.floor(primary.length / secondary.length));
  let secIdx = 0;

  for (let i = 0; i < primary.length; i += 1) {
    result.push(primary[i]);
    if ((i + 1) % step === 0 && secIdx < secondary.length) {
      result.push(secondary[secIdx]);
      secIdx += 1;
    }
  }
  while (secIdx < secondary.length) {
    result.push(secondary[secIdx]);
    secIdx += 1;
  }
  return result;
}

export function buildDynamicStudyQueue(params: {
  scope: MemorizationScope;
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  topicQuestions: UnifiedQuizQuestion[];
  selectedCategory: string;
  selectedSpecialty: string;
  selectedCollection: string;
  sessionSize: StudySessionSize;
  selectedTermIds: string[];
  selectedSentenceIds: string[];
  selectedTopicQuizIds: string[];
  includeFavoriteTerms: boolean;
  includeFavoriteSentences: boolean;
  autoIncludeMatchedTopicQuizzes: boolean;
  maxAutoTopicQuizzes: number;
  topicQuizSrs: Record<string, SpacedRepetitionData>;
}): {
  queue: StudyQueueItem[];
  matchedTopicQuizCount: number;
  sourceBreakdown: { terms: number; sentences: number; topicQuizzes: number };
} {
  const {
    scope,
    terms,
    sentences,
    topicQuestions,
    selectedCategory,
    selectedSpecialty,
    selectedCollection,
    sessionSize,
    selectedTermIds,
    selectedSentenceIds,
    selectedTopicQuizIds,
    includeFavoriteTerms,
    includeFavoriteSentences,
    autoIncludeMatchedTopicQuizzes,
    maxAutoTopicQuizzes,
    topicQuizSrs
  } = params;

  const now = Date.now();
  const maxItems =
    scope === 'custom'
      ? Math.max(selectedTermIds.length + selectedSentenceIds.length + selectedTopicQuizIds.length, 50)
      : sessionSize === 'all'
      ? 500
      : sessionSize;

  const termById = new Map<string, DictionaryTerm>();
  for (const t of terms) termById.set(t.id, t);

  const sentenceById = new Map<string, LinkedSentence>();
  for (const s of sentences) sentenceById.set(s.id, s);

  const quizById = new Map<string, UnifiedQuizQuestion>();
  for (const q of topicQuestions) quizById.set(q.id, q);

  const filterTermByFacets = (t: DictionaryTerm): boolean => {
    if (selectedCategory !== 'الكل' && t.category !== selectedCategory) return false;
    if (selectedSpecialty !== 'الكل' && (t.specialty || '').trim() !== selectedSpecialty) {
      return false;
    }
    if (
      selectedCollection !== 'الكل' &&
      !(Array.isArray(t.collections) && t.collections.includes(selectedCollection))
    ) {
      return false;
    }
    return true;
  };

  const filterSentenceByFacets = (s: LinkedSentence): boolean => {
    if (selectedCategory !== 'الكل' && s.category !== selectedCategory) return false;
    if (selectedSpecialty !== 'الكل' && (s.specialty || '').trim() !== selectedSpecialty) {
      return false;
    }
    return true;
  };

  let pickedTerms: DictionaryTerm[] = [];
  let pickedSentences: LinkedSentence[] = [];
  let explicitTopicQuizzes: UnifiedQuizQuestion[] = [];

  if (scope === 'custom') {
    pickedTerms = selectedTermIds
      .map((id) => termById.get(id))
      .filter((t): t is DictionaryTerm => Boolean(t));
    pickedSentences = selectedSentenceIds
      .map((id) => sentenceById.get(id))
      .filter((s): s is LinkedSentence => Boolean(s));
    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  } else if (scope === 'favorites') {
    if (includeFavoriteTerms) {
      pickedTerms = shuffleCopy(terms.filter((t) => t.favorite && filterTermByFacets(t)));
    }
    if (includeFavoriteSentences) {
      pickedSentences = shuffleCopy(
        sentences.filter((s) => s.favorite && filterSentenceByFacets(s))
      );
    }
    // Also honor any manually picked topic quiz questions if user added them
    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  } else if (scope === 'due') {
    const filteredTerms = terms.filter(filterTermByFacets);
    const filteredSentences = sentences.filter(filterSentenceByFacets);

    const dueTerms = filteredTerms
      .filter((t) => t.srsData && (t.srsData.nextReviewAt ?? 0) <= now)
      .sort((a, b) => (a.srsData?.nextReviewAt ?? 0) - (b.srsData?.nextReviewAt ?? 0));
    const weakTerms = filteredTerms.filter(
      (t) =>
        t.srsData &&
        (t.srsData.nextReviewAt ?? 0) > now &&
        (t.srsData.easeFactor < 2.2 || t.srsData.repetitions === 0)
    );
    const favUnstudiedTerms = filteredTerms.filter((t) => !t.srsData && t.favorite);
    const otherTerms = shuffleCopy(
      filteredTerms.filter((t) => !t.srsData && !t.favorite)
    );

    pickedTerms = [...dueTerms, ...weakTerms, ...favUnstudiedTerms, ...otherTerms];

    const dueSentences = filteredSentences
      .filter((s) => s.srsData && (s.srsData.nextReviewAt ?? 0) <= now)
      .sort((a, b) => (a.srsData?.nextReviewAt ?? 0) - (b.srsData?.nextReviewAt ?? 0));
    const favSentences = shuffleCopy(
      filteredSentences.filter((s) => !s.srsData && s.favorite)
    );
    pickedSentences = [...dueSentences, ...favSentences];

    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  } else {
    // scope === 'all'
    pickedTerms = shuffleCopy(terms.filter(filterTermByFacets));
    pickedSentences = shuffleCopy(sentences.filter(filterSentenceByFacets));
    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  }

  // Compute smart matched Topic Quiz Center questions based on focus pool
  const focusTermsSample = pickedTerms.slice(0, Math.min(pickedTerms.length, 150));
  const focusSentencesSample = pickedSentences.slice(0, Math.min(pickedSentences.length, 60));

  const autoMatchedQuizzes = findSmartMatchedTopicQuestions({
    questions: topicQuestions,
    focusTerms: focusTermsSample,
    focusSentences: focusSentencesSample,
    maxResults: Math.max(maxAutoTopicQuizzes * 2, 20)
  });

  // Deduplicate topic quizzes (explicitly picked first, then smart auto-matched if enabled)
  const finalTopicQuizzes: UnifiedQuizQuestion[] = [];
  const seenQuizIds = new Set<string>();

  for (const q of explicitTopicQuizzes) {
    if (!seenQuizIds.has(q.id)) {
      seenQuizIds.add(q.id);
      finalTopicQuizzes.push(q);
    }
  }

  if (autoIncludeMatchedTopicQuizzes) {
    // Prioritize due or unseen topic quizzes first
    const orderedAuto = [...autoMatchedQuizzes].sort((a, b) => {
      const srsA = topicQuizSrs[a.id];
      const srsB = topicQuizSrs[b.id];
      const dueA = srsA && srsA.nextReviewAt <= now ? 0 : !srsA ? 1 : 2;
      const dueB = srsB && srsB.nextReviewAt <= now ? 0 : !srsB ? 1 : 2;
      return dueA - dueB;
    });

    let addedAuto = 0;
    for (const q of orderedAuto) {
      if (addedAuto >= maxAutoTopicQuizzes) break;
      if (!seenQuizIds.has(q.id)) {
        seenQuizIds.add(q.id);
        finalTopicQuizzes.push(q);
        addedAuto += 1;
      }
    }

    // If user is in 'all' or 'due' and there were zero keyword matches yet topic bank has questions,
    // gracefully pull due topic quizzes only if user didn't filter to a custom list
    if (
      finalTopicQuizzes.length === 0 &&
      (scope === 'all' || scope === 'due') &&
      topicQuestions.length > 0 &&
      selectedCategory === 'الكل' &&
      selectedSpecialty === 'الكل' &&
      selectedCollection === 'الكل'
    ) {
      const sampleCount = Math.min(Math.max(2, Math.floor(maxItems * 0.2)), maxAutoTopicQuizzes);
      for (const q of shuffleCopy(topicQuestions).slice(0, sampleCount)) {
        if (!seenQuizIds.has(q.id)) {
          seenQuizIds.add(q.id);
          finalTopicQuizzes.push(q);
        }
      }
    }
  }

  // Budget allocation across Terms, Sentences, and Topic Quiz questions
  const quizQuota =
    scope === 'custom'
      ? Math.min(finalTopicQuizzes.length, maxItems)
      : Math.min(
          finalTopicQuizzes.length,
          pickedTerms.length === 0 && pickedSentences.length === 0
            ? maxItems
            : Math.max(explicitTopicQuizzes.length, Math.min(maxAutoTopicQuizzes, Math.ceil(maxItems * 0.3)))
        );

  const selectedQuizzesForSession = finalTopicQuizzes.slice(0, quizQuota);
  const remainingSlots = Math.max(0, maxItems - selectedQuizzesForSession.length);

  let selectedTermsForSession: DictionaryTerm[] = [];
  let selectedSentencesForSession: LinkedSentence[] = [];

  if (scope === 'custom') {
    // Honor all pre-selected terms and sentences up to maxItems
    const combinedPrimary = interleaveStudyItems(
      pickedTerms.map((t) => ({ key: makeStudyItemKey('term', t.id), kind: 'term' as const, id: t.id })),
      pickedSentences.map((s) => ({
        key: makeStudyItemKey('sentence', s.id),
        kind: 'sentence' as const,
        id: s.id
      }))
    ).slice(0, remainingSlots);

    const quizItems: StudyQueueItem[] = selectedQuizzesForSession.map((q) => ({
      key: makeStudyItemKey('topic_quiz', q.id),
      kind: 'topic_quiz',
      id: q.id
    }));

    const finalQueue = interleaveStudyItems(combinedPrimary, quizItems);
    return {
      queue: finalQueue,
      matchedTopicQuizCount: autoMatchedQuizzes.length,
      sourceBreakdown: {
        terms: finalQueue.filter((i) => i.kind === 'term').length,
        sentences: finalQueue.filter((i) => i.kind === 'sentence').length,
        topicQuizzes: finalQueue.filter((i) => i.kind === 'topic_quiz').length
      }
    };
  }

  if (pickedTerms.length > 0 && pickedSentences.length > 0) {
    const sentenceCap =
      scope === 'favorites'
        ? Math.min(pickedSentences.length, Math.max(3, Math.round(remainingSlots * 0.4)))
        : Math.min(pickedSentences.length, Math.max(2, Math.round(remainingSlots * 0.25)));
    selectedSentencesForSession = pickedSentences.slice(0, sentenceCap);
    const termCap = Math.max(0, remainingSlots - selectedSentencesForSession.length);
    selectedTermsForSession = pickedTerms.slice(0, termCap);
    // If terms didn't fill remaining slots, backfill with more sentences
    const leftover = remainingSlots - selectedTermsForSession.length - selectedSentencesForSession.length;
    if (leftover > 0 && pickedSentences.length > selectedSentencesForSession.length) {
      selectedSentencesForSession = pickedSentences.slice(
        0,
        selectedSentencesForSession.length + leftover
      );
    }
  } else if (pickedTerms.length > 0) {
    selectedTermsForSession = pickedTerms.slice(0, remainingSlots);
  } else if (pickedSentences.length > 0) {
    selectedSentencesForSession = pickedSentences.slice(0, remainingSlots);
  }

  const termItems: StudyQueueItem[] = selectedTermsForSession.map((t) => ({
    key: makeStudyItemKey('term', t.id),
    kind: 'term',
    id: t.id
  }));
  const sentenceItems: StudyQueueItem[] = selectedSentencesForSession.map((s) => ({
    key: makeStudyItemKey('sentence', s.id),
    kind: 'sentence',
    id: s.id
  }));
  const quizItems: StudyQueueItem[] = selectedQuizzesForSession.map((q) => ({
    key: makeStudyItemKey('topic_quiz', q.id),
    kind: 'topic_quiz',
    id: q.id
  }));

  const primaryInterleaved = interleaveStudyItems(termItems, sentenceItems);
  const finalQueue = interleaveStudyItems(primaryInterleaved, quizItems);

  return {
    queue: finalQueue,
    matchedTopicQuizCount: autoMatchedQuizzes.length,
    sourceBreakdown: {
      terms: finalQueue.filter((i) => i.kind === 'term').length,
      sentences: finalQueue.filter((i) => i.kind === 'sentence').length,
      topicQuizzes: finalQueue.filter((i) => i.kind === 'topic_quiz').length
    }
  };
}

/**
 * In 'adaptive' mode, picks the smartest challenge per item based on mastery level:
 * - Topic Quiz items always render as full interactive clinical questions ('mcq')
 * - New / weak terms (repetitions === 0 or ease < 2.2) -> MCQ first
 * - Stronger terms (repetitions >= 1) -> Spelling / Active Recall
 * - Sentences -> alternate between Smart Cloze ('spelling') and MCQ based on mastery/index
 */
export function resolveEffectiveModeForItem(
  item: StudyQueueItem,
  selectedMode: MemorizationMode,
  termById: Map<string, DictionaryTerm>,
  sentenceById: Map<string, LinkedSentence>,
  cursorIndex: number
): 'flashcards' | 'mcq' | 'spelling' {
  if (selectedMode !== 'adaptive') return selectedMode;
  if (item.kind === 'topic_quiz') return 'mcq';
  if (item.kind === 'term') {
    const term = termById.get(item.id);
    const reps = term?.srsData?.repetitions ?? 0;
    const ease = term?.srsData?.easeFactor ?? 2.5;
    if (reps >= 1 && ease >= 2.15) return 'spelling';
    return cursorIndex % 3 === 2 ? 'spelling' : 'mcq';
  }
  const sentence = sentenceById.get(item.id);
  const reps = sentence?.srsData?.repetitions ?? 0;
  if (reps >= 1) return 'spelling';
  return cursorIndex % 2 === 0 ? 'mcq' : 'spelling';
}

export function getTopicTitleForQuestion(
  q: UnifiedQuizQuestion,
  topicById: Map<string, TopicArticle>
): string {
  if (q.topicId) {
    const topic = topicById.get(q.topicId);
    if (topic) return topic.titleAr || topic.title || topic.titleEn || 'موضوع طبي';
  }
  return q.sourceLabel || 'مركز اختبارات المواضيع';
}
