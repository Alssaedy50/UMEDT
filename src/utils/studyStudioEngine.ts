import {
  DictionaryTerm,
  LinkedSentence,
  SpacedRepetitionData,
  TopicArticle,
  UnifiedQuizQuestion,
  QuizAttemptRecord,
  VocabularyCategory,
  VocabularyCategoryWeights,
  VocabularyStudyPlanState,
  VocabularyWeeklyCycleDayIndex
} from '../types/lexicon';
import { normalizeMedicalTermKey, normalizeVocabularyCategory } from './termIdentity';
import { extractAllTopicMatchesFromText } from '../engine/knowledgeLinker';

export type MemorizationMode = 'flashcards' | 'mcq' | 'spelling' | 'adaptive';
export type MemorizationScope = 'due' | 'all' | 'topic_quizzes' | 'favorites' | 'custom';
export type MemorizationDirection = 'en-ar' | 'ar-en';
export type Sm2RatingGrade = 'again' | 'hard' | 'mastered';
export type StudySessionSize = 15 | 20 | 35 | 50 | 100 | 'all';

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
  confirmedLearnTermIds: string[];
  selectedSentenceIds: string[];
  selectedTopicQuizIds: string[];
  selectedTopicIds: string[];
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
  confirmedLearnTermIds: [],
  selectedSentenceIds: [],
  selectedTopicQuizIds: [],
  selectedTopicIds: [],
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
      confirmedLearnTermIds: Array.isArray(parsed.confirmedLearnTermIds)
        ? Array.from(
            new Set(parsed.confirmedLearnTermIds.filter((x): x is string => typeof x === 'string'))
          )
        : [],
      selectedSentenceIds: Array.isArray(parsed.selectedSentenceIds)
        ? parsed.selectedSentenceIds.filter((x): x is string => typeof x === 'string')
        : [],
      selectedTopicQuizIds: Array.isArray(parsed.selectedTopicQuizIds)
        ? parsed.selectedTopicQuizIds.filter((x): x is string => typeof x === 'string')
        : [],
      selectedTopicIds: Array.isArray(parsed.selectedTopicIds)
        ? Array.from(new Set(parsed.selectedTopicIds.filter((x): x is string => typeof x === 'string')))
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

export function isTermInStudyQueue(termId: string): boolean {
  if (!termId) return false;
  const prefs = loadStudyStudioPrefs();
  return prefs.selectedTermIds.includes(termId) || prefs.confirmedLearnTermIds.includes(termId);
}

export function addTermToStudyQueue(termId: string): StudyStudioPersistedPrefs {
  const current = loadStudyStudioPrefs();
  if (!termId) return current;
  const alreadySelected = current.selectedTermIds.includes(termId);
  const alreadyConfirmed = current.confirmedLearnTermIds.includes(termId);
  if (alreadySelected && alreadyConfirmed) return current;
  const next: StudyStudioPersistedPrefs = {
    ...current,
    selectedTermIds: alreadySelected
      ? current.selectedTermIds
      : [termId, ...current.selectedTermIds],
    confirmedLearnTermIds: alreadyConfirmed
      ? current.confirmedLearnTermIds
      : [termId, ...current.confirmedLearnTermIds]
  };
  saveStudyStudioPrefs(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('umed:study-prefs-updated', { detail: next }));
  }
  return next;
}

export function addMultipleTermsToStudyQueue(termIds: string[]): StudyStudioPersistedPrefs {
  const current = loadStudyStudioPrefs();
  const cleanIds = Array.from(new Set(termIds.filter(Boolean)));
  if (cleanIds.length === 0) return current;
  const selectedSet = new Set(current.selectedTermIds);
  const confirmedSet = new Set(current.confirmedLearnTermIds);
  const toPrependSelected = cleanIds.filter((id) => !selectedSet.has(id));
  const toPrependConfirmed = cleanIds.filter((id) => !confirmedSet.has(id));
  if (toPrependSelected.length === 0 && toPrependConfirmed.length === 0) return current;
  const next: StudyStudioPersistedPrefs = {
    ...current,
    selectedTermIds: [...toPrependSelected, ...current.selectedTermIds],
    confirmedLearnTermIds: [...toPrependConfirmed, ...current.confirmedLearnTermIds]
  };
  saveStudyStudioPrefs(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('umed:study-prefs-updated', { detail: next }));
  }
  return next;
}

export function toggleTermInStudyQueue(termId: string): {
  inQueue: boolean;
  prefs: StudyStudioPersistedPrefs;
} {
  const current = loadStudyStudioPrefs();
  const exists =
    current.selectedTermIds.includes(termId) || current.confirmedLearnTermIds.includes(termId);
  const next: StudyStudioPersistedPrefs = {
    ...current,
    selectedTermIds: exists
      ? current.selectedTermIds.filter((id) => id !== termId)
      : [termId, ...current.selectedTermIds.filter((id) => id !== termId)],
    confirmedLearnTermIds: exists
      ? current.confirmedLearnTermIds.filter((id) => id !== termId)
      : [termId, ...current.confirmedLearnTermIds.filter((id) => id !== termId)]
  };
  saveStudyStudioPrefs(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('umed:study-prefs-updated', { detail: next }));
  }
  return { inQueue: !exists, prefs: next };
}

export function removeTermFromStudyQueue(termId: string): StudyStudioPersistedPrefs {
  const current = loadStudyStudioPrefs();
  if (!termId) return current;
  const next: StudyStudioPersistedPrefs = {
    ...current,
    selectedTermIds: current.selectedTermIds.filter((id) => id !== termId),
    confirmedLearnTermIds: current.confirmedLearnTermIds.filter((id) => id !== termId)
  };
  saveStudyStudioPrefs(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('umed:study-prefs-updated', { detail: next }));
  }
  return next;
}

export function clearMasterTargetStudyQueue(): StudyStudioPersistedPrefs {
  const current = loadStudyStudioPrefs();
  const next: StudyStudioPersistedPrefs = {
    ...current,
    selectedTermIds: [],
    confirmedLearnTermIds: []
  };
  saveStudyStudioPrefs(next);
  if (typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('umed:study-prefs-updated', { detail: next }));
  }
  return next;
}

const SPECIALIZED_CLINICAL_TOKEN_RE =
  /(?:itis|osis|emia|aemia|pathy|ectomy|otomy|ostomy|plasty|scopy|graphy|megaly|algia|rrhea|rrhoea|rrhage|penia|plasia|trophy|oma|stasis|lysis|malacia|cele|lith|pexy|tripsy|aneurysm|atheroscl|endothel|thromb|embol|ischemi|infarct|hemorrhag|haemorrhag|vascul|arteri|venous|capillar|cardi|myocard|pericard|pulmon|hepat|renal|cerebr|neur|hypertens|hypotens|stenos|scleros|necros|fibros|angiogen)/i;

const BROAD_BASIC_VOCAB_WORDS = new Set([
  'condition', 'disease', 'doctor', 'hospital', 'symptom', 'treatment', 'reduction',
  'chemical', 'patient', 'patients', 'health', 'healthy', 'body', 'cell', 'cells',
  'tissue', 'tissues', 'organ', 'organs', 'medical', 'clinical', 'medicine',
  'normal', 'abnormal', 'cause', 'causes', 'effect', 'effects', 'risk', 'factor',
  'factors', 'case', 'cases', 'type', 'types', 'stage', 'stages', 'sign', 'signs',
  'change', 'changes', 'increase', 'decrease', 'blood', 'pressure', 'pain', 'acute',
  'chronic', 'primary', 'secondary'
]);

function buildTopicTextSegments(topic: TopicArticle): { headingText: string; bodyText: string } {
  const headingText = [
    topic.titleEn || topic.title || '',
    topic.titleAr || '',
    topic.subtitle || '',
    ...(topic.sections || []).map((section) =>
      [section.headingEn || '', section.headingAr || '', section.heading || ''].join(' ')
    )
  ].join(' ');

  const bodyText = [
    headingText,
    ...(topic.sections || []).map((section) => {
      const blocks = (section.contentBlocks || [])
        .map((block) =>
          [
            block.titleEn || '',
            block.titleAr || '',
            block.text || '',
            block.textAr || '',
            ...(block.tableHeaders || []),
            ...(block.tableRows || []).flat()
          ].join(' ')
        )
        .join(' ');
      return [...(section.paragraphs || []), blocks].join(' ');
    }),
    ...(topic.images || []).map((image) => image.caption || ''),
    ...(topic.links || []).map((link) => [link.title || '', link.description || ''].join(' '))
  ].join(' ');

  return { headingText, bodyText };
}

