import React, { useMemo, useState, useEffect, useRef } from 'react';
import {
  ArrowRight,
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
  Sparkles,
  Keyboard,
  ListChecks,
  ArrowLeftRight,
  SlidersHorizontal,
  GraduationCap,
  MessageSquareQuote,
  ExternalLink,
  BookmarkPlus,
  Wand2
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  SpacedRepetitionData,
  TopicArticle,
  UnifiedQuizQuestion
} from '../types/lexicon';
import { normalizeMedicalTermKey } from '../utils/termIdentity';
import {
  loadQuizQuestions,
  loadQuizAttempts,
  evaluateQuizQuestionAnswer
} from '../services/quizEngineService';
import {
  loadMedicalBlocks,
  loadMedicalSubjects
} from '../services/learningHierarchyService';
import { getLocalMediaRecord } from '../services/mediaStorageService';
import { computeDeterministicFastHashHex } from '../services/cloudLibrarySyncService';
import {
  MemorizationMode,
  MemorizationScope,
  MemorizationDirection,
  Sm2RatingGrade,
  StudySessionSize,
  StudyQueueItem,
  SavedStudyDeck,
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
  resolveEffectiveModeForItem,
  getTopicTitleForQuestion,
  shuffleCopy
} from '../utils/studyStudioEngine';
import { MobileSafeInput } from './MobileSafeInput';
import { StudySourcePickerModal, PickerTabKey } from './StudySourcePickerModal';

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
  showToast?: (message: string, type?: string) => void;
}

