import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  UnifiedQuizQuestion,
  VocabularyStudyPlanState
} from '../src/types/lexicon';
import {
  buildDynamicStudyQueue,
  buildTermContextSentenceMap,
  buildUnifiedVocabularyDailyPlanQueue,
  computeNextSm2Rated,
  computeTermSrsPriorityScore,
  computeWorkloadControlDecision,
  formatNextIntervalAr,
  maskTermInSentence,
  recordVocabularyPlanActivity,
  resolveContextSentenceForTerm,
  resolveTermVocabCategory,
  resolveTopicMatchedTermIds,
  resolveTopicMatchedTermScores,
  sortTermsByAdaptivePriority,
  syncWeeklyCycleForDate,
  VOCABULARY_CATEGORIES,
  extractTopicExampleSentencesForTerm
} from '../src/utils/studyStudioEngine';
import { deriveCompoundTermMorphology } from '../src/engine/hybridTranslator';
import { extractAllTopicMatchesFromText } from '../src/engine/knowledgeLinker';
import {
  computeStudySheetScale,
  MAX_STUDY_SHEET_CANVAS_PX
} from '../src/utils/studySheetImageExporter';
import { mergeMatchedTermRecord, normalizeMedicalTermKey } from '../src/utils/termIdentity';
import { asVocabularyCategory, normalizeDictionaryTerm, normalizeImportDictionaryTerm } from '../src/services/aiUniversalImportService';
import {
  createDefaultVocabularyPlan,
  mergeVocabularyPlanState,
  normalizeVocabularyPlanState
} from '../src/services/storageService';

function assert(condition: boolean, message: string): void {
  if (!condition) throw new Error(`Unified Vocabulary System test failed: ${message}`);
}

const DAY_MS = 24 * 60 * 60 * 1000;
function makeTerm(
  id: string,
  term: string,
  vocabCategory: DictionaryTerm['vocabCategory'],
  overrides: Partial<DictionaryTerm> = {}
): DictionaryTerm {
  return {
    id,
    term,
    termNormalized: term.toLowerCase(),
    translation: `ترجمة ${term}`,
    phonetic: `/${term.toLowerCase()}/`,
    pos: 'noun',
    category: vocabCategory === 'Medical' ? 'Medical' : 'General',
    vocabCategory,
    specialty: vocabCategory === 'Medical' ? 'Cardiology' : undefined,
    umdCode: `UMD-${id.toUpperCase()}`,
    keepEnglish: true,
    favorite: false,
    collections: [],
    ingestedAt: '2026-12-01',
    definitionAr: `تعريف ${term}`,
    definitionEn: `Definition of ${term}`,
    examples: [],
    relations: { synonyms: [], broader: [], related: [] },
    ...overrides
  };
}

// Import normalization: legacy categories migrate consistently and long clinical terms survive.
{
  assert(asVocabularyCategory('AI') === 'General', 'legacy AI category must migrate to General');
  assert(asVocabularyCategory('Programming') === 'General', 'legacy Programming category must migrate to General');
  assert(asVocabularyCategory('Academic') === 'General', 'legacy Academic category must migrate to General');
  const clinicalPhrase = normalizeDictionaryTerm({
    id: 'clinical-phrase',
    term: 'Acute respiratory distress syndrome',
    translation: 'متلازمة الضائقة التنفسية الحادة',
    category: 'Medical'
  }, 0);
  assert(clinicalPhrase?.term === 'Acute respiratory distress syndrome', 'multiword clinical terms must not be silently rejected');
  const legacyAiTerm = normalizeDictionaryTerm({
    id: 'legacy-ai',
    term: 'Neural Network',
    translation: 'شبكة عصبية',
    category: 'AI'
  }, 1);
  assert(legacyAiTerm?.vocabCategory === 'General', 'legacy AI term imports must use canonical General category');
}

// Proportional allocation, uniqueness and shortage reporting.
{
  const terms: DictionaryTerm[] = [
    ...Array.from({ length: 12 }, (_, i) => makeTerm(`med-${i}`, `CardioTerm${i}`, 'Medical')),
    ...Array.from({ length: 8 }, (_, i) => makeTerm(`gen-${i}`, `GeneralTerm${i}`, 'General')),
    ...Array.from({ length: 12 }, (_, i) => makeTerm(`gen2-${i}`, `GeneralExtra${i}`, 'General'))
  ];
  const plan: VocabularyStudyPlanState = {
    ...createDefaultVocabularyPlan('2026-12-04'),
    dailyNewTarget: 20,
    categoryWeights: { Medical: 50, General: 50 }
  };
  const result = buildUnifiedVocabularyDailyPlanQueue({ terms, plan, dateKey: '2026-12-04' });
  assert(result.allocatedNewCount === 20, 'daily target should allocate 20 terms');
  assert(result.categoryBreakdown.Medical.allocatedCount === 10, 'Medical share should be 50%');
  assert(result.categoryBreakdown.General.allocatedCount === 10, 'General share should be 50%');
  assert(new Set(result.newTerms.map((t) => t.id)).size === result.newTerms.length, 'new queue must be unique');

  const scarce = buildUnifiedVocabularyDailyPlanQueue({
    terms: terms.slice(0, 5), plan, dateKey: '2026-12-04'
  });
  assert(scarce.allocatedNewCount === 5 && scarce.newShortfallCount === 15, 'shortage must be reported without duplicates');
}

