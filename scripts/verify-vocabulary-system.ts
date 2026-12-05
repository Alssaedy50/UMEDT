import { DictionaryTerm, VocabularyStudyPlanState } from '../src/types/lexicon';
import {
  buildUnifiedVocabularyDailyPlanQueue,
  computeNextSm2Rated,
  computeTermSrsPriorityScore,
  computeWorkloadControlDecision,
  recordVocabularyPlanActivity,
  sortTermsByAdaptivePriority,
  syncWeeklyCycleForDate,
  VOCABULARY_CATEGORIES
} from '../src/utils/studyStudioEngine';
import { mergeMatchedTermRecord } from '../src/utils/termIdentity';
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

// Proportional allocation, uniqueness and shortage reporting.
{
  const terms: DictionaryTerm[] = [
    ...Array.from({ length: 12 }, (_, i) => makeTerm(`med-${i}`, `CardioTerm${i}`, 'Medical')),
    ...Array.from({ length: 8 }, (_, i) => makeTerm(`gen-${i}`, `GeneralTerm${i}`, 'General')),
    ...Array.from({ length: 6 }, (_, i) => makeTerm(`aca-${i}`, `AcademicTerm${i}`, 'Academic')),
    ...Array.from({ length: 6 }, (_, i) => makeTerm(`sci-${i}`, `ScienceTerm${i}`, 'Scientific'))
  ];
  const plan: VocabularyStudyPlanState = {
    ...createDefaultVocabularyPlan('2026-12-04'),
    dailyNewTarget: 20,
    categoryWeights: { Medical: 50, General: 20, Academic: 15, Scientific: 15 }
  };
  const result = buildUnifiedVocabularyDailyPlanQueue({ terms, plan, dateKey: '2026-12-04' });
  assert(result.allocatedNewCount === 20, 'daily target should allocate 20 terms');
  assert(result.categoryBreakdown.Medical.allocatedCount === 10, 'Medical share should be 50%');
  assert(result.categoryBreakdown.General.allocatedCount === 4, 'General share should be 20%');
  assert(result.categoryBreakdown.Academic.allocatedCount === 3, 'Academic share should be 15%');
  assert(result.categoryBreakdown.Scientific.allocatedCount === 3, 'Scientific share should be 15%');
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
  const mergedPlan = mergeVocabularyPlanState(local, incoming, true);
  assert(mergedPlan.dailyReviewTarget >= 80, 'merged review target must remain at least 80');
  assert(VOCABULARY_CATEGORIES.every((cat) => typeof mergedPlan.categoryWeights[cat] === 'number'), 'all four category weights must survive merge');
}

console.log('[PASS] Unified Vocabulary Learning System tests passed');
