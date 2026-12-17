import React, { useMemo, useState, useEffect, useRef } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  ArrowLeft,
  Volume2,
  RotateCcw,
  Check,
  X,
  HelpCircle,
  Shuffle,
  Star,
  BookOpen,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  SlidersHorizontal,
  GraduationCap,
  MessageSquareQuote,
  ExternalLink,
  CheckCheck,
  ListChecks,
  Play,
  ClipboardCheck,
  Image as ImageIcon,
  Clock,
  Search
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  SpacedRepetitionData,
  TopicArticle,
  UnifiedQuizQuestion,
  VocabularyStudyPlanState
} from '../types/lexicon';
import { normalizeMedicalTermKey } from '../utils/termIdentity';
import {
  loadQuizQuestions,
  loadQuizAttempts,
  evaluateQuizQuestionAnswer
} from '../services/quizEngineService';
import { getLocalMediaRecord } from '../services/mediaStorageService';
import { computeDeterministicFastHashHex } from '../services/cloudLibrarySyncService';
import {
  loadVocabularyPlan,
  saveVocabularyPlan,
  normalizeVocabularyPlanState
} from '../services/storageService';
import {
  MemorizationMode,
  MemorizationScope,
  MemorizationDirection,
  Sm2RatingGrade,
  StudyQueueItem,
  StudyStudioPersistedPrefs,
  VOCABULARY_CATEGORIES,
  loadStudyStudioPrefs,
  saveStudyStudioPrefs,
  computeNextSm2Rated,
  formatNextIntervalAr,
  formatDurationShort,
  getLocalDateKeyFromNow,
  resolveTermVocabCategory,
  buildSmartTermDistractors,
  buildTermContextSentenceMap,
  resolveContextSentenceForTerm,
  maskTermInSentence,
  buildSpellingHint,
  buildDynamicStudyQueue,
  buildUnifiedVocabularyDailyPlanQueue,
  resolveTopicMatchedTermScores,
  sortTermsByTopicRelevance,
  syncWeeklyCycleForDate,
  resolveEffectiveModeForItem,
  getTopicTitleForQuestion,
  shuffleCopy,
  removeTermFromStudyQueue,
  clearMasterTargetStudyQueue
} from '../utils/studyStudioEngine';
import { MobileSafeInput } from './MobileSafeInput';
import { StudySourcePickerModal, PickerTabKey } from './StudySourcePickerModal';
import { TargetedNewTermsModal, TargetedTermsModalTab } from './TargetedNewTermsModal';
import { StudyOptionsModal } from './StudyOptionsModal';
import { StudyTriageSession } from './StudyTriageSession';

export type {
  MemorizationMode,
  MemorizationScope,
  MemorizationDirection,
  Sm2RatingGrade
};
export { computeNextSm2Rated };

interface FlashcardsStudyStudioProps {
  terms: DictionaryTerm[];
  sentences?: LinkedSentence[];
  topics?: TopicArticle[];
  onBack: () => void;
  onTriggerTTS: (text: string, key: string, lang?: string, rate?: number) => void;
  onRecordSm2Review: (
    kind: 'term' | 'sentence',
    id: string,
    updatedSrs: SpacedRepetitionData,
    knewIt: boolean
  ) => void;
  onToggleFavoriteTerm: (termId: string, e?: React.MouseEvent) => void;
  onToggleFavoriteSentence?: (sentenceId: string, e?: React.MouseEvent) => void;
  onOpenTermDetail: (termId: string) => void;
  onOpenTopicFromLibrary?: (topicId: string) => void;
  onOpenDictionary?: () => void;
  onToggleAlreadyKnownTerm?: (termId: string, explicitValue?: boolean) => void;
  showToast?: (message: string, type?: string) => void;
}

const QUESTION_TYPE_AR: Record<string, string> = {
  single_choice: 'Multiple Choice',
  multiple_select: 'Multiple Select',
  true_false: 'True / False',
  matching: 'Matching',
  fill_blank: 'Fill in the Blank',
  short_answer: 'Short Answer',
  image_based: 'Image Question'
};