// Already-known terms are excluded, but are not silently marked mastered.
{
  const known = makeTerm('known-1', 'Tachycardia', 'Medical', { alreadyKnown: true });
  const fresh = makeTerm('fresh-1', 'Bradycardia', 'Medical');
  const result = buildUnifiedVocabularyDailyPlanQueue({
    terms: [known, fresh],
    plan: { ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 10 },
    dateKey: '2026-12-04'
  });
  assert(result.excludedAlreadyKnownCount === 1, 'known term should be counted as excluded');
  assert(!result.queue.some((item) => item.id === known.id), 'known term must not enter the queue');
  assert(known.srsData === undefined, 'known status must not fabricate SRS mastery');
  assert(result.newTerms.some((t) => t.id === fresh.id), 'fresh term must remain learnable');
}

// Topic-scoped learning, multi-topic union, and canonical deduplication.
{
  const topicA = makeTerm('topic-a-1', 'Atherosclerosis', 'Medical', { linkedTopicIds: ['topic-a'] });
  const sharedA = makeTerm('shared-a', 'Endothelium', 'Medical', { linkedTopicIds: ['topic-a'] });
  const topicB = makeTerm('topic-b-1', 'Vasculitis', 'Medical', { linkedTopicIds: ['topic-b'] });
  const sharedDuplicate = makeTerm('shared-b', ' endothelium ', 'Medical', { linkedTopicIds: ['topic-b'] });
  const unrelated = makeTerm('unlinked', 'Myocardium', 'Medical');
  const plan = { ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 20 };

  const onlyA = buildUnifiedVocabularyDailyPlanQueue({
    terms: [topicA, sharedA, topicB, unrelated],
    plan,
    selectedTopicIds: ['topic-a'],
    dateKey: '2026-12-04'
  });
  assert(onlyA.newTerms.some((t) => t.id === topicA.id), 'one selected topic must include its linked terms');
  assert(onlyA.newTerms.some((t) => t.id === sharedA.id), 'one selected topic must include every linked term');
  assert(!onlyA.queue.some((item) => item.id === topicB.id), 'one selected topic must exclude other-topic terms');
  assert(!onlyA.queue.some((item) => item.id === unrelated.id), 'topic scope must exclude unlinked terms by default');

  const both = buildUnifiedVocabularyDailyPlanQueue({
    terms: [topicA, sharedA, topicB, sharedDuplicate, unrelated],
    plan,
    selectedTopicIds: ['topic-a', 'topic-b'],
    dateKey: '2026-12-04'
  });
  const canonicalShared = both.newTerms.filter((t) => normalizeMedicalTermKey(t.term) === 'endothelium');
  assert(canonicalShared.length === 1, 'multi-topic union must deduplicate canonical terms, not only IDs');
  assert(both.newTerms.some((t) => t.id === topicA.id) && both.newTerms.some((t) => t.id === topicB.id), 'multiple topics must form a union');
  assert(!both.newTerms.some((t) => t.id === unrelated.id), 'unlinked terms must stay out of selected topic scope');

  const reviewA = makeTerm('review-a', 'Cardiac output', 'Medical', {
    linkedTopicIds: ['topic-a'],
    srsData: { interval: 2, easeFactor: 2.2, repetitions: 1, nextReviewAt: Date.now() - DAY_MS }
  });
  const reviewB = makeTerm('review-b', 'Stroke volume', 'Medical', {
    linkedTopicIds: ['topic-b'],
    srsData: { interval: 2, easeFactor: 2.2, repetitions: 1, nextReviewAt: Date.now() - DAY_MS }
  });
  const scopedReviews = buildUnifiedVocabularyDailyPlanQueue({
    terms: [reviewA, reviewB],
    plan,
    selectedTopicIds: ['topic-a'],
    now: Date.now(),
    dateKey: '2026-12-04'
  });
  assert(scopedReviews.reviewTerms.some((t) => t.id === reviewA.id), 'topic scope must include linked review terms');
  assert(!scopedReviews.reviewTerms.some((t) => t.id === reviewB.id), 'topic scope must exclude unrelated review terms');

  const duplicateLearned = makeTerm('duplicate-learned', 'Shared Concept', 'Medical', {
    linkedTopicIds: ['topic-b'],
    srsData: { interval: 3, easeFactor: 2.4, repetitions: 2, nextReviewAt: Date.now() - DAY_MS }
  });
  const duplicateFresh = makeTerm('duplicate-fresh', 'shared concept', 'Medical', {
    linkedTopicIds: ['topic-a']
  });
  const mergedDuplicate = buildUnifiedVocabularyDailyPlanQueue({
    terms: [duplicateFresh, duplicateLearned],
    plan,
    selectedTopicIds: ['topic-a', 'topic-b'],
    now: Date.now(),
    dateKey: '2026-12-04'
  });
  assert(mergedDuplicate.reviewTerms.some((t) => t.id === duplicateLearned.id), 'canonical deduplication must preserve an existing SRS record');

  const allSources = buildUnifiedVocabularyDailyPlanQueue({
    terms: [topicA, topicB, unrelated],
    plan,
    selectedTopicIds: [],
    dateKey: '2026-12-04'
  });
  assert(allSources.newTerms.length === 3, 'empty topic selection must preserve all-library behavior');
}

