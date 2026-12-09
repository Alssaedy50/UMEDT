import React, { useMemo, useState, useEffect, useRef } from 'react';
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
  Layers,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Sparkles,
  Keyboard,
  ArrowLeftRight,
  SlidersHorizontal,
  GraduationCap,
  MessageSquareQuote,
  ExternalLink,
  Wand2,
  CheckCheck,
  Image as ImageIcon,
  ListChecks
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
  loadStudyStudioPrefs,
  saveStudyStudioPrefs,
  computeNextSm2Rated,
  formatNextIntervalAr,
  buildSmartTermDistractors,
  buildSmartSentenceDistractors,
  buildSentenceClozeTarget,
  buildSpellingHint,
  buildDynamicStudyQueue,
  buildUnifiedVocabularyDailyPlanQueue,
  syncWeeklyCycleForDate,
  VOCABULARY_CATEGORIES,
  resolveEffectiveModeForItem,
  getTopicTitleForQuestion,
  shuffleCopy
} from '../utils/studyStudioEngine';
import { MobileSafeInput, MobileSafeNumericInput } from './MobileSafeInput';
import { StudySourcePickerModal, PickerTabKey } from './StudySourcePickerModal';
import { TargetedNewTermsModal, TargetedTermsModalTab } from './TargetedNewTermsModal';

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
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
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
    onToggleFavoriteSentence,
    onOpenTermDetail,
    onOpenTopicFromLibrary,
    onToggleAlreadyKnownTerm,
    showToast
  }) => {
    const [prefs, setPrefs] = useState<StudyStudioPersistedPrefs>(() => loadStudyStudioPrefs());
    const [studyMode, setStudyMode] = useState<MemorizationMode>('adaptive');
    const [studyScope, setStudyScope] = useState<MemorizationScope>('due');
    const [direction, setDirection] = useState<MemorizationDirection>('en-ar');

    // Unified daily vocabulary plan shared with the app's persistent storage.
    const [localPlan, setLocalPlan] = useState<VocabularyStudyPlanState>(() =>
      syncWeeklyCycleForDate(loadVocabularyPlan())
    );
    const [isPlanConfigOpen, setIsPlanConfigOpen] = useState(false);
    const activePlan = useMemo(() => syncWeeklyCycleForDate(localPlan), [localPlan]);

    useEffect(() => {
      const onPlanUpdate = (ev: Event) => {
        const detail = (ev as CustomEvent<VocabularyStudyPlanState>).detail;
        if (detail && typeof detail === 'object') {
          setLocalPlan(normalizeVocabularyPlanState(detail));
        }
      };
      window.addEventListener('umed:vocabulary-plan-updated', onPlanUpdate);
      return () => window.removeEventListener('umed:vocabulary-plan-updated', onPlanUpdate);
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

    const activeTopicSourceIds = activePlan.selectedTopicIds ?? prefs.selectedTopicIds;
    const categoryWeightsKey = useMemo(
      () => JSON.stringify(activePlan.categoryWeights),
      [activePlan.categoryWeights]
    );
    const topicSourceIdsKey = useMemo(
      () => JSON.stringify(activeTopicSourceIds),
      [activeTopicSourceIds]
    );

    const dailyPlanResult = useMemo(
      () => buildUnifiedVocabularyDailyPlanQueue({ terms: validStudyTerms, plan: activePlan, selectedTopicIds: activeTopicSourceIds }),
      [validStudyTerms, activePlan, activeTopicSourceIds]
    );

    // Upcoming unstudied terms pool (ensures user can always preview & export HD sheets even on Day 7 or after meeting daily quota)
    const upcomingNewTerms = useMemo(() => {
      const selectedTopicSet = new Set(activeTopicSourceIds || []);
      const filtered = validStudyTerms.filter((t) => {
        if (t.alreadyKnown) return false;
        if (t.srsData) return false;
        if (selectedTopicSet.size === 0) return true;
        const tIds = t.linkedTopicIds || [];
        return tIds.some((id) => selectedTopicSet.has(id));
      });
      const richness = (t: DictionaryTerm) =>
        (t.favorite ? 100 : 0) +
        (t.phonetic?.trim() ? 4 : 0) +
        (t.definitionAr?.trim() ? 4 : 0) +
        (Array.isArray(t.examples) && t.examples.length > 0 ? 3 : 0);
      return [...filtered]
        .sort((a, b) => richness(b) - richness(a))
        .slice(0, Math.max(activePlan.dailyNewTarget, 20));
    }, [validStudyTerms, activeTopicSourceIds, activePlan.dailyNewTarget]);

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
      () => prefs.selectedTermIds.filter((id) => termById.has(id)),
      [prefs.selectedTermIds, termById]
    );
    const activeSelectedSentenceIds = useMemo(
      () => prefs.selectedSentenceIds.filter((id) => sentenceById.has(id)),
      [prefs.selectedSentenceIds, sentenceById]
    );
    const activeSelectedTopicQuizIds = useMemo(
      () => prefs.selectedTopicQuizIds.filter((id) => quizById.has(id)),
      [prefs.selectedTopicQuizIds, quizById]
    );

    const totalCustomSelectedCount =
      activeSelectedTermIds.length +
      activeSelectedSentenceIds.length +
      activeSelectedTopicQuizIds.length;

    const totalFavCount = useMemo(
      () =>
        validStudyTerms.filter((t) => t.favorite).length +
        validStudySentences.filter((s) => s.favorite).length,
      [validStudyTerms, validStudySentences]
    );

    // Active session state
    const [sessionQueue, setSessionQueue] = useState<StudyQueueItem[]>([]);
    const [queueCursor, setQueueCursor] = useState<number>(0);
    const [isFlipped, setIsFlipped] = useState<boolean>(false);
    const [streak, setStreak] = useState<number>(0);

    // MCQ & Spelling state
    const [selectedMcqId, setSelectedMcqId] = useState<string | null>(null);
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
      customSentenceIdsOverride?: string[];
      customTopicQuizIdsOverride?: string[];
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
      if (activeScope === 'due') {
        const planQueue = buildUnifiedVocabularyDailyPlanQueue({
          terms: validStudyTerms,
          plan: activePlan,
          selectedTopicIds: activeTopicSourceIds
        });
        setSessionQueue(planQueue.queue);
      } else {
        const result = buildDynamicStudyQueue({
          scope: activeScope,
          terms: validStudyTerms,
          sentences: validStudySentences,
          topicQuestions,
          selectedCategory: 'الكل',
          selectedSpecialty: 'الكل',
          selectedCollection: 'الكل',
          sessionSize: activeScope === 'favorites' ? 35 : 15,
          selectedTermIds: options?.customTermIdsOverride ?? activeSelectedTermIds,
          selectedSentenceIds: options?.customSentenceIdsOverride ?? activeSelectedSentenceIds,
          selectedTopicQuizIds: options?.customTopicQuizIdsOverride ?? activeSelectedTopicQuizIds,
          includeFavoriteTerms: true,
          includeFavoriteSentences: true,
          autoIncludeMatchedTopicQuizzes: prefs.autoIncludeMatchedTopicQuizzes,
          maxAutoTopicQuizzes: 6,
          topicQuizSrs: prefs.topicQuizSrs
        });
        const filteredQueue = dailyPlanResult.isReviewOnlyDay
          ? result.queue.filter(
              (item) => item.kind !== 'term' || Boolean(termById.get(item.id)?.srsData)
            )
          : result.queue;
        setSessionQueue(filteredQueue);
      }
      setQueueCursor(0);
      setStreak(0);
      resetCardLocalState();
      setSessionStats({ mastered: 0, hard: 0, again: 0, mistakes: [] });
    };

    useEffect(() => {
      buildFreshQueue();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      studyScope,
      prefs.autoIncludeMatchedTopicQuizzes,
      dataRevision,
      activePlan.dailyNewTarget,
      activePlan.dailyReviewTarget,
      dailyPlanResult.isReviewOnlyDay,
      categoryWeightsKey,
      topicSourceIdsKey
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

    const currentSentence: LinkedSentence | null = useMemo(() => {
      if (!currentItem || currentItem.kind !== 'sentence') return null;
      return sentenceById.get(currentItem.id) || null;
    }, [currentItem, sentenceById]);

    const currentTopicQuiz: UnifiedQuizQuestion | null = useMemo(() => {
      if (!currentItem || currentItem.kind !== 'topic_quiz') return null;
      return quizById.get(currentItem.id) || null;
    }, [currentItem, quizById]);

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

    const sentenceMcqOptions = useMemo(() => {
      if (effectiveMode !== 'mcq' || !currentSentence) return [];
      return buildSmartSentenceDistractors(currentSentence, validStudySentences, direction);
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [effectiveMode, currentSentence?.id, queueCursor, direction]);

    const sentenceCloze = useMemo(() => {
      if (!currentSentence) return null;
      return buildSentenceClozeTarget(currentSentence, termById);
    }, [currentSentence, termById]);

    const matchingRightChoices = useMemo(() => {
      if (!currentTopicQuiz || currentTopicQuiz.type !== 'matching') return [];
      return shuffleCopy((currentTopicQuiz.matchingPairs || []).map((p) => p.rightEn));
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [currentTopicQuiz?.id, queueCursor]);

    const currentSrsData: SpacedRepetitionData | undefined = useMemo(() => {
      if (currentTerm) return currentTerm.srsData;
      if (currentSentence) return currentSentence.srsData;
      if (currentTopicQuiz) return prefs.topicQuizSrs[currentTopicQuiz.id];
      return undefined;
    }, [currentTerm, currentSentence, currentTopicQuiz, prefs.topicQuizSrs]);

    const ratingPreviews = useMemo(() => {
      if (!currentItem) return null;
      return {
        again: formatNextIntervalAr(computeNextSm2Rated(currentSrsData, 'again'), 'again'),
        hard: formatNextIntervalAr(computeNextSm2Rated(currentSrsData, 'hard'), 'hard'),
        mastered: formatNextIntervalAr(computeNextSm2Rated(currentSrsData, 'mastered'), 'mastered')
      };
    }, [currentItem, currentSrsData]);

    const recordOutcomeForCurrentItem = (
      item: StudyQueueItem,
      grade: Sm2RatingGrade,
      autoAdvance: boolean
    ) => {
      const nextSrs = computeNextSm2Rated(currentSrsData, grade);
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

      // Automatically bring back missed items once later in the session to lock in memory
      if (grade === 'again') {
        const appearances = sessionQueue.filter((qItem) => qItem.key === item.key).length;
        if (appearances < 2) {
          setSessionQueue((prev) => [...prev, item]);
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

    const handleSelectSentenceMcq = (chosen: LinkedSentence) => {
      if (!currentItem || !currentSentence || selectedMcqId !== null) return;
      setSelectedMcqId(chosen.id);
      const isCorrect = chosen.id === currentSentence.id;
      recordOutcomeForCurrentItem(currentItem, isCorrect ? 'mastered' : 'again', false);
    };

    const handleCheckSpellingOrCloze = (e?: React.FormEvent) => {
      if (e) e.preventDefault();
      if (!currentItem || spellingResult !== 'idle') return;
      const rawUser = (spellingInputRef.current?.value ?? spellingInput).trim();
      if (!rawUser) return;

      const expectedText = currentTerm?.term || sentenceCloze?.targetWord || '';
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
        if (isPickerOpen || targetTermsModal.open || isSessionComplete || !currentItem) return;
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

        if (effectiveMode === 'flashcards' && (currentTerm || currentSentence)) {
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
      isPickerOpen,
      targetTermsModal.open,
      isSessionComplete,
      currentItem,
      currentTerm,
      currentSentence,
      currentTopicQuiz,
      effectiveMode,
      selectedMcqId,
      spellingResult,
      quizSubmittedResult
    ]);

    const categoryWeightsSum = useMemo(
      () =>
        VOCABULARY_CATEGORIES.reduce(
          (acc, cat) => acc + (Number(activePlan.categoryWeights[cat]) || 0),
          0
        ),
      [activePlan.categoryWeights]
    );

    const totalAnswered = sessionStats.mastered + sessionStats.hard + sessionStats.again;
    const accuracyPercent =
      totalAnswered > 0
        ? Math.round(((sessionStats.mastered + sessionStats.hard) / totalAnswered) * 100)
        : 0;
    const progressPercent =
      sessionQueue.length > 0
        ? Math.min(100, Math.round((queueCursor / sessionQueue.length) * 100))
        : 0;

    return (
      <div className="space-y-3.5 max-w-2xl mx-auto">
        {/* ==================================================================
            CALM, STREAMLINED 2-ROW TOP CONTROL BAR
           ================================================================== */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-3.5 sm:p-4 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
          {/* Row 1: Navigation + Counter + Essential Actions */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <ArrowLeft className="w-4 h-4" />
                <span>Back</span>
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  Study &amp; Recall Studio
                </h2>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-1.5">
                  <span>
                    {sessionQueue.length > 0
                      ? `${Math.min(queueCursor + 1, sessionQueue.length)} / ${sessionQueue.length}`
                      : '0 / 0'}
                  </span>
                  {streak >= 2 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans font-extrabold text-emerald-600 dark:text-emerald-400">
                        Streak {streak}
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={() => openPickerOn('terms')}
                className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>Customize</span>
              </button>
              {studyMode !== 'spelling' && (
                <button
                  type="button"
                  onClick={() =>
                    setDirection((prev) => (prev === 'en-ar' ? 'ar-en' : 'en-ar'))
                  }
                  title="Switch study direction"
                  aria-label="Switch study direction"
                  className="min-h-[38px] px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span className="hidden sm:inline">
                    {direction === 'en-ar' ? 'EN→AR' : 'AR→EN'}
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => buildFreshQueue()}
                title="New round"
                aria-label="Start new round"
                className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: 3 Clean Sources + 3 Clean Modes */}
          <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-2">
            {/* 3 Simple Sources */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 sm:flex-1">
              <button
                type="button"
                onClick={() => setStudyScope('due')}
                className={`min-h-[36px] px-2 py-1 rounded-xl text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap ${
                  studyScope === 'due'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Smart Auto
              </button>
              <button
                type="button"
                onClick={() => setStudyScope('favorites')}
                className={`min-h-[36px] px-2 py-1 rounded-xl text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap ${
                  studyScope === 'favorites'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Favorites ({totalFavCount})
              </button>
              <button
                type="button"
                onClick={() => {
                  if (totalCustomSelectedCount === 0 || studyScope === 'custom') {
                    openPickerOn('terms');
                  } else {
                    setStudyScope('custom');
                  }
                }}
                className={`min-h-[36px] px-2 py-1 rounded-xl text-[11px] sm:text-xs font-extrabold transition-colors whitespace-nowrap ${
                  studyScope === 'custom'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Custom ({totalCustomSelectedCount})
              </button>
            </div>

            {/* 3 Simple Modes */}
            <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100/80 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800">
              {(
                [
                  { key: 'adaptive', label: 'Smart Quiz', icon: Wand2 },
                  { key: 'flashcards', label: 'Flashcards', icon: Layers },
                  { key: 'spelling', label: 'Typing', icon: Keyboard }
                ] as const
              ).map((m) => {
                const Icon = m.icon;
                return (
                  <button
                    key={m.key}
                    type="button"
                    onClick={() => setStudyMode(m.key)}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold flex items-center justify-center gap-1 whitespace-nowrap transition-colors ${
                      studyMode === m.key
                        ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                        : 'text-slate-500 dark:text-slate-400'
                    }`}
                  >
                    <Icon className="w-3.5 h-3.5 shrink-0" />
                    <span>{m.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Unified daily vocabulary plan */}
          <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] font-bold font-mono tabular-nums text-slate-600 dark:text-slate-300">
                <span>
                  New{' '}
                  <b className="text-emerald-600 dark:text-emerald-400">
                    {dailyPlanResult.workloadControl.newCompletedToday}/
                    {dailyPlanResult.isReviewOnlyDay ? 0 : activePlan.dailyNewTarget}
                  </b>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span>
                  Review{' '}
                  <b className="text-sky-600 dark:text-sky-400">
                    {dailyPlanResult.workloadControl.reviewCompletedToday}/
                    {activePlan.dailyReviewTarget}
                  </b>
                </span>
                <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">·</span>
                <span className="text-slate-500 dark:text-slate-400">
                  Day {dailyPlanResult.cycleDayIndex}/7
                </span>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => openTargetTermsModal('list')}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-[11px] font-extrabold flex items-center gap-1.5 transition-colors tabular-nums"
                >
                  <ListChecks className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Target New ({dailyPlanResult.newTerms.length})</span>
                </button>
                <button
                  type="button"
                  onClick={() => openTargetTermsModal('export')}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1.5 transition-colors shadow-xs"
                >
                  <ImageIcon className="w-3.5 h-3.5 shrink-0" />
                  <span>HD Image</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsPlanConfigOpen((v) => !v)}
                  className="min-h-[32px] px-2.5 py-1 rounded-xl border border-slate-200 dark:border-slate-700 hover:bg-slate-50 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-[11px] font-bold transition-colors"
                >
                  {isPlanConfigOpen ? 'Hide Plan' : 'Plan Settings'}
                </button>
              </div>
            </div>

            {/* Clean unboxed editorial category allocation readout */}
            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400 tabular-nums">
              {VOCABULARY_CATEGORIES.map((cat, idx) => {
                const info = dailyPlanResult.categoryBreakdown[cat];
                return (
                  <React.Fragment key={cat}>
                    {idx > 0 && (
                      <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                        ·
                      </span>
                    )}
                    <span
                      title={`${cat}: ${info.allocatedCount} selected from target ${info.targetCount}; ${info.availableCount} available in source`}
                    >
                      {cat}{' '}
                      <strong className="font-mono text-slate-700 dark:text-slate-200">
                        {info.allocatedCount}/{info.targetCount}
                      </strong>
                    </span>
                  </React.Fragment>
                );
              })}
              <span aria-hidden="true" className="text-slate-300 dark:text-slate-700">
                ·
              </span>
              <span>
                Selected{' '}
                <strong className="font-mono text-emerald-700 dark:text-emerald-400">
                  {dailyPlanResult.allocatedNewCount}/{dailyPlanResult.effectiveNewQuota}
                </strong>
              </span>
            </div>

            {dailyPlanResult.isReviewOnlyDay && (
              <div className="px-3 py-2 rounded-xl bg-indigo-50 dark:bg-indigo-950/40 text-indigo-800 dark:text-indigo-200 text-[11px] font-bold">
                Day 7 — Review only. No new terms are introduced today.
              </div>
            )}
            {dailyPlanResult.workloadControl.pacingStatus === 'throttled-backlog' && (
              <div className="px-3 py-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-800 dark:text-amber-200 text-[11px] font-bold">
                New-term intake is reduced because the review backlog is high.
              </div>
            )}

            {isPlanConfigOpen && (
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Daily new terms
                  </span>
                  {[10, 20, 30, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => applyPlanUpdate({ dailyNewTarget: n })}
                      className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-bold tabular-nums transition-colors ${
                        activePlan.dailyNewTarget === n
                          ? 'bg-emerald-600 text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <label className="inline-flex items-center gap-1.5 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    <span>Custom</span>
                    <MobileSafeNumericInput
                      value={String(activePlan.dailyNewTarget)}
                      min={1}
                      max={500}
                      inputMode="numeric"
                      aria-label="Custom daily new terms target"
                      onRawChange={(raw) => {
                        if (raw === '') return;
                        const val = Number(raw);
                        if (!Number.isFinite(val) || val < 1) return;
                        applyPlanUpdate({ dailyNewTarget: Math.min(500, Math.round(val)) });
                      }}
                      className="w-16 min-h-[34px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-center"
                    />
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <span className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200">
                    Daily reviews (min 80)
                  </span>
                  {[80, 120, 150, 200].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => applyPlanUpdate({ dailyReviewTarget: n })}
                      className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-bold tabular-nums transition-colors ${
                        activePlan.dailyReviewTarget === n
                          ? 'bg-sky-600 text-white'
                          : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                </div>

                <div className="space-y-1.5">
                  <div className="flex items-center justify-between text-[11px] font-bold">
                    <span className="text-slate-700 dark:text-slate-200">Category Weights</span>
                    <span
                      className={`font-mono tabular-nums ${
                        categoryWeightsSum === 100
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      Sum: {categoryWeightsSum}%
                    </span>
                  </div>
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
                    {VOCABULARY_CATEGORIES.map((cat) => (
                      <label key={cat} className="text-[10px] font-bold text-slate-600 dark:text-slate-300 space-y-1">
                        <span>{cat} %</span>
                        <MobileSafeNumericInput
                          value={String(activePlan.categoryWeights[cat])}
                          min={0}
                          max={100}
                          inputMode="numeric"
                          aria-label={`${cat} vocabulary allocation percentage`}
                          onRawChange={(raw) => {
                            if (raw === '') return;
                            const value = Number(raw);
                            if (!Number.isFinite(value)) return;
                            applyPlanUpdate({
                              categoryWeights: {
                                ...activePlan.categoryWeights,
                                [cat]: Math.max(0, Math.min(100, value))
                              }
                            });
                          }}
                          className="w-full min-h-[34px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono"
                        />
                      </label>
                    ))}
                  </div>
                </div>
              </div>
            )}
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
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-3.5">
            <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
              {studyScope === 'favorites'
                ? 'No terms or sentences in Favorites yet.'
                : 'Select the terms or questions you want to practice.'}
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openPickerOn('terms')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>Select Terms &amp; Questions</span>
              </button>
              {studyScope !== 'due' && (
                <button
                  type="button"
                  onClick={() => setStudyScope('due')}
                  className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold"
                >
                  Smart Auto Mode
                </button>
              )}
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
        ) : currentSentence ? (
          /* ==================================================================
             MEDICAL SENTENCE (FLASHCARD / MCQ / SMART CLOZE)
             ================================================================== */
          effectiveMode === 'flashcards' ? (
            <div className="space-y-3">
              <div
                onClick={() => setIsFlipped((prev) => !prev)}
                className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-sky-200/80 dark:border-sky-900/50 shadow-sm min-h-[270px] flex flex-col items-center justify-center text-center cursor-pointer select-none transition-colors hover:border-sky-500/50 relative"
              >
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 text-sky-600 dark:text-sky-400 font-bold">
                    <MessageSquareQuote className="w-4 h-4 shrink-0" />
                    <span>Medical Sentence</span>
                  </span>
                  {onToggleFavoriteSentence && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavoriteSentence(currentSentence.id, e);
                      }}
                      aria-label="Favorite sentence"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                    >
                      <Star
                        className={`w-4 h-4 ${
                          currentSentence.favorite
                            ? 'fill-amber-400 text-amber-400'
                            : 'text-slate-400'
                        }`}
                      />
                    </button>
                  )}
                </div>

                {!isFlipped ? (
                  <div className="space-y-3 my-8 max-w-lg">
                    {direction === 'en-ar' ? (
                      <>
                        <p
                          dir="ltr"
                          className="text-base sm:text-lg font-mono font-extrabold text-slate-900 dark:text-white leading-relaxed"
                        >
                          {currentSentence.en}
                        </p>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTriggerTTS(
                              currentSentence.en,
                              `fc-sent-${currentSentence.id}`,
                              'en-US'
                            );
                          }}
                          className="inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-sky-600"
                        >
                          <Volume2 className="w-4 h-4" />
                          <span>Pronounce</span>
                        </button>
                      </>
                    ) : (
                      <p dir="auto" className="text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                        {currentSentence.ar}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 my-8 max-w-lg w-full">
                    {direction === 'en-ar' ? (
                      <p dir="auto" className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                        {currentSentence.ar}
                      </p>
                    ) : (
                      <p
                        dir="ltr"
                        className="text-base sm:text-lg font-mono font-extrabold text-slate-900 dark:text-white leading-relaxed"
                      >
                        {currentSentence.en}
                      </p>
                    )}

                    {currentSentence.linkedTermIds && currentSentence.linkedTermIds.length > 0 && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800"
                      >
                        {currentSentence.linkedTermIds.slice(0, 4).map((tid) => {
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
                      </div>
                    )}
                  </div>
                )}

                <div className="absolute bottom-3.5 flex items-center gap-1.5 text-xs text-sky-600 dark:text-sky-400 font-bold">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isFlipped ? 'Back' : 'Flip Card'}</span>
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
          ) : effectiveMode === 'mcq' ? (
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-sky-200/80 dark:border-sky-900/50 space-y-4">
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-600 dark:text-sky-400">
                  <MessageSquareQuote className="w-4 h-4" />
                  <span>Sentence Comprehension</span>
                </span>
                {onToggleFavoriteSentence && (
                  <button
                    type="button"
                    onClick={(e) => onToggleFavoriteSentence(currentSentence.id, e)}
                    aria-label="Favorite sentence"
                    className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        currentSentence.favorite
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-400'
                      }`}
                    />
                  </button>
                )}
              </div>

              {direction === 'en-ar' ? (
                <div className="space-y-2 text-center py-1">
                  <p
                    dir="ltr"
                    className="text-base sm:text-lg font-mono font-extrabold text-slate-900 dark:text-white leading-relaxed"
                  >
                    {currentSentence.en}
                  </p>
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerTTS(currentSentence.en, `mcq-sent-${currentSentence.id}`, 'en-US')
                    }
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>Pronounce</span>
                  </button>
                </div>
              ) : (
                <p dir="auto" className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 text-center leading-relaxed py-1">
                  {currentSentence.ar}
                </p>
              )}

              <div className="space-y-2">
                {sentenceMcqOptions.map((opt) => {
                  const isSelected = selectedMcqId === opt.id;
                  const isAnswer = opt.id === currentSentence.id;
                  const answered = selectedMcqId !== null;
                  let cls =
                    'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-900 dark:text-slate-100 hover:border-sky-500/60';
                  if (answered && isAnswer) {
                    cls =
                      'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                  } else if (answered && isSelected && !isAnswer) {
                    cls = 'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200';
                  } else if (answered) {
                    cls =
                      'bg-slate-50/50 dark:bg-slate-950/40 border-slate-200/60 dark:border-slate-800/60 text-slate-400';
                  }

                  return (
                    <button
                      key={opt.id}
                      type="button"
                      disabled={answered}
                      onClick={() => handleSelectSentenceMcq(opt)}
                      dir={direction === 'en-ar' ? 'auto' : 'ltr'}
                      className={`w-full min-h-[50px] px-4 py-3 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition-colors ${cls}`}
                    >
                      <span className="text-start flex-1 leading-relaxed">
                        {direction === 'en-ar' ? opt.ar : opt.en}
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
                <button
                  type="button"
                  onClick={() => setQueueCursor((prev) => prev + 1)}
                  className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold"
                >
                  Next
                </button>
              )}
            </div>
          ) : (
            <form
              onSubmit={handleCheckSpellingOrCloze}
              className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-sky-200/80 dark:border-sky-900/50 space-y-4"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-600 dark:text-sky-400">
                  <MessageSquareQuote className="w-4 h-4" />
                  <span>Complete the Medical Term</span>
                </span>
                {onToggleFavoriteSentence && (
                  <button
                    type="button"
                    onClick={(e) => onToggleFavoriteSentence(currentSentence.id, e)}
                    aria-label="Favorite sentence"
                    className="p-1.5 rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    <Star
                      className={`w-4 h-4 ${
                        currentSentence.favorite
                          ? 'fill-amber-400 text-amber-400'
                          : 'text-slate-400'
                      }`}
                    />
                  </button>
                )}
              </div>

              <div className="text-center space-y-2 py-1">
                <p
                  dir="ltr"
                  className="text-base sm:text-lg font-mono font-extrabold text-slate-900 dark:text-white leading-relaxed"
                >
                  {sentenceCloze?.maskedSentenceEn}
                </p>
                <p dir="auto" className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                  {currentSentence.ar}
                </p>

                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerTTS(currentSentence.en, `cloze-sent-${currentSentence.id}`, 'en-US')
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

                {hintLevel > 0 && spellingResult === 'idle' && sentenceCloze && (
                  <div
                    dir="ltr"
                    className="font-mono text-sm font-bold tracking-widest text-amber-700 dark:text-amber-300 pt-1"
                  >
                    {buildSpellingHint(sentenceCloze.targetWord, hintLevel)}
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
                  placeholder="Type missing word..."
                  className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-sky-500 text-base font-mono font-bold text-slate-900 dark:text-white outline-none text-left [user-select:text]"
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
                      className={`p-3.5 rounded-2xl border text-xs sm:text-sm space-y-1 ${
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
                            <span>Answer: {sentenceCloze?.targetWord}</span>
                          </>
                        )}
                      </div>
                      <p dir="ltr" className="text-xs font-mono text-slate-700 dark:text-slate-200 text-left">
                        {currentSentence.en}
                      </p>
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
          )
        ) : currentTerm && effectiveMode === 'flashcards' ? (
          /* ==================================================================
             TERM: SMART SM-2 FLASHCARD
             ================================================================== */
          <div className="space-y-3">
            <div
              onClick={() => setIsFlipped((prev) => !prev)}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-9 border border-slate-200/90 dark:border-slate-800 shadow-sm min-h-[270px] flex flex-col items-center justify-center text-center cursor-pointer select-none transition-colors hover:border-emerald-500/40 relative"
            >
              <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-xs text-slate-400">
                <span className="font-mono truncate">
                  {currentTerm.specialty || currentTerm.category}
                </span>
                <div className="flex items-center gap-1 shrink-0">
                  {onToggleAlreadyKnownTerm && (
                    <button
                      type="button"
                      onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                      title="Mark as already known"
                      aria-label="Mark as already known"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-emerald-500/15 text-slate-400 hover:text-emerald-600"
                    >
                      <CheckCheck className="w-4 h-4" />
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
                <div className="space-y-3 my-8 max-w-md">
                  {direction === 'en-ar' ? (
                    <>
                      <h3
                        dir="ltr"
                        className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white tracking-tight break-words"
                      >
                        {currentTerm.term}
                      </h3>
                      {currentTerm.phonetic && (
                        <p dir="ltr" className="text-sm font-mono text-slate-400">
                          {currentTerm.phonetic}
                        </p>
                      )}
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onTriggerTTS(currentTerm.term, `fc-tts-${currentTerm.id}`, 'en-US');
                        }}
                        className="mt-1 inline-flex items-center gap-1.5 min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>Pronounce</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <h3 dir="auto" className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                        {currentTerm.translation}
                      </h3>
                      {currentTerm.definitionAr && (
                        <p dir="auto" className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-3">
                          {currentTerm.definitionAr}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-3 my-8 max-w-md w-full">
                  {direction === 'en-ar' ? (
                    <div dir="auto" className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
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
                      {currentTerm.phonetic && (
                        <p dir="ltr" className="text-xs font-mono text-slate-400">
                          {currentTerm.phonetic}
                        </p>
                      )}
                    </div>
                  )}

                  {currentTerm.definitionAr && (
                    <p dir="auto" className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {currentTerm.definitionAr}
                    </p>
                  )}

                  {Array.isArray(currentTerm.examples) && currentTerm.examples[0]?.en && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 text-left"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <p
                          dir="ltr"
                          className="text-xs text-slate-600 dark:text-slate-300 text-left flex-1 leading-relaxed"
                        >
                          {currentTerm.examples[0].en}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerTTS(
                              currentTerm.examples[0].en,
                              `fc-ex-${currentTerm.id}`,
                              'en-US'
                            )
                          }
                          aria-label="Pronounce example"
                          className="min-h-[32px] min-w-[32px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {currentTerm.examples[0].ar && (
                        <p dir="auto" className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          {currentTerm.examples[0].ar}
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
             TERM: SMART 4-CHOICE QUIZ
             ================================================================== */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 text-center space-y-3.5">
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono truncate">
                {currentTerm.specialty || currentTerm.category}
              </span>
              <div className="flex items-center gap-1">
                {onToggleAlreadyKnownTerm && (
                  <button
                    type="button"
                    onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                    title="Mark as already known"
                    aria-label="Mark as already known"
                    className="p-1.5 rounded-xl hover:bg-emerald-500/15 text-slate-400 hover:text-emerald-600"
                  >
                    <CheckCheck className="w-4 h-4" />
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
                {currentTerm.phonetic && (
                  <p dir="ltr" className="text-xs font-mono text-slate-400">
                    {currentTerm.phonetic}
                  </p>
                )}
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
              </div>
            ) : (
              <div className="space-y-2 py-1">
                <h3 dir="auto" className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                  {currentTerm.translation}
                </h3>
                {currentTerm.definitionAr && (
                  <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto line-clamp-2">
                    {currentTerm.definitionAr}
                  </p>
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
                    'bg-rose-500/15 border-rose-500 text-rose-800 dark:text-rose-200';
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
              <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                {currentTerm.definitionAr && (
                  <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                    {currentTerm.definitionAr}
                  </p>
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
             TERM: ACTIVE RECALL SPELLING
             ================================================================== */
          <form
            onSubmit={handleCheckSpellingOrCloze}
            className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 space-y-4"
          >
            <div className="flex items-center justify-between text-xs text-slate-400">
              <span className="font-mono truncate">
                {currentTerm.specialty || currentTerm.category}
              </span>
              <div className="flex items-center gap-1">
                {onToggleAlreadyKnownTerm && (
                  <button
                    type="button"
                    onClick={(e) => handleMarkCurrentTermKnown(currentTerm, e)}
                    title="Mark as already known"
                    aria-label="Mark as already known"
                    className="p-1.5 rounded-xl hover:bg-emerald-500/15 text-slate-400 hover:text-emerald-600"
                  >
                    <CheckCheck className="w-4 h-4" />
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
              <h3 dir="auto" className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                {currentTerm.translation}
              </h3>
              {currentTerm.definitionAr && (
                <p dir="auto" className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                  {currentTerm.definitionAr}
                </p>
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
                    className={`p-3.5 rounded-2xl border text-xs sm:text-sm space-y-1 ${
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

        {/* ==================================================================
            STREAMLINED SOURCE PICKER MODAL
           ================================================================== */}
        <StudySourcePickerModal
          isOpen={isPickerOpen}
          initialTab={pickerInitialTab}
          onClose={() => setIsPickerOpen(false)}
          terms={validStudyTerms}
          sentences={validStudySentences}
          topics={topics}
          topicQuestions={topicQuestions}
          quizAttempts={quizAttempts}
          selectedTermIds={activeSelectedTermIds}
          selectedSentenceIds={activeSelectedSentenceIds}
          selectedTopicQuizIds={activeSelectedTopicQuizIds}
          selectedTopicIds={activeTopicSourceIds}
          onChangeSelectedTopicIds={(ids) => {
            updatePrefs((prev) => ({ ...prev, selectedTopicIds: ids }));
            applyPlanUpdate({ selectedTopicIds: ids });
          }}
          onMarkTermKnown={(termId) => onToggleAlreadyKnownTerm?.(termId, true)}
          autoIncludeMatchedTopicQuizzes={prefs.autoIncludeMatchedTopicQuizzes}
          onChangeSelectedTermIds={(ids) =>
            updatePrefs((prev) => ({ ...prev, selectedTermIds: ids }))
          }
          onChangeSelectedSentenceIds={(ids) =>
            updatePrefs((prev) => ({ ...prev, selectedSentenceIds: ids }))
          }
          onChangeSelectedTopicQuizIds={(ids) =>
            updatePrefs((prev) => ({ ...prev, selectedTopicQuizIds: ids }))
          }
          onChangeAutoIncludeMatchedTopicQuizzes={(enabled) =>
            updatePrefs((prev) => ({ ...prev, autoIncludeMatchedTopicQuizzes: enabled }))
          }
          onStartCustomSession={() => {
            setStudyScope('custom');
            buildFreshQueue({
              scopeOverride: 'custom',
              customTermIdsOverride: activeSelectedTermIds,
              customSentenceIdsOverride: activeSelectedSentenceIds,
              customTopicQuizIdsOverride: activeSelectedTopicQuizIds
            });
          }}
        />

        {/* ==================================================================
            TARGETED NEW TERMS VIEWER & HIGH-RES STUDY POSTER STUDIO
           ================================================================== */}
        <TargetedNewTermsModal
          isOpen={targetTermsModal.open}
          initialTab={targetTermsModal.initialTab}
          onClose={() => setTargetTermsModal((prev) => ({ ...prev, open: false }))}
          todayTargetTerms={dailyPlanResult.newTerms}
          upcomingNewTerms={upcomingNewTerms}
          sessionTerms={sessionTerms}
          cycleDayIndex={dailyPlanResult.cycleDayIndex}
          dailyNewTarget={activePlan.dailyNewTarget}
          isReviewOnlyDay={dailyPlanResult.isReviewOnlyDay}
          onTriggerTTS={onTriggerTTS}
          onOpenTermDetail={onOpenTermDetail}
          onMarkTermKnown={
            onToggleAlreadyKnownTerm
              ? (termId) => onToggleAlreadyKnownTerm(termId, true)
              : undefined
          }
          onPracticeTerms={(pickedTerms) => {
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
      </div>
    );
  }
);