const QUESTION_TYPE_AR: Record<string, string> = {
  single_choice: 'اختيار من متعدد',
  multiple_select: 'متعدد الإجابات',
  true_false: 'صح أو خطأ',
  matching: 'مطابقة الأزواج',
  fill_blank: 'أكمل الفراغ',
  short_answer: 'إجابة قصيرة',
  image_based: 'سؤال مصوّر'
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
    showToast
  }) => {
    const [prefs, setPrefs] = useState<StudyStudioPersistedPrefs>(() => loadStudyStudioPrefs());
    const [studyMode, setStudyMode] = useState<MemorizationMode>('adaptive');
    const [studyScope, setStudyScope] = useState<MemorizationScope>('due');
    const [selectedCategory, setSelectedCategory] = useState<string>('الكل');
    const [selectedSpecialty, setSelectedSpecialty] = useState<string>('الكل');
    const [selectedCollection, setSelectedCollection] = useState<string>('الكل');
    const [sessionSize, setSessionSize] = useState<StudySessionSize>(15);
    const [direction, setDirection] = useState<MemorizationDirection>('en-ar');

    // Source Picker modal state
    const [isPickerOpen, setIsPickerOpen] = useState(false);
    const [pickerInitialTab, setPickerInitialTab] = useState<PickerTabKey>('terms');

    // External Topic Quiz Center data synced dynamically
    const [dataRevision, setDataRevision] = useState(0);
    useEffect(() => {
      if (typeof window === 'undefined') return;
      const onMutated = () => setDataRevision((prev) => prev + 1);
      window.addEventListener('umed:data-mutated', onMutated);
      return () => window.removeEventListener('umed:data-mutated', onMutated);
    }, []);

    const blocks = useMemo(() => loadMedicalBlocks(), [dataRevision]);
    const subjects = useMemo(() => loadMedicalSubjects(), [dataRevision]);
    const topicQuestions = useMemo(
      () => loadQuizQuestions(topics, terms),
      [topics, terms, dataRevision]
    );
    const quizAttempts = useMemo(() => loadQuizAttempts(), [dataRevision]);

    // Persist preferences whenever updated
    useEffect(() => {
      saveStudyStudioPrefs(prefs);
    }, [prefs]);

    const updatePrefs = (
      updater: (prev: StudyStudioPersistedPrefs) => StudyStudioPersistedPrefs
    ) => {
      setPrefs((prev) => updater(prev));
    };

    // Valid pools and lookup maps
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

    // Clean out stale pre-selected IDs that no longer exist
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

    // Facets for quick filtering
    const availableCategories = useMemo(() => {
      const set = new Set<string>();
      for (const t of validStudyTerms) {
        if (t.category?.trim()) set.add(t.category.trim());
      }
      return ['الكل', ...Array.from(set).sort()];
    }, [validStudyTerms]);

    const availableSpecialties = useMemo(() => {
      const set = new Set<string>();
      for (const t of validStudyTerms) {
        if (t.specialty?.trim()) set.add(t.specialty.trim());
      }
      return ['الكل', ...Array.from(set).sort()];
    }, [validStudyTerms]);

    const availableCollections = useMemo(() => {
      const set = new Set<string>();
      for (const t of validStudyTerms) {
        for (const c of t.collections || []) {
          if (c?.trim()) set.add(c.trim());
        }
      }
      return ['الكل', ...Array.from(set).sort()];
    }, [validStudyTerms]);

    const dueCount = useMemo(() => {
      const now = Date.now();
      const dueTerms = validStudyTerms.filter(
        (t) => t.srsData && (t.srsData.nextReviewAt ?? 0) <= now
      ).length;
      const dueSentences = validStudySentences.filter(
        (s) => s.srsData && (s.srsData.nextReviewAt ?? 0) <= now
      ).length;
      return dueTerms + dueSentences;
    }, [validStudyTerms, validStudySentences]);

    const favTermsCount = useMemo(
      () => validStudyTerms.filter((t) => t.favorite).length,
      [validStudyTerms]
    );
    const favSentencesCount = useMemo(
      () => validStudySentences.filter((s) => s.favorite).length,
      [validStudySentences]
    );
    const totalFavCount = favTermsCount + favSentencesCount;

    // Active session queue
    const [sessionQueue, setSessionQueue] = useState<StudyQueueItem[]>([]);
    const [matchedTopicQuizCount, setMatchedTopicQuizCount] = useState<number>(0);
    const [queueCursor, setQueueCursor] = useState<number>(0);
    const [isFlipped, setIsFlipped] = useState<boolean>(false);

    // Term/Sentence MCQ state
    const [selectedMcqId, setSelectedMcqId] = useState<string | null>(null);

    // Term/Sentence Spelling & Cloze state
    const [spellingInput, setSpellingInput] = useState<string>('');
    const [spellingResult, setSpellingResult] = useState<'idle' | 'correct' | 'wrong'>('idle');
    const [hintLevel, setHintLevel] = useState<number>(0);
    const spellingInputRef = useRef<HTMLInputElement | null>(null);

    // Topic Quiz interactive state
    const [quizSelectedKeys, setQuizSelectedKeys] = useState<string[]>([]);
    const [quizTextAnswer, setQuizTextAnswer] = useState<string>('');
    const [quizMatchingMap, setQuizMatchingMap] = useState<Record<string, string>>({});
    const [quizSubmittedResult, setQuizSubmittedResult] = useState<'idle' | 'correct' | 'wrong'>(
      'idle'
    );
    const [offlineQuizImgSrc, setOfflineQuizImgSrc] = useState<string | null>(null);
    const quizInputRef = useRef<HTMLInputElement | null>(null);

    // Session stats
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
        const deduped: StudyQueueItem[] = [];
        for (const item of options.explicitItems) {
          if (!seen.has(item.key)) {
            seen.add(item.key);
            deduped.push(item);
          }
        }
        setSessionQueue(deduped);
        setQueueCursor(0);
        resetCardLocalState();
        setSessionStats({ mastered: 0, hard: 0, again: 0, mistakes: [] });
        return;
      }

      const activeScope = options?.scopeOverride ?? studyScope;
      const result = buildDynamicStudyQueue({
        scope: activeScope,
        terms: validStudyTerms,
        sentences: validStudySentences,
        topicQuestions,
        selectedCategory,
        selectedSpecialty,
        selectedCollection,
        sessionSize,
        selectedTermIds: options?.customTermIdsOverride ?? activeSelectedTermIds,
        selectedSentenceIds: options?.customSentenceIdsOverride ?? activeSelectedSentenceIds,
        selectedTopicQuizIds: options?.customTopicQuizIdsOverride ?? activeSelectedTopicQuizIds,
        includeFavoriteTerms: prefs.includeFavoriteTerms,
        includeFavoriteSentences: prefs.includeFavoriteSentences,
        autoIncludeMatchedTopicQuizzes: prefs.autoIncludeMatchedTopicQuizzes,
        maxAutoTopicQuizzes: prefs.maxAutoTopicQuizzes,
        topicQuizSrs: prefs.topicQuizSrs
      });

      setSessionQueue(result.queue);
      setMatchedTopicQuizCount(result.matchedTopicQuizCount);
      setQueueCursor(0);
      resetCardLocalState();
      setSessionStats({ mastered: 0, hard: 0, again: 0, mistakes: [] });
    };

    // Rebuild queue when core filter settings change
    useEffect(() => {
      buildFreshQueue();
      // eslint-disable-next-line react-hooks/exhaustive-deps
    }, [
      studyScope,
      selectedCategory,
      selectedSpecialty,
      selectedCollection,
      sessionSize,
      prefs.includeFavoriteTerms,
      prefs.includeFavoriteSentences,
      prefs.autoIncludeMatchedTopicQuizzes,
      prefs.maxAutoTopicQuizzes,
      dataRevision
    ]);

    // Reset card interaction state when cursor, mode, or direction changes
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

    // Resolve offline image for current topic quiz if needed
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

    const queueBreakdown = useMemo(() => {
      let t = 0;
      let s = 0;
      let q = 0;
      for (const item of sessionQueue) {
        if (item.kind === 'term') t += 1;
        else if (item.kind === 'sentence') s += 1;
        else q += 1;
      }
      return { terms: t, sentences: s, topicQuizzes: q };
    }, [sessionQueue]);

    // Unified SM-2 & stats recorder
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

      setSessionStats((prev) => ({
        mastered: grade === 'mastered' ? prev.mastered + 1 : prev.mastered,
        hard: grade === 'hard' ? prev.hard + 1 : prev.hard,
        again: grade === 'again' ? prev.again + 1 : prev.again,
        mistakes:
          grade === 'again' && !prev.mistakes.some((m) => m.key === item.key)
            ? [...prev.mistakes, item]
            : prev.mistakes
      }));

      // Requeue failed item once later in the same session for active reinforcement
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

      const expectedText =
        currentTerm?.term || sentenceCloze?.targetWord || '';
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

    const handleSaveDeck = (name: string) => {
      const newDeck: SavedStudyDeck = {
        id: `deck-${Date.now()}`,
        name,
        termIds: [...activeSelectedTermIds],
        sentenceIds: [...activeSelectedSentenceIds],
        topicQuizIds: [...activeSelectedTopicQuizIds],
        createdAt: new Date().toISOString()
      };
      updatePrefs((prev) => ({
        ...prev,
        savedDecks: [newDeck, ...prev.savedDecks].slice(0, 30)
      }));
      showToast?.(`تم حفظ القائمة «${name}» بنجاح`, 'success');
    };

    const handleLoadDeck = (deck: SavedStudyDeck) => {
      updatePrefs((prev) => ({
        ...prev,
        selectedTermIds: deck.termIds,
        selectedSentenceIds: deck.sentenceIds,
        selectedTopicQuizIds: deck.topicQuizIds
      }));
      showToast?.(`تم تحميل القائمة «${deck.name}»`, 'info');
    };

    const handleDeleteDeck = (deckId: string) => {
      updatePrefs((prev) => ({
        ...prev,
        savedDecks: prev.savedDecks.filter((d) => d.id !== deckId)
      }));
    };

    const handleSaveMistakesToCustomList = () => {
      if (sessionStats.mistakes.length === 0) return;
      const newTermIds = new Set(activeSelectedTermIds);
      const newSentenceIds = new Set(activeSelectedSentenceIds);
      const newQuizIds = new Set(activeSelectedTopicQuizIds);
      for (const m of sessionStats.mistakes) {
        if (m.kind === 'term') newTermIds.add(m.id);
        else if (m.kind === 'sentence') newSentenceIds.add(m.id);
        else newQuizIds.add(m.id);
      }
      updatePrefs((prev) => ({
        ...prev,
        selectedTermIds: Array.from(newTermIds),
        selectedSentenceIds: Array.from(newSentenceIds),
        selectedTopicQuizIds: Array.from(newQuizIds)
      }));
      showToast?.(
        `تمت إضافة ${sessionStats.mistakes.length} عنصر من الأخطاء إلى قائمتك المختارة مسبقاً`,
        'success'
      );
    };

    const openPickerOn = (tab: PickerTabKey) => {
      setPickerInitialTab(tab);
      setIsPickerOpen(true);
    };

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
            DYNAMIC SMART CONTROL HEADER
           ================================================================== */}
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-3.5 sm:p-4 border border-slate-200/80 dark:border-slate-800 space-y-3">
          {/* Row 1: Back + Title + Quick Actions */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <button
                type="button"
                onClick={onBack}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 shrink-0 transition-colors"
              >
                <ArrowRight className="w-4 h-4" />
                <span>رجوع</span>
              </button>
              <div className="min-w-0">
                <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                  الاستذكار واختبار الحفظ
                </h2>
                <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums flex items-center gap-1.5 flex-wrap">
                  <span>
                    {sessionQueue.length > 0
                      ? `${Math.min(queueCursor + 1, sessionQueue.length)} / ${sessionQueue.length}`
                      : '0 / 0'}
                  </span>
                  <span aria-hidden="true">·</span>
                  <span className="font-sans">
                    {validStudyTerms.length.toLocaleString()} مصطلح
                  </span>
                  {validStudySentences.length > 0 && (
                    <>
                      <span aria-hidden="true">·</span>
                      <span className="font-sans">
                        {validStudySentences.length.toLocaleString()} جملة
                      </span>
                    </>
                  )}
                </div>
              </div>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {studyMode !== 'spelling' && (
                <button
                  type="button"
                  onClick={() =>
                    setDirection((prev) => (prev === 'en-ar' ? 'ar-en' : 'en-ar'))
                  }
                  title="تبديل اتجاه الاختبار"
                  className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>{direction === 'en-ar' ? 'EN ← AR' : 'AR ← EN'}</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => buildFreshQueue()}
                title="خلط وبدء جلسة جديدة"
                aria-label="بدء جلسة جديدة"
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: 4-Mode Adaptive Segmented Control */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90">
            {(
              [
                { key: 'adaptive', label: 'ذكي هجين', icon: Wand2 },
                { key: 'flashcards', label: 'بطاقات SM-2', icon: Layers },
                { key: 'mcq', label: 'اختيار متعدد', icon: ListChecks },
                { key: 'spelling', label: 'تحدي الكتابة', icon: Keyboard }
              ] as const
            ).map((m) => {
              const Icon = m.icon;
              return (
                <button
                  key={m.key}
                  type="button"
                  onClick={() => setStudyMode(m.key)}
                  className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors ${
                    studyMode === m.key
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span>{m.label}</span>
                </button>
              );
            })}
          </div>

          {/* Row 3: 4 Dynamic Study Scopes */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-1.5 flex-wrap">
              {(
                [
                  {
                    key: 'due',
                    label: dueCount > 0 ? `ذكي SM-2 (${dueCount})` : 'ذكي SM-2'
                  },
                  {
                    key: 'favorites',
                    label: `المفضلة (${totalFavCount})`
                  },
                  {
                    key: 'custom',
                    label: `مختارة مسبقاً (${totalCustomSelectedCount})`
                  },
                  {
                    key: 'all',
                    label: 'كامل القائمة'
                  }
                ] as const
              ).map((item) => (
                <button
                  key={item.key}
                  type="button"
                  onClick={() => {
                    if (item.key === 'custom' && totalCustomSelectedCount === 0) {
                      openPickerOn('terms');
                    } else {
                      setStudyScope(item.key);
                    }
                  }}
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold transition-colors whitespace-nowrap ${
                    studyScope === item.key
                      ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border border-emerald-500/40'
                      : 'bg-slate-50 dark:bg-slate-950 text-slate-600 dark:text-slate-400 border border-slate-200/80 dark:border-slate-800 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  {item.label}
                </button>
              ))}
            </div>

            <select
              value={String(sessionSize)}
              onChange={(e) => {
                const v = e.target.value;
                setSessionSize(v === 'all' ? 'all' : (Number(v) as 15 | 35 | 50 | 100));
              }}
              aria-label="عدد أسئلة الجلسة"
              className="min-h-[34px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold font-mono text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
            >
              <option value="15">15 عنصر</option>
              <option value="35">35 عنصر</option>
              <option value="50">50 عنصر</option>
              <option value="100">100 عنصر</option>
              <option value="all">الكل (حتى 500)</option>
            </select>
          </div>

          {/* Row 4: Smart Source Picker Bar + Topic Quiz Integration Controls */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800/80">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => openPickerOn('terms')}
                className="min-h-[34px] px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-3.5 h-3.5 shrink-0" />
                <span>اختيار من القائمة الكاملة</span>
              </button>

              <button
                type="button"
                onClick={() => openPickerOn('topic_quizzes')}
                className="min-h-[34px] px-2.5 py-1 rounded-xl bg-indigo-500/10 hover:bg-indigo-500/20 border border-indigo-500/30 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold flex items-center gap-1.5 transition-colors"
              >
                <GraduationCap className="w-3.5 h-3.5 shrink-0" />
                <span>
                  أسئلة المواضيع (
                  {activeSelectedTopicQuizIds.length > 0
                    ? activeSelectedTopicQuizIds.length
                    : topicQuestions.length}
                  )
                </span>
              </button>

              {topicQuestions.length > 0 && (
                <button
                  type="button"
                  onClick={() =>
                    updatePrefs((prev) => ({
                      ...prev,
                      autoIncludeMatchedTopicQuizzes: !prev.autoIncludeMatchedTopicQuizzes
                    }))
                  }
                  title="دمج أسئلة مركز اختبارات المواضيع المرتبطة تلقائياً"
                  className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold flex items-center gap-1 border transition-colors ${
                    prefs.autoIncludeMatchedTopicQuizzes
                      ? 'bg-indigo-600 border-indigo-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-500 dark:text-slate-400'
                  }`}
                >
                  <Sparkles className="w-3 h-3 shrink-0" />
                  <span>
                    دمج تلقائي
                    {prefs.autoIncludeMatchedTopicQuizzes && matchedTopicQuizCount > 0
                      ? ` (${matchedTopicQuizCount})`
                      : ''}
                  </span>
                </button>
              )}
            </div>

            {/* Secondary Facet Dropdowns when not in custom scope */}
            {studyScope !== 'custom' && (
              <div className="flex items-center gap-1.5 flex-wrap">
                {availableCategories.length > 2 && (
                  <select
                    value={selectedCategory}
                    onChange={(e) => setSelectedCategory(e.target.value)}
                    aria-label="تصفية التصنيف"
                    className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
                  >
                    {availableCategories.map((cat) => (
                      <option key={cat} value={cat}>
                        {cat}
                      </option>
                    ))}
                  </select>
                )}
                {availableSpecialties.length > 2 && (
                  <select
                    value={selectedSpecialty}
                    onChange={(e) => setSelectedSpecialty(e.target.value)}
                    aria-label="تصفية التخصص"
                    className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none max-w-[140px]"
                  >
                    {availableSpecialties.map((spec) => (
                      <option key={spec} value={spec}>
                        {spec === 'الكل' ? 'كل التخصصات' : spec}
                      </option>
                    ))}
                  </select>
                )}
                {availableCollections.length > 2 && (
                  <select
                    value={selectedCollection}
                    onChange={(e) => setSelectedCollection(e.target.value)}
                    aria-label="تصفية المجموعة"
                    className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none max-w-[130px]"
                  >
                    {availableCollections.map((col) => (
                      <option key={col} value={col}>
                        {col === 'الكل' ? 'كل المجموعات' : col}
                      </option>
                    ))}
                  </select>
                )}
              </div>
            )}
          </div>

          {/* Favorites sub-toggles (Terms vs Sentences) */}
          {studyScope === 'favorites' && (
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              <span className="text-[11px] font-bold text-slate-400">محتوى المفضلة:</span>
              <button
                type="button"
                onClick={() =>
                  updatePrefs((prev) => ({
                    ...prev,
                    includeFavoriteTerms: !prev.includeFavoriteTerms
                  }))
                }
                className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold border transition-colors ${
                  prefs.includeFavoriteTerms
                    ? 'bg-amber-500/15 border-amber-500/40 text-amber-800 dark:text-amber-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                المصطلحات المفضلة ({favTermsCount})
              </button>
              <button
                type="button"
                onClick={() =>
                  updatePrefs((prev) => ({
                    ...prev,
                    includeFavoriteSentences: !prev.includeFavoriteSentences
                  }))
                }
                className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold border transition-colors ${
                  prefs.includeFavoriteSentences
                    ? 'bg-sky-500/15 border-sky-500/40 text-sky-800 dark:text-sky-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-400'
                }`}
              >
                الجمل المفضلة ({favSentencesCount})
              </button>
            </div>
          )}

          {/* Active Session Source Composition + Progress Bar */}
          {sessionQueue.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2 text-[11px] font-bold text-slate-500 dark:text-slate-400">
                <div className="flex items-center gap-2 flex-wrap">
                  {queueBreakdown.terms > 0 && (
                    <span className="text-emerald-700 dark:text-emerald-400">
                      {queueBreakdown.terms} مصطلح
                    </span>
                  )}
                  {queueBreakdown.sentences > 0 && (
                    <span className="text-sky-700 dark:text-sky-400">
                      {queueBreakdown.sentences} جملة
                    </span>
                  )}
                  {queueBreakdown.topicQuizzes > 0 && (
                    <span className="text-indigo-700 dark:text-indigo-400">
                      {queueBreakdown.topicQuizzes} سؤال مواضيع
                    </span>
                  )}
                </div>
                <span className="font-mono tabular-nums">{progressPercent}%</span>
              </div>
              <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
                <div
                  className="h-full bg-emerald-500 transition-all duration-300"
                  style={{ width: `${progressPercent}%` }}
                />
              </div>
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
                أحسنت! اكتملت جلسة الاستذكار والاختبار
              </h3>
              <p className="text-xs text-slate-500 dark:text-slate-400">
                تم تحديث جدول التكرار المتباعد (SM-2) لجميع المصطلحات والجمل وأسئلة المواضيع تلقائياً.
              </p>
            </div>

            <div className="grid grid-cols-3 gap-2.5 max-w-md mx-auto pt-1">
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                  {accuracyPercent}%
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">دقة الإجابات</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-slate-900 dark:text-white">
                  {sessionStats.mastered + sessionStats.hard}
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">تم إتقانها</div>
              </div>
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                <div className="text-xl font-extrabold font-mono tabular-nums text-rose-600 dark:text-rose-400">
                  {sessionStats.mistakes.length}
                </div>
                <div className="text-[11px] font-bold text-slate-500 mt-0.5">تحتاج تثبيت</div>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
              {sessionStats.mistakes.length > 0 && (
                <>
                  <button
                    type="button"
                    onClick={() =>
                      buildFreshQueue({ explicitItems: sessionStats.mistakes })
                    }
                    className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-colors"
                  >
                    <RotateCcw className="w-4 h-4" />
                    <span>مراجعة الأخطاء فقط ({sessionStats.mistakes.length})</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleSaveMistakesToCustomList}
                    className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs sm:text-sm font-extrabold flex items-center gap-1.5 transition-colors"
                  >
                    <BookmarkPlus className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span>إضافة الأخطاء للمختارة</span>
                  </button>
                </>
              )}
              <button
                type="button"
                onClick={() => buildFreshQueue()}
                className="min-h-[46px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center gap-2 transition-colors"
              >
                <Shuffle className="w-4 h-4" />
                <span>بدء جلسة جديدة</span>
              </button>
            </div>
          </div>
        ) : !currentItem ? (
          /* ==================================================================
             EMPTY SCOPE STATE
             ================================================================== */
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-3.5">
            <p className="text-sm font-extrabold text-slate-800 dark:text-slate-100">
              {studyScope === 'custom'
                ? 'لم تقم بتحديد مصطلحات أو جمل أو أسئلة مواضيع بعد.'
                : studyScope === 'favorites'
                ? 'لا توجد مصطلحات أو جمل مفضلة مطابقة للخيارات الحالية.'
                : 'لا توجد عناصر مطابقة لهذه التصفية حالياً.'}
            </p>
            <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
              يمكنك اختيار مصطلحاتك المحددة أو إضافة أسئلة من مركز اختبارات المواضيع، أو التبديل إلى كامل القائمة للبدء فوراً.
            </p>
            <div className="flex flex-wrap items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => openPickerOn('terms')}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors"
              >
                <SlidersHorizontal className="w-4 h-4" />
                <span>اختيار المصطلحات والأسئلة</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setStudyScope('all');
                  setSelectedCategory('الكل');
                  setSelectedSpecialty('الكل');
                  setSelectedCollection('الكل');
                }}
                className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition-colors"
              >
                التدريب على كامل القائمة
              </button>
            </div>
          </div>
        ) : currentTopicQuiz ? (
          /* ==================================================================
             ITEM KIND 3: TOPIC QUIZ CENTER QUESTION (FLASHCARD OR INTERACTIVE)
             ================================================================== */
          effectiveMode === 'flashcards' ? (
            <div className="space-y-3">
              <div
                onClick={() => setIsFlipped((prev) => !prev)}
                className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-indigo-200/80 dark:border-indigo-900/60 shadow-sm min-h-[290px] flex flex-col justify-between cursor-pointer select-none transition-colors hover:border-indigo-500/50 space-y-4"
              >
                <div className="flex items-center justify-between gap-2 text-xs">
                  <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300 truncate">
                    <GraduationCap className="w-4 h-4 shrink-0" />
                    <span className="truncate">
                      {getTopicTitleForQuestion(currentTopicQuiz, topicById)}
                    </span>
                  </span>
                  <span className="text-[11px] font-bold text-slate-400 shrink-0">
                    {isFlipped ? 'الإجابة والشرح' : QUESTION_TYPE_AR[currentTopicQuiz.type] || 'سؤال موضوع'}
                  </span>
                </div>

                {!isFlipped ? (
                  <div className="space-y-3 my-auto py-3">
                    {currentTopicQuiz.imageUrl && (
                      <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 max-h-52 flex items-center justify-center bg-slate-50 dark:bg-slate-950">
                        <img
                          src={offlineQuizImgSrc || currentTopicQuiz.imageUrl}
                          alt={currentTopicQuiz.imageCaption || 'صورة السؤال'}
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
                      <p className="text-xs sm:text-sm font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                        {currentTopicQuiz.questionAr}
                      </p>
                    )}
                    {currentTopicQuiz.options.length > 0 && (
                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1">
                        {currentTopicQuiz.options.map((opt) => (
                          <div
                            key={opt.key}
                            dir="ltr"
                            className="px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 text-left"
                          >
                            <span className="font-mono font-extrabold text-indigo-600 dark:text-indigo-400 mr-1.5">
                              {opt.key}.
                            </span>
                            <span>{opt.textEn}</span>
                          </div>
                        ))}
                      </div>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 my-auto py-2">
                    <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-1.5">
                      <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center gap-1.5">
                        <CheckCircle2 className="w-4 h-4 shrink-0" />
                        <span>الإجابة الصحيحة</span>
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
                                  <span dir="rtl" className="block text-xs font-bold text-emerald-700 dark:text-emerald-400 text-right mt-0.5">
                                    {o.textAr}
                                  </span>
                                ) : null}
                              </div>
                            ))}
                        </div>
                      ) : currentTopicQuiz.matchingPairs && currentTopicQuiz.matchingPairs.length > 0 ? (
                        <div className="space-y-1 text-xs">
                          {currentTopicQuiz.matchingPairs.map((p) => (
                            <div key={p.id} dir="ltr" className="font-bold text-slate-900 dark:text-white text-left">
                              {p.leftEn} → <span className="text-emerald-700 dark:text-emerald-400">{p.rightEn}</span>
                            </div>
                          ))}
                        </div>
                      ) : (
                        <div dir="ltr" className="text-sm font-mono font-extrabold text-slate-900 dark:text-white text-left">
                          {(currentTopicQuiz.acceptableAnswers || []).join(' / ')}
                        </div>
                      )}
                    </div>

                    {currentTopicQuiz.explanationAr && (
                      <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                        {currentTopicQuiz.explanationAr}
                      </p>
                    )}
                    {currentTopicQuiz.explanationEn && (
                      <p dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 text-left leading-relaxed">
                        {currentTopicQuiz.explanationEn}
                      </p>
                    )}

                    {/* Linked Terms & Source Topic shortcut */}
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="flex flex-wrap items-center gap-1.5 pt-1"
                    >
                      {(currentTopicQuiz.linkedTermIds || []).slice(0, 4).map((tid) => {
                        const lt = termById.get(tid);
                        if (!lt) return null;
                        return (
                          <button
                            key={tid}
                            type="button"
                            onClick={() => onOpenTermDetail(tid)}
                            className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-bold text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 transition-colors"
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
                          <span>فتح الموضوع</span>
                        </button>
                      )}
                    </div>
                  </div>
                )}

                <div className="flex items-center justify-center gap-1.5 text-xs text-indigo-600 dark:text-indigo-400 font-bold pt-1">
                  <RotateCcw className="w-3.5 h-3.5" />
                  <span>{isFlipped ? 'العودة للسؤال' : 'عرض الإجابة والشرح'}</span>
                </div>
              </div>

              {/* 3-Level SM-2 Rating */}
              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'again', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center gap-0.5 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <X className="w-3.5 h-3.5 shrink-0" />
                    <span>أعدها قريباً</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono tabular-nums">
                    {ratingPreviews?.again}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'hard', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>صعبة</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono tabular-nums">
                    {ratingPreviews?.hard}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'mastered', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5 shadow-xs transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>أتقنتها</span>
                  </span>
                  <span className="text-[10px] opacity-90 font-mono tabular-nums">
                    {ratingPreviews?.mastered}
                  </span>
                </button>
              </div>
            </div>
          ) : (
            /* Interactive Topic Quiz Question Runner (MCQ / Multi-Select / T-F / Fill-Blank / Matching / Image) */
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-indigo-200/80 dark:border-indigo-900/60 space-y-4">
              <div className="flex items-center justify-between gap-2 text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-indigo-700 dark:text-indigo-300 truncate">
                  <GraduationCap className="w-4 h-4 shrink-0" />
                  <span className="truncate">
                    {getTopicTitleForQuestion(currentTopicQuiz, topicById)}
                  </span>
                </span>
                <span className="text-[11px] font-bold text-slate-400 shrink-0">
                  {QUESTION_TYPE_AR[currentTopicQuiz.type] || 'سؤال من مركز المواضيع'}
                </span>
              </div>

              {currentTopicQuiz.imageUrl && (
                <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex flex-col items-center p-2">
                  <img
                    src={offlineQuizImgSrc || currentTopicQuiz.imageUrl}
                    alt={currentTopicQuiz.imageCaption || 'صورة طبية للسؤال'}
                    className="max-h-60 w-auto object-contain rounded-xl"
                  />
                  {currentTopicQuiz.imageCaption && (
                    <span className="text-[11px] text-slate-500 mt-1.5">
                      {currentTopicQuiz.imageCaption}
                    </span>
                  )}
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

              {/* Choice-based question types */}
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
                            <div className="text-[11px] opacity-85 text-right">{opt.textAr}</div>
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
                      className="w-full min-h-[46px] rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-extrabold transition-colors"
                    >
                      تحقق من الإجابات المختارة ({quizSelectedKeys.length})
                    </button>
                  )}
                </div>
              )}

              {/* Fill-blank / Short-answer */}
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
                    dir="ltr"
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
                        كشف الإجابة
                      </button>
                      <button
                        type="submit"
                        disabled={!quizTextAnswer.trim()}
                        className="col-span-2 min-h-[46px] px-4 py-2 rounded-2xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-45 text-white text-sm font-extrabold"
                      >
                        تحقق من الإجابة
                      </button>
                    </div>
                  )}
                </form>
              )}

              {/* Matching pairs */}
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
                        <div dir="ltr" className="text-xs font-extrabold text-slate-900 dark:text-white text-left">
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
                          <option value="">اختر المطابقة الصحيحة...</option>
                          {matchingRightChoices.map((rc) => (
                            <option key={rc} value={rc}>
                              {rc}
                            </option>
                          ))}
                        </select>
                        {answered && !isPairOk && (
                          <div dir="ltr" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-400 text-left">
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
                      تحقق من المطابقة
                    </button>
                  )}
                </div>
              )}

              {/* Feedback & Explanation after submission */}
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
                        <span>إجابة صحيحة — تم تعزيز الحفظ</span>
                      </>
                    ) : (
                      <>
                        <AlertCircle className="w-4 h-4" />
                        <span>
                          إجابة غير مطابقة
                          {(currentTopicQuiz.type === 'fill_blank' ||
                            currentTopicQuiz.type === 'short_answer') &&
                          currentTopicQuiz.acceptableAnswers?.length
                            ? ` — الصحيح: ${currentTopicQuiz.acceptableAnswers[0]}`
                            : ''}
                        </span>
                      </>
                    )}
                  </div>

                  {currentTopicQuiz.explanationAr && (
                    <p className="text-xs text-slate-700 dark:text-slate-300 leading-relaxed">
                      {currentTopicQuiz.explanationAr}
                    </p>
                  )}
                  {currentTopicQuiz.explanationEn && (
                    <p dir="ltr" className="text-xs text-slate-500 dark:text-slate-400 text-left leading-relaxed">
                      {currentTopicQuiz.explanationEn}
                    </p>
                  )}

                  <div className="flex flex-wrap items-center gap-1.5">
                    {(currentTopicQuiz.linkedTermIds || []).slice(0, 4).map((tid) => {
                      const lt = termById.get(tid);
                      if (!lt) return null;
                      return (
                        <button
                          key={tid}
                          type="button"
                          onClick={() => onOpenTermDetail(tid)}
                          className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-bold text-slate-700 dark:text-slate-200"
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
                        <span>فتح الموضوع</span>
                      </button>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setQueueCursor((prev) => prev + 1)}
                    className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                  >
                    السؤال التالي
                  </button>
                </div>
              )}
            </div>
          )
        ) : currentSentence ? (
          /* ==================================================================
             ITEM KIND 2: LINKED MEDICAL SENTENCE (FLASHCARD / MCQ / SMART CLOZE)
             ================================================================== */
          effectiveMode === 'flashcards' ? (
            <div className="space-y-3">
              <div
                onClick={() => setIsFlipped((prev) => !prev)}
                className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-sky-200/80 dark:border-sky-900/50 shadow-sm min-h-[280px] flex flex-col items-center justify-center text-center cursor-pointer select-none transition-colors hover:border-sky-500/50 relative"
              >
                <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-xs text-slate-400">
                  <div className="flex items-center gap-1.5 min-w-0 truncate text-sky-600 dark:text-sky-400 font-bold">
                    <MessageSquareQuote className="w-4 h-4 shrink-0" />
                    <span>جملة طبية</span>
                    <span aria-hidden="true">·</span>
                    <span className="text-slate-400 font-normal">
                      {isFlipped ? 'الترجمة' : 'الجملة'}
                    </span>
                  </div>
                  {onToggleFavoriteSentence && (
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onToggleFavoriteSentence(currentSentence.id, e);
                      }}
                      aria-label="تفضيل الجملة"
                      className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 transition-colors"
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
                          className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-sky-600 transition-colors"
                        >
                          <Volume2 className="w-4 h-4" />
                          <span>نطق الجملة</span>
                        </button>
                      </>
                    ) : (
                      <p className="text-lg sm:text-xl font-extrabold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                        {currentSentence.ar}
                      </p>
                    )}
                  </div>
                ) : (
                  <div className="space-y-3 my-8 max-w-lg w-full">
                    {direction === 'en-ar' ? (
                      <p className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 leading-relaxed">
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

                    {currentSentence.notes && (
                      <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                        {currentSentence.notes}
                      </p>
                    )}

                    {currentSentence.linkedTermIds && currentSentence.linkedTermIds.length > 0 && (
                      <div
                        onClick={(e) => e.stopPropagation()}
                        className="flex flex-wrap items-center justify-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800"
                      >
                        {currentSentence.linkedTermIds.slice(0, 5).map((tid) => {
                          const lt = termById.get(tid);
                          if (!lt) return null;
                          return (
                            <button
                              key={tid}
                              type="button"
                              onClick={() => onOpenTermDetail(tid)}
                              className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-bold text-slate-700 dark:text-slate-200"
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
                  <span>{isFlipped ? 'العودة للسؤال' : 'قلب البطاقة'}</span>
                </div>
              </div>

              <div className="grid grid-cols-3 gap-2">
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'again', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center gap-0.5 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <X className="w-3.5 h-3.5 shrink-0" />
                    <span>أعدها قريباً</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono tabular-nums">
                    {ratingPreviews?.again}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'hard', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                    <span>صعبة</span>
                  </span>
                  <span className="text-[10px] opacity-80 font-mono tabular-nums">
                    {ratingPreviews?.hard}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => recordOutcomeForCurrentItem(currentItem, 'mastered', true)}
                  className="min-h-[54px] py-2 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5 shadow-xs transition-colors"
                >
                  <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                    <Check className="w-3.5 h-3.5 shrink-0" />
                    <span>أتقنتها</span>
                  </span>
                  <span className="text-[10px] opacity-90 font-mono tabular-nums">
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
                  <span>اختبار فهم الجملة الطبية</span>
                </span>
                <span className="text-slate-400">اختر الترجمة الصحيحة</span>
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
                    className="inline-flex items-center gap-1.5 min-h-[36px] px-3.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-sky-600"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>نطق</span>
                  </button>
                </div>
              ) : (
                <p className="text-base sm:text-lg font-extrabold text-emerald-700 dark:text-emerald-400 text-center leading-relaxed py-1">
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
                      dir={direction === 'en-ar' ? 'rtl' : 'ltr'}
                      className={`w-full min-h-[52px] px-4 py-3 rounded-2xl border text-xs sm:text-sm font-bold flex items-center justify-between gap-2 transition-colors ${cls}`}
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
                <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setQueueCursor((prev) => prev + 1)}
                    className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                  >
                    التالي
                  </button>
                </div>
              )}
            </div>
          ) : (
            /* Sentence Smart Cloze Active Recall Challenge */
            <form
              onSubmit={handleCheckSpellingOrCloze}
              className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-sky-200/80 dark:border-sky-900/50 space-y-4"
            >
              <div className="flex items-center justify-between text-xs">
                <span className="inline-flex items-center gap-1.5 font-extrabold text-sky-600 dark:text-sky-400">
                  <MessageSquareQuote className="w-4 h-4" />
                  <span>إكمال المصطلح المفقود في الجملة</span>
                </span>
                <span className="text-slate-400">تحدي الكتابة الذكي</span>
              </div>

              <div className="text-center space-y-2.5 py-1">
                <p
                  dir="ltr"
                  className="text-base sm:text-lg font-mono font-extrabold text-slate-900 dark:text-white leading-relaxed"
                >
                  {sentenceCloze?.maskedSentenceEn}
                </p>
                <p className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                  {currentSentence.ar}
                </p>
                {sentenceCloze?.matchedTermTranslation && (
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    معنى الكلمة المفقودة: {sentenceCloze.matchedTermTranslation}
                  </p>
                )}

                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerTTS(currentSentence.en, `cloze-sent-${currentSentence.id}`, 'en-US')
                    }
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-sky-600"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>استماع للجملة</span>
                  </button>
                  {spellingResult === 'idle' && hintLevel < 2 && (
                    <button
                      type="button"
                      onClick={() => setHintLevel((prev) => Math.min(2, prev + 1))}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold hover:bg-amber-500/20"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{hintLevel === 0 ? 'تلميح' : 'تلميح إضافي'}</span>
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
                  placeholder="Type the missing medical word..."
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
                      كشف الإجابة
                    </button>
                    <button
                      type="submit"
                      disabled={!spellingInput.trim()}
                      className="col-span-2 min-h-[48px] px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-extrabold"
                    >
                      تحقق من الإجابة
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
                            <span>إجابة صحيحة!</span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>الكلمة الصحيحة: {sentenceCloze?.targetWord}</span>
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
                      التالي
                    </button>
                  </div>
                )}
              </div>
            </form>
          )
        ) : currentTerm && effectiveMode === 'flashcards' ? (
          /* ==================================================================
             ITEM KIND 1A: TERM — SMART SM-2 FLASHCARD
             ================================================================== */
          <div className="space-y-3">
            <div
              onClick={() => setIsFlipped((prev) => !prev)}
              className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-9 border border-slate-200/90 dark:border-slate-800 shadow-sm min-h-[280px] flex flex-col items-center justify-center text-center cursor-pointer select-none transition-colors hover:border-emerald-500/40 relative"
            >
              <div className="absolute top-4 left-4 right-4 flex items-center justify-between gap-2 text-xs text-slate-400">
                <div className="flex items-center gap-1.5 min-w-0 truncate">
                  <span className="font-mono">{currentTerm.specialty || currentTerm.category}</span>
                  <span aria-hidden="true">·</span>
                  <span>{isFlipped ? 'الإجابة' : 'السؤال'}</span>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      onToggleFavoriteTerm(currentTerm.id, e);
                    }}
                    aria-label="إضافة للمفضلة"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-amber-500 transition-colors"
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
                    title="عرض التفاصيل الكاملة"
                    aria-label="عرض تفاصيل المصطلح"
                    className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-emerald-600 transition-colors"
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
                        className="mt-1 inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                      >
                        <Volume2 className="w-4 h-4" />
                        <span>نطق المصطلح</span>
                      </button>
                    </>
                  ) : (
                    <>
                      <h3 className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                        {currentTerm.translation}
                      </h3>
                      {currentTerm.definitionAr && (
                        <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 leading-relaxed line-clamp-3">
                          {currentTerm.definitionAr}
                        </p>
                      )}
                    </>
                  )}
                </div>
              ) : (
                <div className="space-y-3 my-8 max-w-md w-full">
                  {direction === 'en-ar' ? (
                    <div className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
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
                    <p className="text-xs sm:text-sm text-slate-700 dark:text-slate-300 leading-relaxed">
                      {currentTerm.definitionAr}
                    </p>
                  )}

                  {Array.isArray(currentTerm.examples) && currentTerm.examples[0]?.en && (
                    <div
                      onClick={(e) => e.stopPropagation()}
                      className="pt-2.5 mt-2 border-t border-slate-100 dark:border-slate-800 space-y-1 text-right"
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
                          aria-label="نطق المثال"
                          className="min-h-[34px] min-w-[34px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {currentTerm.examples[0].ar && (
                        <p className="text-[11px] text-emerald-700 dark:text-emerald-400">
                          {currentTerm.examples[0].ar}
                        </p>
                      )}
                    </div>
                  )}
                </div>
              )}

              <div className="absolute bottom-3.5 flex items-center gap-1.5 text-xs text-emerald-600 dark:text-emerald-400 font-bold">
                <RotateCcw className="w-3.5 h-3.5" />
                <span>{isFlipped ? 'العودة للسؤال' : 'قلب البطاقة'}</span>
              </div>
            </div>

            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'again', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800/60 text-rose-700 dark:text-rose-300 flex flex-col items-center justify-center gap-0.5 hover:bg-rose-100 dark:hover:bg-rose-950/70 transition-colors"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <X className="w-3.5 h-3.5 shrink-0" />
                  <span>أعدها قريباً</span>
                </span>
                <span className="text-[10px] opacity-80 font-mono tabular-nums">
                  {ratingPreviews?.again}
                </span>
              </button>

              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'hard', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-amber-50 dark:bg-amber-950/40 border border-amber-200 dark:border-amber-800/60 text-amber-800 dark:text-amber-300 flex flex-col items-center justify-center gap-0.5 hover:bg-amber-100 dark:hover:bg-amber-950/70 transition-colors"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5 shrink-0" />
                  <span>صعبة</span>
                </span>
                <span className="text-[10px] opacity-80 font-mono tabular-nums">
                  {ratingPreviews?.hard}
                </span>
              </button>

              <button
                type="button"
                onClick={() => recordOutcomeForCurrentItem(currentItem, 'mastered', true)}
                className="min-h-[54px] py-2 px-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5 shadow-xs transition-colors"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1">
                  <Check className="w-3.5 h-3.5 shrink-0" />
                  <span>أتقنتها</span>
                </span>
                <span className="text-[10px] opacity-90 font-mono tabular-nums">
                  {ratingPreviews?.mastered}
                </span>
              </button>
            </div>
          </div>
        ) : currentTerm && effectiveMode === 'mcq' ? (
          /* ==================================================================
             ITEM KIND 1B: TERM — SMART 4-CHOICE MULTIPLE-CHOICE QUIZ
             ================================================================== */
          <div className="space-y-3">
            <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 text-center space-y-3">
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono">{currentTerm.specialty || currentTerm.category}</span>
                <span>اختر الإجابة الصحيحة</span>
              </div>

              {direction === 'en-ar' ? (
                <div className="space-y-2 py-2">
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
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600 transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>نطق</span>
                  </button>
                </div>
              ) : (
                <div className="space-y-2 py-2">
                  <h3 className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                    {currentTerm.translation}
                  </h3>
                  {currentTerm.definitionAr && (
                    <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto line-clamp-2">
                      {currentTerm.definitionAr}
                    </p>
                  )}
                </div>
              )}

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-2 text-right">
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
                      dir={direction === 'en-ar' ? 'rtl' : 'ltr'}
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
                  <div className="flex items-center justify-between gap-2 text-xs">
                    <span
                      className={`font-extrabold flex items-center gap-1.5 ${
                        selectedMcqId === currentTerm.id
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-rose-600 dark:text-rose-400'
                      }`}
                    >
                      {selectedMcqId === currentTerm.id ? (
                        <>
                          <CheckCircle2 className="w-4 h-4" />
                          <span>إجابة صحيحة — تم تعزيز الحفظ</span>
                        </>
                      ) : (
                        <>
                          <AlertCircle className="w-4 h-4" />
                          <span>
                            الإجابة الصحيحة:{' '}
                            {direction === 'en-ar' ? currentTerm.translation : currentTerm.term}
                          </span>
                        </>
                      )}
                    </span>
                    <button
                      type="button"
                      onClick={() => onOpenTermDetail(currentTerm.id)}
                      className="text-[11px] font-bold text-slate-500 hover:text-emerald-600 whitespace-nowrap"
                    >
                      التفاصيل
                    </button>
                  </div>

                  {currentTerm.definitionAr && (
                    <p className="text-xs text-slate-600 dark:text-slate-300 text-right leading-relaxed">
                      {currentTerm.definitionAr}
                    </p>
                  )}

                  <button
                    type="button"
                    onClick={() => setQueueCursor((prev) => prev + 1)}
                    className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                  >
                    السؤال التالي
                  </button>
                </div>
              )}
            </div>
          </div>
        ) : currentTerm ? (
          /* ==================================================================
             ITEM KIND 1C: TERM — SPELLING & ACTIVE RECALL CHALLENGE
             ================================================================== */
          <div className="space-y-3">
            <form
              onSubmit={handleCheckSpellingOrCloze}
              className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/90 dark:border-slate-800 space-y-4"
            >
              <div className="flex items-center justify-between text-xs text-slate-400">
                <span className="font-mono">{currentTerm.specialty || currentTerm.category}</span>
                <span>اكتب المصطلح الطبي بالإنجليزية</span>
              </div>

              <div className="text-center space-y-2 py-1">
                <h3 className="text-2xl sm:text-3xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words">
                  {currentTerm.translation}
                </h3>
                {currentTerm.definitionAr && (
                  <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 max-w-md mx-auto leading-relaxed">
                    {currentTerm.definitionAr}
                  </p>
                )}

                <div className="flex items-center justify-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={() =>
                      onTriggerTTS(currentTerm.term, `spell-tts-${currentTerm.id}`, 'en-US')
                    }
                    className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold hover:text-emerald-600 transition-colors"
                  >
                    <Volume2 className="w-3.5 h-3.5" />
                    <span>استماع للنطق</span>
                  </button>
                  {spellingResult === 'idle' && hintLevel < 2 && (
                    <button
                      type="button"
                      onClick={() => setHintLevel((prev) => Math.min(2, prev + 1))}
                      className="inline-flex items-center gap-1.5 min-h-[38px] px-3.5 py-1.5 rounded-xl bg-amber-500/10 text-amber-700 dark:text-amber-300 text-xs font-bold hover:bg-amber-500/20 transition-colors"
                    >
                      <HelpCircle className="w-3.5 h-3.5" />
                      <span>{hintLevel === 0 ? 'تلميح' : 'تلميح إضافي'}</span>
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
                  className="w-full min-h-[50px] px-4 py-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 text-base font-mono font-bold text-slate-900 dark:text-white outline-none text-left [user-select:text]"
                />

                {spellingResult === 'idle' ? (
                  <div className="grid grid-cols-3 gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        setSpellingResult('wrong');
                        recordOutcomeForCurrentItem(currentItem, 'again', false);
                      }}
                      className="min-h-[48px] px-3 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      كشف الإجابة
                    </button>
                    <button
                      type="submit"
                      disabled={!spellingInput.trim()}
                      className="col-span-2 min-h-[48px] px-4 py-2 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-extrabold transition-colors"
                    >
                      تحقق من الإجابة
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
                            <span>
                              إجابة صحيحة! {hintLevel > 0 ? '(باستخدام تلميح)' : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <AlertCircle className="w-4 h-4 shrink-0" />
                            <span>المصطلح الصحيح هو:</span>
                          </>
                        )}
                      </div>
                      <div
                        dir="ltr"
                        className="text-lg font-mono font-extrabold text-slate-900 dark:text-white text-left"
                      >
                        {currentTerm.term}
                        {currentTerm.phonetic ? (
                          <span className="text-xs font-normal text-slate-500 ml-2">
                            {currentTerm.phonetic}
                          </span>
                        ) : null}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => setQueueCursor((prev) => prev + 1)}
                      className="w-full min-h-[48px] rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
                    >
                      المصطلح التالي
                    </button>
                  </div>
                )}
              </div>
            </form>
          </div>
        ) : null}

        {/* ==================================================================
            DYNAMIC SOURCE & FULL LEXICON PICKER MODAL
           ================================================================== */}
        <StudySourcePickerModal
          isOpen={isPickerOpen}
          initialTab={pickerInitialTab}
          onClose={() => setIsPickerOpen(false)}
          terms={validStudyTerms}
          sentences={validStudySentences}
          topics={topics}
          blocks={blocks}
          subjects={subjects}
          topicQuestions={topicQuestions}
          quizAttempts={quizAttempts}
          selectedTermIds={activeSelectedTermIds}
          selectedSentenceIds={activeSelectedSentenceIds}
          selectedTopicQuizIds={activeSelectedTopicQuizIds}
          autoIncludeMatchedTopicQuizzes={prefs.autoIncludeMatchedTopicQuizzes}
          maxAutoTopicQuizzes={prefs.maxAutoTopicQuizzes}
          savedDecks={prefs.savedDecks}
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
          onChangeMaxAutoTopicQuizzes={(count) =>
            updatePrefs((prev) => ({ ...prev, maxAutoTopicQuizzes: count }))
          }
          onSaveDeck={handleSaveDeck}
          onLoadDeck={handleLoadDeck}
          onDeleteDeck={handleDeleteDeck}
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
      </div>
    );
  }
);