// Adaptive review priority and anti-backlog throttling.
{
  const now = Date.now();
  const failed = makeTerm('failed', 'Pericarditis', 'Medical', {
    studyCount: 3,
    srsData: { interval: 1, easeFactor: 1.9, repetitions: 0, nextReviewAt: now - 2 * DAY_MS }
  });
  const overdue = makeTerm('overdue', 'Myocarditis', 'Medical', {
    studyCount: 4,
    srsData: { interval: 4, easeFactor: 2.3, repetitions: 2, nextReviewAt: now - 3 * DAY_MS }
  });
  const future = makeTerm('future', 'Endocarditis', 'Medical', {
    studyCount: 5,
    srsData: { interval: 14, easeFactor: 2.6, repetitions: 4, nextReviewAt: now + 10 * DAY_MS }
  });
  const sorted = sortTermsByAdaptivePriority([future, overdue, failed], now);
  assert(sorted[0].id === 'failed' && sorted[1].id === 'overdue', 'failed and overdue items must lead review');
  assert(computeTermSrsPriorityScore(failed, now) > computeTermSrsPriorityScore(overdue, now), 'failed item must have higher priority');
  const first = computeNextSm2Rated(undefined, 'mastered');
  const second = computeNextSm2Rated(first, 'mastered');
  assert(second.repetitions === 2 && second.interval > first.interval, 'successful recall should extend interval');
  const lapse = computeNextSm2Rated(second, 'again', { studyCount: 2 });
  assert(lapse.repetitions === 0 && lapse.easeFactor < second.easeFactor, 'failed recall should reset repetitions and lower ease');

  const backlog = Array.from({ length: 125 }, (_, i) => makeTerm(`due-${i}`, `DueTerm${i}`, 'Medical', {
    srsData: { interval: 2, easeFactor: 2.2, repetitions: 1, nextReviewAt: now - DAY_MS }
  }));
  const plan = { ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 20, dailyReviewTarget: 80 };
  const decision = computeWorkloadControlDecision({ terms: backlog, plan, now, dateKey: '2026-12-04' });
  assert(decision.pacingStatus === 'throttled-backlog', 'heavy review backlog should throttle new terms');
  assert(decision.effectiveNewQuota < plan.dailyNewTarget, 'throttling should reduce the new-term quota');
}

// Six learning days, Day 7 review-only, then rollover without losing lifetime progress.
{
  let plan = createDefaultVocabularyPlan('2026-12-01');
  for (const dateKey of ['2026-12-01', '2026-12-02', '2026-12-03', '2026-12-04', '2026-12-05', '2026-12-06']) {
    plan = recordVocabularyPlanActivity(plan, { kind: 'new', category: 'Medical', dateKey });
  }
  const day7 = syncWeeklyCycleForDate(plan, '2026-12-07');
  assert(day7.weeklyCycle.currentDayIndex === 7, 'seventh day must be review-only');
  const now = Date.now();
  const learned = makeTerm('learned', 'Atherosclerosis', 'Medical', {
    srsData: { interval: 3, easeFactor: 2.4, repetitions: 2, nextReviewAt: now - DAY_MS }
  });
  const unstudied = makeTerm('new', 'Arteriosclerosis', 'Medical');
  const result = buildUnifiedVocabularyDailyPlanQueue({ terms: [learned, unstudied], plan: day7, now, dateKey: '2026-12-07' });
  assert(result.isReviewOnlyDay && result.effectiveNewQuota === 0 && result.newTerms.length === 0, 'Day 7 must not add new terms');
  assert(result.reviewTerms.length === 1, 'Day 7 must retain review work');
  const afterReview = recordVocabularyPlanActivity(day7, { kind: 'review', category: 'Medical', dateKey: '2026-12-07' });
  const next = syncWeeklyCycleForDate(afterReview, '2026-12-08');
  assert(next.weeklyCycle.currentDayIndex === 1, 'cycle should roll to Day 1');
  assert(next.weeklyCycle.completedCyclesCount === 1 && next.weeklyCycle.totalStudyDays === 7, 'lifetime progress must not reset');
}