export const FlashcardsStudyStudio: React.FC<FlashcardsStudyStudioProps> = React.memo(
  ({
    terms,
    sentences = [],
    topics = [],
    onBack,
    onTriggerTTS,
    onRecordSm2Review,
    onToggleFavoriteTerm,
    onOpenTermDetail,
    onOpenTopicFromLibrary,
    onOpenDictionary,
    onToggleAlreadyKnownTerm,
    showToast
  }) => {
    const [prefs, setPrefs] = useState<StudyStudioPersistedPrefs>(() => loadStudyStudioPrefs());
    const [studioView, setStudioView] = useState<'hub' | 'triage' | 'practice'>('hub');
    const [studyMode, setStudyMode] = useState<MemorizationMode>('adaptive');
    const [studyScope, setStudyScope] = useState<MemorizationScope>('due');
    const [direction, setDirection] = useState<MemorizationDirection>('en-ar');
    const [generalFavoritesOnly, setGeneralFavoritesOnly] = useState<boolean>(false);
    const [screeningTopicId, setScreeningTopicId] = useState<string>('ALL');

    // Live clock for accurate due-review timers and automatic local-midnight Day 1-7 rollover
    const [nowMs, setNowMs] = useState<number>(() => Date.now());
    useEffect(() => {
      const tick = () => setNowMs(Date.now());
      const timerId = window.setInterval(tick, 30_000);
      const onVis = () => {
        if (document.visibilityState === 'visible') tick();
      };
      document.addEventListener('visibilitychange', onVis);
      return () => {
        window.clearInterval(timerId);
        document.removeEventListener('visibilitychange', onVis);
      };
    }, []);
    const currentDateKey = useMemo(() => getLocalDateKeyFromNow(new Date(nowMs)), [nowMs]);

    // Unified daily vocabulary plan shared with the app's persistent storage.
    const [localPlan, setLocalPlan] = useState<VocabularyStudyPlanState>(() =>
      syncWeeklyCycleForDate(loadVocabularyPlan())
    );
    const [isOptionsOpen, setIsOptionsOpen] = useState(false);
    const activePlan = useMemo(
      () => syncWeeklyCycleForDate(localPlan, currentDateKey),
      [localPlan, currentDateKey]
    );

    useEffect(() => {
      const onPlanUpdate = (ev: Event) => {
        const detail = (ev as CustomEvent<VocabularyStudyPlanState>).detail;
        if (detail && typeof detail === 'object') {
          setLocalPlan(normalizeVocabularyPlanState(detail));
        }
      };
      const onPrefsUpdate = () => {
        setPrefs(loadStudyStudioPrefs());
      };
      window.addEventListener('umed:vocabulary-plan-updated', onPlanUpdate);
      window.addEventListener('umed:study-prefs-updated', onPrefsUpdate);
      return () => {
        window.removeEventListener('umed:vocabulary-plan-updated', onPlanUpdate);
        window.removeEventListener('umed:study-prefs-updated', onPrefsUpdate);
      };
    }, []);

    const applyPlanUpdate = (partial: Partial<VocabularyStudyPlanState>) => {
      const next = syncWeeklyCycleForDate(
        normalizeVocabularyPlanState({
          ...activePlan,
          ...partial,
          dailyReviewTarget: Math.max(80, Math.round(partial.dailyReviewTarget ?? activePlan.dailyReviewTarget)),
          dailyNewTarget: Math.max(1, Math.min(500, Math.round(partial.dailyNewTarget ?? activePlan.dailyNewTarget))),
          categoryWeights: partial.categoryWeights
            ? { ...activePlan.categoryWeights, ...partial.categoryWeights }
            : activePlan.categoryWeights,
          updatedAt: new Date().toISOString()
        })
      );
      setLocalPlan(next);
      saveVocabularyPlan(next);
      window.dispatchEvent(new CustomEvent('umed:vocabulary-plan-updated', { detail: next }));
    };

    // Clean Source Picker Drawer & Targeted New Terms / HD Image Studio
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const [pickerInitialTab, setPickerInitialTab] = useState<PickerTabKey>('terms');
    const [targetTermsModal, setTargetTermsModal] = useState<{
      open: boolean;
      initialTab: TargetedTermsModalTab;
    }>({ open: false, initialTab: 'list' });

    // Live sync with Topics Quiz Center
    const [dataRevision, setDataRevision] = useState(0);
    useEffect(() => {
      if (typeof window === 'undefined') return;
      const onMutated = () => setDataRevision((prev) => prev + 1);
      window.addEventListener('umed:data-mutated', onMutated);
      return () => window.removeEventListener('umed:data-mutated', onMutated);
    }, []);

    const topicQuestions = useMemo(
      () => loadQuizQuestions(topics, terms),
      [topics, terms, dataRevision]
    );
    const quizAttempts = useMemo(() => loadQuizAttempts(), [dataRevision]);

    useEffect(() => {
      saveStudyStudioPrefs(prefs);
    }, [prefs]);

    const updatePrefs = (
      updater: (prev: StudyStudioPersistedPrefs) => StudyStudioPersistedPrefs
    ) => {
      setPrefs((prev) => updater(prev));
    };

    const validStudyTerms = useMemo(
      () => terms.filter((t) => Boolean(t.term?.trim() && t.translation?.trim())),
      [terms]
    );
    const validStudySentences = useMemo(
      () => sentences.filter((s) => Boolean(s.en?.trim() && s.ar?.trim())),
      [sentences]
    );

    const termById = useMemo(() => {
      const map = new Map<string, DictionaryTerm>();
      for (const t of validStudyTerms) map.set(t.id, t);
      return map;
    }, [validStudyTerms]);

    const sentenceById = useMemo(() => {
      const map = new Map<string, LinkedSentence>();
      for (const s of validStudySentences) map.set(s.id, s);
      return map;
    }, [validStudySentences]);

    const contextSentenceByTermId = useMemo(
      () => buildTermContextSentenceMap(validStudyTerms, validStudySentences),
      [validStudyTerms, validStudySentences]
    );

    const topicById = useMemo(() => {
      const map = new Map<string, TopicArticle>();
      for (const t of topics) map.set(t.id, t);
      return map;
    }, [topics]);

    const quizById = useMemo(() => {
      const map = new Map<string, UnifiedQuizQuestion>();
      for (const q of topicQuestions) map.set(q.id, q);
      return map;
    }, [topicQuestions]);

    const activeSelectedTermIds = useMemo(
      () =>
        prefs.selectedTermIds.filter((id) => {
          const term = termById.get(id);
          return Boolean(term && !term.alreadyKnown && !term.srsData);
        }),
      [prefs.selectedTermIds, termById]
    );
    const activeSelectedTopicQuizIds = useMemo(
      () => prefs.selectedTopicQuizIds.filter((id) => quizById.has(id)),
      [prefs.selectedTopicQuizIds, quizById]
    );

    // Terms added from Screening Cards
    const activeConfirmedLearnTermIds = useMemo(
      () =>
        (prefs.confirmedLearnTermIds || []).filter((id) => {
          const term = termById.get(id);
          return Boolean(term && !term.alreadyKnown && !term.srsData);
        }),
      [prefs.confirmedLearnTermIds, termById]
    );

    // Unified Master Target List (Topics Reading picks + Screening Cards picks)
    const combinedMasterTargetIds = useMemo(
      () => Array.from(new Set([...activeConfirmedLearnTermIds, ...activeSelectedTermIds])),
      [activeConfirmedLearnTermIds, activeSelectedTermIds]
    );

    const masterTargetTerms = useMemo(
      () =>
        combinedMasterTargetIds
          .map((id) => termById.get(id))
          .filter((t): t is DictionaryTerm => Boolean(t && !t.alreadyKnown && !t.srsData)),
      [combinedMasterTargetIds, termById]
    );

    // Active topic filter (for Topic Quizzes & optional General Random topic narrowing)
    const activeTopicSourceIds = useMemo(() => {
      const raw = activePlan.selectedTopicIds ?? prefs.selectedTopicIds;
      if (!Array.isArray(raw) || raw.length === 0) return [];
      return raw.filter((id) => topicById.has(id));
    }, [activePlan.selectedTopicIds, prefs.selectedTopicIds, topicById]);

    const topicTermScores = useMemo(
      () => resolveTopicMatchedTermScores(topics, validStudyTerms),
      [topics, validStudyTerms]
    );

    const topicTermCounts = useMemo(() => {
      const counts = new Map<string, number>();
      for (const [topicId, scoreMap] of topicTermScores) counts.set(topicId, scoreMap.size);
      return counts;
    }, [topicTermScores]);

    const topicQuizCounts = useMemo(() => {
      const counts = new Map<string, number>();
      for (const q of topicQuestions) {
        if (q.topicId) counts.set(q.topicId, (counts.get(q.topicId) || 0) + 1);
      }
      return counts;
    }, [topicQuestions]);

    const resolvedSelectedTopicTermScores = useMemo(() => {
      const merged = new Map<string, number>();
      for (const topicId of activeTopicSourceIds) {
        const scoreMap = topicTermScores.get(topicId);
        if (scoreMap) {
          for (const [termId, score] of scoreMap) {
            const prev = merged.get(termId) ?? 0;
            if (score > prev) merged.set(termId, score);
          }
        }
      }
      return merged;
    }, [activeTopicSourceIds, topicTermScores]);

    const resolvedSelectedTopicTermIds = useMemo(
      () => new Set<string>(resolvedSelectedTopicTermScores.keys()),
      [resolvedSelectedTopicTermScores]
    );

    const categoryWeightsKey = useMemo(
      () => JSON.stringify(activePlan.categoryWeights),
      [activePlan.categoryWeights]
    );
    const topicSourceIdsKey = useMemo(
      () => JSON.stringify(activeTopicSourceIds),
      [activeTopicSourceIds]
    );
    const selectedTermIdsKey = useMemo(
      () => combinedMasterTargetIds.join(','),
      [combinedMasterTargetIds]
    );

    // Daily Plan strictly draws new terms proportionally from the unified Master Target List
    const dailyPlanResult = useMemo(
      () =>
        buildUnifiedVocabularyDailyPlanQueue({
          terms: validStudyTerms,
          plan: activePlan,
          now: nowMs,
          dateKey: currentDateKey,
          selectedTopicIds: [],
          masterTargetTermIds: combinedMasterTargetIds
        }),
      [validStudyTerms, activePlan, nowMs, currentDateKey, combinedMasterTargetIds]
    );

    // Screening candidates (All Unscreened Library or chosen Topic inside StudyTriageSession)
    const screeningCandidateTerms = useMemo(() => {
      const hasTopic = screeningTopicId !== 'ALL' && topicById.has(screeningTopicId);
      const scoreMap = hasTopic ? topicTermScores.get(screeningTopicId) : undefined;
      const filtered = validStudyTerms.filter((t) => {
        if (t.alreadyKnown || t.srsData) return false;
        if (!hasTopic) return true;
        const linked = (t.linkedTopicIds || []).includes(screeningTopicId);
        return linked || Boolean(scoreMap?.has(t.id));
      });
      return sortTermsByTopicRelevance(
        filtered,
        hasTopic ? scoreMap : undefined,
        combinedMasterTargetIds
      );
    }, [validStudyTerms, screeningTopicId, topicById, topicTermScores, combinedMasterTargetIds]);

    const knownTermsCount = useMemo(
      () => validStudyTerms.filter((t) => Boolean(t.alreadyKnown)).length,
      [validStudyTerms]
    );

    const totalLibraryLearnableCount = useMemo(
      () => validStudyTerms.filter((t) => !t.alreadyKnown).length,
      [validStudyTerms]
    );

    const totalFavCount = useMemo(
      () => validStudyTerms.filter((t) => t.favorite && !t.alreadyKnown).length,
      [validStudyTerms]
    );

    const activeTopicQuizzesCount = useMemo(() => {
      if (activeTopicSourceIds.length === 0) return topicQuestions.length;
      const topicSet = new Set(activeTopicSourceIds);
      return topicQuestions.filter((q) => Boolean(q.topicId && topicSet.has(q.topicId))).length;
    }, [topicQuestions, activeTopicSourceIds]);

    // Active session state
    const [sessionQueue, setSessionQueue] = useState<StudyQueueItem[]>([]);
    const [queueCursor, setQueueCursor] = useState<number>(0);
    const [isFlipped, setIsFlipped] = useState<boolean>(false);
    const [showCardContext, setShowCardContext] = useState<boolean>(false);
    const [streak, setStreak] = useState<number>(0);

    // MCQ & Spelling state
    const [selectedMcqId, setSelectedMcqId] = useState<string | null>(null);

  useAndroidBackHandler(
    Boolean(targetTermsModal || isOptionsOpen || isPickerOpen),
    () => {
      if (targetTermsModal) {
        setTargetTermsModal(null);
        return true;
      }
      if (isOptionsOpen) {
        setIsOptionsOpen(false);
        return true;
      }
      if (isPickerOpen) {
        setIsPickerOpen(false);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.MODAL
  );
    const [spellingInput, setSpellingInput] = useState<string>('');
    const [spellingResult, setSpellingResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
    const [hintLevel, setHintLevel] = useState<number>(0);
    const spellingInputRef = useRef<HTMLInputElement | null>(null);

    // Topic Quiz state
    const [quizSelectedKeys, setQuizSelectedKeys] = useState<string[]>([]);
    const [quizTextAnswer, setQuizTextAnswer] = useState<string>('');
    const [quizMatchingMap, setQuizMatchingMap] = useState<Record<string, string>>({});
    const [quizSubmittedResult, setQuizSubmittedResult] = useState<'idle' | 'correct' | 'wrong'>(
      'idle'
    );
    const [offlineQuizImgSrc, setOfflineQuizImgSrc] = useState<string | null>(null);
    const quizInputRef = useRef<HTMLInputElement | null>(null);

    // Session metrics
    const [sessionStats, setSessionStats] = useState<{
      mastered: number;
      hard: number;
      again: number;
      mistakes: StudyQueueItem[];
    }>({
      mastered: 0,
      hard: 0,
      again: 0,
      mistakes: []
    });

    const resetCardLocalState = () => {
      setIsFlipped(false);
      setShowCardContext(false);
      setSelectedMcqId(null);
      setSpellingInput('');
      setSpellingResult('idle');
      setHintLevel(0);
      setQuizSelectedKeys([]);
      setQuizTextAnswer('');
      setQuizMatchingMap({});
      setQuizSubmittedResult('idle');
    };

    const buildFreshQueue = (options?: {
      scopeOverride?: MemorizationScope;
      explicitItems?: StudyQueueItem[];
      customTermIdsOverride?: string[];
      customTopicQuizIdsOverride?: string[];
      favoritesOnlyOverride?: boolean;
      topicIdsOverride?: string[];
    }) => {
      if (options?.explicitItems && options.explicitItems.length > 0) {
        const seen = new Set<string>();
        const deduped = options.explicitItems.filter((item) => {
          if (seen.has(item.key)) return false;
          seen.add(item.key);
          return true;
        });
        setSessionQueue(deduped);
        setQueueCursor(0);
        setStreak(0);
        resetCardLocalState();
        setSessionStats({ mastered: 0, hard: 0, again: 0, mistakes: [] });
        return;
      }

      const activeScope = options?.scopeOverride ?? studyScope;
      const scopedTopics = options?.topicIdsOverride ?? activeTopicSourceIds;
      if (activeScope === 'due') {
        const planQueue = buildUnifiedVocabularyDailyPlanQueue({
          terms: validStudyTerms,
          plan: activePlan,
          now: Date.now(),
          dateKey: currentDateKey,
          selectedTopicIds: [],
          masterTargetTermIds: options?.customTermIdsOverride ?? combinedMasterTargetIds
        });
        setSessionQueue(planQueue.queue);
      } else {
        const result = buildDynamicStudyQueue({
          scope: activeScope,
          terms: validStudyTerms,
          sentences: validStudySentences,
          topicQuestions,
          selectedCategory: 'All',
          selectedSpecialty: 'All',
          selectedCollection: 'All',
          sessionSize: activeScope === 'all' ? 20 : 35,
          selectedTermIds: options?.customTermIdsOverride ?? combinedMasterTargetIds,
          selectedSentenceIds: [],
          selectedTopicQuizIds: options?.customTopicQuizIdsOverride ?? activeSelectedTopicQuizIds,
          selectedTopicIds: scopedTopics,
          resolvedTopicTermIds: resolvedSelectedTopicTermIds,
          favoritesOnly: options?.favoritesOnlyOverride ?? generalFavoritesOnly,
          includeFavoriteTerms: true,
          includeFavoriteSentences: false,
          autoIncludeMatchedTopicQuizzes: false,
          maxAutoTopicQuizzes: 0,
          topicQuizSrs: prefs.topicQuizSrs
        });
        setSessionQueue(result.queue);
      }
      setQueueCursor(0);
      setStreak(0);
      resetCardLocalState();
      setSessionStats({ mastered: 0, hard: 0, again: 0, mistakes: [] });
    };

    // Only auto-refresh queue preview while on Hub so an active Practice round never resets mid-session
    useEffect(() => {
      if (studioView === 'hub') {
        buildFreshQueue();
      }
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      studioView,
      studyScope,
      generalFavoritesOnly,
      dataRevision,
      validStudyTerms.length,
      activePlan.dailyNewTarget,
      activePlan.dailyReviewTarget,
      dailyPlanResult.isReviewOnlyDay,
      categoryWeightsKey,
      topicSourceIdsKey,
      resolvedSelectedTopicTermIds.size,
      selectedTermIdsKey
    ]);

    useEffect(() => {
      resetCardLocalState();
    }, [queueCursor, studyMode, direction]);

    const isSessionComplete = sessionQueue.length > 0 && queueCursor >= sessionQueue.length;

    const currentItem: StudyQueueItem | null = useMemo(() => {
      if (isSessionComplete || sessionQueue.length === 0) return null;
      return sessionQueue[queueCursor] || null;
    }, [isSessionComplete, sessionQueue, queueCursor]);

    const currentTerm: DictionaryTerm | null = useMemo(() => {
      if (!currentItem || currentItem.kind !== 'term') return null;
      return termById.get(currentItem.id) || null;
    }, [currentItem, termById]);

    const currentTopicQuiz: UnifiedQuizQuestion | null = useMemo(() => {
      if (!currentItem || currentItem.kind !== 'topic_quiz') return null;
      return quizById.get(currentItem.id) || null;
    }, [currentItem, quizById]);

    const currentTermContext = useMemo(
      () => resolveContextSentenceForTerm(currentTerm, contextSentenceByTermId, validStudySentences),
      [currentTerm, contextSentenceByTermId, validStudySentences]
    );

    const currentTermMaskedContext = useMemo(() => {
      if (!currentTerm || !currentTermContext?.en) return '';
      return maskTermInSentence(currentTermContext.en, currentTerm.term);
    }, [currentTerm, currentTermContext]);

    // Resolve offline image for illustrated topic questions
    useEffect(() => {
      let cancelled = false;
      setOfflineQuizImgSrc(null);
      const imgUrl = currentTopicQuiz?.imageUrl?.trim() || '';
      if (!imgUrl) return;
      const key = imgUrl.startsWith('idb://')
        ? imgUrl.slice(6).trim()
        : /^https?:\/\//i.test(imgUrl)
        ? `idb-${computeDeterministicFastHashHex(imgUrl).slice(0, 16)}`
        : '';
      if (!key) return;
      void getLocalMediaRecord(key).then((rec) => {
        if (!cancelled && rec?.dataUrl) {
          setOfflineQuizImgSrc(rec.dataUrl);
        }
      });
      return () => {
        cancelled = true;
      };
    }, [currentTopicQuiz?.id, currentTopicQuiz?.imageUrl]);

    const effectiveMode: 'flashcards' | 'mcq' | 'spelling' = useMemo(() => {
      if (!currentItem) return studyMode === 'adaptive' ? 'mcq' : studyMode;
      return resolveEffectiveModeForItem(
        currentItem,
        studyMode,
        termById,
        sentenceById,
        queueCursor
      );
    }, [currentItem, studyMode, termById, sentenceById, queueCursor]);

    const termMcqOptions = useMemo(() => {
      if (effectiveMode !== 'mcq' || !currentTerm) return [];
      return buildSmartTermDistractors(currentTerm, validStudyTerms, direction);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [effectiveMode, currentTerm?.id, queueCursor, direction]);

    const matchingRightChoices = useMemo(() => {
      if (!currentTopicQuiz || currentTopicQuiz.type !== 'matching') return [];
      return shuffleCopy((currentTopicQuiz.matchingPairs || []).map((p) => p.rightEn));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentTopicQuiz?.id, queueCursor]);

    const currentSrsData: SpacedRepetitionData | undefined = useMemo(() => {
      if (currentTerm) return currentTerm.srsData;
      if (currentTopicQuiz) return prefs.topicQuizSrs[currentTopicQuiz.id];
      return undefined;
    }, [currentTerm, currentTopicQuiz, prefs.topicQuizSrs]);

    const currentSm2Options = useMemo(() => {
      const studyCount = currentTerm?.studyCount ?? 0;
      const nextAt = currentSrsData?.nextReviewAt ?? nowMs;
      const overdueDays =
        currentSrsData && nextAt < nowMs
          ? Math.max(0, (nowMs - nextAt) / (24 * 60 * 60 * 1000))
          : 0;
      const dailyReviewLoadRatio =
        dailyPlanResult.workloadControl.dueCount / Math.max(1, activePlan.dailyReviewTarget);
      return {
        studyCount,
        overdueDays,
        dailyReviewLoadRatio,
        now: nowMs
      };
    }, [
      currentTerm?.studyCount,
      currentSrsData,
      nowMs,
      dailyPlanResult.workloadControl.dueCount,
      activePlan.dailyReviewTarget
    ]);

    const ratingPreviews = useMemo(() => {
      if (!currentItem) return null;
      return {
        again: formatNextIntervalAr(
          computeNextSm2Rated(currentSrsData, 'again', currentSm2Options),
          'again',
          currentSm2Options.now
        ),
        hard: formatNextIntervalAr(
          computeNextSm2Rated(currentSrsData, 'hard', currentSm2Options),
          'hard',
          currentSm2Options.now
        ),
        mastered: formatNextIntervalAr(
          computeNextSm2Rated(currentSrsData, 'mastered', currentSm2Options),
          'mastered',
          currentSm2Options.now
        )
      };
    }, [currentItem, currentSrsData, currentSm2Options]);

    const recordOutcomeForCurrentItem = (
      item: StudyQueueItem,
      grade: Sm2RatingGrade,
      autoAdvance: boolean
    ) => {
      const actionNow = Date.now();
      const nextSrs = computeNextSm2Rated(currentSrsData, grade, {
        ...currentSm2Options,
        now: actionNow
      });
      const isSuccess = grade !== 'again';

      if (item.kind === 'term') {
        onRecordSm2Review('term', item.id, nextSrs, isSuccess);
      } else if (item.kind === 'sentence') {
        onRecordSm2Review('sentence', item.id, nextSrs, isSuccess);
      } else {
        updatePrefs((prev) => ({
          ...prev,
          topicQuizSrs: {
            ...prev.topicQuizSrs,
            [item.id]: nextSrs
          }
        }));
      }

      setNowMs(actionNow);
      setStreak((prev) => (isSuccess ? prev + 1 : 0));

      setSessionStats((prev) => ({
        mastered: grade === 'mastered' ? prev.mastered + 1 : prev.mastered,
        hard: grade === 'hard' ? prev.hard + 1 : prev.hard,
        again: grade === 'again' ? prev.again + 1 : prev.again,
        mistakes:
          grade === 'again' && !prev.mistakes.some((m) => m.key === item.key)
            ? [...prev.mistakes, item]
            : prev.mistakes
      }));

      // Active-recall short-term spacing: bring missed cards back 3-4 cards ahead (up to 2 retries)
      // so the brain re-tests quickly while SM-2 also schedules the +5m/+10m lapse review timer.
      if (grade === 'again') {
        const appearances = sessionQueue.filter((qItem) => qItem.key === item.key).length;
        if (appearances < 3) {
          setSessionQueue((prev) => {
            const insertAt = Math.min(prev.length, queueCursor + 4);
            const next = [...prev];
            next.splice(insertAt, 0, item);
            return next;
          });
        }
      }

      if (autoAdvance) {
        setQueueCursor((prev) => prev + 1);
      }
    };

    const handleSelectTermMcq = (chosen: DictionaryTerm) => {
      if (!currentItem || !currentTerm || selectedMcqId !== null) return;
      setSelectedMcqId(chosen.id);
      const isCorrect = chosen.id === currentTerm.id;
      recordOutcomeForCurrentItem(currentItem, isCorrect ? 'mastered' : 'again', false);
    };

    const handleCheckSpellingOrCloze = (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!currentItem || !currentTerm || spellingResult !== 'idle') return;
      const rawUser = (spellingInputRef.current?.value ?? spellingInput).trim();
      if (!rawUser) return;

      const expectedText = currentTerm.term || '';
      const normalizedUser = normalizeMedicalTermKey(rawUser);
      const normalizedExpected = normalizeMedicalTermKey(expectedText);
      const isCorrect = Boolean(normalizedExpected) && normalizedUser === normalizedExpected;

      setSpellingResult(isCorrect ? 'correct' : 'wrong');
      const grade: Sm2RatingGrade = isCorrect ? (hintLevel > 0 ? 'hard' : 'mastered') : 'again';
      recordOutcomeForCurrentItem(currentItem, grade, false);
    };

    const handleSubmitTopicQuiz = (overrideSelectedKeys?: string[]) => {
      if (!currentItem || !currentTopicQuiz || quizSubmittedResult !== 'idle') return;
      const keysToEval = overrideSelectedKeys ?? quizSelectedKeys;
      const textToEval = (quizInputRef.current?.value ?? quizTextAnswer).trim();

      const isCorrect = evaluateQuizQuestionAnswer(currentTopicQuiz, {
        selectedKeys: keysToEval,
        textAnswer: textToEval,
        matchingMap: quizMatchingMap
      });

      setQuizSubmittedResult(isCorrect ? 'correct' : 'wrong');
      recordOutcomeForCurrentItem(currentItem, isCorrect ? 'mastered' : 'again', false);
    };

    const handleRevealTopicQuizAnswer = () => {
      if (!currentItem || !currentTopicQuiz || quizSubmittedResult !== 'idle') return;
      setQuizSubmittedResult('wrong');
      recordOutcomeForCurrentItem(currentItem, 'again', false);
    };

    const openPickerOn = (tab: PickerTabKey) => {
      setPickerInitialTab(tab);
      setIsPickerOpen(true);
    };

    const openTargetTermsModal = (initialTab: TargetedTermsModalTab) => {
      setTargetTermsModal({ open: true, initialTab });
    };

    const handleMarkCurrentTermKnown = (term: DictionaryTerm, e?: React.MouseEvent) => {
      e?.stopPropagation();
      if (!onToggleAlreadyKnownTerm) return;
      onToggleAlreadyKnownTerm(term.id, true);
      showToast?.(`Marked "${term.term}" as already known.`, 'success');
      setQueueCursor((prev) => prev + 1);
    };

    const sessionTerms = useMemo(() => {
      const seen = new Set<string>();
      const list: DictionaryTerm[] = [];
      for (const item of sessionQueue) {
        if (item.kind !== 'term' || seen.has(item.id)) continue;
        const found = termById.get(item.id);
        if (found) {
          seen.add(item.id);
          list.push(found);
        }
      }
      return list;
    }, [sessionQueue, termById]);

    // Desktop keyboard shortcuts (Space flip, 1/2/3 grade flashcards, Enter advance after answer)
    useEffect(() => {
      const onKeyDown = (e: KeyboardEvent) => {
        if (
          studioView !== 'practice' ||
          isOptionsOpen ||
          isPickerOpen ||
          targetTermsModal.open ||
          isSessionComplete ||
          !currentItem
        ) {
          return;
        }
        const target = e.target as HTMLElement | null;
        if (
          target &&
          (target.tagName === 'INPUT' ||
            target.tagName === 'TEXTAREA' ||
            target.tagName === 'SELECT' ||
            target.isContentEditable)
        ) {
          return;
        }

        if (effectiveMode === 'flashcards' && currentTerm) {
          if (e.code === 'Space') {
            e.preventDefault();
            setIsFlipped((prev) => !prev);
            return;
          }
          if (e.key === '1') {
            e.preventDefault();
            recordOutcomeForCurrentItem(currentItem, 'again', true);
            return;
          }
          if (e.key === '2') {
            e.preventDefault();
            recordOutcomeForCurrentItem(currentItem, 'hard', true);
            return;
          }
          if (e.key === '3') {
            e.preventDefault();
            recordOutcomeForCurrentItem(currentItem, 'mastered', true);
            return;
          }
        }

        if (e.key === 'Enter') {
          const canAdvanceMcq = effectiveMode === 'mcq' && selectedMcqId !== null;
          const canAdvanceSpelling = effectiveMode === 'spelling' && spellingResult !== 'idle';
          const canAdvanceQuiz = Boolean(currentTopicQuiz) && quizSubmittedResult !== 'idle';
          if (canAdvanceMcq || canAdvanceSpelling || canAdvanceQuiz) {
            e.preventDefault();
            setQueueCursor((prev) => prev + 1);
          }
        }
      };

      window.addEventListener('keydown', onKeyDown);
      return () => window.removeEventListener('keydown', onKeyDown);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      studioView,
      isOptionsOpen,
      isPickerOpen,
      targetTermsModal.open,
      isSessionComplete,
      currentItem,
      currentTerm,
      currentTopicQuiz,
      effectiveMode,
      selectedMcqId,
      spellingResult,
      quizSubmittedResult
    ]);

    const totalAnswered = sessionStats.mastered + sessionStats.hard + sessionStats.again;
    const accuracyPercent =
      totalAnswered > 0
        ? Math.round(((sessionStats.mastered + sessionStats.hard) / totalAnswered) * 100)
        : 0;
    const progressPercent =
      sessionQueue.length > 0
        ? Math.min(100, Math.round((queueCursor / sessionQueue.length) * 100))
        : 0;

    const scopeLabel =
      studyScope === 'due'
        ? 'Daily Plan'
        : studyScope === 'all'
        ? 'General Random'
        : studyScope === 'topic_quizzes'
        ? 'Topic Quizzes'
        : studyScope === 'favorites'
        ? 'Favorites'
        : 'Custom';

    const modeLabel =
      studyScope === 'topic_quizzes'
        ? 'Interactive Quiz'
        : studyMode === 'adaptive'
        ? 'Smart Mix'
        : studyMode === 'flashcards'
        ? 'Flashcards'
        : 'Typing';

    const activeTopicSummary = useMemo(() => {
      if (activeTopicSourceIds.length === 0) {
        return studyScope === 'topic_quizzes' ? 'All Topics' : 'All Library';
      }
      if (activeTopicSourceIds.length === 1) {
        const t = topicById.get(activeTopicSourceIds[0]);
        return t?.titleEn || t?.title || t?.titleAr || '1 Topic';
      }
      return `${activeTopicSourceIds.length} Topics`;
    }, [activeTopicSourceIds, topicById, studyScope]);

    const handleChangeTopicFocus = (ids: string[]) => {
      updatePrefs((prev) => ({ ...prev, selectedTopicIds: ids }));
      applyPlanUpdate({ selectedTopicIds: ids });
    };

    const handleAddConfirmedLearnTerm = (termId: string) => {
      updatePrefs((prev) => ({
        ...prev,
        confirmedLearnTermIds: prev.confirmedLearnTermIds.includes(termId)
          ? prev.confirmedLearnTermIds
          : [termId, ...prev.confirmedLearnTermIds]
      }));
    };

    const handleRemoveFromMasterList = (termId: string) => {
      const updated = removeTermFromStudyQueue(termId);
      setPrefs(updated);
    };

    const handleClearMasterList = () => {
      const updated = clearMasterTargetStudyQueue();
      setPrefs(updated);
    };

    const handleChangeMasterTargetTermIds = (ids: string[]) => {
      const cleanIds = Array.from(new Set(ids.filter(Boolean)));
      updatePrefs((prev) => ({
        ...prev,
        selectedTermIds: cleanIds,
        confirmedLearnTermIds: cleanIds
      }));
    };

    const handleTriageMarkKnown = (termId: string, known: boolean) => {
      onToggleAlreadyKnownTerm?.(termId, known);
      if (known) {
        handleRemoveFromMasterList(termId);
      }
    };

    const activeModals = (
      <>
        <StudyOptionsModal
          isOpen={isOptionsOpen}
          onClose={() => setIsOptionsOpen(false)}
          studyScope={studyScope}
          onChangeStudyScope={(nextScope) => {
            setStudyScope(nextScope);
            if (studioView === 'practice') {
              buildFreshQueue({ scopeOverride: nextScope });
            }
          }}
          studyMode={studyMode}
          onChangeStudyMode={setStudyMode}
          direction={direction}
          onChangeDirection={setDirection}
          activePlan={activePlan}
          dailyPlanResult={dailyPlanResult}
          onUpdatePlan={applyPlanUpdate}
          topics={topics}
          topicTermCounts={topicTermCounts}
          topicQuizCounts={topicQuizCounts}
          selectedTopicIds={activeTopicSourceIds}
          onChangeSelectedTopicIds={(ids) => {
            handleChangeTopicFocus(ids);
            if (studioView === 'practice') {
              buildFreshQueue({ topicIdsOverride: ids });
            }
          }}
          generalFavoritesOnly={generalFavoritesOnly}
          onChangeGeneralFavoritesOnly={(enabled) => {
            setGeneralFavoritesOnly(enabled);
            if (studioView === 'practice' && studyScope === 'all') {
              buildFreshQueue({ scopeOverride: 'all', favoritesOnlyOverride: enabled });
            }
          }}
          totalLibraryLearnableCount={totalLibraryLearnableCount}
          totalFavCount={totalFavCount}
          totalTopicQuizzesCount={topicQuestions.length}
          onOpenGranularPicker={(tab) => openPickerOn(tab)}
        />

        <StudySourcePickerModal
          isOpen={isPickerOpen}
          initialTab={pickerInitialTab}
          onClose={() => setIsPickerOpen(false)}
          terms={validStudyTerms}
          topics={topics}
          topicQuestions={topicQuestions}
          quizAttempts={quizAttempts}
          masterTargetTermIds={combinedMasterTargetIds}
          selectedTopicQuizIds={activeSelectedTopicQuizIds}
          selectedTopicIds={activeTopicSourceIds}
          onChangeSelectedTopicIds={handleChangeTopicFocus}
          onMarkTermKnown={(termId) => handleTriageMarkKnown(termId, true)}
          onChangeMasterTargetTermIds={handleChangeMasterTargetTermIds}
          onChangeSelectedTopicQuizIds={(ids) =>
            updatePrefs((prev) => ({ ...prev, selectedTopicQuizIds: ids }))
          }
          onStartSelectedTopicQuizzes={() => {
            setStudyScope('topic_quizzes');
            setStudioView('practice');
            buildFreshQueue({
              scopeOverride: 'topic_quizzes',
              customTopicQuizIdsOverride: activeSelectedTopicQuizIds
            });
          }}
        />

        <TargetedNewTermsModal
          isOpen={targetTermsModal.open}
          initialTab={targetTermsModal.initialTab}
          onClose={() => setTargetTermsModal((prev) => ({ ...prev, open: false }))}
          todayTargetTerms={dailyPlanResult.newTerms}
          masterTargetTerms={masterTargetTerms}
          sessionTerms={sessionTerms}
          contextSentenceByTermId={contextSentenceByTermId}
          cycleDayIndex={dailyPlanResult.cycleDayIndex}
          dailyNewTarget={activePlan.dailyNewTarget}
          isReviewOnlyDay={dailyPlanResult.isReviewOnlyDay}
          activeFocusLabel={studyScope === 'due' ? 'Master Target Pool' : activeTopicSummary}
          onTriggerTTS={onTriggerTTS}
          onOpenTermDetail={onOpenTermDetail}
          onMarkTermKnown={
            onToggleAlreadyKnownTerm
              ? (termId) => handleTriageMarkKnown(termId, true)
              : undefined
          }
          onRemoveFromMasterList={handleRemoveFromMasterList}
          onClearMasterList={handleClearMasterList}
          onOpenDictionary={onOpenDictionary}
          onPracticeTerms={(pickedTerms) => {
            setStudioView('practice');
            buildFreshQueue({
              explicitItems: pickedTerms.map((t) => ({
                kind: 'term',
                id: t.id,
                key: `term:${t.id}`
              }))
            });
            showToast?.(
              `Started focused session with ${pickedTerms.length} targeted terms.`,
              'success'
            );
          }}
          showToast={showToast}
        />
      </>
    );

    /* ======================================================================
       VIEW 1: CLEAR DAILY STUDY HUB (ZERO DUPLICATE OPTIONS)
       ====================================================================== */
    if (studioView === 'hub') {
      return (
        <div className="space-y-3.5 max-w-2xl mx-auto">
          {/* Compact Top Bar */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={onBack}
              className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Back</span>
            </button>

            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              Study &amp; Recall
            </h2>

            <button
              type="button"
              onClick={() => setIsOptionsOpen(true)}
              aria-label="Study Options"
              className="min-h-[42px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:bg-slate-100 dark:hover:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <SlidersHorizontal className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Options</span>
            </button>
          </div>

          {/* Compact Icon Mode Switcher */}
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setStudyScope('due')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                studyScope === 'due'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Play className="w-3.5 h-3.5 shrink-0" />
              <span>Daily</span>
            </button>
            <button
              type="button"
              onClick={() => setStudyScope('all')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                studyScope === 'all'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Shuffle className="w-3.5 h-3.5 shrink-0" />
              <span>Random</span>
            </button>
            <button
              type="button"
              onClick={() => setStudyScope('topic_quizzes')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                studyScope === 'topic_quizzes'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>Quizzes</span>
            </button>
          </div>

          {/* Active Study Section Summary Card */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 space-y-4">
            <div className="flex items-start justify-between gap-3">
              <div className="min-w-0 space-y-0.5">
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {studyScope === 'due'
                    ? `Daily Plan · Day ${dailyPlanResult.cycleDayIndex}/7`
                    : studyScope === 'all'
                    ? `General Random Recall · ${modeLabel}`
                    : `Standalone Topic Quizzes`}
                </div>
                <div
                  dir="auto"
                  className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white break-words"
                >
                  {studyScope === 'due'
                    ? 'Master Target Pool'
                    : studyScope === 'all'
                    ? generalFavoritesOnly
                      ? 'Starred Terms Shuffle'
                      : activeTopicSourceIds.length > 0
                      ? activeTopicSummary
                      : 'Full Library Shuffle'
                    : activeTopicSummary}
                </div>
              </div>
              <span
                className={`px-2.5 py-1 rounded-xl text-[11px] font-extrabold shrink-0 ${
                  studyScope === 'topic_quizzes'
                    ? 'bg-indigo-500/12 text-indigo-700 dark:text-indigo-300'
                    : 'bg-emerald-500/12 text-emerald-700 dark:text-emerald-400'
                }`}
              >
                {scopeLabel}
              </span>
            </div>

            {studyScope === 'due' ? (
              <>
                <div className="grid grid-cols-3 gap-2">
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                    <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                      {dailyPlanResult.newTerms.length}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                      Today&apos;s New
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                    <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                      {dailyPlanResult.masterTargetUnstudiedCount}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                      Master Pool
                    </div>
                  </div>

                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                    <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-sky-600 dark:text-sky-400">
                      {dailyPlanResult.dueNowCount}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                      Due Now
                    </div>
                  </div>
                </div>

                {!dailyPlanResult.isReviewOnlyDay && dailyPlanResult.newTerms.length > 0 && (
                  <div className="flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
                    {VOCABULARY_CATEGORIES.filter(
                      (cat) =>
                        dailyPlanResult.categoryBreakdown[cat].allocatedCount > 0 ||
                        dailyPlanResult.categoryBreakdown[cat].targetCount > 0
                    ).map((cat, idx) => {
                      const info = dailyPlanResult.categoryBreakdown[cat];
                      return (
                        <React.Fragment key={cat}>
                          {idx > 0 && (
                            <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                              ·
                            </span>
                          )}
                          <span>
                            {cat}{' '}
                            <strong className="font-mono text-slate-800 dark:text-slate-200">
                              {info.allocatedCount}
                            </strong>
                          </span>
                        </React.Fragment>
                      );
                    })}
                  </div>
                )}

                {dailyPlanResult.masterTargetUnstudiedCount === 0 && !dailyPlanResult.isReviewOnlyDay && (
                  <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-300/60 dark:border-amber-800/60 text-xs font-semibold text-amber-800 dark:text-amber-200">
                    Your Master Pool is empty. Add terms from Dictionary, Topics, or Screen Cards below.
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-x-2 gap-y-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums border-t border-slate-100 dark:border-slate-800/80 pt-2.5">
                  <Clock className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  {dailyPlanResult.dueNowCount > 0 ? (
                    <span>
                      <strong className="font-mono text-sky-600 dark:text-sky-400">
                        {dailyPlanResult.dueNowCount}
                      </strong>{' '}
                      due now
                    </span>
                  ) : dailyPlanResult.nextReviewDueAt !== null ? (
                    <span>
                      Next review in{' '}
                      <strong className="font-mono text-slate-800 dark:text-slate-200">
                        {formatDurationShort(dailyPlanResult.nextReviewDueAt - nowMs)}
                      </strong>
                    </span>
                  ) : (
                    <span>No reviews scheduled yet</span>
                  )}
                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                  <span>
                    Day {dailyPlanResult.cycleDayIndex}/7 resets in{' '}
                    <strong className="font-mono text-slate-800 dark:text-slate-200">
                      {formatDurationShort(dailyPlanResult.msUntilNextDayReset)}
                    </strong>
                  </span>
                </div>

                {(dailyPlanResult.workloadControl.pacingStatus === 'paced' ||
                  dailyPlanResult.workloadControl.pacingStatus === 'throttled-backlog') && (
                  <div className="text-[11px] font-bold text-amber-700 dark:text-amber-300 tabular-nums">
                    Smart pacing active: {dailyPlanResult.effectiveNewQuota}/{dailyPlanResult.requestedNewTarget} new terms today while clearing {dailyPlanResult.workloadControl.dueCount} due reviews.
                  </div>
                )}

                {dailyPlanResult.isReviewOnlyDay && (
                  <div className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 text-xs font-bold">
                    Day 7 — Review day. Focus on strengthening due reviews today.
                  </div>
                )}
              </>
            ) : studyScope === 'all' ? (
              <div className="grid grid-cols-3 gap-2">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                  <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-emerald-600 dark:text-emerald-400">
                    {generalFavoritesOnly ? totalFavCount : totalLibraryLearnableCount}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    Available Pool
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                  <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {sessionQueue.length}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    Per Round
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                  <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-sky-600 dark:text-sky-400">
                    {knownTermsCount}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    Known
                  </div>
                </div>
              </div>
            ) : (
              <div className="grid grid-cols-2 gap-2">
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                  <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-indigo-600 dark:text-indigo-400">
                    {activeTopicQuizzesCount}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    Topic Questions
                  </div>
                </div>
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-center">
                  <div className="text-lg sm:text-xl font-mono font-extrabold tabular-nums text-slate-900 dark:text-white">
                    {topicQuestions.length}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                    Total Question Bank
                  </div>
                </div>
              </div>
            )}
          </div>

          {/* Primary Action: Start Active Session */}
          <button
            type="button"
            onClick={() => {
              if (sessionQueue.length === 0) {
                if (studyScope === 'due') {
                  if (screeningCandidateTerms.length > 0) {
                    setStudioView('triage');
                  } else if (onOpenDictionary) {
                    onOpenDictionary();
                  } else {
                    setIsOptionsOpen(true);
                  }
                } else {
                  setIsOptionsOpen(true);
                }
                return;
              }
              buildFreshQueue();
              setStudioView('practice');
            }}
            className={`w-full p-4 sm:p-5 rounded-3xl text-white text-left flex items-center gap-3.5 shadow-sm transition-colors ${
              sessionQueue.length === 0
                ? 'bg-slate-600/70 dark:bg-slate-800/90 opacity-75'
                : studyScope === 'topic_quizzes'
                ? 'bg-indigo-600 hover:bg-indigo-500'
                : 'bg-emerald-600 hover:bg-emerald-500'
            }`}
          >
            <div className="w-12 h-12 rounded-2xl bg-white/15 flex items-center justify-center shrink-0">
              {studyScope === 'topic_quizzes' ? (
                <GraduationCap className="w-6 h-6" />
              ) : studyScope === 'all' ? (
                <Shuffle className="w-6 h-6" />
              ) : (
                <Play className="w-6 h-6" />
              )}
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-sm sm:text-base font-extrabold">
                {studyScope === 'due'
                  ? 'Start Daily Plan'
                  : studyScope === 'all'
                  ? 'Start Random Recall'
                  : 'Start Topic Quizzes'}
              </div>
              <p className="text-xs text-white/90 leading-snug tabular-nums">
                {sessionQueue.length > 0
                  ? `${sessionQueue.length} cards ready · ${modeLabel}`
                  : studyScope === 'due'
                  ? 'Add terms from Dictionary, Topics, or Screen Cards first'
                  : 'Tap Options to choose another topic or pool'}
              </p>
            </div>
          </button>

          {/* Option B Builder: Screen Cards (Populates Master Target Pool) */}
          <button
            type="button"
            onClick={() => setStudioView('triage')}
            className="w-full p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 hover:border-emerald-500/50 border border-slate-200/80 dark:border-slate-800 text-left flex items-center gap-3.5 transition-colors"
          >
            <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ClipboardCheck className="w-6 h-6" />
            </div>
            <div className="min-w-0 flex-1 space-y-0.5">
              <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Screen Terms (Add to Master Pool)
              </div>
              <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                Swipe cards as New or Known to grow your Master Target Pool ({masterTargetTerms.length} saved)
              </p>
            </div>
          </button>

          {onOpenDictionary && masterTargetTerms.length === 0 && (
            <button
              type="button"
              onClick={onOpenDictionary}
              className="w-full p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 hover:border-emerald-500/50 border border-slate-200/80 dark:border-slate-800 text-left flex items-center gap-3.5 transition-colors"
            >
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Search className="w-6 h-6" />
              </div>
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  Browse Dictionary
                </div>
                <p className="text-xs text-slate-500 dark:text-slate-400 leading-snug">
                  Search 189,788 offline medical &amp; general terms and add them to your Study Pool
                </p>
              </div>
            </button>
          )}

          {/* Clean Secondary Actions Row */}
          <div className="grid grid-cols-2 gap-2.5">
            <button
              type="button"
              onClick={() => openTargetTermsModal('list')}
              className="min-h-[48px] px-3 py-2.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
            >
              <ListChecks className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Target List ({dailyPlanResult.newTerms.length}/{masterTargetTerms.length})</span>
            </button>

            <button
              type="button"
              onClick={() => openTargetTermsModal('export')}
              className="min-h-[48px] px-3 py-2.5 rounded-2xl bg-white dark:bg-slate-900 hover:bg-slate-50 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
            >
              <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>HD Study Image</span>
            </button>
          </div>

          {activeModals}
        </div>
      );
    }

    /* ======================================================================
       VIEW 2: SCREEN TERMS (KNOWN VS NEW MASTER TARGET POOL BUILDER)
       ====================================================================== */
    if (studioView === 'triage') {
      return (
        <>
          <StudyTriageSession
            candidateTerms={screeningCandidateTerms}
            masterTargetTermIds={combinedMasterTargetIds}
            dailyNewTarget={activePlan.dailyNewTarget}
            topics={topics}
            topicTermCounts={topicTermCounts}
            screeningTopicId={screeningTopicId}
            onChangeScreeningTopicId={setScreeningTopicId}
            contextSentenceByTermId={contextSentenceByTermId}
            onBackToHub={() => setStudioView('hub')}
            onMarkKnown={handleTriageMarkKnown}
            onAddToMasterTarget={handleAddConfirmedLearnTerm}
            onRemoveFromMasterTarget={handleRemoveFromMasterList}
            onTriggerTTS={onTriggerTTS}
            onStartDailyPlan={() => {
              setStudyScope('due');
              setStudioView('practice');
              buildFreshQueue({ scopeOverride: 'due' });
            }}
            onOpenExportSheet={() => openTargetTermsModal('export')}
            onOpenDictionary={onOpenDictionary}
          />
          {activeModals}
        </>
      );
    }

    /* ======================================================================
       VIEW 3: ACTIVE PRACTICE SESSION (ZERO-CLIPPING 125% SCALE TOP BAR)
       ====================================================================== */
    return (
      <div className="space-y-3 max-w-2xl mx-auto">
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-3.5 border border-slate-200/80 dark:border-slate-800 space-y-2">
          {/* Row 1: 3 clean non-colliding groups: Hub | 1 / 20 | Options + Shuffle */}
          <div className="flex items-center justify-between gap-2">
            <button
              type="button"
              onClick={() => setStudioView('hub')}
              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            >
              <ArrowLeft className="w-4 h-4 shrink-0" />
              <span>Hub</span>
            </button>

            <div className="text-xs sm:text-sm font-mono font-extrabold tabular-nums text-slate-800 dark:text-slate-100 whitespace-nowrap">
              {sessionQueue.length > 0
                ? `${Math.min(queueCursor + 1, sessionQueue.length)} / ${sessionQueue.length}`
                : '0 / 0'}
              {streak >= 2 && (
                <span className="hidden sm:inline font-sans font-extrabold text-emerald-600 dark:text-emerald-400">
                  {' '}· Streak {streak}
                </span>
              )}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => setIsOptionsOpen(true)}
                title="Study Options"
                aria-label="Study Options"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white shrink-0 transition-colors shadow-xs"
              >
                <SlidersHorizontal className="w-4 h-4" />
              </button>
              <button
                type="button"
                onClick={() => {
                  buildFreshQueue();
                  showToast?.('Started a fresh study round.', 'success');
                }}
                title="Shuffle & start new round"
                aria-label="Shuffle and start new round"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: Clean wrapping context line (never crushes or clips at 125% scale) */}
          <div className="flex flex-wrap items-center justify-between gap-x-2 gap-y-0.5 text-[11px] font-bold text-slate-500 dark:text-slate-400 px-0.5">
            <span dir="auto" className="truncate max-w-full">
              <span className="text-emerald-700 dark:text-emerald-400">{scopeLabel}</span>
              {studyScope === 'due'
                ? ' · Master Pool'
                : studyScope === 'all'
                ? ` · ${
                    generalFavoritesOnly
                      ? 'Starred Terms'
                      : activeTopicSourceIds.length > 0
                      ? activeTopicSummary
                      : 'Full Library'
                  }`
                : ` · ${activeTopicSummary}`}{' '}
              · {modeLabel}
            </span>
            <span className="font-mono tabular-nums shrink-0">
              {studyScope === 'due' ? (
                <>
                  New {dailyPlanResult.workloadControl.newCompletedToday}/
                  {dailyPlanResult.isReviewOnlyDay ? 0 : activePlan.dailyNewTarget} · Rev{' '}
                  {dailyPlanResult.workloadControl.reviewCompletedToday}/
                  {activePlan.dailyReviewTarget}
                </>
              ) : studyScope === 'all' ? (
                <>Pool {generalFavoritesOnly ? totalFavCount : totalLibraryLearnableCount}</>
              ) : (
                <>Questions {activeTopicQuizzesCount}</>
              )}
            </span>
          </div>

          {/* Hairline Progress Bar */}
          {sessionQueue.length > 0 && (
            <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className="h-full bg-emerald-500 transition-all duration-300"
                style={{ width: `${progressPercent}%` }}
              />
            </div>
          )}
        </div>

        {/* ==================================================================
            SESSION COMPLETE SUMMARY
           ================================================================== */}
        {isSessionComplete ? (
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/90 dark:border-slate-800 text-center space-y-5 shadow-xs">
            <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
              <Sparkles className="w-7 h-7" />
            </div>
            <div className="space-y-1">
              <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
                Great job! Session complete
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                Your progress has been saved and your spaced repetition schedule updated automatically.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-md mx-auto">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {accuracyPercent}%
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">Accuracy</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {sessionStats.mastered + sessionStats.hard}
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">Mastered</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                  {sessionStats.mistakes.length}
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">To Review</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-1">
              {sessionStats.mistakes.length > 0 && (
                <button
                  type="button"
                  onClick={() => buildFreshQueue({ explicitItems: sessionStats.mistakes })}
                  className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-colors"
                >
                  <RotateCcw className="w-4 h-4" />
                  <span>Review Mistakes ({sessionStats.mistakes.length})</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => buildFreshQueue()}
                className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
                <span>New Round</span>
              </button>
            </div>
          </div>
        ) : !currentItem ? (
          /* ==================================================================
             EMPTY STATE
             ================================================================== */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-4">
            <div className="space-y-1.5">
              <p className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {studyScope === 'topic_quizzes'
                  ? activeTopicSourceIds.length > 0
                    ? 'No quiz questions in the selected topic(s).'
                    : 'No topic quiz questions available yet.'
                  : studyScope === 'all'
                  ? generalFavoritesOnly
                    ? 'No favorite terms available yet.'
                    : 'No learnable terms available in this filter.'
                  : dailyPlanResult.isReviewOnlyDay
                  ? 'No reviews due today on Day 7.'
                  : dailyPlanResult.masterTargetUnstudiedCount === 0
                  ? 'Your Master Target Pool is empty.'
                  : 'All caught up for today!'}
              </p>
              <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                {studyScope === 'topic_quizzes'
                  ? 'Open Options to select another topic, or add quiz questions inside Topics.'
                  : studyScope === 'all'
                  ? 'Try shuffling the full library without filters, or switch back to your Daily Plan.'
                  : dailyPlanResult.masterTargetUnstudiedCount === 0 && !dailyPlanResult.isReviewOnlyDay
                  ? 'Pick unfamiliar terms while reading Topics or tap Screen Terms below to build your Master Target Pool.'
                  : 'You completed today’s scheduled cards. Try General Random Recall or review your Target Pool.'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-2">
              {studyScope === 'topic_quizzes' && activeTopicSourceIds.length > 0 && (
                <button
                  type="button"
                  onClick={() => {
                    handleChangeTopicFocus([]);
                    buildFreshQueue({ scopeOverride: 'topic_quizzes', topicIdsOverride: [] });
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-extrabold transition-colors"
                >
                  Show All Topic Quizzes
                </button>
              )}

              {studyScope === 'all' && (generalFavoritesOnly || activeTopicSourceIds.length > 0) && (
                <button
                  type="button"
                  onClick={() => {
                    setGeneralFavoritesOnly(false);
                    handleChangeTopicFocus([]);
                    buildFreshQueue({
                      scopeOverride: 'all',
                      favoritesOnlyOverride: false,
                      topicIdsOverride: []
                    });
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
                >
                  Shuffle Full Library
                </button>
              )}

              {studyScope === 'due' && (
                <>
                  <button
                    type="button"
                    onClick={() => setStudioView('triage')}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <ClipboardCheck className="w-4 h-4" />
                    <span>Screen Terms</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setStudyScope('all');
                      buildFreshQueue({ scopeOverride: 'all' });
                    }}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <Shuffle className="w-4 h-4" />
                    <span>General Random</span>
                  </button>
                </>
              )}

              {studyScope !== 'due' && (
                <button
                  type="button"
                  onClick={() => {
                    setStudyScope('due');
                    buildFreshQueue({ scopeOverride: 'due' });
                  }}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold transition-colors"
                >
                  Back to Daily Plan
                </button>
              )}

              <button
                type="button"
                onClick={() => setIsOptionsOpen(true)}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Options</span>
              </button>
            </div>
          </div>
        ) : currentTopicQuiz ? (
          /* ==================================================================
             TOPIC QUIZ CENTER QUESTION
             ================================================================== */
          effectiveMode === 'flashcards' ? (
            <div className="space-y-3">
              <div
                onClick={() => setIsFlipped((prev) => !prev)}
                className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-indigo-200/80 dark:border-indigo-900/60 shadow-sm min-h-[280px] flex flex-col justify-between cursor-pointer select-none transition-colors hover:border-indigo-500/50 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300 truncate">
                    <GraduationCap className="w-4 h-4 shrink-0" />
                    <span dir="auto" className="truncate">
                      {getTopicTitleForQuestion(currentTopicQuiz, topicById)}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 shrink-0">
                    {isFlipped ? 'Answer' : QUESTION_TYPE_AR[currentTopicQuiz.type] || 'Topic Question'}
                  </span>
                </div>

                {!isFlipped ? (
                  <div className="space-y-3 my-auto py-2">
                    {currentTopicQuiz.imageUrl && (
                      <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-52 flex items-center justify-center bg-slate-50 dark:bg-slate-950">
                        <img
                          src={offlineQuizImgSrc || currentTopicQuiz.imageUrl}
                          alt={currentTopicQuiz.imageCaption || 'Question image'}
                          className="max-h-52 w-auto object-contain"
                        />
                      </div>
                    )}
                    <p
                      dir="ltr"
                      className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white text-left leading-relaxed"
                    >
                      {currentTopicQuiz.questionEn}
                    </p>
                    {currentTopicQuiz.questionAr && (
                      <p dir="auto" className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                        {currentTopicQuiz.questionAr}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 my-auto py-2">
                    <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                      <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>Correct Answer</span>
                      </div>
                      {currentTopicQuiz.options.length > 0 ? (
                        <div className="space-y-1">
                          {currentTopicQuiz.options
                            .filter((o) =>
                              currentTopicQuiz.correctOptionKeys
                                .map((k) => k.toUpperCase())
                                .includes(o.key.toUpperCase())
                            )
                            .map((o) => (
                              <div
                                key={o.key}
                                dir="ltr"
                                className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white text-left"
                              >
                                {o.key}. {o.textEn}
                                {o.textAr ? (
                                  <span
                                    dir="auto"
                                    className="block text-xs font-bold text-emerald-700 dark:text-emerald-400 mt-0.5"
                                  >
                                    {o.textAr}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                        </div>
                      ) : currentTopicQuiz.matchingPairs?.length ? (
                        <div className="space-y-1 text-xs">
                          {currentTopicQuiz.matchingPairs.map((p) => (
                            <div
                              key={p.id}
                              dir="ltr"
                              className="font-bold text-slate-900 dark:text-white text-left"
                            >
                              {p.leftEn} →{' '}
                              <span className="text-emerald-700 dark:text-emerald-400">
                                {p.rightEn}
                              </span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div
                          dir="ltr"
                          className="text-sm font-mono font-extrabold text-slate-900 dark:text-white text-left"
                        >
                          {(currentTopicQuiz.acceptableAnswers || []).join(' / ')}
                        </div>
                      )}
                    </div>

                    {currentTopicQuiz.explanationAr && (
                      <p dir="auto" className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {currentTopicQuiz.explanationAr}
                      </p>
                    )}

                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center gap-1.5 pt-1"
                    >
                      {(currentTopicQuiz.linkedTermIds || []).slice(0, 3).map((tid) => {
                        const lt = termById.get(tid);
                        if (!lt) return null;
                        return (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => onOpenTermDetail(tid)}
                            className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                          >
                            {lt.term}
                          </button>
                        );
                      })}
                      {currentTopicQuiz.topicId && onOpenTopicFromLibrary && (
                        <button
                          type="button"
                          onClick={() => onOpenTopicFromLibrary(currentTopicQuiz.topicId!)}
                          className="px-2.5 py-1 rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                        >
                          <ExternalLink className="w-3 h-3" />
                          <span>Topic</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 font-bold">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isFlipped ? 'Back to Question' : 'Show Answer'}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'again', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <X className="w-3.5 h-3.5" />
                    <span>Again</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono">{ratingPreviews?.again}</span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'hard', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5" />
                    <span>Hard</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono">{ratingPreviews?.hard}</span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'mastered', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5" />
                    <span>Mastered</span>
                  </span>
                  <span className="text-[10px] opacity-90 font-mono">
                    {ratingPreviews?.mastered}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-indigo-200/80 dark:border-indigo-900/60 space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300 truncate">
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span dir="auto" className="truncate">
                    {getTopicTitleForQuestion(currentTopicQuiz, topicById)}
                  </span>
                </span>
                <span className="text-[11px] font-bold text-slate-400 shrink-0">
                  {QUESTION_TYPE_AR[currentTopicQuiz.type] || 'Topic Question'}
                </span>
              </div>

              {currentTopicQuiz.imageUrl && (
                <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col items-center p-2">
                  <img
                    src={offlineQuizImgSrc || currentTopicQuiz.imageUrl}
                    alt={currentTopicQuiz.imageCaption || 'Question image'}
                    className="max-h-60 w-auto object-contain rounded-xl"
                  />
                </div>
              )}

              <div className="space-y-1.5">
                <p
                  dir="ltr"
                  className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white text-left leading-relaxed"
                >
                  {currentTopicQuiz.questionEn}
                </p>
                {currentTopicQuiz.questionAr && (
                  <p className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                    {currentTopicQuiz.questionAr}
                  </p>
                )}
              </div>

              {(currentTopicQuiz.type === 'single_choice' ||
                currentTopicQuiz.type === 'true_false' ||
                currentTopicQuiz.type === 'image_based' ||
                currentTopicQuiz.type === 'multiple_select') && (
                <div className="space-y-2">
                  {currentTopicQuiz.options.map((opt) => {
                    const keyUp = opt.key.toUpperCase();
                    const isSelected = quizSelectedKeys.includes(keyUp);
                    const isCorrectKey = currentTopicQuiz.correctOptionKeys
                      .map((k) => k.toUpperCase())
                      .includes(keyUp);
                    const answered = quizSubmittedResult !== 'idle';

                    let cls =
                      'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 hover:border-indigo-500/60';
                    if (answered && isCorrectKey) {
                      cls =
                        'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                    } else if (answered && isSelected && !isCorrectKey) {
                      cls = 'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200';
                    } else if (!answered && isSelected) {
                      cls = 'bg-indigo-500/15 border-indigo-500 text-indigo-900 dark:text-indigo-200';
                    }

                    return (
                      <button
                        key={opt.key}
                        type="button"
                        disabled={answered}
                        onClick={() => {
                          if (currentTopicQuiz.type === 'multiple_select') {
                            setQuizSelectedKeys((prev) =>
                              prev.includes(keyUp)
                                ? prev.filter((k) => k !== keyUp)
                                : [...prev, keyUp]
                            );
                          } else {
                            setQuizSelectedKeys([keyUp]);
                            handleSubmitTopicQuiz([keyUp]);
                          }
                        }}
                        className={`w-full min-h-[50px] px-4 py-3 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-3 transition-colors ${cls}`}
                      >
                        <div className="flex-1 min-w-0 space-y-0.5">
                          <div dir="ltr" className="text-left break-words">
                            <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400 mr-2">
                              {opt.key}.
                            </span>
                            <span>{opt.textEn}</span>
                          </div>
                          {opt.textAr && (
                            <div dir="auto" className="text-[11px] opacity-85">{opt.textAr}</div>
                          )}
                        </div>
                        {answered && isCorrectKey && (
                          <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                        {answered && isSelected && !isCorrectKey && (
                          <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}

                  {currentTopicQuiz.type === 'multiple_select' && quizSubmittedResult === 'idle' && (
                    <button
                      type="button"
                      disabled={quizSelectedKeys.length === 0}
                      onClick={() => handleSubmitTopicQuiz()}
                      className="w-full min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-extrabold"
                    >
                      Check Answers ({quizSelectedKeys.length})
                    </button>
                  )}
                </div>
              )}

              {(currentTopicQuiz.type === 'fill_blank' ||
                currentTopicQuiz.type === 'short_answer') && (
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSubmitTopicQuiz();
                  }}
                  className="space-y-2.5"
                >
                  <MobileSafeInput
                    ref={quizInputRef}
                    type="text"
                    dir="auto"
                    value={quizTextAnswer}
                    disabled={quizSubmittedResult !== 'idle'}
                    onValueChange={setQuizTextAnswer}
                    placeholder="Type your answer..."
                    className="w-full min-h-[48px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-indigo-500 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none text-left"
                  />
                  {quizSubmittedResult === 'idle' && (
                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={handleRevealTopicQuizAnswer}
                        className="min-h-[46px] px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                      >
                        Reveal
                      </button>
                      <button
                        type="submit"
                        disabled={!quizTextAnswer.trim()}
                        className="col-span-2 min-h-[46px] px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-extrabold"
                      >
                        Check
                      </button>
                    </div>
                  )}
                </form>
              )}

              {currentTopicQuiz.type === 'matching' && (
                <div className="space-y-2.5">
                  {(currentTopicQuiz.matchingPairs || []).map((pair) => {
                    const selectedVal = quizMatchingMap[pair.id] || '';
                    const answered = quizSubmittedResult !== 'idle';
                    const isPairOk = selectedVal === pair.rightEn;
                    return (
                      <div
                        key={pair.id}
                        className={`p-3 rounded-2xl border space-y-2 ${
                          answered
                            ? isPairOk
                              ? 'bg-emerald-500/10 border-emerald-500/40'
                              : 'bg-rose-500/10 border-rose-500/40'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        <div
                          dir="ltr"
                          className="text-xs font-extrabold text-slate-900 dark:text-white text-left"
                        >
                          {pair.leftEn}
                        </div>
                        <select
                          disabled={answered}
                          value={selectedVal}
                          onChange={(e) =>
                            setQuizMatchingMap((prev) => ({
                              ...prev,
                              [pair.id]: e.target.value
                            }))
                          }
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-800 dark:text-slate-100"
                        >
                          <option value="">Select the matching answer...</option>
                          {matchingRightChoices.map((rc) => (
                            <option key={rc} value={rc}>
                              {rc}
                            </option>
                          ))}
                        </select>
                        {answered && !isPairOk && (
                          <div
                            dir="ltr"
                            className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 text-left"
                          >
                            Correct: {pair.rightEn}
                          </div>
                        )}
                      </div>
                    );
                  })}

                  {quizSubmittedResult === 'idle' && (
                    <button
                      type="button"
                      onClick={() => handleSubmitTopicQuiz()}
                      className="w-full min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-500 text-white text-sm font-extrabold"
                    >
                      Check Matching
                    </button>
                  )}
                </div>
              )}

              {quizSubmittedResult !== 'idle' && (
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-3">
                  <div
                    className={`text-xs font-extrabold flex items-center gap-1.5 ${
                      quizSubmittedResult === 'correct'
                        ? 'text-emerald-600 dark:text-emerald-400'
                        : 'text-rose-600 dark:text-rose-400'
                    }`}
                  >
                    {quizSubmittedResult === 'correct' ? (
                      <>
                        <CheckCircle2 className="w-4 h-4" />
                        <span>Correct Answer</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4" />
                        <span>
                          Incorrect Answer
                          {(currentTopicQuiz.type === 'fill_blank' ||
                            currentTopicQuiz.type === 'short_answer') &&
                          currentTopicQuiz.acceptableAnswers?.length
                            ? ` — Correct: ${currentTopicQuiz.acceptableAnswers[0]}`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {currentTopicQuiz.explanationAr && (
                    <p dir="auto" className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {currentTopicQuiz.explanationAr}
                    </p>
                  )}
                  {currentTopicQuiz.explanationEn && (
                    <p
                      dir="ltr"
                      className="text-xs text-slate-500 dark:text-slate-400 text-left leading-relaxed"
                    >
                      {currentTopicQuiz.explanationEn}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(currentTopicQuiz.linkedTermIds || []).slice(0, 3).map((tid) => {
                      const lt = termById.get(tid);
                      if (!lt) return null;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => onOpenTermDetail(tid)}
                          className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200"
                        >
                          {lt.term} · {lt.translation}
                        </button>
                      );
                    })}
                    {currentTopicQuiz.topicId && onOpenTopicFromLibrary && (
                      <button
                        type="button"
                        onClick={() => onOpenTopicFromLibrary(currentTopicQuiz.topicId!)}
                        className="px-2.5 py-1 rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                      >
                        <ExternalLink className="w-3 h-3" />
                        <span>Open Topic</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setQueueCursor((prev) => prev + 1)}
                    className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          )
        ) : currentTerm && effectiveMode === 'flashcards' ? (
          /* ==================================================================
             TERM: SMART SM-2 FLASHCARD WITH CONTEXTUAL SENTENCE
             ================================================================== */
          <div className="space-y-3">
            <div
              onClick={() => setIsFlipped((prev) => !prev)}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-9 border border-slate-200/90 dark:border-slate-800 shadow-sm min-h-[270px] flex flex-col items-center justify-center text-center cursor-pointer select-none transition-colors hover:border-emerald-500/40 relative"
            >
              <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-mono truncate">
                  {currentTerm.srsData
                    ? currentTerm.srsData.repetitions === 0
                      ? 'Re-test'
                      : `Review · ${currentTerm.srsData.repetitions}`
                    : studyScope === 'all'
                    ? 'Random'
                    : 'New Target'}{' '}
                  · {resolveTermVocabCategory(currentTerm)}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {onToggleAlreadyKnownTerm && (
                    <button
                      type="button"
                      onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                      title="Mark as already known"
                      aria-label="Mark as already known"
                      className="min-h-[34px] px-2.5 flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 text-[11px] font-extrabold whitespace-nowrap transition-colors"
                    >
                      <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                      <span>Know It</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteTerm(currentTerm.id, e);
                    }}
                    aria-label="Add to favorites"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        currentTerm.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                      }`}
                    />
                  </button>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onOpenTermDetail(currentTerm.id);
                    }}
                    aria-label="View term details"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-emerald-600"
                  >
                    <BookOpen className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {!isFlipped ? (
                <div className="space-y-3 my-8 max-w-md w-full">
                  {direction === 'en-ar' ? (
                    <>
                      <h3
                        dir="ltr"
                        className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white tracking-tight break-words"
                      >
                        {currentTerm.term}
                      </h3>
                      <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTriggerTTS(currentTerm.term, `fc-tts-${currentTerm.id}`, 'en-US');
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600"
                        >
                          <Volume2 className="w-4 h-4" />
                          <span>Pronounce</span>
                        </button>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTriggerTTS(currentTerm.term, `fc-tts-slow-${currentTerm.id}`, 'en-US', 0.7);
                          }}
                          className="inline-flex items-center gap-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-extrabold hover:text-emerald-600"
                          title="Slow pronunciation (0.7x)"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>0.7x</span>
                        </button>
                        {currentTermContext && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              setShowCardContext((v) => !v);
                            }}
                            className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-bold"
                          >
                            <MessageSquareQuote className="w-3.5 h-3.5" />
                            <span>{showCardContext ? 'Hide Context' : 'Context'}</span>
                          </button>
                        )}
                      </div>
                      {showCardContext && currentTermContext && (
                        <p
                          dir="ltr"
                          onClick={(e) => e.stopPropagation()}
                          className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-left leading-relaxed"
                        >
                          {currentTermContext.en}
                        </p>
                      )}
                    </>
                  ) : (
                    <>
                      <h3
                        dir="auto"
                        className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
                      >
                        {currentTerm.translation}
                      </h3>
                      {currentTerm.definitionAr && (
                        <p
                          dir="auto"
                          className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-3"
                        >
                          {currentTerm.definitionAr}
                        </p>
                      )}
                      {currentTermMaskedContext && (
                        <div className="pt-1">
                          {!showCardContext ? (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                setShowCardContext(true);
                              }}
                              className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-bold"
                            >
                              <MessageSquareQuote className="w-3.5 h-3.5" />
                              <span>Context Clue</span>
                            </button>
                          ) : (
                            <p
                              dir="ltr"
                              onClick={(e) => e.stopPropagation()}
                              className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-left leading-relaxed"
                            >
                              {currentTermMaskedContext}
                            </p>
                          )}
                        </div>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-3 my-8 max-w-md w-full">
                  {direction === 'en-ar' ? (
                    <div
                      dir="auto"
                      className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
                    >
                      {currentTerm.translation}
                    </div>
                  ) : (
                    <div className="space-y-1">
                      <div
                        dir="ltr"
                        className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white break-words"
                      >
                        {currentTerm.term}
                      </div>
                      {true && (
                        <p dir="ltr" className="text-xs font-mono text-slate-400">
                          
                        </p>
                      )}
                    </div>
                  )}

                  {currentTerm.definitionAr && (
                    <p
                      dir="auto"
                      className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed"
                    >
                      {currentTerm.definitionAr}
                    </p>
                  )}

                  {currentTermContext && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-1.5 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p
                          dir="ltr"
                          className="text-xs font-mono text-slate-700 dark:text-slate-200 text-left flex-1 leading-relaxed"
                        >
                          {currentTermContext.en}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerTTS(
                              currentTermContext.en,
                              `fc-ex-${currentTerm.id}`,
                              'en-US'
                            )
                          }
                          aria-label="Pronounce sentence"
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {currentTermContext.ar && (
                        <p dir="auto" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                          {currentTermContext.ar}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="absolute bottom-3.5 flex items-center gap-2 text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isFlipped ? 'Back' : 'Flip Card'}</span>
                <span className="hidden sm:inline text-[10px] font-mono text-slate-400 font-semibold">
                  · Space flip · 1/2/3 rate
                </span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'again', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center gap-0.5"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <X className="w-3.5 h-3.5" />
                  <span>Again</span>
                </span>
                <span className="text-[10px] opacity-80 font-mono">{ratingPreviews?.again}</span>
              </button>
              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'hard', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Hard</span>
                </span>
                <span className="text-[10px] opacity-80 font-mono">{ratingPreviews?.hard}</span>
              </button>
              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'mastered', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5 shadow-xs"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5" />
                  <span>Mastered</span>
                </span>
                <span className="text-[10px] opacity-90 font-mono">
                  {ratingPreviews?.mastered}
                </span>
              </button>
            </div>
          </div>
        ) : currentTerm && effectiveMode === 'mcq' ? (
          /* ==================================================================
             TERM: SMART 4-CHOICE QUIZ WITH CONTEXTUAL SENTENCE
             ================================================================== */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 text-center space-y-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono truncate">
                {currentTerm.srsData
                  ? currentTerm.srsData.repetitions === 0
                    ? 'Re-test'
                    : `Review · ${currentTerm.srsData.repetitions}`
                  : studyScope === 'all'
                  ? 'Random'
                  : 'New Target'}{' '}
                · {resolveTermVocabCategory(currentTerm)}
              </span>
              <div className="flex items-center gap-1">
                {onToggleAlreadyKnownTerm && (
                  <button
                    type="button"
                    onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                    title="Mark as already known"
                    aria-label="Mark as already known"
                    className="min-h-[32px] px-2.5 flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 text-[11px] font-extrabold whitespace-nowrap transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Know It</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => onToggleFavoriteTerm(currentTerm.id, e)}
                  aria-label="Add to favorites"
                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Star
                    className={`w-4 h-4 ${
                      currentTerm.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                    }`}
                  />
                </button>
                <button
                  type="button"
                  onClick={() => onOpenTermDetail(currentTerm.id)}
                  aria-label="Details"
                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-emerald-600"
                >
                  <BookOpen className="w-4 h-4" />
                </button>
              </div>
            </div>

            {direction === 'en-ar' ? (
              <div className="space-y-2 py-1">
                <h3
                  dir="ltr"
                  className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white break-words"
                >
                  {currentTerm.term}
                </h3>
                {true && (
                  <p dir="ltr" className="text-xs font-mono text-slate-400">
                    
                  </p>
                )}
                <div className="flex items-center justify-center gap-2">
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerTTS(currentTerm.term, `mcq-tts-${currentTerm.id}`, 'en-US')
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Pronounce</span>
                  </button>
                  {currentTermContext && selectedMcqId === null && (
                    <button
                      type="button"
                      onClick={() => setShowCardContext((v) => !v)}
                      className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-bold"
                    >
                      <MessageSquareQuote className="w-3.5 h-3.5" />
                      <span>{showCardContext ? 'Hide Context' : 'Context Clue'}</span>
                    </button>
                  )}
                </div>
                {showCardContext && selectedMcqId === null && currentTermContext && (
                  <p
                    dir="ltr"
                    className="text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-left leading-relaxed"
                  >
                    {currentTermContext.en}
                  </p>
                )}
              </div>
            ) : (
              <div className="space-y-2 py-1">
                <h3
                  dir="auto"
                  className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
                >
                  {currentTerm.translation}
                </h3>
                {currentTerm.definitionAr && (
                  <p
                    dir="auto"
                    className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto line-clamp-2"
                  >
                    {currentTerm.definitionAr}
                  </p>
                )}
                {currentTermMaskedContext && selectedMcqId === null && (
                  <div>
                    <button
                      type="button"
                      onClick={() => setShowCardContext((v) => !v)}
                      className="inline-flex items-center gap-1.5 min-h-[34px] px-3 py-1 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-xs font-bold"
                    >
                      <MessageSquareQuote className="w-3.5 h-3.5" />
                      <span>{showCardContext ? 'Hide Context' : 'Context Clue'}</span>
                    </button>
                    {showCardContext && (
                      <p
                        dir="ltr"
                        className="mt-2 text-xs font-mono text-slate-600 dark:text-slate-300 bg-slate-50 dark:bg-slate-950 p-3 rounded-2xl border border-slate-200/80 dark:border-slate-800 text-left leading-relaxed"
                      >
                        {currentTermMaskedContext}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1 text-left">
              {termMcqOptions.map((opt) => {
                const isSelected = selectedMcqId === opt.id;
                const isAnswer = opt.id === currentTerm.id;
                const answered = selectedMcqId !== null;

                let stateClasses =
                  'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 hover:border-emerald-500/60';
                if (answered && isAnswer) {
                  stateClasses =
                    'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200';
                } else if (answered && isSelected && !isAnswer) {
                  stateClasses =
                    'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200';
                } else if (answered) {
                  stateClasses =
                    'bg-slate-50/50 dark:bg-slate-950/40 border-slate-200/60 dark:border-slate-800/60 text-slate-400';
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={answered}
                    onClick={() => handleSelectTermMcq(opt)}
                    dir={direction === 'en-ar' ? 'auto' : 'ltr'}
                    className={`min-h-[54px] px-4 py-3 rounded-2xl border text-xs sm:text-sm font-extrabold flex items-center justify-between gap-2 transition-colors ${stateClasses}`}
                  >
                    <span className="break-words text-start flex-1">
                      {direction === 'en-ar' ? opt.translation : opt.term}
                    </span>
                    {answered && isAnswer && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    )}
                    {answered && isSelected && !isAnswer && (
                      <X className="w-4 h-4 text-rose-600 dark:text-rose-400 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>

            {selectedMcqId !== null && (
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5 text-left">
                {currentTerm.definitionAr && (
                  <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-center">
                    {currentTerm.definitionAr}
                  </p>
                )}
                {currentTermContext && (
                  <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        dir="ltr"
                        className="text-xs font-mono text-slate-800 dark:text-slate-100 flex-1 leading-relaxed"
                      >
                        {currentTermContext.en}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onTriggerTTS(
                            currentTermContext.en,
                            `mcq-ex-${currentTerm.id}`,
                            'en-US'
                          )
                        }
                        aria-label="Pronounce sentence"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shrink-0"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {currentTermContext.ar && (
                      <p dir="auto" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                        {currentTermContext.ar}
                      </p>
                    )}
                  </div>
                )}
                <button
                  type="button"
                  onClick={() => setQueueCursor((prev) => prev + 1)}
                  className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                >
                  Next
                </button>
              </div>
            )}
          </div>
        ) : currentTerm ? (
          /* ==================================================================
             TERM: ACTIVE RECALL SPELLING WITH CONTEXTUAL CLOZE
             ================================================================== */
          <form
            onSubmit={handleCheckSpellingOrCloze}
            className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 space-y-4"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono truncate">
                {currentTerm.srsData
                  ? currentTerm.srsData.repetitions === 0
                    ? 'Re-test'
                    : `Review · ${currentTerm.srsData.repetitions}`
                  : studyScope === 'all'
                  ? 'Random'
                  : 'New Target'}{' '}
                · {resolveTermVocabCategory(currentTerm)}
              </span>
              <div className="flex items-center gap-1">
                {onToggleAlreadyKnownTerm && (
                  <button
                    type="button"
                    onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                    title="Mark as already known"
                    aria-label="Mark as already known"
                    className="min-h-[32px] px-2.5 flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-600 dark:text-slate-300 text-[11px] font-extrabold whitespace-nowrap transition-colors"
                  >
                    <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                    <span>Know It</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={(e) => onToggleFavoriteTerm(currentTerm.id, e)}
                  aria-label="Add to favorites"
                  className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                >
                  <Star
                    className={`w-4 h-4 ${
                      currentTerm.favorite ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
                    }`}
                  />
                </button>
              </div>
            </div>

            <div className="text-center space-y-2 py-1">
              <h3
                dir="auto"
                className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
              >
                {currentTerm.translation}
              </h3>
              {currentTerm.definitionAr && (
                <p
                  dir="auto"
                  className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed"
                >
                  {currentTerm.definitionAr}
                </p>
              )}

              {currentTermMaskedContext && spellingResult === 'idle' && (
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-left max-w-md mx-auto space-y-1">
                  <div className="text-[10px] font-extrabold uppercase tracking-wider text-sky-600 dark:text-sky-400">
                    Context Sentence
                  </div>
                  <p dir="ltr" className="text-xs font-mono text-slate-700 dark:text-slate-200 leading-relaxed">
                    {currentTermMaskedContext}
                  </p>
                </div>
              )}

              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onTriggerTTS(currentTerm.term, `spell-tts-${currentTerm.id}`, 'en-US')
                  }
                  className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                >
                  <Volume2 className="w-3.5 h-3.5" />
                  <span>Pronounce</span>
                </button>
                {spellingResult === 'idle' && hintLevel < 2 && (
                  <button
                    type="button"
                    onClick={() => setHintLevel((prev) => Math.min(2, prev + 1))}
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold"
                  >
                    <HelpCircle className="w-3.5 h-3.5" />
                    <span>Hint</span>
                  </button>
                )}
              </div>

              {hintLevel > 0 && spellingResult === 'idle' && (
                <div
                  dir="ltr"
                  className="font-mono text-sm font-bold tracking-widest text-amber-700 dark:text-amber-300 pt-1"
                >
                  {buildSpellingHint(currentTerm.term, hintLevel)}
                </div>
              )}
            </div>

            <div className="space-y-2.5">
              <MobileSafeInput
                ref={spellingInputRef}
                type="text"
                dir="ltr"
                value={spellingInput}
                disabled={spellingResult !== 'idle'}
                onValueChange={setSpellingInput}
                placeholder="Type medical term in English..."
                className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-base font-mono font-bold text-slate-900 dark:text-white outline-none text-left [user-select:text]"
              />

              {spellingResult === 'idle' ? (
                <div className="grid grid-cols-3 gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      setSpellingResult('wrong');
                      recordOutcomeForCurrentItem(currentItem, 'again', false);
                    }}
                    className="min-h-[48px] px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                  >
                    Reveal
                  </button>
                  <button
                    type="submit"
                    disabled={!spellingInput.trim()}
                    className="col-span-2 min-h-[48px] px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-extrabold"
                  >
                    Check
                  </button>
                </div>
              ) : (
                <div className="space-y-3 pt-1">
                  <div
                    className={`p-3.5 rounded-2xl border text-xs sm:text-sm space-y-2 ${
                      spellingResult === 'correct'
                        ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-200'
                        : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-200'
                    }`}
                  >
                    <div className="font-extrabold flex items-center gap-1.5">
                      {spellingResult === 'correct' ? (
                        <>
                          <CheckCircle2 className="w-4 h-4 shrink-0" />
                          <span>Correct!</span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-4 h-4 shrink-0" />
                          <span>Correct term:</span>
                        </>
                      )}
                    </div>
                    <div
                      dir="ltr"
                      className="text-lg font-mono font-extrabold text-slate-900 dark:text-white text-left"
                    >
                      {currentTerm.term}
                    </div>
                    {currentTermContext && (
                      <div className="pt-2 border-t border-black/10 dark:border-white/10 space-y-1 text-left">
                        <div className="flex items-start justify-between gap-2">
                          <p dir="ltr" className="text-xs font-mono text-slate-700 dark:text-slate-200 flex-1 leading-relaxed">
                            {currentTermContext.en}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerTTS(
                                currentTermContext.en,
                                `spell-ex-${currentTerm.id}`,
                                'en-US'
                              )
                            }
                            aria-label="Pronounce sentence"
                            className="p-1.5 rounded-lg bg-white/80 dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shrink-0"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                        {currentTermContext.ar && (
                          <p dir="auto" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400">
                            {currentTermContext.ar}
                          </p>
                        )}
                      </div>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setQueueCursor((prev) => prev + 1)}
                    className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold"
                  >
                    Next
                  </button>
                </div>
              )}
            </div>
          </form>
        ) : null}

        {activeModals}
      </div>
    );
  }
);