function computeTopicTermRelevanceScore(
  term: DictionaryTerm,
  isExplicitLink: boolean,
  inHeading: boolean,
  occurrences: number
): number {
  let score = 0;
  if (isExplicitLink) score += 2500;
  if (inHeading) score += 450;

  const vocabCat = resolveTermVocabCategory(term);
  if (vocabCat === 'Medical') score += 240;

  const cleanLower = (term.term || '').trim().toLowerCase();
  if (cleanLower.includes(' ') || cleanLower.includes('-')) score += 140;
  if (SPECIALIZED_CLINICAL_TOKEN_RE.test(cleanLower)) score += 220;
  if (!isExplicitLink && !inHeading && BROAD_BASIC_VOCAB_WORDS.has(cleanLower)) score -= 240;
  if (term.id.startsWith('ge-') || term.id.startsWith('ga-')) score -= 300;

  score += Math.min(240, Math.max(0, occurrences) * 35);
  return Math.max(1, score);
}

/**
 * Computes per-topic relevance scores (`Map<topicId, Map<termId, score>>`) combining:
 * 1) Explicit `term.linkedTopicIds` (+2500)
 * 2) Presence in the topic's title / subtitle / section headings (+450)
 * 3) Clinical/domain specialization vs broad foundational words (+240 / +220 / -240)
 * 4) Frequency across paragraphs, tables, and callouts (+35 per occurrence, up to +240)
 */
export function resolveTopicMatchedTermScores(
  topics: TopicArticle[],
  terms: DictionaryTerm[]
): Map<string, Map<string, number>> {
  const result = new Map<string, Map<string, number>>();
  const termById = new Map<string, DictionaryTerm>();
  for (const t of terms) {
    if (t && t.id) termById.set(t.id, t);
  }

  for (const topic of topics) {
    const scores = new Map<string, number>();
    const { headingText, bodyText } = buildTopicTextSegments(topic);

    const headingMatches = headingText.trim()
      ? extractAllTopicMatchesFromText(headingText, terms)
      : [];
    const headingMatchIds = new Set(headingMatches.map((m) => m.termId));

    const bodyMatches = bodyText.trim()
      ? extractAllTopicMatchesFromText(bodyText, terms)
      : [];
    const occurrenceById = new Map<string, number>();
    for (const m of bodyMatches) {
      occurrenceById.set(m.termId, Math.max(1, m.occurrences || 1));
    }

    for (const term of terms) {
      if ((term.linkedTopicIds || []).includes(topic.id)) {
        const occ = occurrenceById.get(term.id) ?? 1;
        scores.set(
          term.id,
          computeTopicTermRelevanceScore(term, true, headingMatchIds.has(term.id), occ)
        );
      }
    }

    for (const m of bodyMatches) {
      if (scores.has(m.termId)) continue;
      const term = termById.get(m.termId);
      if (!term) continue;
      scores.set(
        m.termId,
        computeTopicTermRelevanceScore(
          term,
          false,
          headingMatchIds.has(m.termId),
          Math.max(1, m.occurrences || 1)
        )
      );
    }

    result.set(topic.id, scores);
  }
  return result;
}

/**
 * Discovers every dictionary term belonging to each topic using BOTH:
 * 1) Explicit `term.linkedTopicIds` links, AND
 * 2) Content-based matches inside the topic's title, headings, paragraphs, tables, and captions.
 * Keeps Study Studio 20/day daily quotas 100% aligned with the Topics Reader.
 */
export function resolveTopicMatchedTermIds(
  topics: TopicArticle[],
  terms: DictionaryTerm[]
): Map<string, Set<string>> {
  const scoresByTopic = resolveTopicMatchedTermScores(topics, terms);
  const result = new Map<string, Set<string>>();
  for (const [topicId, scoreMap] of scoresByTopic) {
    const sortedIds = Array.from(scoreMap.entries())
      .sort((a, b) => b[1] - a[1])
      .map(([termId]) => termId);
    result.set(topicId, new Set<string>(sortedIds));
  }
  return result;
}

/**
 * Sorts a list of terms strictly by topic relevance score (when topic scores exist),
 * favorites, domain specialization, and meaning presence without letting generic examples override core terms.
 */
export function sortTermsByTopicRelevance(
  terms: DictionaryTerm[],
  topicScores?: Map<string, number>,
  priorityIds?: string[]
): DictionaryTerm[] {
  const priorityRank = new Map<string, number>();
  (priorityIds || []).forEach((id, idx) => {
    if (!priorityRank.has(id)) priorityRank.set(id, idx);
  });

  return [...terms].sort((a, b) => {
    const aRank = priorityRank.get(a.id);
    const bRank = priorityRank.get(b.id);
    const aPrio = aRank !== undefined;
    const bPrio = bRank !== undefined;
    if (aPrio !== bPrio) return aPrio ? -1 : 1;
    if (aPrio && bPrio && aRank !== bRank) return aRank - bRank;

    if (topicScores && topicScores.size > 0) {
      const scoreDiff = (topicScores.get(b.id) ?? 0) - (topicScores.get(a.id) ?? 0);
      if (scoreDiff !== 0) return scoreDiff;
    }

    if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;

    const aSpec =
      !a.id.startsWith('ge-') &&
      !a.id.startsWith('ga-') &&
      resolveTermVocabCategory(a) !== 'General'
        ? 1
        : 0;
    const bSpec =
      !b.id.startsWith('ge-') &&
      !b.id.startsWith('ga-') &&
      resolveTermVocabCategory(b) !== 'General'
        ? 1
        : 0;
    if (aSpec !== bSpec) return bSpec - aSpec;

    const aDef = a.definitionAr?.trim() || a.definitionEn?.trim() ? 1 : 0;
    const bDef = b.definitionAr?.trim() || b.definitionEn?.trim() ? 1 : 0;
    if (aDef !== bDef) return bDef - aDef;

    return (a.term || '').localeCompare(b.term || '');
  });
}

export const VOCABULARY_CATEGORIES: VocabularyCategory[] = [
  'Medical',
  'General'
];

const DAY_MS = 24 * 60 * 60 * 1000;