// Import/merge and cloud-sync metadata preservation.
{
  const existing = makeTerm('cardio-1', 'Ischemia', 'Medical', {
    specialty: 'Cardiology',
    pos: 'noun',
    umdCode: 'UMD-CV-001',
    alreadyKnown: true,
    srsData: { interval: 6, easeFactor: 2.5, repetitions: 2, nextReviewAt: Date.now() + 6 * DAY_MS }
  });
  const sparse = { ...existing, id: 'incoming-id', vocabCategory: undefined, specialty: '', pos: '', umdCode: '', alreadyKnown: undefined, srsData: undefined, definitionEn: 'Updated definition' };
  const merged = mergeMatchedTermRecord(existing, sparse, 'merge');
  assert(merged.id === existing.id, 'merge must preserve canonical term ID');
  assert(merged.vocabCategory === 'Medical' && merged.specialty === 'Cardiology', 'merge must preserve vocabulary classification');
  assert(merged.pos === 'noun' && merged.umdCode === 'UMD-CV-001', 'merge must preserve POS and UMD code');
  assert(merged.alreadyKnown === true && merged.srsData?.repetitions === 2, 'merge must preserve known status and SRS progress');

  const local = normalizeVocabularyPlanState({ ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 30, dailyReviewTarget: 100 });
  const incoming = normalizeVocabularyPlanState({ ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 20, dailyReviewTarget: 40 });
  assert(incoming.dailyReviewTarget >= 80, 'review target must be clamped to 80');
  const scopedLocal = normalizeVocabularyPlanState({
    ...local,
    selectedTopicIds: ['topic-a', 'topic-a', '', 'topic-b']
  });
  assert(
    scopedLocal.selectedTopicIds?.length === 2 &&
      scopedLocal.selectedTopicIds[0] === 'topic-a' &&
      scopedLocal.selectedTopicIds[1] === 'topic-b',
    'topic source preferences must be normalized and deduplicated'
  );
  const scopedRemote = normalizeVocabularyPlanState({
    ...incoming,
    selectedTopicIds: ['topic-remote']
  });
  const preserveLocalScope = mergeVocabularyPlanState(scopedLocal, scopedRemote, true);
  const acceptRemoteScope = mergeVocabularyPlanState(scopedLocal, scopedRemote, false);
  assert(preserveLocalScope.selectedTopicIds?.[0] === 'topic-a', 'cloud merge must preserve current personal source scope when requested');
  assert(acceptRemoteScope.selectedTopicIds?.[0] === 'topic-remote', 'cloud merge must accept incoming source scope when requested');
  const mergedPlan = mergeVocabularyPlanState(local, incoming, true);
  assert(mergedPlan.dailyReviewTarget >= 80, 'merged review target must remain at least 80');
  assert(VOCABULARY_CATEGORIES.every((cat) => typeof mergedPlan.categoryWeights[cat] === 'number'), 'all four category weights must survive merge');
}

// Direct topic term picking, legacy medical classification, category weight balance, and SM-2 timers.
{
  const legacyAneurysm = makeTerm('legacy-aneurysm', 'Aneurysm', undefined, {
    category: 'General',
    specialty: '',
    translation: 'تمدد وعائي (أم الدم)',
    definitionEn: 'Localized abnormal dilation of a blood vessel wall'
  });
  const legacyAthero = makeTerm('legacy-athero', 'Atherosclerosis', undefined, {
    category: 'General',
    specialty: '',
    translation: 'تصلب الشرايين العصيدي',
    definitionEn: 'Build-up of plaques in arterial walls'
  });
  const everydayWord = makeTerm('legacy-everyday', 'Schedule', undefined, {
    category: 'General',
    specialty: '',
    translation: 'جدول زمني',
    definitionEn: 'A plan for carrying out a process or procedure'
  });
  assert(resolveTermVocabCategory(legacyAneurysm) === 'Medical', 'Aneurysm without vocabCategory must resolve to Medical');
  assert(resolveTermVocabCategory(legacyAthero) === 'Medical', 'Atherosclerosis without vocabCategory must resolve to Medical');
  assert(resolveTermVocabCategory(everydayWord) === 'General', 'Ordinary general word must remain General');

  // Direct cross-topic term picking: picked term from topic-b must enter today's target even when topic-a is active
  const tA = makeTerm('pick-a', 'Brachial artery', 'Medical', { linkedTopicIds: ['topic-a'] });
  const tB = makeTerm('pick-b', 'Carotid stenosis', 'Medical', { linkedTopicIds: ['topic-b'] });
  const pickedResult = buildUnifiedVocabularyDailyPlanQueue({
    terms: [tA, tB],
    plan: { ...createDefaultVocabularyPlan('2026-12-04'), dailyNewTarget: 10 },
    selectedTopicIds: ['topic-a'],
    priorityTermIds: [tB.id],
    dateKey: '2026-12-04'
  });
  assert(
    pickedResult.newTerms[0]?.id === tB.id,
    'term picked directly from any topic must enter Today Targeted Daily Terms at the front'
  );

  // Custom category weights (60/20/10/10 of 20 -> 12/4/2/2)
  const mixedPool: DictionaryTerm[] = [
    ...Array.from({ length: 15 }, (_, i) => makeTerm(`m-${i}`, `ClinicalTerm${i}`, 'Medical')),
    ...Array.from({ length: 10 }, (_, i) => makeTerm(`g-${i}`, `CommonWord${i}`, 'General')),
    ...Array.from({ length: 16 }, (_, i) => makeTerm(`g2-${i}`, `GeneralWordExtra${i}`, 'General'))
  ];
  const weightedPlan: VocabularyStudyPlanState = {
    ...createDefaultVocabularyPlan('2026-12-04'),
    dailyNewTarget: 20,
    categoryWeights: { Medical: 60, General: 40 }
  };
  const balanced = buildUnifiedVocabularyDailyPlanQueue({
    terms: mixedPool,
    plan: weightedPlan,
    dateKey: '2026-12-04'
  });
  assert(balanced.categoryBreakdown.Medical.allocatedCount === 12, 'Medical 60% of 20 must allocate 12');
  assert(balanced.categoryBreakdown.General.allocatedCount === 8, 'General 40% of 20 must allocate 8');

  // SM-2 exact timers: first miss = 10m, repeated miss = 5m, due-now vs scheduled-later tracking
  const fixedNow = new Date('2026-12-04T15:00:00').getTime();
  const firstMiss = computeNextSm2Rated(undefined, 'again', { studyCount: 0, now: fixedNow });
  assert(formatNextIntervalAr(firstMiss, 'again', fixedNow) === 'in 10m', 'first miss must schedule in 10m');
  const repeatedMiss = computeNextSm2Rated(firstMiss, 'again', { studyCount: 3, now: fixedNow });
  assert(formatNextIntervalAr(repeatedMiss, 'again', fixedNow) === 'in 5m', 'repeated miss must shorten delay to 5m');

  const dueNowTerm = makeTerm('due-now', 'Arrhythmia', 'Medical', {
    srsData: { interval: 1, easeFactor: 2.3, repetitions: 1, nextReviewAt: fixedNow - 60_000 }
  });
  const soonTerm = makeTerm('due-soon', 'Syncope', 'Medical', {
    srsData: { interval: 1, easeFactor: 2.3, repetitions: 0, nextReviewAt: fixedNow + 5 * 60_000 }
  });
  const timerPlan = buildUnifiedVocabularyDailyPlanQueue({
    terms: [dueNowTerm, soonTerm],
    plan: createDefaultVocabularyPlan('2026-12-04'),
    now: fixedNow,
    dateKey: '2026-12-04'
  });
  assert(timerPlan.dueNowCount === 1 && timerPlan.dueNowReviewTerms[0].id === dueNowTerm.id, 'dueNowReviewTerms must isolate strictly due items');
  assert(timerPlan.scheduledLaterReviewCount === 1, 'scheduledLaterReviewCount must count future scheduled items');
  assert(timerPlan.nextReviewDueAt === fixedNow + 5 * 60_000, 'nextReviewDueAt must point to earliest upcoming review');
  assert(timerPlan.msUntilNextDayReset > 0 && timerPlan.msUntilNextDayReset <= DAY_MS, 'msUntilNextDayReset must report positive remaining day duration');
}