export function getLocalDateKeyFromNow(date: Date = new Date()): string {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function getMsUntilLocalMidnight(now: number = Date.now()): number {
  const current = new Date(now);
  const nextMidnight = new Date(
    current.getFullYear(),
    current.getMonth(),
    current.getDate() + 1,
    0,
    0,
    0,
    0
  );
  return Math.max(0, nextMidnight.getTime() - now);
}

export function formatDurationShort(ms: number): string {
  if (!Number.isFinite(ms) || ms <= 30_000) return 'now';
  const totalMinutes = Math.max(1, Math.round(ms / 60_000));
  if (totalMinutes < 60) return `${totalMinutes}m`;
  const totalHours = Math.floor(totalMinutes / 60);
  const remMinutes = totalMinutes % 60;
  if (totalHours < 24) {
    return remMinutes > 0 ? `${totalHours}h ${remMinutes}m` : `${totalHours}h`;
  }
  const days = Math.floor(totalHours / 24);
  const remHours = totalHours % 24;
  return remHours > 0 ? `${days}d ${remHours}h` : `${days}d`;
}

const MEDICAL_SPECIALTY_RE =
  /(medical|clinical|medicine|cardio|vascular|neuro|anat|physio|pharm|patho|surg|pediat|intern|pulm|respirat|gastro|hepat|nephro|urol|endocrin|hemat|oncol|dermat|ophthalm|ortho|obstet|gynec|psychiat|radiol|anesthes|emergen|icu|ent|otolaryng|rheumat|immun|infect|microbio|toxicol|dent|nursing|طب|سرير|تشريح|فسيولوج|دواء|صيدل|أوعية|قلب|عصب|باطن|جراح|أطفال|نسائي|عيون|جلدي|أورام|طوارئ|تخدير|مناع|دم|كلى|كبد|تنفس|غدد|عظام|أشعة)/i;
const ACADEMIC_SPECIALTY_RE =
  /(academic|research|journal|exam|study|method|thesis|curriculum|pedagog|epidemiol|biostat|أكاديم|اكاديم|بحث|منهج|إحصاء|احصاء|أطروح)/i;
const SCIENTIFIC_SPECIALTY_RE =
  /(science|scientific|bio|chem|physic|data|tech|lab|math|genet|molecul|biochem|neurosci|computer|ai|program|علم|كيمياء|فيزياء|أحياء|احياء|مختبر|وراث|جزيئ)/i;

const MEDICAL_TERM_CONTENT_RE =
  /\b(aneurysm|atherosclerosis|arteriosclerosis|embolism|thrombosis|infarction|ischemia|arrhythmia|hypertension|hypotension|tachycardia|bradycardia|dyspnea|apnea|orthopnea|edema|oedema|cyanosis|sepsis|syndrome|carcinoma|sarcoma|leukemia|lymphoma|melanoma|biopsy|catheter|intubation|auscultation|palpation|percussion|prognosis|etiology|pathogenesis|prophylaxis|contraindication|hemorrhage|haemorrhage|hematoma|abscess|ulcer|lesion|vascular|artery|arterial|vein|venous|cardiac|myocardial|pulmonary|renal|hepatic|cerebral|neural|clinical|symptom|diagnosis|diagnostic|therapy|therapeutic|antibiotic|analgesic|vaccine|hormone|insulin|stenosis|sclerosis|necrosis|fibrosis|cirrhosis|pneumonia|asthma|diabetes|anemia|anaemia|stroke|fracture|angina|syncope|vertigo|nausea|vomiting|diarrhea|constipation|fever|pyrexia|jaundice|ascites|varices|hernia|aneurysmal|venous|capillary|endothelium|ventricle|atrium|aorta|trachea|bronchus|esophagus|stomach|intestine|colon|pancreas|spleen|thyroid|pituitary|adrenal)\b|([a-z]{4,}(?:itis|osis|emia|aemia|pathy|ectomy|otomy|ostomy|plasty|scopy|graphy|megaly|algia|rrhea|rrhoea|rrhage|penia|plasia|trophy|oma|stasis|lysis|malacia|cele|lith|pexy|tripsy)\b)|(شريان|وريد|وعائي|أم الدم|ام الدم|مرض|متلازمة|التهاب|ورم|تضيق|تصلب الشرايين|تمدد وعائي|نزف|نزيف|جلطة|خثرة|احتشاء|نقص تروية|علاج|تشخيص|أعراض|سريري|جراحة|دواء|تخدير|مناعي|قلبي|رئوي|كلوي|كبدي|دماغي|عصبي)/i;
const ACADEMIC_TERM_CONTENT_RE =
  /\b(hypothesis|methodology|empirical|citation|bibliography|dissertation|thesis|curriculum|pedagogy|cohort|meta-analysis|peer-review|qualitative|quantitative|longitudinal|manuscript|symposium|paradigm|theoretical|plagiarism|syllabus|abstract|monograph)\b|(أكاديمي|اكاديمي|منهجية|فرضية|أطروحة|مراجعة منهجية|دراسة استعادية)/i;
const SCIENTIFIC_TERM_CONTENT_RE =
  /\b(molecule|molecular|atom|atomic|enzyme|protein|genome|genetic|chromosome|mitochondria|isotope|catalyst|thermodynamic|quantum|algorithm|neural network|synthesis|oxidation|reduction|cellular|metabolism|biochemical|spectroscopy|microscopy|electrolyte|polymer|proton|neutron|electron|nucleotide|ribosome|cytoplasm)\b|(جزيء|ذرة|إنزيم|انزيم|بروتين|جين|حمض نووي|خلوية|كيميائي|فيزيائي|خوارزمية|استقلاب|أكسدة)/i;

/**
 * Resolves a dictionary term's canonical vocabulary category ('Medical' | 'General' | 'Academic' | 'Scientific')
 * while remaining 100% backward-compatible with legacy records that omit `vocabCategory` or defaulted `category` to 'General'.
 */
export function resolveTermVocabCategory(term: DictionaryTerm): VocabularyCategory {
  const explicit = normalizeVocabularyCategory(term.vocabCategory);
  if (explicit) return explicit;

  const normalizedCat = normalizeVocabularyCategory(term.category);
  if (normalizedCat && normalizedCat !== 'General') return normalizedCat;

  const spec = (term.specialty || '').trim();
  if (spec && MEDICAL_SPECIALTY_RE.test(spec)) {
    return 'Medical';
  }

  // Fallback clinical content classification for uncategorized legacy imports
  const inspectText = `${term.term || ''} ${term.translation || ''} ${term.definitionEn || ''} ${term.definitionAr || ''}`;
  if (MEDICAL_TERM_CONTENT_RE.test(inspectText)) return 'Medical';

  return 'General';
}

/**
 * Computes an adaptive SRS priority score for a term:
 * - Previously failed / lapsed items (repetitions === 0 with existing srsData) get top urgency
 * - Overdue items scale higher with overdue days and lower easeFactor
 * - Weak items (easeFactor < 2.25 or repetitions <= 1 or lapsed history) follow
 */
export function computeTermSrsPriorityScore(
  term: DictionaryTerm,
  now: number = Date.now()
): number {
  const srs = term.srsData;
  if (!srs) {
    return term.favorite ? 10 : 0;
  }

  const nextAt = srs.nextReviewAt ?? 0;
  const overdueDays = nextAt <= now ? Math.max(0, (now - nextAt) / DAY_MS) : 0;
  const daysUntilDue = nextAt > now ? Math.max(0, (nextAt - now) / DAY_MS) : 0;
  const easePenalty = Math.max(0, 2.8 - (srs.easeFactor ?? 2.5)) * 120;
  const hasLapseHistory =
    srs.repetitions === 0 || ((term.studyCount ?? 0) > srs.repetitions && srs.easeFactor < 2.4);

  if (srs.repetitions === 0) {
    return 2400 + Math.min(600, overdueDays * 30) + easePenalty;
  }
  if (nextAt <= now) {
    return (
      1200 +
      Math.min(600, overdueDays * 24) +
      easePenalty +
      (hasLapseHistory ? 180 : 0)
    );
  }
  if (srs.easeFactor < 2.25 || srs.repetitions <= 1 || hasLapseHistory) {
    return 500 + easePenalty - Math.min(200, daysUntilDue * 5);
  }
  return Math.max(20, 250 - Math.min(220, daysUntilDue * 4) + easePenalty * 0.25);
}

export function sortTermsByAdaptivePriority(
  terms: DictionaryTerm[],
  now: number = Date.now()
): DictionaryTerm[] {
  return [...terms].sort((a, b) => {
    const scoreDiff = computeTermSrsPriorityScore(b, now) - computeTermSrsPriorityScore(a, now);
    if (Math.abs(scoreDiff) > 0.01) return scoreDiff;
    return (a.srsData?.nextReviewAt ?? Number.MAX_SAFE_INTEGER) -
      (b.srsData?.nextReviewAt ?? Number.MAX_SAFE_INTEGER);
  });
}

export interface AdaptiveSm2Options {
  studyCount?: number;
  overdueDays?: number;
  dailyReviewLoadRatio?: number;
  now?: number;
}

export function computeNextSm2Rated(
  current: SpacedRepetitionData | undefined,
  grade: Sm2RatingGrade,
  options?: AdaptiveSm2Options
): SpacedRepetitionData {
  const now = options?.now ?? Date.now();
  const prevInterval = Math.max(1, current?.interval ?? 1);
  const prevEase = current?.easeFactor ?? 2.5;
  const prevReps = current?.repetitions ?? 0;
  const overdueDays =
    options?.overdueDays !== undefined
      ? Math.max(0, options.overdueDays)
      : current && current.nextReviewAt < now
        ? (now - current.nextReviewAt) / DAY_MS
        : 0;

  if (grade === 'again') {
    // Dynamically shorten re-queue delay for repeated misses and reset repetitions to 0
    const isRepeatedMiss = prevEase < 2.0 || (prevReps === 0 && (options?.studyCount ?? 0) >= 2);
    const delayMs = isRepeatedMiss ? 5 * 60 * 1000 : 10 * 60 * 1000;
    const easeDrop = isRepeatedMiss ? 0.25 : 0.2;
    return {
      interval: 1,
      easeFactor: Math.max(1.3, Number((prevEase - easeDrop).toFixed(2))),
      repetitions: 0,
      nextReviewAt: now + delayMs
    };
  }

  if (grade === 'hard') {
    const growthScale = prevEase < 1.85 ? 1.1 : 1.25;
    const nextInterval = prevReps === 0 ? 1 : Math.max(1, Math.round(prevInterval * growthScale));
    return {
      interval: nextInterval,
      easeFactor: Math.max(1.3, Number((prevEase - 0.1).toFixed(2))),
      repetitions: Math.max(1, prevReps),
      nextReviewAt: now + nextInterval * DAY_MS
    };
  }

  // mastered — extend interval dynamically using ease factor, overdue recall resilience, and load-balancing stagger
  const nextReps = prevReps + 1;
  let nextInterval = 1;
  if (nextReps === 1) {
    nextInterval = prevEase >= 2.45 ? 2 : 1;
  } else if (nextReps === 2) {
    nextInterval = prevEase >= 2.35 ? 6 : 4;
  } else {
    const overdueBonus = overdueDays > 1 ? Math.min(4, Math.floor(overdueDays * 0.25)) : 0;
    nextInterval = Math.max(3, Math.round((prevInterval + overdueBonus) * prevEase));
  }

  // Anti-accumulation spacing: stagger future intervals by -1/0/+1 day when daily review load is elevated
  if ((options?.dailyReviewLoadRatio ?? 0) >= 0.85 && nextInterval >= 5) {
    const staggerOffset = ((options?.studyCount ?? nextReps) % 3) - 1; // -1, 0, or +1
    nextInterval = Math.max(4, nextInterval + staggerOffset);
  }

  const nextEase = Math.min(2.8, Number((prevEase + 0.1).toFixed(2)));
  return {
    interval: nextInterval,
    easeFactor: nextEase,
    repetitions: nextReps,
    nextReviewAt: now + nextInterval * DAY_MS
  };
}

export function formatNextIntervalAr(
  srs: SpacedRepetitionData,
  grade: Sm2RatingGrade,
  now: number = Date.now()
): string {
  if (grade === 'again') {
    const delayMins = Math.max(1, Math.round((srs.nextReviewAt - now) / 60_000));
    return `in ${delayMins}m`;
  }
  const days = Math.max(1, Math.round(srs.interval));
  if (days <= 1) return 'Tomorrow';
  if (days < 14) return `in ${days}d`;
  if (days < 30) return `in ${Math.round(days / 7)}w`;
  return `in ${Math.max(1, Math.round(days / 30))}mo`;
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

export interface ContextSentenceMatch {
  en: string;
  ar: string;
  source: 'example' | 'linked';
}

export function buildTermContextSentenceMap(
  terms: DictionaryTerm[],
  sentences: LinkedSentence[]
): Map<string, ContextSentenceMatch> {
  const result = new Map<string, ContextSentenceMatch>();
  const validSentences = sentences.filter((s) => Boolean(s?.en?.trim() && s?.ar?.trim()));
  const tokenIndex = new Map<string, LinkedSentence[]>();

  // 1. Direct linkedTermIds & tags lookup + lightweight inverted word index
  for (const s of validSentences) {
    for (const tid of s.linkedTermIds || []) {
      if (tid && !result.has(tid)) {
        result.set(tid, { en: s.en.trim(), ar: s.ar.trim(), source: 'linked' });
      }
    }
    const tokens = (s.en.toLowerCase().match(/[a-z][a-z-]{2,}/g) || []);
    const seenInSent = new Set<string>();
    for (const tok of tokens) {
      if (seenInSent.has(tok)) continue;
      seenInSent.add(tok);
      const bucket = tokenIndex.get(tok);
      if (bucket) {
        if (bucket.length < 12) bucket.push(s);
      } else {
        tokenIndex.set(tok, [s]);
      }
    }
  }

  // 2. Prioritize term.examples[0] when present, then linked sentence, then token/surface match
  for (const term of terms) {
    if (!term?.id || !term.term?.trim()) continue;
    const firstEx = Array.isArray(term.examples)
      ? term.examples.find((ex) => Boolean(ex?.en?.trim()))
      : undefined;
    if (firstEx?.en?.trim()) {
      result.set(term.id, {
        en: firstEx.en.trim(),
        ar: (firstEx.ar || '').trim(),
        source: 'example'
      });
      continue;
    }
    if (result.has(term.id)) continue;

    const cleanTerm = term.term.trim().toLowerCase();
    const firstWord = cleanTerm.split(/\s+/)[0]?.replace(/[^a-z-]/g, '') || '';
    const candidates = firstWord ? tokenIndex.get(firstWord) : undefined;
    if (candidates && candidates.length > 0) {
      const escaped = escapeRegexLiteral(term.term.trim());
      const re = new RegExp(`\\b${escaped}\\b`, 'i');
      const matched = candidates.find((s) => re.test(s.en));
      if (matched) {
        result.set(term.id, {
          en: matched.en.trim(),
          ar: matched.ar.trim(),
          source: 'linked'
        });
      }
    }
  }

  return result;
}

export function resolveContextSentenceForTerm(
  term: DictionaryTerm | null | undefined,
  contextMap?: Map<string, ContextSentenceMatch>,
  sentences?: LinkedSentence[]
): ContextSentenceMatch | null {
  if (!term) return null;
  if (contextMap?.has(term.id)) {
    return contextMap.get(term.id) || null;
  }
  const firstEx = Array.isArray(term.examples)
    ? term.examples.find((ex) => Boolean(ex?.en?.trim()))
    : undefined;
  if (firstEx?.en?.trim()) {
    return {
      en: firstEx.en.trim(),
      ar: (firstEx.ar || '').trim(),
      source: 'example'
    };
  }
  if (sentences && sentences.length > 0 && term.term?.trim()) {
    const direct = sentences.find(
      (s) => s.en?.trim() && s.ar?.trim() && (s.linkedTermIds || []).includes(term.id)
    );
    if (direct) {
      return { en: direct.en.trim(), ar: direct.ar.trim(), source: 'linked' };
    }
    const escaped = escapeRegexLiteral(term.term.trim());
    const re = new RegExp(`\\b${escaped}\\b`, 'i');
    const surfaceMatch = sentences.find((s) => s.en?.trim() && s.ar?.trim() && re.test(s.en));
    if (surfaceMatch) {
      return { en: surfaceMatch.en.trim(), ar: surfaceMatch.ar.trim(), source: 'linked' };
    }
  }
  return null;
}

export function maskTermInSentence(sentenceEn: string, termText: string): string {
  const cleanSent = sentenceEn.trim();
  const cleanTerm = termText.trim();
  if (!cleanSent || !cleanTerm) return cleanSent;
  const escaped = escapeRegexLiteral(cleanTerm);
  const exactRe = new RegExp(`\\b${escaped}\\b`, 'gi');
  if (exactRe.test(cleanSent)) {
    return cleanSent.replace(exactRe, '______');
  }
  const words = cleanTerm.split(/\s+/).filter((w) => w.length >= 4);
  if (words.length > 0) {
    const prefixRe = new RegExp(`\\b${escapeRegexLiteral(words[0])}[a-z-]*\\b`, 'gi');
    if (prefixRe.test(cleanSent)) {
      return cleanSent.replace(prefixRe, '______');
    }
  }
  return cleanSent;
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
  selectedTopicIds?: string[];
  resolvedTopicTermIds?: Set<string>;
  favoritesOnly?: boolean;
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
    topicQuestions,
    selectedCategory,
    selectedSpecialty,
    selectedCollection,
    sessionSize,
    selectedTermIds,
    selectedTopicQuizIds,
    selectedTopicIds = [],
    resolvedTopicTermIds,
    favoritesOnly = false,
    includeFavoriteTerms,
    topicQuizSrs
  } = params;

  const now = Date.now();
  const maxItems =
    scope === 'custom'
      ? Math.max(selectedTermIds.length + selectedTopicQuizIds.length, 50)
      : sessionSize === 'all'
      ? 500
      : sessionSize;

  const termById = new Map<string, DictionaryTerm>();
  for (const t of terms) termById.set(t.id, t);

  const quizById = new Map<string, UnifiedQuizQuestion>();
  for (const q of topicQuestions) quizById.set(q.id, q);

  const selectedTopicSet = new Set(selectedTopicIds.filter(Boolean));

  const filterTermByFacets = (t: DictionaryTerm): boolean => {
    if (selectedCategory !== 'الكل' && selectedCategory !== 'All' && t.category !== selectedCategory) {
      return false;
    }
    if (
      selectedSpecialty !== 'الكل' &&
      selectedSpecialty !== 'All' &&
      (t.specialty || '').trim() !== selectedSpecialty
    ) {
      return false;
    }
    if (
      selectedCollection !== 'الكل' &&
      selectedCollection !== 'All' &&
      !(Array.isArray(t.collections) && t.collections.includes(selectedCollection))
    ) {
      return false;
    }
    if (selectedTopicSet.size > 0) {
      const linked = (t.linkedTopicIds || []).some((id) => selectedTopicSet.has(id));
      const matched = resolvedTopicTermIds ? resolvedTopicTermIds.has(t.id) : false;
      if (!linked && !matched) return false;
    }
    return true;
  };

  // Dedicated standalone Topic Quizzes mode (strictly linked to Topics; no vocabulary terms mixed in)
  if (scope === 'topic_quizzes') {
    const explicitSet = new Set(selectedTopicQuizIds);
    const pool = topicQuestions.filter((q) => {
      if (selectedTopicSet.size > 0) {
        return Boolean(q.topicId && selectedTopicSet.has(q.topicId));
      }
      return true;
    });
    const ordered = shuffleCopy(pool).sort((a, b) => {
      const aExp = explicitSet.has(a.id) ? 0 : 1;
      const bExp = explicitSet.has(b.id) ? 0 : 1;
      if (aExp !== bExp) return aExp - bExp;
      const srsA = topicQuizSrs[a.id];
      const srsB = topicQuizSrs[b.id];
      const dueA = srsA && srsA.nextReviewAt <= now ? 0 : !srsA ? 1 : 2;
      const dueB = srsB && srsB.nextReviewAt <= now ? 0 : !srsB ? 1 : 2;
      return dueA - dueB;
    });
    const pickedQuizzes = ordered.slice(0, maxItems);
    const quizQueue: StudyQueueItem[] = pickedQuizzes.map((q) => ({
      key: makeStudyItemKey('topic_quiz', q.id),
      kind: 'topic_quiz',
      id: q.id
    }));
    return {
      queue: quizQueue,
      matchedTopicQuizCount: pickedQuizzes.length,
      sourceBreakdown: {
        terms: 0,
        sentences: 0,
        topicQuizzes: quizQueue.length
      }
    };
  }

  // Dedicated General Random Recall & Study mode ('all'): pure shuffled vocabulary from the Library pool
  // (No standalone sentences; no topic quizzes; ignores Master Target List restriction)
  if (scope === 'all') {
    const pool = terms.filter((t) => {
      if (t.alreadyKnown === true) return false;
      if (!filterTermByFacets(t)) return false;
      if (favoritesOnly && !t.favorite) return false;
      return true;
    });
    const pickedTerms = shuffleCopy(pool).slice(0, maxItems);
    const termQueue: StudyQueueItem[] = pickedTerms.map((t) => ({
      key: makeStudyItemKey('term', t.id),
      kind: 'term',
      id: t.id
    }));
    return {
      queue: termQueue,
      matchedTopicQuizCount: 0,
      sourceBreakdown: {
        terms: termQueue.length,
        sentences: 0,
        topicQuizzes: 0
      }
    };
  }

  let pickedTerms: DictionaryTerm[] = [];
  let explicitTopicQuizzes: UnifiedQuizQuestion[] = [];

  if (scope === 'custom') {
    pickedTerms = selectedTermIds
      .map((id) => termById.get(id))
      .filter((t): t is DictionaryTerm => Boolean(t && t.alreadyKnown !== true));
    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  } else if (scope === 'favorites') {
    if (includeFavoriteTerms) {
      pickedTerms = shuffleCopy(
        terms.filter((t) => t.favorite && t.alreadyKnown !== true && filterTermByFacets(t))
      );
    }
    explicitTopicQuizzes = selectedTopicQuizIds
      .map((id) => quizById.get(id))
      .filter((q): q is UnifiedQuizQuestion => Boolean(q));
  } else {
    // scope === 'due' fallback
    const filteredTerms = terms.filter((t) => t.alreadyKnown !== true && filterTermByFacets(t));
    const dueTerms = sortTermsByAdaptivePriority(
      filteredTerms.filter((t) => t.srsData && (t.srsData.nextReviewAt ?? 0) <= now),
      now
    );
    const weakTerms = sortTermsByAdaptivePriority(
      filteredTerms.filter(
        (t) =>
          t.srsData &&
          (t.srsData.nextReviewAt ?? 0) > now &&
          (t.srsData.easeFactor < 2.25 || t.srsData.repetitions === 0)
      ),
      now
    );
    const otherTerms = shuffleCopy(filteredTerms.filter((t) => !t.srsData));
    pickedTerms = [...dueTerms, ...weakTerms, ...otherTerms];
  }

  const selectedQuizzesForSession = explicitTopicQuizzes.slice(0, maxItems);
  const remainingSlots = Math.max(0, maxItems - selectedQuizzesForSession.length);
  const selectedTermsForSession = pickedTerms.slice(0, remainingSlots);

  const termItems: StudyQueueItem[] = selectedTermsForSession.map((t) => ({
    key: makeStudyItemKey('term', t.id),
    kind: 'term',
    id: t.id
  }));
  const quizItems: StudyQueueItem[] = selectedQuizzesForSession.map((q) => ({
    key: makeStudyItemKey('topic_quiz', q.id),
    kind: 'topic_quiz',
    id: q.id
  }));

  const finalQueue = interleaveStudyItems(termItems, quizItems);
  return {
    queue: finalQueue,
    matchedTopicQuizCount: selectedQuizzesForSession.length,
    sourceBreakdown: {
      terms: termItems.length,
      sentences: 0,
      topicQuizzes: quizItems.length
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
    if (topic) return topic.titleEn || topic.title || topic.titleAr || 'Medical Topic';
  }
  return q.sourceLabel || 'Topic Quiz Center';
}

/**
 * Synchronizes dailyProgress and weekly 7-day cycle (6 learning days + Day 7 review-only)
 * to `dateKey` without EVER resetting accumulated SRS or study progress.
 */
export function syncWeeklyCycleForDate(
  plan: VocabularyStudyPlanState,
  dateKey: string = getLocalDateKeyFromNow()
): VocabularyStudyPlanState {
  const prevCycle = plan.weeklyCycle;
  const activeDays = Array.isArray(prevCycle.activeDayKeys) ? [...prevCycle.activeDayKeys] : [];
  const isNewDayProgress = plan.dailyProgress.dateKey !== dateKey;

  let nextCycleStart = prevCycle.cycleStartDateKey || dateKey;
  let nextActiveDays = activeDays;
  let nextDayIndex: VocabularyWeeklyCycleDayIndex = prevCycle.currentDayIndex || 1;
  let nextCompletedCycles = prevCycle.completedCyclesCount || 0;

  const isDifferentCalendarDay = prevCycle.lastActiveDateKey !== dateKey;
  if (isDifferentCalendarDay) {
    if (activeDays.length >= 7) {
      // Completed Day 7 previously -> roll forward cleanly into the next 7-day cycle (never reset learning progress)
      nextCompletedCycles += 1;
      nextCycleStart = dateKey;
      nextActiveDays = [];
      nextDayIndex = 1;
    } else if (activeDays.length === 6) {
      // After 6 normal learning days, Day 7 is review-only
      nextDayIndex = 7;
    } else {
      nextDayIndex = Math.min(6, activeDays.length + 1) as VocabularyWeeklyCycleDayIndex;
    }
  } else {
    nextDayIndex = (
      activeDays.length >= 7 ? 7 : Math.max(1, Math.min(7, activeDays.length || prevCycle.currentDayIndex || 1))
    ) as VocabularyWeeklyCycleDayIndex;
  }

  const nextDailyProgress = isNewDayProgress
    ? {
        dateKey,
        newCompleted: 0,
        reviewCompleted: 0,
        completedByCategory: {}
      }
    : plan.dailyProgress;

  if (
    !isNewDayProgress &&
    nextCycleStart === prevCycle.cycleStartDateKey &&
    nextDayIndex === prevCycle.currentDayIndex &&
    nextCompletedCycles === prevCycle.completedCyclesCount &&
    nextActiveDays.length === activeDays.length
  ) {
    return plan;
  }

  return {
    ...plan,
    dailyReviewTarget: Math.max(80, plan.dailyReviewTarget || 80),
    weeklyCycle: {
      ...prevCycle,
      cycleStartDateKey: nextCycleStart,
      currentDayIndex: nextDayIndex,
      activeDayKeys: nextActiveDays,
      completedCyclesCount: nextCompletedCycles
    },
    dailyProgress: nextDailyProgress,
    updatedAt: new Date().toISOString()
  };
}

/**
 * Records a completed new-term or review-term study event into daily/weekly plan state.
 */
export function recordVocabularyPlanActivity(
  plan: VocabularyStudyPlanState,
  event: {
    kind: 'new' | 'review';
    category?: VocabularyCategory;
    dateKey?: string;
  }
): VocabularyStudyPlanState {
  const todayKey = event.dateKey || getLocalDateKeyFromNow();
  const synced = syncWeeklyCycleForDate(plan, todayKey);
  const prevCycle = synced.weeklyCycle;
  const activeDays = [...prevCycle.activeDayKeys];
  let totalStudyDays = prevCycle.totalStudyDays || 0;
  let currentDayIndex = prevCycle.currentDayIndex;

  if (!activeDays.includes(todayKey)) {
    activeDays.push(todayKey);
    totalStudyDays += 1;
    currentDayIndex = Math.min(7, activeDays.length) as VocabularyWeeklyCycleDayIndex;
  }

  const prevByCat = { ...(synced.dailyProgress.completedByCategory || {}) };
  if (event.category) {
    prevByCat[event.category] = (prevByCat[event.category] || 0) + 1;
  }

  return {
    ...synced,
    weeklyCycle: {
      ...prevCycle,
      activeDayKeys: activeDays.slice(-7),
      totalStudyDays,
      currentDayIndex,
      lastActiveDateKey: todayKey
    },
    dailyProgress: {
      dateKey: todayKey,
      newCompleted: synced.dailyProgress.newCompleted + (event.kind === 'new' ? 1 : 0),
      reviewCompleted: synced.dailyProgress.reviewCompleted + (event.kind === 'review' ? 1 : 0),
      completedByCategory: prevByCat
    },
    updatedAt: new Date().toISOString()
  };
}

export interface WorkloadControlDecision {
  requestedNewTarget: number;
  remainingDailyNew: number;
  effectiveNewQuota: number;
  dailyReviewTarget: number;
  remainingReviewQuota: number;
  newCompletedToday: number;
  reviewCompletedToday: number;
  dueCount: number;
  weakOrFailedCount: number;
  backlogCount: number;
  backlogRatio: number;
  isReviewOnlyDay: boolean;
  pacingStatus: 'normal' | 'paced' | 'throttled-backlog' | 'review-only-day';
}

/**
 * Anti-accumulation workload controller:
 * - Forces 0 new terms on Day 7 (review-only day)
 * - Throttles/paces new term introductions when due/weak backlog accumulates
 *   or when high dailyNewTarget settings would cause unsustainable review spikes
 */
export function computeWorkloadControlDecision(params: {
  terms: DictionaryTerm[];
  plan: VocabularyStudyPlanState;
  now?: number;
  dateKey?: string;
}): WorkloadControlDecision {
  const now = params.now ?? Date.now();
  const syncedPlan = syncWeeklyCycleForDate(params.plan, params.dateKey);
  const dailyNewTarget = Math.max(1, Math.round(syncedPlan.dailyNewTarget || 20));
  const dailyReviewTarget = Math.max(80, Math.round(syncedPlan.dailyReviewTarget || 80));
  const newCompletedToday = syncedPlan.dailyProgress.newCompleted || 0;
  const reviewCompletedToday = syncedPlan.dailyProgress.reviewCompleted || 0;
  const remainingDailyNew = Math.max(0, dailyNewTarget - newCompletedToday);
  const remainingReviewQuota = Math.max(0, dailyReviewTarget - reviewCompletedToday);
  const isReviewOnlyDay = syncedPlan.weeklyCycle.currentDayIndex === 7;

  let dueCount = 0;
  let weakOrFailedCount = 0;
  for (const t of params.terms) {
    if (!t.srsData || t.alreadyKnown) continue;
    const isDue = (t.srsData.nextReviewAt ?? 0) <= now;
    if (isDue) {
      dueCount += 1;
    } else if (t.srsData.repetitions === 0 || t.srsData.easeFactor < 2.2) {
      weakOrFailedCount += 1;
    }
  }

  const backlogCount = dueCount + weakOrFailedCount;
  const backlogRatio = Number((dueCount / Math.max(1, dailyReviewTarget)).toFixed(2));

  if (isReviewOnlyDay) {
    return {
      requestedNewTarget: dailyNewTarget,
      remainingDailyNew,
      effectiveNewQuota: 0,
      dailyReviewTarget,
      remainingReviewQuota,
      newCompletedToday,
      reviewCompletedToday,
      dueCount,
      weakOrFailedCount,
      backlogCount,
      backlogRatio,
      isReviewOnlyDay: true,
      pacingStatus: 'review-only-day'
    };
  }

  let effectiveNewQuota = remainingDailyNew;
  let pacingStatus: WorkloadControlDecision['pacingStatus'] = 'normal';

  if (backlogRatio >= 1.5) {
    // Severe review accumulation (>150% of daily review capacity): heavily throttle new introductions
    effectiveNewQuota = Math.min(
      remainingDailyNew,
      Math.max(0, Math.floor(dailyNewTarget * 0.25))
    );
    pacingStatus = 'throttled-backlog';
  } else if (
    backlogRatio >= 1.0 ||
    (dailyNewTarget >= 30 && dueCount >= Math.round(dailyReviewTarget * 0.65))
  ) {
    // Moderate accumulation or aggressive new-term target colliding with existing due load
    const maxSafeTotal = dailyReviewTarget + Math.ceil(dailyNewTarget * 0.6);
    const headroom = Math.max(1, maxSafeTotal - dueCount);
    effectiveNewQuota = Math.min(
      remainingDailyNew,
      Math.max(1, Math.min(headroom, Math.ceil(dailyNewTarget * 0.55)))
    );
    pacingStatus = 'paced';
  }

  return {
    requestedNewTarget: dailyNewTarget,
    remainingDailyNew,
    effectiveNewQuota,
    dailyReviewTarget,
    remainingReviewQuota,
    newCompletedToday,
    reviewCompletedToday,
    dueCount,
    weakOrFailedCount,
    backlogCount,
    backlogRatio,
    isReviewOnlyDay: false,
    pacingStatus
  };
}

export interface CategoryAllocationSummary {
  category: VocabularyCategory;
  weight: number;
  targetCount: number;
  availableCount: number;
  allocatedCount: number;
  shortfallCount: number;
}

export interface UnifiedVocabularyDailyPlanResult {
  dateKey: string;
  isReviewOnlyDay: boolean;
  cycleDayIndex: VocabularyWeeklyCycleDayIndex;
  completedCyclesCount: number;
  totalStudyDays: number;
  newTerms: DictionaryTerm[];
  reviewTerms: DictionaryTerm[];
  dueNowReviewTerms: DictionaryTerm[];
  dueNowCount: number;
  scheduledLaterReviewCount: number;
  nextReviewDueAt: number | null;
  msUntilNextDayReset: number;
  queue: StudyQueueItem[];
  requestedNewTarget: number;
  effectiveNewQuota: number;
  allocatedNewCount: number;
  newShortfallCount: number;
  requestedReviewTarget: number;
  allocatedReviewCount: number;
  reviewShortfallCount: number;
  excludedAlreadyKnownCount: number;
  masterTargetTotalCount: number;
  masterTargetUnstudiedCount: number;
  isStrictMasterPool: boolean;
  categoryBreakdown: Record<VocabularyCategory, CategoryAllocationSummary>;
  workloadControl: WorkloadControlDecision;
}

function allocateProportionalTargets(
  totalQuota: number,
  weights: VocabularyCategoryWeights
): Record<VocabularyCategory, number> {
  const result: Record<VocabularyCategory, number> = {
    Medical: 0,
    General: 0,
  };
  if (totalQuota <= 0) return result;

  const weightValues = VOCABULARY_CATEGORIES.map((c) => Math.max(0, Number(weights[c] || 0)));
  const totalWeight = weightValues.reduce((sum, w) => sum + w, 0);

  if (totalWeight <= 0) {
    const evenBase = Math.floor(totalQuota / VOCABULARY_CATEGORIES.length);
    let rem = totalQuota - evenBase * VOCABULARY_CATEGORIES.length;
    for (const c of VOCABULARY_CATEGORIES) {
      result[c] = evenBase + (rem > 0 ? 1 : 0);
      if (rem > 0) rem -= 1;
    }
    return result;
  }

  // Largest-remainder (Hamilton) proportional allocation
  const exactShares = VOCABULARY_CATEGORIES.map((cat, idx) => {
    const exact = (totalQuota * weightValues[idx]) / totalWeight;
    const floorVal = Math.floor(exact);
    return { cat, floorVal, remainder: exact - floorVal };
  });

  let assigned = 0;
  for (const item of exactShares) {
    result[item.cat] = item.floorVal;
    assigned += item.floorVal;
  }

  const remaining = totalQuota - assigned;
  exactShares
    .slice()
    .sort((a, b) => b.remainder - a.remainder)
    .slice(0, Math.max(0, remaining))
    .forEach((item) => {
      result[item.cat] += 1;
    });

  return result;
}

/**
 * Builds the Unified Daily & Weekly Vocabulary Plan Queue:
 * - Respects Day 7 review-only rule (0 new terms on day 7, never resets progress)
 * - Excludes `alreadyKnown === true` from new-learning queue without marking them mastered
 * - Distributes `dailyNewTarget` proportionally across Medical, General, Academic, Scientific
 *   without inventing or duplicating entries, adapting to available terms & reporting shortfall
 * - Allocates up to `dailyReviewTarget` (>= 80) previously learned terms prioritized by
 *   overdue, previously failed, and weak SRS history
 */
export function buildUnifiedVocabularyDailyPlanQueue(params: {
  terms: DictionaryTerm[];
  plan: VocabularyStudyPlanState;
  now?: number;
  dateKey?: string;
  selectedCategory?: VocabularyCategory | 'All';
  selectedSpecialty?: string;
  selectedTopicIds?: string[];
  resolvedTopicTermIds?: Set<string>;
  topicTermScores?: Map<string, number>;
  priorityTermIds?: string[];
  masterTargetTermIds?: string[];
  includeUnlinkedTerms?: boolean;
}): UnifiedVocabularyDailyPlanResult {
  const now = params.now ?? Date.now();
  const dateKey = params.dateKey || getLocalDateKeyFromNow();
  const syncedPlan = syncWeeklyCycleForDate(params.plan, dateKey);
  const selectedTopicIds = new Set((params.selectedTopicIds || []).filter(Boolean));
  const resolvedTopicTermIds = params.resolvedTopicTermIds;
  const topicTermScores = params.topicTermScores;
  const isStrictMasterPool = params.masterTargetTermIds !== undefined;
  const masterTargetOrder = (params.masterTargetTermIds || []).filter(Boolean);
  const masterTargetSet = new Set(masterTargetOrder);
  const priorityTermOrder = (params.priorityTermIds || []).filter(Boolean);
  const priorityTermSet = new Set(priorityTermOrder);
  const priorityRankMap = new Map<string, number>();
  (isStrictMasterPool ? masterTargetOrder : priorityTermOrder).forEach((id, idx) => {
    if (!priorityRankMap.has(id)) priorityRankMap.set(id, idx);
  });

  const scopedTerms = params.terms.filter((term) => {
    if (selectedTopicIds.size === 0) return true;
    // Terms explicitly picked by the user from ANY topic always enter today's daily targets
    if (priorityTermSet.has(term.id) || masterTargetSet.has(term.id)) return true;
    const linked = (term.linkedTopicIds || []).some((id) => selectedTopicIds.has(id));
    const contentMatched = resolvedTopicTermIds ? resolvedTopicTermIds.has(term.id) : false;
    return linked || contentMatched || (params.includeUnlinkedTerms === true && !(term.linkedTopicIds || []).length);
  });
  const workloadControl = computeWorkloadControlDecision({
    terms: scopedTerms,
    plan: syncedPlan,
    now,
    dateKey
  });

  const filterSpecialty =
    params.selectedSpecialty && params.selectedSpecialty !== 'الكل' && params.selectedSpecialty !== 'All'
      ? params.selectedSpecialty.trim()
      : '';
  const filterCategory =
    params.selectedCategory && params.selectedCategory !== 'All' ? params.selectedCategory : null;

  const matchesFilters = (t: DictionaryTerm): boolean => {
    if (!t || !t.id || !t.term?.trim()) return false;
    if (filterSpecialty && (t.specialty || '').trim() !== filterSpecialty) return false;
    if (filterCategory && resolveTermVocabCategory(t) !== filterCategory) return false;
    return true;
  };

  let excludedAlreadyKnownCount = 0;
  let masterTargetTotalCount = 0;
  let masterTargetUnstudiedCount = 0;
  const newBuckets: Record<VocabularyCategory, DictionaryTerm[]> = {
    Medical: [],
    General: [],
  };
  const learnedCandidates: DictionaryTerm[] = [];

  // Collapse duplicate records by canonical term identity while retaining SRS progress,
  // Master Target List membership, and the union of topic links.
  const canonicalTerms = new Map<string, { term: DictionaryTerm; inMasterPool: boolean }>();
  for (const term of scopedTerms) {
    if (!matchesFilters(term)) continue;
    const key = normalizeMedicalTermKey(term.term);
    if (!key) continue;
    const termInMaster = masterTargetSet.has(term.id);
    const existingEntry = canonicalTerms.get(key);
    if (!existingEntry) {
      canonicalTerms.set(key, { term, inMasterPool: termInMaster });
      continue;
    }
    const existing = existingEntry.term;
    const preferred = term.srsData && !existing.srsData ? term : existing;
    canonicalTerms.set(key, {
      term: {
        ...preferred,
        srsData: existing.srsData || term.srsData,
        alreadyKnown: Boolean(existing.alreadyKnown || term.alreadyKnown),
        linkedTopicIds: Array.from(new Set([
          ...(existing.linkedTopicIds || []),
          ...(term.linkedTopicIds || [])
        ]))
      },
      inMasterPool: existingEntry.inMasterPool || termInMaster
    });
  }

  for (const { term: t, inMasterPool } of canonicalTerms.values()) {
    if (inMasterPool && !t.alreadyKnown) {
      masterTargetTotalCount += 1;
    }
    if (!t.srsData) {
      if (t.alreadyKnown === true) {
        excludedAlreadyKnownCount += 1;
        continue;
      }
      if (inMasterPool) {
        masterTargetUnstudiedCount += 1;
      }
      // When strict Master Target Pool is enabled, Daily Plan's New Terms draw ONLY from the user's Master Target List
      if (isStrictMasterPool && !inMasterPool) {
        continue;
      }
      newBuckets[resolveTermVocabCategory(t)].push(t);
    } else if (!t.alreadyKnown) {
      learnedCandidates.push(t);
    }
  }

  const getTopicRelevance = (t: DictionaryTerm): number => {
    if (selectedTopicIds.size === 0) return 0;
    const explicit = (t.linkedTopicIds || []).some((id) => selectedTopicIds.has(id));
    if (topicTermScores && topicTermScores.has(t.id)) {
      return topicTermScores.get(t.id)!;
    }
    return computeTopicTermRelevanceScore(t, explicit, false, 1);
  };

  for (const cat of VOCABULARY_CATEGORIES) {
    newBuckets[cat].sort((a, b) => {
      const aRank = priorityRankMap.get(a.id);
      const bRank = priorityRankMap.get(b.id);
      const aPrio = aRank !== undefined;
      const bPrio = bRank !== undefined;
      if (aPrio !== bPrio) return aPrio ? -1 : 1;
      if (aPrio && bPrio && aRank !== bRank) return aRank - bRank;

      if (selectedTopicIds.size > 0) {
        const relDiff = getTopicRelevance(b) - getTopicRelevance(a);
        if (relDiff !== 0) return relDiff;
      }

      if (Boolean(a.favorite) !== Boolean(b.favorite)) return a.favorite ? -1 : 1;

      const aCleanLower = (a.term || '').trim().toLowerCase();
      const bCleanLower = (b.term || '').trim().toLowerCase();
      const aBroad = !a.id.startsWith('ge-') && !a.id.startsWith('ga-') && !BROAD_BASIC_VOCAB_WORDS.has(aCleanLower) ? 1 : 0;
      const bBroad = !b.id.startsWith('ge-') && !b.id.startsWith('ga-') && !BROAD_BASIC_VOCAB_WORDS.has(bCleanLower) ? 1 : 0;
      if (aBroad !== bBroad) return bBroad - aBroad;

      const aHasDef = a.definitionAr?.trim() || a.definitionEn?.trim() ? 1 : 0;
      const bHasDef = b.definitionAr?.trim() || b.definitionEn?.trim() ? 1 : 0;
      if (aHasDef !== bHasDef) return bHasDef - aHasDef;

      const aRich = (a.definitionEn ? 1 : 0) + (a.examples?.length ? 1 : 0);
      const bRich = (b.definitionEn ? 1 : 0) + (b.examples?.length ? 1 : 0);
      return bRich - aRich;
    });
  }

  // 1. Build proportionally distributed New-Learning Queue (0 on Day 7 review-only)
  const effectiveNewQuota = workloadControl.effectiveNewQuota;
  const targetWeights: VocabularyCategoryWeights = filterCategory
    ? {
        Medical: filterCategory === 'Medical' ? 100 : 0,
        General: filterCategory === 'General' ? 100 : 0,
      }
    : syncedPlan.categoryWeights;

  const targetShares = allocateProportionalTargets(effectiveNewQuota, targetWeights);
  const chosenNewIds = new Set<string>();
  const allocatedByCat: Record<VocabularyCategory, DictionaryTerm[]> = {
    Medical: [],
    General: [],
  };

  // Legacy boost Pass 0 (only when NOT in strict balanced Master Pool mode)
  if (!isStrictMasterPool && effectiveNewQuota > 0 && priorityTermOrder.length > 0) {
    const unstudiedById = new Map<string, { term: DictionaryTerm; cat: VocabularyCategory }>();
    for (const cat of VOCABULARY_CATEGORIES) {
      for (const term of newBuckets[cat]) {
        unstudiedById.set(term.id, { term, cat });
      }
    }
    for (const prioId of priorityTermOrder) {
      if (chosenNewIds.size >= effectiveNewQuota) break;
      const found = unstudiedById.get(prioId);
      if (!found || chosenNewIds.has(found.term.id)) continue;
      chosenNewIds.add(found.term.id);
      allocatedByCat[found.cat].push(found.term);
    }
  }

  const isStrongTopicTerm = (t: DictionaryTerm): boolean => {
    if (selectedTopicIds.size === 0) return true;
    if ((t.linkedTopicIds || []).some((id) => selectedTopicIds.has(id))) return true;
    return getTopicRelevance(t) >= 200;
  };
  const hasStrongCorePool =
    selectedTopicIds.size > 0 &&
    !filterCategory &&
    VOCABULARY_CATEGORIES.reduce(
      (sum, cat) => sum + newBuckets[cat].filter(isStrongTopicTerm).length,
      0
    ) >= Math.min(effectiveNewQuota, 5);

  // Pass 1: Satisfy proportional category targets according to user's categoryWeights
  const remainingAfterPriority = Math.max(0, effectiveNewQuota - chosenNewIds.size);
  if (remainingAfterPriority > 0) {
    const rawDeficits: Record<VocabularyCategory, number> = {
      Medical: Math.max(0, targetShares.Medical - allocatedByCat.Medical.length),
      General: Math.max(0, targetShares.General - allocatedByCat.General.length),
    };
    const totalDeficit = VOCABULARY_CATEGORIES.reduce((sum, cat) => sum + rawDeficits[cat], 0);
    const pass1Targets =
      totalDeficit <= remainingAfterPriority
        ? rawDeficits
        : allocateProportionalTargets(remainingAfterPriority, rawDeficits);

    for (const cat of VOCABULARY_CATEGORIES) {
      let need = pass1Targets[cat];
      if (need <= 0) continue;
      for (const candidate of newBuckets[cat]) {
        if (need <= 0) break;
        if (hasStrongCorePool && !isStrongTopicTerm(candidate)) continue;
        if (!chosenNewIds.has(candidate.id)) {
          chosenNewIds.add(candidate.id);
          allocatedByCat[cat].push(candidate);
          need -= 1;
        }
      }
    }
  }

  // Pass 2: Adaptively redistribute any unfilled slots within the available pool (never outside Master Pool when strict)
  const orderedCats = [...VOCABULARY_CATEGORIES].sort(
    (a, b) => (targetWeights[b] || 0) - (targetWeights[a] || 0)
  );
  const redistributePass = (strongOnly: boolean) => {
    let unfilled = Math.max(0, effectiveNewQuota - chosenNewIds.size);
    if (unfilled <= 0) return;
    const cursors: Record<VocabularyCategory, number> = {
      Medical: 0,
      General: 0,
    };
    let progressed = true;
    while (unfilled > 0 && progressed) {
      progressed = false;
      for (const cat of orderedCats) {
        if (unfilled <= 0) break;
        const pool = newBuckets[cat];
        while (cursors[cat] < pool.length) {
          const candidate = pool[cursors[cat]];
          cursors[cat] += 1;
          if (strongOnly && !isStrongTopicTerm(candidate)) continue;
          if (!chosenNewIds.has(candidate.id)) {
            chosenNewIds.add(candidate.id);
            allocatedByCat[cat].push(candidate);
            unfilled -= 1;
            progressed = true;
            break;
          }
        }
      }
    }
  };
  if (hasStrongCorePool) {
    redistributePass(true);
  }
  redistributePass(false);

  // Interleave allocated new terms evenly across categories
  const interleavedNew: DictionaryTerm[] = [];
  const maxBucketLen = Math.max(
    ...VOCABULARY_CATEGORIES.map((c) => allocatedByCat[c].length),
    0
  );
  for (let row = 0; row < maxBucketLen; row += 1) {
    for (const cat of VOCABULARY_CATEGORIES) {
      if (row < allocatedByCat[cat].length) {
        interleavedNew.push(allocatedByCat[cat][row]);
      }
    }
  }
  const newTerms =
    !isStrictMasterPool && priorityTermSet.size > 0
      ? [
          ...interleavedNew
            .filter((t) => priorityTermSet.has(t.id))
            .sort((a, b) => (priorityRankMap.get(a.id) ?? 0) - (priorityRankMap.get(b.id) ?? 0)),
          ...interleavedNew.filter((t) => !priorityTermSet.has(t.id))
        ]
      : interleavedNew;

  const categoryBreakdown = {} as Record<VocabularyCategory, CategoryAllocationSummary>;
  for (const cat of VOCABULARY_CATEGORIES) {
    const targetCount = targetShares[cat];
    const availableCount = newBuckets[cat].length;
    const allocatedCount = allocatedByCat[cat].length;
    categoryBreakdown[cat] = {
      category: cat,
      weight: targetWeights[cat] || 0,
      targetCount,
      availableCount,
      allocatedCount,
      shortfallCount: Math.max(0, targetCount - allocatedCount)
    };
  }

  // 2. Build Prioritized Review Queue & Accurate Due-Now / Next-Scheduled Timers
  const prioritizedLearned = sortTermsByAdaptivePriority(learnedCandidates, now);
  const dueNowReviewTerms = prioritizedLearned.filter((t) => (t.srsData?.nextReviewAt ?? 0) <= now);
  let nextReviewDueAt: number | null = null;
  let scheduledLaterReviewCount = 0;
  for (const t of learnedCandidates) {
    const nextAt = t.srsData?.nextReviewAt ?? 0;
    if (nextAt > now) {
      scheduledLaterReviewCount += 1;
      if (nextReviewDueAt === null || nextAt < nextReviewDueAt) {
        nextReviewDueAt = nextAt;
      }
    }
  }
  const reviewTerms = prioritizedLearned.slice(0, workloadControl.remainingReviewQuota);

  // 3. Interleave Review & New Terms (front-load highest priority overdue/failed items first)
  const reviewQueueItems: StudyQueueItem[] = reviewTerms.map((t) => ({
    key: makeStudyItemKey('term', t.id),
    kind: 'term',
    id: t.id
  }));
  const newQueueItems: StudyQueueItem[] = newTerms.map((t) => ({
    key: makeStudyItemKey('term', t.id),
    kind: 'term',
    id: t.id
  }));

  const frontUrgentReviewsCount = Math.min(
    reviewQueueItems.length,
    Math.max(5, Math.min(15, Math.ceil(reviewQueueItems.length * 0.2)))
  );
  const frontReviews = reviewQueueItems.slice(0, frontUrgentReviewsCount);
  const restReviews = reviewQueueItems.slice(frontUrgentReviewsCount);
  const queue =
    newQueueItems.length === 0
      ? reviewQueueItems
      : [...frontReviews, ...interleaveStudyItems(restReviews, newQueueItems)];

  return {
    dateKey,
    isReviewOnlyDay: workloadControl.isReviewOnlyDay,
    cycleDayIndex: syncedPlan.weeklyCycle.currentDayIndex,
    completedCyclesCount: syncedPlan.weeklyCycle.completedCyclesCount,
    totalStudyDays: syncedPlan.weeklyCycle.totalStudyDays,
    newTerms,
    reviewTerms,
    dueNowReviewTerms,
    dueNowCount: dueNowReviewTerms.length,
    scheduledLaterReviewCount,
    nextReviewDueAt,
    msUntilNextDayReset: getMsUntilLocalMidnight(now),
    queue,
    requestedNewTarget: workloadControl.requestedNewTarget,
    effectiveNewQuota,
    allocatedNewCount: newTerms.length,
    newShortfallCount: Math.max(0, effectiveNewQuota - newTerms.length),
    requestedReviewTarget: workloadControl.remainingReviewQuota,
    allocatedReviewCount: reviewTerms.length,
    reviewShortfallCount: Math.max(0, workloadControl.remainingReviewQuota - reviewTerms.length),
    excludedAlreadyKnownCount,
    masterTargetTotalCount: isStrictMasterPool ? masterTargetTotalCount : priorityTermSet.size,
    masterTargetUnstudiedCount: isStrictMasterPool ? masterTargetUnstudiedCount : priorityTermSet.size,
    isStrictMasterPool,
    categoryBreakdown,
    workloadControl
  };
}

export interface TopicSentenceExample {
  en: string;
  ar: string;
  topicId: string;
  topicTitleEn: string;
  topicTitleAr: string;
}

function splitEnglishIntoSentences(text: string): string[] {
  return (text || '')
    .replace(/\s+/g, ' ')
    .split(/(?<=[.!?])\s+(?=[A-Z0-9])|\n+/)
    .map((part) => part.trim())
    .filter((part) => part.length >= 16 && part.length <= 280);
}

/**
 * Automatically extracts up to `maxCount` (default 2) contextual sentences from study topics
 * where the given term appears, preferring distinct topics when the term occurs in multiple places.
 */
export function extractTopicExampleSentencesForTerm(
  term: DictionaryTerm | null | undefined,
  topics: TopicArticle[] = [],
  maxCount = 2
): TopicSentenceExample[] {
  if (!term || !term.term?.trim() || !Array.isArray(topics) || topics.length === 0 || maxCount <= 0) {
    return [];
  }
  const cleanTerm = term.term.trim();
  const escaped = escapeRegexLiteral(cleanTerm);
  const isSingleWord = !/\s/.test(cleanTerm);
  const matcher = isSingleWord
    ? new RegExp(`\\b${escaped}(?:s|es|ed|ing)?\\b`, 'i')
    : new RegExp(`\\b${escaped}\\b`, 'i');

  const candidates: TopicSentenceExample[] = [];
  const seenEn = new Set<string>();

  for (const topic of topics) {
    const titleEn = (topic.titleEn || topic.titleAr || '').trim();
    const titleAr = (topic.titleAr || topic.titleEn || '').trim();
    const sections = Array.isArray(topic.sections) ? topic.sections : [];

    for (const sec of sections) {
      const blocks = Array.isArray(sec.contentBlocks) ? sec.contentBlocks : [];
      for (const blk of blocks) {
        const textEn = (blk.text || '').trim();
        if (!textEn || !matcher.test(textEn)) continue;
        const textAr = (blk.textAr || '').trim();
        const enSents = splitEnglishIntoSentences(textEn);
        const arSents = textAr
          ? textAr.split(/(?<=[.!?؟])\s+|\n+/).map((x) => x.trim()).filter(Boolean)
          : [];

        for (let i = 0; i < enSents.length; i++) {
          const sentEn = enSents[i];
          if (!matcher.test(sentEn)) continue;
          const norm = sentEn.toLowerCase();
          if (seenEn.has(norm)) continue;
          seenEn.add(norm);
          const matchedAr = arSents.length === enSents.length ? arSents[i] : (arSents.length === 1 ? arSents[0] : '');
          candidates.push({
            en: sentEn,
            ar: matchedAr,
            topicId: topic.id,
            topicTitleEn: titleEn,
            topicTitleAr: titleAr
          });
          if (candidates.length >= 12) break;
        }
        if (candidates.length >= 12) break;
      }
      if (candidates.length >= 12) break;
    }
    if (candidates.length >= 12) break;
  }

  if (candidates.length <= maxCount) return candidates;

  const picked: TopicSentenceExample[] = [];
  const usedTopics = new Set<string>();
  const sorted = [...candidates].sort((a, b) => Math.abs(a.en.length - 110) - Math.abs(b.en.length - 110));

  for (const cand of sorted) {
    if (usedTopics.has(cand.topicId)) continue;
    usedTopics.add(cand.topicId);
    picked.push(cand);
    if (picked.length >= maxCount) return picked;
  }
  for (const cand of sorted) {
    if (picked.includes(cand)) continue;
    picked.push(cand);
    if (picked.length >= maxCount) return picked;
  }
  return picked;
}