// Topic relevance regression: core clinical topic terms (even without examples) beat base filler words, and HD PNG stays <= 3400px.
{
  const vascularTopic: TopicArticle = {
    id: 'topic-vasc',
    title: 'Vascular Pathology',
    titleEn: 'Vascular Pathology',
    titleAr: 'أمراض الأوعية الدموية',
    category: 'Medical',
    subtitle: 'Atherosclerosis, Aneurysm & Endothelium',
    author: 'UMEDT',
    publishedAt: '2026-12-09',
    readingTimeMinutes: 5,
    favorite: false,
    sections: [
      {
        id: 'sec-1',
        heading: 'Atherosclerosis and Thrombosis',
        headingEn: 'Atherosclerosis and Thrombosis',
        paragraphs: [
          'Atherosclerosis damages the endothelium and can lead to thrombosis, ischemia, and aneurysm formation across arterial walls. In scientific and academic studies at the hospital, a doctor may review about any condition above baseline, accept treatment changes, and measure reduction across several cases instead of simple action.'
        ]
      }
    ],
    images: [],
    links: [],
    attachments: []
  };

  const sampleExamples = [{ en: 'Sample sentence in everyday English.', ar: 'جملة مثال عامة.' }];
  const baseFillers: DictionaryTerm[] = [
    makeTerm('fill-about', 'about', 'General', { examples: sampleExamples }),
    makeTerm('fill-above', 'above', 'General', { examples: sampleExamples }),
    makeTerm('fill-accept', 'accept', 'General', { examples: sampleExamples }),
    makeTerm('fill-across', 'across', 'General', { examples: sampleExamples }),
    makeTerm('fill-action', 'action', 'General', { examples: sampleExamples }),
    makeTerm('fill-instead', 'instead', 'Medical', { examples: sampleExamples }),
    makeTerm('fill-academic', 'academic', 'General', { examples: sampleExamples }),
    makeTerm('fill-scientific', 'scientific', 'General', { examples: sampleExamples }),
    makeTerm('fill-hospital', 'hospital', 'Medical', { examples: sampleExamples }),
    makeTerm('fill-doctor', 'doctor', 'Medical', { examples: sampleExamples }),
    makeTerm('fill-condition', 'condition', 'Medical', { examples: sampleExamples }),
    makeTerm('fill-reduction', 'reduction', 'General', { examples: sampleExamples })
  ];

  const clinicalTopicTerms: DictionaryTerm[] = [
    makeTerm('vasc-1', 'Aneurysm', 'Medical', { examples: [] }),
    makeTerm('vasc-2', 'Atherosclerosis', 'Medical', { examples: [] }),
    makeTerm('vasc-3', 'Endothelium', 'Medical', { examples: [] }),
    makeTerm('vasc-4', 'Thrombosis', 'Medical', { examples: [] }),
    makeTerm('vasc-5', 'Ischemia', 'Medical', { examples: [] })
  ];

  const allTerms = [...baseFillers, ...clinicalTopicTerms];
  const matches = extractAllTopicMatchesFromText(
    vascularTopic.sections[0].paragraphs[0],
    allTerms
  );
  const matchedNames = new Set(matches.map((m) => m.term.toLowerCase()));
  for (const filler of ['about', 'above', 'accept', 'across', 'action', 'instead', 'academic', 'scientific']) {
    assert(!matchedNames.has(filler), `filler word "${filler}" must not be matched by topic discovery`);
  }

  const scoreMap = resolveTopicMatchedTermScores([vascularTopic], allTerms).get('topic-vasc')!;
  const matchedIdsMap = resolveTopicMatchedTermIds([vascularTopic], allTerms).get('topic-vasc')!;
  const plan = { ...createDefaultVocabularyPlan('2026-12-09'), dailyNewTarget: 5 };
  const scoped = buildUnifiedVocabularyDailyPlanQueue({
    terms: allTerms,
    plan,
    selectedTopicIds: ['topic-vasc'],
    resolvedTopicTermIds: matchedIdsMap,
    topicTermScores: scoreMap,
    dateKey: '2026-12-09'
  });
  const top5Names = scoped.newTerms.map((t) => t.term);
  assert(
    ['Aneurysm', 'Atherosclerosis', 'Endothelium', 'Thrombosis', 'Ischemia'].every((name) =>
      top5Names.includes(name)
    ),
    `core Vascular Pathology terms must fill the topic daily queue ahead of base filler words, got: ${top5Names.join(', ')}`
  );

  // Android GPU max texture safety check (strictly under 4096px)
  assert(MAX_STUDY_SHEET_CANVAS_PX <= 3600, 'MAX_STUDY_SHEET_CANVAS_PX must stay safely below Android 4096px texture cap');
  const tallScale = computeStudySheetScale(1080, 2600, 2);
  assert(
    Math.round(2600 * tallScale) <= MAX_STUDY_SHEET_CANVAS_PX &&
      Math.round(1080 * tallScale) <= MAX_STUDY_SHEET_CANVAS_PX,
    'computed export PNG canvas must never exceed MAX_STUDY_SHEET_CANVAS_PX'
  );
}

// Strict Master Target Pool + Category Balance, General Random Recall, Standalone Topic Quizzes & Contextual Sentences
{
  const masterMed = Array.from({ length: 12 }, (_, i) =>
    makeTerm(`mp-med-${i}`, `MasterMed${i}`, 'Medical')
  );
  const masterGen = Array.from({ length: 8 }, (_, i) =>
    makeTerm(`mp-gen-${i}`, `MasterGen${i}`, 'General')
  );
  const masterAca = Array.from({ length: 6 }, (_, i) =>
    makeTerm(`mp-aca-${i}`, `MasterAca${i}`, 'General')
  );
  const masterSci = Array.from({ length: 6 }, (_, i) =>
    makeTerm(`mp-sci-${i}`, `MasterSci${i}`, 'General')
  );
  const unpickedLibrary = Array.from({ length: 15 }, (_, i) =>
    makeTerm(`unpicked-${i}`, `UnpickedWord${i}`, 'Medical')
  );

  const allPool = [...unpickedLibrary, ...masterMed, ...masterGen, ...masterAca, ...masterSci];
  const masterIds = [
    ...masterMed.map((t) => t.id),
    ...masterGen.map((t) => t.id),
    ...masterAca.map((t) => t.id),
    ...masterSci.map((t) => t.id)
  ];

  const strictPlan: VocabularyStudyPlanState = {
    ...createDefaultVocabularyPlan('2026-12-09'),
    dailyNewTarget: 20,
    categoryWeights: { Medical: 50, General: 50 }
  };

  const strictRes = buildUnifiedVocabularyDailyPlanQueue({
    terms: allPool,
    plan: strictPlan,
    selectedTopicIds: [],
    masterTargetTermIds: masterIds,
    dateKey: '2026-12-09'
  });

  const masterIdSet = new Set(masterIds);
  assert(strictRes.isStrictMasterPool === true, 'daily plan must mark strict Master Pool mode');
  assert(strictRes.masterTargetTotalCount === masterIds.length, 'masterTargetTotalCount must track pool size');
  assert(strictRes.newTerms.length === 20, 'daily plan must allocate 20 new terms from the Master Pool');
  assert(
    strictRes.newTerms.every((t) => masterIdSet.has(t.id)),
    'daily plan must strictly select new terms ONLY from Master Target Pool, never unpicked library words'
  );
  assert(
    strictRes.categoryBreakdown.Medical.allocatedCount === 10 &&
      strictRes.categoryBreakdown.General.allocatedCount === 10,
    'strict Master Pool must proportionally distribute daily target across Category Balance percentages'
  );

  const emptyMasterRes = buildUnifiedVocabularyDailyPlanQueue({
    terms: unpickedLibrary,
    plan: strictPlan,
    selectedTopicIds: [],
    masterTargetTermIds: [],
    dateKey: '2026-12-09'
  });
  assert(
    emptyMasterRes.newTerms.length === 0,
    'empty Master Target Pool must yield 0 new terms instead of pulling unpicked filler words'
  );

  // Contextual sentence attachment + cloze masking (replaces standalone Sentences section)
  const linkedSentences: LinkedSentence[] = [
    {
      id: 'sent-vasc-1',
      en: 'Endothelial dysfunction accelerates atherosclerosis in peripheral arteries.',
      ar: 'يسرّع اختلال البطانة الغشائية من تصلب الشرايين المحيطية.',
      category: 'Medical',
      sourceType: 'manual',
      tags: ['vascular'],
      linkedTermIds: ['mp-med-0'],
      favorite: false,
      createdAt: '2026-12-09'
    }
  ];
  const termWithLinkedSent = makeTerm('mp-med-0', 'Atherosclerosis', 'Medical');
  const termWithExample = makeTerm('mp-med-1', 'Thrombosis', 'Medical', {
    examples: [{ en: 'Deep vein thrombosis requires prompt anticoagulation.', ar: 'يتطلب التخثر الوريدي العميق تمييعاً فورياً.' }]
  });
  const ctxMap = buildTermContextSentenceMap(
    [termWithLinkedSent, termWithExample],
    linkedSentences
  );
  const resolvedAthero = resolveContextSentenceForTerm(termWithLinkedSent, ctxMap, linkedSentences);
  const resolvedThrombo = resolveContextSentenceForTerm(termWithExample, ctxMap, linkedSentences);
  assert(
    Boolean(resolvedAthero?.en.includes('atherosclerosis')) &&
      resolvedAthero?.source === 'linked',
    'contextual sentence resolver must match linked sentences onto vocabulary terms'
  );
  assert(
    Boolean(resolvedThrombo?.en.includes('thrombosis')) &&
      resolvedThrombo?.source === 'example',
    'contextual sentence resolver must prioritize term examples when present'
  );
  const masked = maskTermInSentence(resolvedAthero!.en, termWithLinkedSent.term);
  assert(
    masked.includes('______') && !masked.toLowerCase().includes('atherosclerosis'),
    'maskTermInSentence must hide the target term with blanks for active recall clues'
  );

  // Standalone Topic Quizzes vs General Random Recall isolation
  const sampleQuestions: UnifiedQuizQuestion[] = [
    {
      id: 'q-t1',
      topicId: 'topic-1',
      type: 'single_choice',
      questionEn: 'Which vessel carries oxygenated blood from the lungs?',
      options: [
        { key: 'A', textEn: 'Pulmonary vein' },
        { key: 'B', textEn: 'Pulmonary artery' }
      ],
      correctOptionKeys: ['A'],
      explanationEn: 'Pulmonary veins return oxygenated blood from the lungs to the left atrium.',
      linkedTermIds: ['mp-med-0'],
      createdAt: '2026-12-09'
    },
    {
      id: 'q-t2',
      topicId: 'topic-2',
      type: 'true_false',
      questionEn: 'Insulin lowers blood glucose levels.',
      options: [
        { key: 'A', textEn: 'True' },
        { key: 'B', textEn: 'False' }
      ],
      correctOptionKeys: ['A'],
      explanationEn: 'Insulin facilitates cellular uptake of glucose.',
      linkedTermIds: [],
      createdAt: '2026-12-09'
    }
  ];

  const generalRandom = buildDynamicStudyQueue({
    scope: 'all',
    terms: [...masterMed, makeTerm('known-skip', 'KnownSkipWord', 'Medical', { alreadyKnown: true })],
    sentences: linkedSentences,
    topicQuestions: sampleQuestions,
    selectedCategory: 'All',
    selectedSpecialty: 'All',
    selectedCollection: 'All',
    sessionSize: 20,
    selectedTermIds: [],
    selectedSentenceIds: [],
    selectedTopicQuizIds: [],
    selectedTopicIds: [],
    includeFavoriteTerms: true,
    includeFavoriteSentences: false,
    autoIncludeMatchedTopicQuizzes: false,
    maxAutoTopicQuizzes: 0,
    topicQuizSrs: {}
  });
  assert(
    generalRandom.sourceBreakdown.terms === 12 &&
      generalRandom.sourceBreakdown.sentences === 0 &&
      generalRandom.sourceBreakdown.topicQuizzes === 0 &&
      generalRandom.queue.every((q) => q.kind === 'term' && q.id !== 'known-skip'),
    'General Random Recall (all) must yield only un-known vocabulary terms with 0 standalone sentences and 0 topic quizzes'
  );

  const topicQuizOnly = buildDynamicStudyQueue({
    scope: 'topic_quizzes',
    terms: masterMed,
    sentences: linkedSentences,
    topicQuestions: sampleQuestions,
    selectedCategory: 'All',
    selectedSpecialty: 'All',
    selectedCollection: 'All',
    sessionSize: 35,
    selectedTermIds: masterIds,
    selectedSentenceIds: [],
    selectedTopicQuizIds: [],
    selectedTopicIds: ['topic-1'],
    includeFavoriteTerms: true,
    includeFavoriteSentences: false,
    autoIncludeMatchedTopicQuizzes: false,
    maxAutoTopicQuizzes: 0,
    topicQuizSrs: {}
  });
  assert(
    topicQuizOnly.sourceBreakdown.topicQuizzes === 1 &&
      topicQuizOnly.sourceBreakdown.terms === 0 &&
      topicQuizOnly.sourceBreakdown.sentences === 0 &&
      topicQuizOnly.queue[0]?.id === 'q-t1',
    'Topic Quizzes scope must remain standalone and strictly filtered by selected Topic IDs'
  );
}


// Two-category slim contract: General (translation only), Medical (translation + English definition), no phonetic required.
{
  assert(VOCABULARY_CATEGORIES.length === 2, 'VOCABULARY_CATEGORIES must contain only Medical and General');
  const slimGen = normalizeImportDictionaryTerm({
    term: 'Trigger',
    translation: 'يُحفّز، مُسبّب',
    category: 'General'
  }, 0);
  assert(Boolean(slimGen), 'Slim General term without phonetic/definition/examples must be accepted');
  assert(slimGen?.phonetic === '', 'phonetic must remain empty');
  assert(slimGen?.vocabCategory === 'General', 'vocabCategory must be General');

  const slimMed = normalizeImportDictionaryTerm({
    term: 'Pericarditis',
    translation: 'التهاب التامور',
    category: 'Medical',
    definitionEn: 'Inflammation of the pericardial sac surrounding the heart.'
  }, 1);
  assert(Boolean(slimMed), 'Slim Medical term with translation + definitionEn must be accepted');
  assert(slimMed?.vocabCategory === 'Medical', 'vocabCategory must be Medical');

  const badMed = normalizeImportDictionaryTerm({
    term: 'Pericarditis',
    translation: 'التهاب التامور',
    category: 'Medical'
  }, 2);
  assert(badMed === null, 'Medical term missing English definition must be rejected on strict AI import');

  const morph = deriveCompoundTermMorphology('Pericarditis');
  assert(Boolean(morph && morph.parts && morph.parts.length >= 2), 'Compound medical term must auto-decompose into morphological parts');

  const sampleTopics = [
    {
      id: 't1',
      titleEn: 'Pericardial Diseases',
      titleAr: 'أمراض التامور',
      category: 'Medical',
      sections: [{
        id: 's1',
        headingEn: 'Overview',
        headingAr: 'نظرة عامة',
        paragraphs: [],
        contentBlocks: [{
          id: 'b1',
          type: 'paragraph',
          order: 0,
          text: 'Acute pericarditis presents with sharp pleuritic chest pain. Recurrent pericarditis may follow viral infection.',
          textAr: 'يظهر التهاب التامور الحاد بألم صدري حاد. قد يتكرر التهاب التامور بعد العدوى الفيروسية.'
        }]
      }]
    },
    {
      id: 't2',
      titleEn: 'Chest Pain Differential',
      titleAr: 'التشخيص التفريقي لألم الصدر',
      category: 'Medical',
      sections: [{
        id: 's2',
        headingEn: 'Causes',
        headingAr: 'الأسباب',
        paragraphs: [],
        contentBlocks: [{
          id: 'b2',
          type: 'paragraph',
          order: 0,
          text: 'Unlike angina, pericarditis pain improves when leaning forward.',
          textAr: 'على عكس الذبحة، يتحسن ألم التهاب التامور عند الانحناء للأمام.'
        }]
      }]
    },
    {
      id: 't3',
      titleEn: 'ECG Findings',
      titleAr: 'تخطيط القلب',
      category: 'Medical',
      sections: [{
        id: 's3',
        headingEn: 'ST Elevation',
        headingAr: 'ارتفاع ST',
        paragraphs: [],
        contentBlocks: [{
          id: 'b3',
          type: 'paragraph',
          order: 0,
          text: 'Diffuse concave ST elevation is classic in acute pericarditis.',
          textAr: 'ارتفاع ST المقعر المنتشر كلاسيكي في التهاب التامور الحاد.'
        }]
      }]
    }
  ];
  const topicExamples = extractTopicExampleSentencesForTerm(slimMed, sampleTopics as unknown as TopicArticle[], 2);
  assert(topicExamples.length === 2, 'Topic examples must be capped at max 2 sentences');
  assert(topicExamples[0].topicId !== topicExamples[1].topicId, 'Topic examples should prefer distinct topics when available');
}

console.log('[PASS] Unified Vocabulary Learning System tests passed');

