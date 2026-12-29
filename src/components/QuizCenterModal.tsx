import { resolveSlideQuestionMeta } from '../utils/slideOcclusionUtils';
import React, { useState, useMemo, useEffect, useRef } from 'react';
import {
  X,
  Play,
  Plus,
  Upload,
  CheckCircle2,
  XCircle,
  AlertTriangle,
  RotateCcw,
  Clock,
  Shuffle,
  FileText,
  Trash2,
  Eye,
  EyeOff,
  Lock,
  Edit3,
  BookOpen,
  Award,
  Check,
  Download,
  Send,
  Share2,
  Image as ImageIcon,
  Pencil,
  ZoomIn,
  ThumbsUp,
  ThumbsDown
} from 'lucide-react';
import { SmoothImageLightbox, SmoothLightboxMedia } from './SmoothImageLightbox';
import { SlideOcclusionEditorModal } from './SlideOcclusionEditorModal';
import { StructuredExplanationView } from './StructuredExplanationView';
import { SlideOcclusionPrepModal } from './SlideOcclusionPrepModal';
import {
  DictionaryTerm,
  TopicArticle,
  MedicalBlock,
  MedicalSubject,
  SlideOcclusionMask,
  UnifiedQuizQuestion,
  UnifiedQuestionType,
  UnifiedQuizOption,
  UnifiedMatchingPair,
  QuizValidationReport,
  QuizAttemptRecord,
  QuizAttemptAnswer,
  AcademicExamPackage
} from '../types/lexicon';
import {
  BULK_QUIZ_TEXT_TEMPLATE,
  validateSingleQuizQuestion,
  parseAndValidateBulkQuestionsText,
  parseAndValidateQuestionsJsonOrCsv,
  evaluateQuizQuestionAnswer,
  buildQuizAttemptRecord,
  mergeAndDeduplicateQuizQuestions,
  saveQuizQuestions
} from '../services/quizEngineService';
import { extractLinkedTermsFromText } from '../engine/knowledgeLinker';
import { getLocalMediaRecord, saveLocalMediaRecord } from '../services/mediaStorageService';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import {
  extractQuizPackageFromZipBytesAsync,
  buildStandaloneQuizZipBytesAsync
} from '../services/aiUniversalImportService';
import { computeDeterministicFastHashHex } from '../services/cloudLibrarySyncService';
import { generateStandaloneExamHtmlDocument } from '../services/standaloneExportService';
import { executeVerifiedExportDownload } from '../services/exportDownloadService';
import { sendInteractiveFileToTelegram } from '../services/telegramBackupService';
import {
  MobileSafeInput,
  MobileSafeTextarea,
  MobileSafeNumericInput
} from './MobileSafeInput';

interface QuizCenterModalProps {
  isOpen: boolean;
  pureExamMode?: boolean;
  onClose: () => void;
  blocks: MedicalBlock[];
  subjects: MedicalSubject[];
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  questions: UnifiedQuizQuestion[];
  attempts: QuizAttemptRecord[];
  initialScopeType?: 'topic' | 'subject' | 'block' | 'multi-topic' | 'all';
  initialBlockId?: string | null;
  initialSubjectId?: string | null;
  initialTopicId?: string | null;
  initialExam?: AcademicExamPackage | null;
  initialTab?: 'runner' | 'builder' | 'history';
  onSaveQuestions: (newQuestions: UnifiedQuizQuestion[]) => void;
  onReplaceAllQuestions?: (allQuestions: UnifiedQuizQuestion[]) => void;
  onDeleteQuestion: (questionId: string) => void;
  onSaveAttempt: (attempt: QuizAttemptRecord) => void;
  onOpenTermDetail: (termId: string) => void;
  showToast: (msg: string, type?: string) => void;
}

const QUESTION_TYPE_LABELS: Record<UnifiedQuestionType, string> = {
  single_choice: 'Single Best Answer (MCQ)',
  multiple_select: 'Multiple Select',
  true_false: 'True / False',
  matching: 'Matching Pairs',
  fill_blank: 'Fill in the Blank',
  short_answer: 'Short Answer',
  image_based: 'Image-Based Question'
};

function shuffleArray<T>(items: T[]): T[] {
  const copy = [...items];
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}

export const QuizCenterModal: React.FC<QuizCenterModalProps> = React.memo(({
  isOpen,
  pureExamMode = false,
  onClose,
  blocks,
  subjects,
  topics,
  terms,
  questions,
  attempts,
  initialScopeType = 'topic',
  initialBlockId,
  initialSubjectId,
  initialTopicId,
  initialExam,
  initialTab = 'runner',
  onSaveQuestions,
  onReplaceAllQuestions,
  onDeleteQuestion,
  onSaveAttempt,
  onOpenTermDetail,
  showToast
}) => {
  const [activeTab, setActiveTab] = useState<'runner' | 'builder' | 'history'>(
    initialTab
  );
  const [activeExamPackage, setActiveExamPackage] = useState<AcademicExamPackage | null>(
    initialExam || null
  );
  const [confirmDeleteUnlinked, setConfirmDeleteUnlinked] = useState<boolean>(false);

  // ============================================================================
  // 1. QUIZ CONFIGURATION & RUNNER STATE
  // ============================================================================
  const [scopeType, setScopeType] = useState<
    'topic' | 'subject' | 'block' | 'multi-topic' | 'mistakes-retry' | 'standalone' | 'all'
  >(initialScopeType);
  const [selectedBlockId, setSelectedBlockId] = useState<string>(
    initialBlockId || blocks[0]?.id || ''
  );
  const [selectedSubjectId, setSelectedSubjectId] = useState<string>(
    initialSubjectId || subjects[0]?.id || ''
  );
  const [selectedTopicId, setSelectedTopicId] = useState<string>(
    initialTopicId || topics[0]?.id || ''
  );
  const [multiSelectedTopicIds, setMultiSelectedTopicIds] = useState<string[]>(
    initialTopicId ? [initialTopicId] : topics.slice(0, 2).map((t) => t.id)
  );

  const [desiredCount, setDesiredCount] = useState<number>(10);
  const [desiredCountText, setDesiredCountText] = useState<string>('10');
  const [randomizeQuestions, setRandomizeQuestions] = useState<boolean>(true);
  const [randomizeOptions, setRandomizeOptions] = useState<boolean>(false);
  const [gradingMode, setGradingMode] = useState<'instant' | 'exam'>('instant');
  const [lockSlideMasksInExam, setLockSlideMasksInExam] = useState(true);
  const [timerMode, setTimerMode] = useState<'none' | 'total' | 'per_question'>('none');
  const [questionDisplayMode, setQuestionDisplayMode] = useState<'single' | 'all'>('single');
  const [autoAdvanceOnAnswer, setAutoAdvanceOnAnswer] = useState<boolean>(false);
  const autoAdvanceTimerRef = useRef<number | null>(null);
  const [timerMinutes, setTimerMinutes] = useState<number>(15);
  const [timerMinutesText, setTimerMinutesText] = useState<string>('15');
  const [perQuestionSeconds, setPerQuestionSeconds] = useState<number>(45);
  const [perQuestionSecondsText, setPerQuestionSecondsText] = useState<string>('45');

  const [sessionState, setSessionState] = useState<'setup' | 'active' | 'finished'>(
    'setup'
  );
  const [sessionQuestions, setSessionQuestions] = useState<UnifiedQuizQuestion[]>([]);
  const [currentIdx, setCurrentIdx] = useState<number>(0);
  const [userResponses, setUserResponses] = useState<
    Record<
      string,
      {
        selectedKeys: string[];
        textAnswer: string;
        matchingMap: Record<string, string>;
        revealedInstant: boolean;
        selfGrade?: 'correct' | 'incorrect';
      }
    >
  >({});
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [questionRemainingSeconds, setQuestionRemainingSeconds] = useState<number | null>(null);
  const [completedAttempt, setCompletedAttempt] = useState<QuizAttemptRecord | null>(
    null
  );
  const [isSharingQuizTelegram, setIsSharingQuizTelegram] = useState<boolean>(false);

  const timerIntervalRef = useRef<number | null>(null);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);
  const slideUploadInputRef = useRef<HTMLInputElement | null>(null);
  const [onlySlidesMode, setOnlySlidesMode] = useState<boolean>(false);
  const [zoomedSlideMedia, setZoomedSlideMedia] = useState<SmoothLightboxMedia | null>(null);
  const [revealedMasksByQuestion, setRevealedMasksByQuestion] = useState<Record<string, string[]>>({});
  const [editingOcclusionState, setEditingOcclusionState] = useState<{
    questionId: string;
    imageSrc: string;
    masks: SlideOcclusionMask[];
  } | null>(null);
  const [prepSlidesMode, setPrepSlidesMode] = useState<'scope' | 'staged' | null>(null);
  const maskLongPressTimerRef = useRef<number | null>(null);
  const maskLongPressFiredRef = useRef<boolean>(false);
  const maskPointerStartRef = useRef<{ x: number; y: number } | null>(null);
  const maskPointerDraggedRef = useRef<boolean>(false);

  const toggleSingleOcclusionMask = (questionId: string, maskId: string) => {
    setRevealedMasksByQuestion((prev) => {
      const cur = prev[questionId] || [];
      const exists = cur.includes(maskId);
      return {
        ...prev,
        [questionId]: exists ? cur.filter((id) => id !== maskId) : [...cur, maskId]
      };
    });
  };

  const toggleAllOcclusionMasks = (questionId: string, masks: SlideOcclusionMask[]) => {
    if (!masks || masks.length === 0) return;
    setRevealedMasksByQuestion((prev) => {
      const cur = prev[questionId] || [];
      const allRevealed = cur.length >= masks.length;
      return {
        ...prev,
        [questionId]: allRevealed ? [] : masks.map((m) => m.id)
      };
    });
  };

  const revealAllOcclusionMasksForQuestion = (questionId: string, masks?: SlideOcclusionMask[]) => {
    if (!masks || masks.length === 0) return;
    setRevealedMasksByQuestion((prev) => ({
      ...prev,
      [questionId]: masks.map((m) => m.id)
    }));
  };

  const handleSaveEditedOcclusionMasks = (questionId: string, updatedMasks: SlideOcclusionMask[]) => {
    const cleanMasks = updatedMasks.length > 0 ? updatedMasks : undefined;
    const nextAll = questions.map((q) =>
      q.id === questionId ? { ...q, occlusionMasks: cleanMasks } : q
    );
    onSaveQuestions(nextAll);
    setSessionQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, occlusionMasks: cleanMasks } : q))
    );
    setRevealedMasksByQuestion((prev) => ({ ...prev, [questionId]: [] }));
    setEditingOcclusionState(null);
    showToast(
      cleanMasks
        ? `تم حفظ ${cleanMasks.length} مربع تغطية على السلايد`
        : 'تم مسح مربعات التغطية من السلايد',
      'success'
    );
  };

  useEffect(() => {
    if (initialTopicId) setSelectedTopicId(initialTopicId);
    if (initialSubjectId) setSelectedSubjectId(initialSubjectId);
    if (initialBlockId) setSelectedBlockId(initialBlockId);
    if (initialScopeType) setScopeType(initialScopeType);
    if (initialTab) setActiveTab(initialTab);
  }, [initialTopicId, initialSubjectId, initialBlockId, initialScopeType, initialTab]);

  useEffect(() => {
    if (topics.length > 0 && !topics.some((t) => t.id === selectedTopicId)) {
      setSelectedTopicId(topics[0].id);
    }
    if (subjects.length > 0 && !subjects.some((s) => s.id === selectedSubjectId)) {
      setSelectedSubjectId(subjects[0].id);
    }
    if (blocks.length > 0 && !blocks.some((b) => b.id === selectedBlockId)) {
      setSelectedBlockId(blocks[0].id);
    }
  }, [topics, subjects, blocks, selectedTopicId, selectedSubjectId, selectedBlockId]);

  useEffect(() => {
    if (!isOpen || !initialExam) return;
    setActiveExamPackage(initialExam);
    setActiveTab('runner');
    if (initialExam.blockId) setSelectedBlockId(initialExam.blockId);
    if (initialExam.subjectId) {
      setSelectedSubjectId(initialExam.subjectId);
      setScopeType('subject');
    } else if (initialExam.topicIds?.[0]) {
      setSelectedTopicId(initialExam.topicIds[0]);
      setScopeType('topic');
    } else if (initialExam.blockId) {
      setScopeType('block');
    }
    const examDur = initialExam.durationMinutes || 0;
    if (examDur > 0) {
      setTimerMode('total');
      setTimerMinutes(examDur);
    } else {
      setTimerMode('none');
    }
    setGradingMode('exam');

    const questionBankMap = new Map<string, UnifiedQuizQuestion>();
    for (const q of questions) questionBankMap.set(q.id, q);
    for (const q of initialExam.questions || []) questionBankMap.set(q.id, q);

    let examPool: UnifiedQuizQuestion[] = [];
    if (initialExam.questions && initialExam.questions.length > 0) {
      examPool = initialExam.questions;
    } else if (initialExam.questionIds && initialExam.questionIds.length > 0) {
      examPool = initialExam.questionIds
        .map((id) => questionBankMap.get(id))
        .filter((q): q is UnifiedQuizQuestion => Boolean(q));
    }
    if (examPool.length === 0) {
      examPool = questions.filter(
        (q) =>
          (initialExam.subjectId && q.subjectId === initialExam.subjectId) ||
          (initialExam.blockId && q.blockId === initialExam.blockId) ||
          (initialExam.topicIds && q.topicId && initialExam.topicIds.includes(q.topicId))
      );
    }

    if (examPool.length > 0) {
      const prepared = initialExam.shuffleQuestions ? shuffleArray(examPool) : [...examPool];
      setSessionQuestions(prepared);
      setCurrentIdx(0);
      setUserResponses({});
    setRevealedMasksByQuestion({});
      setElapsedSeconds(0);
      setRemainingSeconds(examDur > 0 ? examDur * 60 : null);
      setCompletedAttempt(null);
      setSessionState('active');
    } else {
      setSessionState('setup');
    }
  }, [isOpen, initialExam, questions]);

  const localTopicIdSet = useMemo(() => new Set(topics.map((t) => t.id)), [topics]);
  const unlinkedQuestions = useMemo(
    () => questions.filter((q) => !q.topicId || !localTopicIdSet.has(q.topicId)),
    [questions, localTopicIdSet]
  );

  const commitReplacedQuestions = (nextAll: UnifiedQuizQuestion[]) => {
    if (onReplaceAllQuestions) {
      onReplaceAllQuestions(nextAll);
    } else {
      saveQuizQuestions(nextAll);
      if (typeof window !== 'undefined') {
        window.dispatchEvent(
          new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-relink' } })
        );
      }
    }
  };

  const handleLinkUnlinkedToSelectedTopic = () => {
    const targetTopic = topics.find((t) => t.id === selectedTopicId) || topics[0];
    if (!targetTopic || unlinkedQuestions.length === 0) return;
    const unlinkedIdSet = new Set(unlinkedQuestions.map((q) => q.id));
    const updated = questions.map((q) =>
      unlinkedIdSet.has(q.id)
        ? {
            ...q,
            topicId: targetTopic.id,
            subjectId: targetTopic.subjectId || q.subjectId,
            blockId: targetTopic.blockId || q.blockId
          }
        : q
    );
    commitReplacedQuestions(updated);
    setConfirmDeleteUnlinked(false);
    showToast(
      `Linked ${unlinkedQuestions.length} question(s) to "${targetTopic.titleEn || targetTopic.title || targetTopic.titleAr}".`
    );
  };

  const handleDeleteAllUnlinkedQuestions = () => {
    if (unlinkedQuestions.length === 0) return;
    const unlinkedIdSet = new Set(unlinkedQuestions.map((q) => q.id));
    const remaining = questions.filter((q) => !unlinkedIdSet.has(q.id));
    commitReplacedQuestions(remaining);
    setConfirmDeleteUnlinked(false);
    showToast(`Deleted ${unlinkedQuestions.length} unlinked question(s) from the question bank.`);
  };

  // Base pool of available questions for the chosen scope (before Slides-only filter)
  const baseScopeQuestions = useMemo(() => {
    if (scopeType === 'all') {
      return questions;
    }
    if (scopeType === 'standalone') {
      return unlinkedQuestions;
    }
    if (scopeType === 'topic') {
      return questions.filter((q) => q.topicId === selectedTopicId);
    }
    if (scopeType === 'subject') {
      const subjTopicIds = new Set(
        topics.filter((t) => t.subjectId === selectedSubjectId).map((t) => t.id)
      );
      return questions.filter(
        (q) => q.subjectId === selectedSubjectId || (q.topicId && subjTopicIds.has(q.topicId))
      );
    }
    if (scopeType === 'block') {
      const blkTopicIds = new Set(
        topics.filter((t) => t.blockId === selectedBlockId).map((t) => t.id)
      );
      return questions.filter(
        (q) => q.blockId === selectedBlockId || (q.topicId && blkTopicIds.has(q.topicId))
      );
    }
    if (scopeType === 'multi-topic') {
      const setIds = new Set(multiSelectedTopicIds);
      return questions.filter((q) => q.topicId && setIds.has(q.topicId));
    }
    if (scopeType === 'mistakes-retry') {
      const wrongQIds = new Set<string>();
      for (const att of attempts) {
        for (const ans of att.answers) {
          if (!ans.isCorrect) wrongQIds.add(ans.questionId);
        }
      }
      return questions.filter((q) => wrongQIds.has(q.id));
    }
    return questions;
  }, [
    questions,
    topics,
    attempts,
    scopeType,
    unlinkedQuestions,
    selectedTopicId,
    selectedSubjectId,
    selectedBlockId,
    multiSelectedTopicIds
  ]);

  const slidesCountInScope = useMemo(
    () =>
      baseScopeQuestions.filter(
        (q) => Boolean(q.imageUrl?.trim()) || q.type === 'image_based'
      ).length,
    [baseScopeQuestions]
  );

  const availableScopeQuestions = useMemo(() => {
    if (!onlySlidesMode) return baseScopeQuestions;
    return baseScopeQuestions.filter(
      (q) => Boolean(q.imageUrl?.trim()) || q.type === 'image_based'
    );
  }, [baseScopeQuestions, onlySlidesMode]);

  // Timer effect during active session
  useEffect(() => {
    if (sessionState !== 'active') {
      if (timerIntervalRef.current) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
      return;
    }

    timerIntervalRef.current = window.setInterval(() => {
      setElapsedSeconds((prev) => prev + 1);
      setRemainingSeconds((prev) => {
        if (prev === null) return null;
        return prev <= 1 ? 0 : prev - 1;
      });
      setQuestionRemainingSeconds((prev) => {
        if (prev === null) return null;
        return prev <= 1 ? 0 : prev - 1;
      });
    }, 1000);

    return () => {
      if (timerIntervalRef.current) {
        window.clearInterval(timerIntervalRef.current);
        timerIntervalRef.current = null;
      }
    };
  }, [sessionState]);

  const activeSessionQuestion = sessionQuestions[currentIdx] || null;
  const [offlineQuestionImgSrc, setOfflineQuestionImgSrc] = useState<string | null>(null);
  const [isResolvingOfflineImg, setIsResolvingOfflineImg] = useState<boolean>(false);
  const [questionImgFailed, setQuestionImgFailed] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setQuestionImgFailed(false);
    setOfflineQuestionImgSrc(null);
    const imgUrl = activeSessionQuestion?.imageUrl?.trim() || '';
    if (!isOpen || !imgUrl) {
      setIsResolvingOfflineImg(false);
      return;
    }
    const isIdbScheme = imgUrl.startsWith('idb://');
    const key = isIdbScheme
      ? imgUrl.slice(6).trim()
      : /^https?:\/\//i.test(imgUrl)
      ? `idb-${computeDeterministicFastHashHex(imgUrl).slice(0, 16)}`
      : '';
    if (!key) {
      setIsResolvingOfflineImg(false);
      return;
    }
    if (isIdbScheme) {
      setIsResolvingOfflineImg(true);
    }
    void getLocalMediaRecord(key)
      .then((rec) => {
        if (cancelled) return;
        if (rec?.dataUrl) {
          setOfflineQuestionImgSrc(rec.dataUrl);
          setQuestionImgFailed(false);
        } else if (isIdbScheme) {
          setQuestionImgFailed(true);
        }
      })
      .catch(() => {
        if (!cancelled && isIdbScheme) {
          setQuestionImgFailed(true);
        }
      })
      .finally(() => {
        if (!cancelled) {
          setIsResolvingOfflineImg(false);
        }
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeSessionQuestion?.id, activeSessionQuestion?.imageUrl]);

  const startQuizSession = (customQuestionList?: UnifiedQuizQuestion[]) => {
    const sourcePool = customQuestionList || availableScopeQuestions;
    if (sourcePool.length === 0) {
      showToast('No questions found in this scope yet. Add or import questions from the Add Questions tab.', 'info');
      return;
    }

    let prepared = randomizeQuestions ? shuffleArray(sourcePool) : [...sourcePool];
    if (!customQuestionList && desiredCount > 0 && desiredCount < prepared.length) {
      prepared = prepared.slice(0, desiredCount);
    }

    if (randomizeOptions) {
      prepared = prepared.map((q) => {
        if (q.type === 'single_choice' || q.type === 'multiple_select' || q.type === 'image_based') {
          return {
            ...q,
            options: shuffleArray(q.options)
          };
        }
        return q;
      });
    }

    setSessionQuestions(prepared);
    setCurrentIdx(0);
    setUserResponses({});
    setRevealedMasksByQuestion({});
    setElapsedSeconds(0);
    setRemainingSeconds(timerMode === 'total' && timerMinutes > 0 ? timerMinutes * 60 : null);
    setQuestionRemainingSeconds(timerMode === 'per_question' && perQuestionSeconds > 0 ? perQuestionSeconds : null);
    setCompletedAttempt(null);
    setSessionState('active');
  };

  const finishAndGradeQuizSession = () => {
    if (sessionQuestions.length === 0) return;

    const evaluatedAnswers: QuizAttemptAnswer[] = sessionQuestions.map((q) => {
      const resp = userResponses[q.id] || {
        selectedKeys: [],
        textAnswer: '',
        matchingMap: {},
        revealedInstant: false
      };
      const isCorrect = evaluateQuizQuestionAnswer(q, resp);
      return {
        questionId: q.id,
        selectedKeys: resp.selectedKeys,
        textAnswer: resp.textAnswer,
        matchingMap: resp.matchingMap,
        isCorrect
      };
    });

    const titleLabel =
      scopeType === 'all'
        ? 'All Questions Bank'
        : scopeType === 'standalone'
        ? 'Standalone Quiz Bank'
        : scopeType === 'topic'
        ? topics.find((t) => t.id === selectedTopicId)?.titleEn || 'Topic Quiz'
        : scopeType === 'subject'
          ? subjects.find((s) => s.id === selectedSubjectId)?.titleEn || 'Subject Quiz'
          : scopeType === 'block'
            ? blocks.find((b) => b.id === selectedBlockId)?.titleEn || 'Block Quiz'
            : scopeType === 'mistakes-retry'
              ? 'Mistakes Retry Session'
              : `Multi-Topic Quiz (${multiSelectedTopicIds.length} Topics)`;

    const record = buildQuizAttemptRecord({
      title: titleLabel,
      scopeType: scopeType === 'all' || scopeType === 'standalone' ? 'multi-topic' : scopeType,
      blockId: selectedBlockId,
      subjectId: selectedSubjectId,
      topicIds:
        scopeType === 'multi-topic'
          ? multiSelectedTopicIds
          : selectedTopicId
            ? [selectedTopicId]
            : [],
      mode: gradingMode,
      questions: sessionQuestions,
      answers: evaluatedAnswers,
      durationSeconds: elapsedSeconds
    });

    onSaveAttempt(record);
    setCompletedAttempt(record);
    setSessionState('finished');
    showToast(`Quiz completed! Score: ${record.scorePercent}% (${record.correctCount}/${record.totalQuestions})`);
  };

  useEffect(() => {
    if (sessionState === 'active' && timerMode === 'total' && remainingSeconds === 0) {
      finishAndGradeQuizSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, sessionState, timerMode]);

  // Clear pending auto-advance timer on question change or session exit
  useEffect(() => {
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
      autoAdvanceTimerRef.current = null;
    }
    return () => {
      if (autoAdvanceTimerRef.current !== null) {
        window.clearTimeout(autoAdvanceTimerRef.current);
        autoAdvanceTimerRef.current = null;
      }
    };
  }, [currentIdx, sessionState]);

  const scheduleAutoAdvance = (delayMs: number) => {
    if (!autoAdvanceOnAnswer || questionDisplayMode !== 'single' || sessionState !== 'active') {
      return;
    }
    if (autoAdvanceTimerRef.current !== null) {
      window.clearTimeout(autoAdvanceTimerRef.current);
    }
    autoAdvanceTimerRef.current = window.setTimeout(() => {
      autoAdvanceTimerRef.current = null;
      setCurrentIdx((idx) => (idx + 1 < sessionQuestions.length ? idx + 1 : idx));
    }, delayMs);
  };

  // Reset per-question timer whenever the user navigates to another question
  useEffect(() => {
    if (sessionState === 'active' && timerMode === 'per_question' && perQuestionSeconds > 0) {
      setQuestionRemainingSeconds(perQuestionSeconds);
    }
  }, [currentIdx, sessionState, timerMode, perQuestionSeconds]);

  // Auto-advance (or finish on last question) when per-question timer expires
  useEffect(() => {
    if (sessionState !== 'active' || timerMode !== 'per_question' || questionRemainingSeconds !== 0) {
      return;
    }
    if (currentIdx + 1 < sessionQuestions.length) {
      showToast('انتهى وقت السؤال — تم الانتقال للسؤال التالي', 'info');
      setCurrentIdx((idx) => idx + 1);
    } else {
      finishAndGradeQuizSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [questionRemainingSeconds, sessionState, timerMode]);

  const buildInteractiveExamExportPayload = (sourcePool: UnifiedQuizQuestion[]) => {
    const scopeTitleAr = activeExamPackage
      ? activeExamPackage.titleEn || activeExamPackage.titleAr
      : scopeType === 'topic'
        ? topics.find((t) => t.id === selectedTopicId)?.titleEn ||
          topics.find((t) => t.id === selectedTopicId)?.titleAr ||
          'Medical Topic Exam'
        : scopeType === 'subject'
          ? subjects.find((s) => s.id === selectedSubjectId)?.titleEn ||
            subjects.find((s) => s.id === selectedSubjectId)?.titleAr ||
            'Subject Exam'
          : scopeType === 'block'
            ? blocks.find((b) => b.id === selectedBlockId)?.titleEn ||
              blocks.find((b) => b.id === selectedBlockId)?.titleAr ||
              'Medical Block Exam'
            : ((sourcePool[0]?.sourceLabel || '').replace(/\.(zip|json|csv|txt)$/i, '').trim() || 'UMEDT Exam');

    const built = generateStandaloneExamHtmlDocument({
      titleAr: scopeTitleAr,
      titleEn: activeExamPackage?.titleEn || scopeTitleAr || 'UMEDT Interactive Medical Exam',
      exam: activeExamPackage,
      questions: sourcePool,
      attempts: [],
      terms,
      timerMode,
      perQuestionSeconds,
      questionDisplayMode,
      autoAdvanceOnAnswer,
      durationMinutes:
        timerMode === 'total' && timerMinutes > 0
          ? timerMinutes
          : activeExamPackage?.durationMinutes || 0
    });
    const safeSlug = (activeExamPackage?.id || selectedTopicId || selectedSubjectId || selectedBlockId || 'Quiz')
      .replace(/[^a-zA-Z0-9_-]/g, '_');
    return {
      fileName: `UMEDT_Exam_${safeSlug}_Standalone.html`,
      htmlText: built.htmlText,
      recordsCount: built.recordsCount,
      titleAr: scopeTitleAr
    };
  };

  const [isExportingQuizZip, setIsExportingQuizZip] = useState<boolean>(false);
  const [isExportingHtml, setIsExportingHtml] = useState<boolean>(false);

  const handleExportQuizBankZip = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0) {
      showToast('No questions available in this scope to export.', 'info');
      return;
    }
    setIsExportingQuizZip(true);
    try {
      const scopeSlug =
        scopeType === 'standalone'
          ? 'Standalone'
          : scopeType === 'topic'
            ? (topics.find((t) => t.id === selectedTopicId)?.titleEn || 'Topic').replace(/[^a-zA-Z0-9_-]+/g, '_')
            : scopeType === 'subject'
              ? (subjects.find((s) => s.id === selectedSubjectId)?.titleEn || 'Subject').replace(/[^a-zA-Z0-9_-]+/g, '_')
              : 'QuizBank';
      const { zipBytes, imageCount } = await buildStandaloneQuizZipBytesAsync(sourcePool, {
        title: `UMEDT ${scopeSlug}`,
        scopeLabel: scopeType
      });
      await prepareAndDownloadFile({
        filename: `UMEDT-${scopeSlug}-Questions.zip`,
        content: zipBytes,
        mime: 'application/zip'
      });
      showToast(
        `Exported ${sourcePool.length} question(s)${imageCount > 0 ? ` + ${imageCount} slide(s)` : ''} to .ZIP`
      );
    } catch {
      showToast('Failed to export quiz bank ZIP.', 'info');
    } finally {
      setIsExportingQuizZip(false);
    }
  };

  const handleExportQuizBankJson = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0) {
      showToast('No questions available in this scope to export.', 'info');
      return;
    }
    try {
      const payload = {
        format: 'umedt-standalone-quiz-bank',
        version: 1,
        exportedAt: new Date().toISOString(),
        scope: scopeType,
        questions: sourcePool
      };
      await prepareAndDownloadFile({
        filename: `UMEDT-QuizBank-${scopeType}.json`,
        content: JSON.stringify(payload, null, 2),
        mime: 'application/json'
      });
      showToast(`Exported ${sourcePool.length} question(s) to .JSON`);
    } catch {
      showToast('Failed to export quiz bank JSON.', 'info');
    }
  };

  const resolvePoolSlideImagesLosslessAsync = async (
    sourcePool: UnifiedQuizQuestion[]
  ): Promise<UnifiedQuizQuestion[]> => {
    const resolved: UnifiedQuizQuestion[] = [];
    for (const item of sourcePool) {
      const rawImg = (item.imageUrl || '').trim();
      if (rawImg.startsWith('idb://')) {
        const rec = await getLocalMediaRecord(rawImg.slice(6).trim());
        if (rec?.dataUrl) {
          resolved.push({ ...item, imageUrl: rec.dataUrl });
          continue;
        }
      }
      resolved.push(item);
    }
    return resolved;
  };

  const handleDownloadInteractiveExamHtml = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0 || isExportingHtml) {
      if (sourcePool.length === 0) showToast('No questions to export in this scope.', 'info');
      return;
    }
    setIsExportingHtml(true);
    try {
      const resolvedPool = await resolvePoolSlideImagesLosslessAsync(sourcePool);
      const built = buildInteractiveExamExportPayload(resolvedPool);
      const res = await executeVerifiedExportDownload({
        fileName: built.fileName,
        content: built.htmlText,
        format: 'html',
        recordsCount: built.recordsCount,
        deliveryMode: 'download',
        titleAr: built.titleAr
      });
      showToast(res.messageAr, res.success ? 'success' : 'info');
    } finally {
      setIsExportingHtml(false);
    }
  };

  const handleShareInteractiveExamHtml = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0 || isExportingHtml) {
      if (sourcePool.length === 0) showToast('No questions to share in this scope.', 'info');
      return;
    }
    setIsExportingHtml(true);
    try {
      const resolvedPool = await resolvePoolSlideImagesLosslessAsync(sourcePool);
      const built = buildInteractiveExamExportPayload(resolvedPool);
      const res = await executeVerifiedExportDownload({
        fileName: built.fileName,
        content: built.htmlText,
        format: 'html',
        recordsCount: built.recordsCount,
        deliveryMode: 'share',
        titleAr: built.titleAr
      });
      showToast(res.messageAr, res.success ? 'success' : 'info');
    } finally {
      setIsExportingHtml(false);
    }
  };

  const handleSendInteractiveExamToTelegram = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0) {
      showToast('No questions to send in this scope.', 'info');
      return;
    }
    setIsSharingQuizTelegram(true);
    try {
      const resolvedPool = await resolvePoolSlideImagesLosslessAsync(sourcePool);
      const built = buildInteractiveExamExportPayload(resolvedPool);
      const res = await sendInteractiveFileToTelegram({
        fileName: built.fileName,
        content: built.htmlText,
        mimeType: 'text/html;charset=utf-8',
        titleAr: built.titleAr,
        scopeLabel: 'Standalone Interactive Exam (HTML)',
        recordsCount: built.recordsCount
      });
      showToast(res.message, res.ok ? 'success' : 'info');
    } finally {
      setIsSharingQuizTelegram(false);
    }
  };

  // ============================================================================
  // 2. QUESTION BUILDER & IMPORTER STATE (Manual / Bulk Text / JSON File)
  // ============================================================================
  const [inputMode, setInputMode] = useState<'manual' | 'paste_text' | 'file_import'>(
    'manual'
  );
  const [targetBlockId, setTargetBlockId] = useState<string>(
    initialBlockId || blocks[0]?.id || ''
  );
  const [targetSubjectId, setTargetSubjectId] = useState<string>(
    initialSubjectId || subjects[0]?.id || ''
  );
  const [targetTopicId, setTargetTopicId] = useState<string>(
    initialTopicId || topics[0]?.id || ''
  );

  // Manual Question Draft
  const [manualType, setManualType] = useState<UnifiedQuestionType>('single_choice');
  const [manualQuestionEn, setManualQuestionEn] = useState<string>('');
  const [manualQuestionAr, setManualQuestionAr] = useState<string>('');
  const [manualImageUrl, setManualImageUrl] = useState<string>('');
  const [manualOcclusionMasks, setManualOcclusionMasks] = useState<SlideOcclusionMask[]>([]);
  const [isEditingManualMasks, setIsEditingManualMasks] = useState<boolean>(false);
  const [manualImageCaption, setManualImageCaption] = useState<string>('');
  const [manualImageSpotterMode, setManualImageSpotterMode] = useState<boolean>(true);

  const handleUploadSlideImage = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = async () => {
      const rawDataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!rawDataUrl) return;
      try {
        const idbKey = `quiz-slide-${Date.now().toString(36)}-${file.name.replace(/[^a-zA-Z0-9._-]+/g, '_').slice(0, 48)}`;
        const saveRes = await saveLocalMediaRecord({
          id: idbKey,
          mediaType: 'image',
          fileName: file.name,
          mimeType: file.type || 'image/jpeg',
          sizeBytes: file.size || rawDataUrl.length,
          dataUrl: rawDataUrl,
          createdAt: new Date().toISOString()
        });
        if (saveRes.success) {
          setManualImageUrl(`idb://${idbKey}`);
        } else {
          setManualImageUrl(rawDataUrl);
        }
      } catch {
        setManualImageUrl(rawDataUrl);
      }
      showToast('تم إرفاق صورة السلايد بدقتها الأصلية الكاملة.');
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };
  const [manualOptions, setManualOptions] = useState<UnifiedQuizOption[]>([
    { key: 'A', textEn: '' },
    { key: 'B', textEn: '' },
    { key: 'C', textEn: '' },
    { key: 'D', textEn: '' }
  ]);
  const [manualCorrectKeys, setManualCorrectKeys] = useState<string[]>(['A']);
  const [manualAcceptableText, setManualAcceptableText] = useState<string>('');
  const [manualMatchingPairs, setManualMatchingPairs] = useState<UnifiedMatchingPair[]>([
    { id: 'p-1', leftEn: '', rightEn: '' },
    { id: 'p-2', leftEn: '', rightEn: '' }
  ]);
  const [manualExplanationEn, setManualExplanationEn] = useState<string>('');
  const [manualExplanationAr, setManualExplanationAr] = useState<string>('');

  // Bulk Paste & File Import State + Validation Preview
  const [bulkPasteText, setBulkPasteText] = useState<string>(BULK_QUIZ_TEXT_TEMPLATE);
  const [validationReport, setValidationReport] = useState<QuizValidationReport | null>(
    null
  );
  const [stagedPreviewQuestions, setStagedPreviewQuestions] = useState<
    UnifiedQuizQuestion[]
  >([]);

  const handleSaveManualQuestion = (e: React.FormEvent) => {
    e.preventDefault();
    const linkedIds = extractLinkedTermsFromText(
      `${manualQuestionEn} ${manualOptions.map((o) => o.textEn).join(' ')} ${manualExplanationEn}`,
      terms
    );

    const check = validateSingleQuizQuestion(
      {
        type: manualType,
        questionEn: manualQuestionEn,
        questionAr: manualQuestionAr || undefined,
        imageUrl: manualImageUrl || undefined,
        imageCaption: manualImageCaption.trim() || undefined,
        occlusionMasks: manualOcclusionMasks.length > 0 ? manualOcclusionMasks : undefined,
        options:
          manualType === 'image_based' && manualImageSpotterMode
            ? []
            : manualOptions,
        correctOptionKeys:
          manualType === 'image_based' && manualImageSpotterMode
            ? []
            : manualCorrectKeys,
        acceptableAnswers: manualAcceptableText
          .split(/[|,]/)
          .map((s) => s.trim())
          .filter(Boolean),
        matchingPairs: manualMatchingPairs,
        explanationEn: manualExplanationEn,
        explanationAr: manualExplanationAr || undefined,
        blockId: targetBlockId,
        subjectId: targetSubjectId,
        topicId: targetTopicId,
        linkedTermIds: linkedIds
      },
      1
    );

    if (!check.valid || !check.normalized) {
      const firstErr = check.issues[0]?.messageAr || 'Please complete all required question fields.';
      showToast(firstErr, 'info');
      setValidationReport({
        valid: false,
        questions: [],
        issues: check.issues
      });
      return;
    }

    const dedupCheck = mergeAndDeduplicateQuizQuestions(questions, [check.normalized], {
      conflictPolicy: 'merge',
      blocks,
      subjects,
      topics
    });
    if (dedupCheck.addedQuestions.length === 0 && dedupCheck.updatedQuestions.length === 0) {
      showToast('This question already exists in the question bank.', 'info');
      return;
    }

    onSaveQuestions([check.normalized]);
    setManualQuestionEn('');
    setManualQuestionAr('');
    setManualExplanationEn('');
    setManualExplanationAr('');
    setManualAcceptableText('');
    setManualImageUrl('');
    setManualImageCaption('');
    setManualOcclusionMasks([]);
    setValidationReport(null);
    showToast('Question validated and saved to the question bank.');
  };

  const handleValidateBulkText = () => {
    const report = parseAndValidateBulkQuestionsText(bulkPasteText, {
      blockId: targetBlockId,
      subjectId: targetSubjectId,
      topicId: targetTopicId,
      terms
    });
    setValidationReport(report);
    setStagedPreviewQuestions(report.questions);
    if (report.valid) {
      showToast(`Validation passed: ${report.questions.length} question(s) ready to preview and save.`);
    } else {
      showToast(
        `Found ${report.issues.filter((i) => i.severity === 'error').length} error(s) to fix before saving.`,
        'info'
      );
    }
  };

  const handleImportQuestionsFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    const isZip =
      file.name.toLowerCase().endsWith('.zip') ||
      file.type === 'application/zip' ||
      file.type === 'application/x-zip-compressed';

    if (isZip) {
      try {
        const arrayBuf = await file.arrayBuffer();
        const { report, imageCount } = await extractQuizPackageFromZipBytesAsync(
          new Uint8Array(arrayBuf),
          file.name,
          {
            blockId: targetBlockId || undefined,
            subjectId: targetSubjectId || undefined,
            topicId: targetTopicId || undefined,
            terms
          }
        );
        setValidationReport(report);
        setStagedPreviewQuestions(report.questions);
        if (report.valid) {
          showToast(
            `Parsed "${file.name}": ${report.questions.length} question(s)${
              imageCount > 0 ? ` + ${imageCount} slide image(s)` : ''
            } ready to preview.`
          );
        } else {
          showToast(`Warnings/errors in "${file.name}". Review the report below.`, 'info');
        }
      } catch {
        showToast(`Failed to extract ZIP archive "${file.name}".`, 'info');
      }
      return;
    }

    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const report = parseAndValidateQuestionsJsonOrCsv(content, file.name, {
        blockId: targetBlockId || undefined,
        subjectId: targetSubjectId || undefined,
        topicId: targetTopicId || undefined,
        terms
      });
      setValidationReport(report);
      setStagedPreviewQuestions(report.questions);
      if (report.valid) {
        showToast(
          `Parsed "${file.name}": ${report.questions.length} question(s) ready to preview.`
        );
      } else {
        showToast(`Errors found in "${file.name}". Review the report below.`, 'info');
      }
    };
    reader.readAsText(file);
  };

  const handleCommitStagedQuestions = () => {
    if (stagedPreviewQuestions.length === 0) {
      showToast('No valid questions available to save.', 'info');
      return;
    }
    const dedupPreview = mergeAndDeduplicateQuizQuestions(questions, stagedPreviewQuestions, {
      conflictPolicy: 'merge',
      blocks,
      subjects,
      topics
    });
    const addedCount = dedupPreview.addedQuestions.length;
    const updatedCount = dedupPreview.updatedQuestions.length;
    const skippedCount = dedupPreview.skippedDuplicates;

    if (addedCount === 0 && updatedCount === 0) {
      showToast(`All ${skippedCount} question(s) already exist (no duplicates added).`, 'info');
      setStagedPreviewQuestions([]);
      setValidationReport(null);
      return;
    }

    onSaveQuestions(stagedPreviewQuestions);
    const dupSuffix = skippedCount > 0 ? ` (${skippedCount} duplicate(s) skipped)` : '';
    showToast(`Saved ${addedCount + updatedCount} question(s) to the database${dupSuffix}.`);
    setStagedPreviewQuestions([]);
    setValidationReport(null);
    setActiveTab('runner');
  };

  const termByIdMap = useMemo(
    () => new Map<string, DictionaryTerm>(terms.map((t) => [t.id, t])),
    [terms]
  );

  const hasProtectedQuizState =
    sessionState === 'active' ||
    Boolean(
      manualQuestionEn.trim() ||
        manualQuestionAr.trim() ||
        manualExplanationEn.trim() ||
        stagedPreviewQuestions.length > 0
    );

  if (!isOpen) return null;

  const currentQuestion = sessionQuestions[currentIdx] || null;
  const currentUserResp = currentQuestion
    ? userResponses[currentQuestion.id] || {
        selectedKeys: [],
        textAnswer: '',
        matchingMap: {},
        revealedInstant: false
      }
    : null;

  const isCurrentQuestionRevealed =
    Boolean(currentQuestion && currentUserResp) &&
    (gradingMode === 'instant' && Boolean(currentUserResp?.revealedInstant));

  const currentSlideMeta = useMemo(() => {
    if (!currentQuestion || currentQuestion.type !== 'image_based') return null;
    return resolveSlideQuestionMeta(currentQuestion);
  }, [currentQuestion]);

  const isSlideMaskRevealLocked =
    gradingMode === 'exam' && lockSlideMasksInExam && !isCurrentQuestionRevealed;

  const isCurrentQuestionCorrect =
    currentQuestion && currentUserResp
      ? evaluateQuizQuestionAnswer(currentQuestion, currentUserResp)
      : false;

  return (
    <div
      dir="ltr"
      onClick={() => {
        if (!hasProtectedQuizState) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl h-[100dvh] sm:h-auto sm:max-h-[90dvh] overflow-y-auto rounded-none sm:rounded-3xl bg-white dark:bg-slate-900 sm:border sm:border-slate-200 sm:dark:border-slate-800 px-3 py-3 sm:p-5 space-y-3.5 sm:space-y-4 shadow-2xl"
      >

        {/* Header (compact on mobile, hidden when active quiz is running to maximize slide space) */}
        {!(activeTab === 'runner' && sessionState === 'active') && (
          <div className="flex items-start justify-between gap-2.5 border-b border-slate-200 dark:border-slate-800 pb-2.5">
            <div className="min-w-0 flex-1">
              <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
                Interactive Medical Quiz Center
              </h2>
              <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-snug">
                {questions.length} questions · {attempts.length} completed
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 hover:text-rose-500 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 transition-colors"
              aria-label="Close"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        )}

        {/* Segmented Control Tabs - Hidden during active quiz for full-screen focus */}
        {!(activeTab === 'runner' && sessionState === 'active') && (
        <div className={`grid ${pureExamMode ? 'grid-cols-2' : 'grid-cols-3'} gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800`}>
          <button
            type="button"
            onClick={() => setActiveTab('runner')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'runner'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Start Quiz
          </button>
          {!pureExamMode && (
          <button
            type="button"
            onClick={() => setActiveTab('builder')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'builder'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Add Questions
          </button>
          )}
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'history'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            Results ({attempts.length})
          </button>
        </div>
        )}

        {/* ====================================================================
            TAB 1: INTERACTIVE TEST RUNNER
           ==================================================================== */}
        {activeTab === 'runner' && (
          <div className="space-y-5">
            {sessionState === 'setup' && (
              <div className="space-y-4">
                {pureExamMode ? (
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
                    <div className="min-w-0">
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                        Selected Bank
                      </div>
                      <div className="text-sm font-extrabold text-slate-900 dark:text-white truncate" dir="auto">
                        {scopeType === 'topic'
                          ? topics.find((t) => t.id === selectedTopicId)?.title ||
                            topics.find((t) => t.id === selectedTopicId)?.titleEn ||
                            'Selected Topic'
                          : 'Selected Question Bank'}
                      </div>
                    </div>
                    <span className="px-2.5 py-1 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 text-xs font-extrabold shrink-0">
                      {availableScopeQuestions.length} questions
                    </span>
                  </div>
                ) : (
                <>
                {/* Scope Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    1. Select Quiz Scope:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {(
                      [
                        { key: 'topic', label: 'Single Topic' },
                        { key: 'subject', label: 'Full Subject' },
                        { key: 'block', label: 'Full Block' },
                        { key: 'multi-topic', label: 'Multi-Topic' },
                        { key: 'mistakes-retry', label: 'Retry Mistakes' },
                        { key: 'standalone', label: `Standalone (${unlinkedQuestions.length})` },
                        { key: 'all', label: `All Questions (${questions.length})` }
                      ] as const
                    ).map((sc) => (
                      <button
                        key={sc.key}
                        type="button"
                        onClick={() => setScopeType(sc.key)}
                        className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold transition-colors ${
                          scopeType === sc.key
                            ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                        }`}
                      >
                        {sc.label}
                      </button>
                    ))}
                  </div>
                </div>

                {unlinkedQuestions.length > 0 && topics.length > 0 && (
                  <div className="rounded-2xl border border-amber-300/60 dark:border-amber-800/70 bg-amber-50/90 dark:bg-amber-950/30 p-3.5 space-y-2.5">
                    <div className="flex items-start gap-2 text-xs text-amber-800 dark:text-amber-200">
                      <AlertTriangle className="w-4 h-4 shrink-0 mt-0.5 text-amber-500" />
                      <div className="space-y-0.5">
                        <div className="font-extrabold">
                          {unlinkedQuestions.length} question(s) are not linked to a local topic
                        </div>
                        <p className="text-[11px] opacity-90 leading-relaxed">
                          These questions were imported without a matching local topic ID. You can link them to the selected topic or delete them.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLinkUnlinkedToSelectedTopic}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
                      >
                        Link to Selected Topic (
                        {topics.find((t) => t.id === selectedTopicId)?.titleEn ||
                          topics.find((t) => t.id === selectedTopicId)?.titleAr ||
                          topics[0]?.titleEn ||
                          topics[0]?.titleAr}
                        )
                      </button>
                      {confirmDeleteUnlinked ? (
                        <>
                          <button
                            type="button"
                            onClick={handleDeleteAllUnlinkedQuestions}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold"
                          >
                            Confirm Delete ({unlinkedQuestions.length})
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUnlinked(false)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                          >
                            Cancel
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUnlinked(true)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-extrabold transition-colors"
                        >
                          Delete Unlinked
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Target Dropdown or Multi-Topic Checkboxes */}
                {scopeType === 'topic' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      Selected Topic:
                    </label>
                    <select
                      dir="auto"
                      value={selectedTopicId}
                      onChange={(e) => setSelectedTopicId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.titleEn || t.title || t.titleAr || t.subtitle}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'subject' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      Subject:
                    </label>
                    <select
                      dir="auto"
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.titleEn || s.titleAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'block' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      Medical Block:
                    </label>
                    <select
                      dir="auto"
                      value={selectedBlockId}
                      onChange={(e) => setSelectedBlockId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {blocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.titleEn || b.titleAr}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'multi-topic' && (
                  <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 max-h-52 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">
                        Select topics to combine into one quiz ({multiSelectedTopicIds.length}):
                      </span>
                      <button
                        type="button"
                        onClick={() =>
                          setMultiSelectedTopicIds(
                            multiSelectedTopicIds.length === topics.length
                              ? []
                              : topics.map((t) => t.id)
                          )
                        }
                        className="text-xs text-emerald-600 dark:text-emerald-400 font-bold"
                      >
                        {multiSelectedTopicIds.length === topics.length
                          ? 'Deselect All'
                          : 'Select All'}
                      </button>
                    </div>
                    <div className="space-y-1.5">
                      {topics.map((t) => {
                        const checked = multiSelectedTopicIds.includes(t.id);
                        return (
                          <button
                            key={t.id}
                            type="button"
                            onClick={() =>
                              setMultiSelectedTopicIds((prev) =>
                                checked
                                  ? prev.filter((id) => id !== t.id)
                                  : [...prev, t.id]
                              )
                            }
                            className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-left text-xs flex items-center justify-between gap-2 ${
                              checked
                                ? 'bg-emerald-500/10 border-emerald-500 font-bold'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span dir="auto" className="truncate">
                              {t.titleEn || t.title || t.titleAr}
                            </span>
                            {checked && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                </>
                )}

                {/* Practical Slides / Spotters Mode Toggle */}
                <div className="flex flex-wrap items-center justify-between gap-2 p-3 rounded-2xl bg-emerald-500/8 border border-emerald-500/25">
                  <div className="flex items-center gap-2 min-w-0">
                    <ImageIcon className="w-4 h-4 text-emerald-500 shrink-0" />
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                        وضع السلايدات العملية والصور (Practical Spotters)
                      </div>
                      <div className="text-[11px] text-slate-500 dark:text-slate-400">
                        المتاح في النطاق الحالي: {slidesCountInScope} سؤال مصوّر
                      </div>
                    </div>
                  </div>
                  <div className="flex items-center gap-1.5 flex-wrap shrink-0">
                    {!pureExamMode && (
                    <button
                      type="button"
                      disabled={slidesCountInScope === 0}
                      onClick={() => setPrepSlidesMode('scope')}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-extrabold border bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 border-emerald-500/40 hover:bg-emerald-500/10 transition-colors shrink-0 disabled:opacity-40 inline-flex items-center gap-1.5"
                    >
                      <Pencil className="w-3.5 h-3.5" />
                      <span>تجهيز وإخفاء المسميات</span>
                    </button>
                    )}
                    <button
                      type="button"
                      disabled={slidesCountInScope === 0}
                      onClick={() => setOnlySlidesMode((prev) => !prev)}
                      className={`min-h-[36px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors shrink-0 disabled:opacity-40 ${
                        onlySlidesMode
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700 hover:border-emerald-500/60'
                      }`}
                    >
                      {onlySlidesMode ? 'مفعّل: السلايدات فقط ✓' : `تصفية السلايدات (${slidesCountInScope})`}
                    </button>
                  </div>
                </div>

                {/* Quiz Settings Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      Question Count (Available: {availableScopeQuestions.length})
                    </label>
                    <MobileSafeNumericInput
                      min={1}
                      max={Math.max(1, availableScopeQuestions.length || 500)}
                      fallbackOnBlur={Math.min(
                        10,
                        Math.max(1, availableScopeQuestions.length || 10)
                      )}
                      value={desiredCountText}
                      onRawChange={setDesiredCountText}
                      onNumberChange={(parsed) => {
                        if (parsed !== null && parsed >= 1) {
                          setDesiredCount(parsed);
                        }
                      }}
                      placeholder="10"
                      className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-mono font-extrabold text-center text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    />
                    <div className="flex flex-wrap gap-1">
                      {[5, 10, 15, 25].map((preset) => (
                        <button
                          key={preset}
                          type="button"
                          onClick={() => {
                            setDesiredCount(preset);
                            setDesiredCountText(String(preset));
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-mono font-bold border transition-colors ${
                            desiredCount === preset && desiredCountText === String(preset)
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          {preset}
                        </button>
                      ))}
                      {availableScopeQuestions.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDesiredCount(availableScopeQuestions.length);
                            setDesiredCountText(String(availableScopeQuestions.length));
                          }}
                          className={`px-2 py-1 rounded-lg text-[11px] font-bold border transition-colors ${
                            desiredCount >= availableScopeQuestions.length
                              ? 'bg-emerald-600 text-white border-emerald-600'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          All ({availableScopeQuestions.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      Grading Mode
                    </label>
                    <select
                      value={gradingMode}
                      onChange={(e) =>
                        setGradingMode(e.target.value as 'instant' | 'exam')
                      }
                      className="w-full min-h-[42px] pl-3 pr-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
                    >
                      <option value="instant">Instant feedback (per question)</option>
                      <option value="exam">Grade at end of exam</option>
                    </select>
                    {gradingMode === 'exam' && slidesCountInScope > 0 && (
                      <label className="flex items-center gap-2 pt-1.5 text-[11px] font-bold text-slate-600 dark:text-slate-300 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={lockSlideMasksInExam}
                          onChange={(e) => setLockSlideMasksInExam(e.target.checked)}
                        />
                        <span>قفل كشف التغطيات أثناء الاختبار</span>
                      </label>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      التوقيت (Timer)
                    </label>
                    <div className="grid grid-cols-3 gap-1.5" dir="rtl">
                      {(
                        [
                          { id: 'none', label: 'بدون توقيت' },
                          { id: 'total', label: 'وقت كلي' },
                          { id: 'per_question', label: 'لكل سؤال' }
                        ] as const
                      ).map((opt) => (
                        <button
                          key={opt.id}
                          type="button"
                          onClick={() => setTimerMode(opt.id)}
                          className={`h-9 px-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                            timerMode === opt.id
                              ? 'bg-emerald-600 text-white border-emerald-500'
                              : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>

                    {timerMode === 'total' && (
                      <div className="space-y-1.5 pt-0.5" dir="rtl">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[5, 10, 15, 20, 30, 45, 60].map((m) => (
                            <button
                              key={m}
                              type="button"
                              onClick={() => { setTimerMinutes(m); setTimerMinutesText(String(m)); }}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border ${
                                timerMinutes === m
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/50'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {m} د
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                            مدة مخصصة (بالدقائق):
                          </span>
                          <MobileSafeNumericInput
                            min={1}
                            max={300}
                            fallbackOnBlur={15}
                            value={timerMinutesText}
                            onRawChange={setTimerMinutesText}
                            onNumberChange={(parsed) => {
                              if (parsed !== null && parsed >= 1) {
                                setTimerMinutes(Math.min(300, parsed));
                              }
                            }}
                            className="w-20 h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-center text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    )}

                    {timerMode === 'per_question' && (
                      <div className="space-y-1.5 pt-0.5" dir="rtl">
                        <div className="flex items-center gap-1.5 flex-wrap">
                          {[20, 30, 45, 60, 90, 120].map((sec) => (
                            <button
                              key={sec}
                              type="button"
                              onClick={() => { setPerQuestionSeconds(sec); setPerQuestionSecondsText(String(sec)); }}
                              className={`h-7 px-2.5 rounded-lg text-[11px] font-bold border ${
                                perQuestionSeconds === sec
                                  ? 'bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border-emerald-500/50'
                                  : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-400 border-slate-200 dark:border-slate-800'
                              }`}
                            >
                              {sec} ث
                            </button>
                          ))}
                        </div>
                        <div className="flex items-center gap-2">
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
                            مدة مخصصة (بالثواني):
                          </span>
                          <MobileSafeNumericInput
                            min={10}
                            max={600}
                            fallbackOnBlur={45}
                            value={perQuestionSecondsText}
                            onRawChange={setPerQuestionSecondsText}
                            onNumberChange={(parsed) => {
                              if (parsed !== null && parsed >= 10) {
                                setPerQuestionSeconds(Math.min(600, parsed));
                              }
                            }}
                            className="w-20 h-8 px-2.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono font-bold text-center text-slate-900 dark:text-white"
                          />
                        </div>
                      </div>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5" dir="rtl">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      تدفق الأسئلة والانتقال (Question Flow)
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => setQuestionDisplayMode('single')}
                        className={`h-9 px-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                          questionDisplayMode === 'single'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        سؤال بسؤال (منفصل)
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setQuestionDisplayMode('all');
                          if (timerMode === 'per_question') setTimerMode('none');
                        }}
                        className={`h-9 px-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                          questionDisplayMode === 'all'
                            ? 'bg-emerald-600 text-white border-emerald-500'
                            : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                        }`}
                      >
                        كل الأسئلة (تصفح حر)
                      </button>
                    </div>
                    {questionDisplayMode === 'single' && (
                      <button
                        type="button"
                        onClick={() => setAutoAdvanceOnAnswer((v) => !v)}
                        className="w-full flex items-center justify-between gap-2 px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-bold"
                      >
                        <span className="text-slate-700 dark:text-slate-200">
                          الانتقال تلقائياً للسؤال التالي بعد الإجابة
                        </span>
                        <span
                          className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold shrink-0 ${
                            autoAdvanceOnAnswer
                              ? 'bg-emerald-600 text-white'
                              : 'bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-400'
                          }`}
                        >
                          {autoAdvanceOnAnswer ? 'مفعّل' : 'يدوي'}
                        </span>
                      </button>
                    )}
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 flex flex-col justify-center">
                    <button
                      type="button"
                      onClick={() => setRandomizeQuestions((v) => !v)}
                      className="flex items-center justify-between text-xs font-bold"
                    >
                      <span className="flex items-center gap-1.5">
                        <Shuffle className="w-3.5 h-3.5 text-emerald-500" />
                        <span>Shuffle Questions</span>
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        {randomizeQuestions ? 'On' : 'Off'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRandomizeOptions((v) => !v)}
                      className="flex items-center justify-between text-xs font-bold"
                    >
                      <span>Shuffle Options</span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        {randomizeOptions ? 'On' : 'Off'}
                      </span>
                    </button>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => startQuizSession()}
                  className="w-full min-h-[50px] py-3 px-6 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  <Play className="w-4 h-4" />
                  <span>
                    Start Quiz Now ({Math.min(desiredCount, availableScopeQuestions.length)} questions)
                  </span>
                </button>

                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
                    <span>تصدير ومشاركة الاختبار والبنك</span>
                    <span className="font-mono text-emerald-600 dark:text-emerald-400">
                      {availableScopeQuestions.length} Qs
                    </span>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      disabled={availableScopeQuestions.length === 0 || isExportingHtml}
                      onClick={() => void handleDownloadInteractiveExamHtml(availableScopeQuestions)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>{isExportingHtml ? 'جاري التجهيز...' : 'تحميل HTML'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={availableScopeQuestions.length === 0 || isExportingHtml}
                      onClick={() => void handleShareInteractiveExamHtml(availableScopeQuestions)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-indigo-500/15 hover:bg-indigo-500/25 border border-indigo-500/35 text-indigo-700 dark:text-indigo-300 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Share2 className="w-3.5 h-3.5 shrink-0" />
                      <span>{isExportingHtml ? 'جاري التجهيز...' : 'مشاركة HTML'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={availableScopeQuestions.length === 0 || isExportingQuizZip}
                      onClick={() => void handleExportQuizBankZip(availableScopeQuestions)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>{isExportingQuizZip ? 'Building .ZIP...' : 'تصدير ZIP'}</span>
                    </button>
                    <button
                      type="button"
                      disabled={availableScopeQuestions.length === 0}
                      onClick={() => void handleExportQuizBankJson(availableScopeQuestions)}
                      className="min-h-[42px] px-3 py-2 rounded-xl bg-white hover:bg-slate-100 dark:bg-slate-900 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                    >
                      <FileText className="w-3.5 h-3.5 shrink-0" />
                      <span>تصدير JSON</span>
                    </button>
                  </div>
                  <button
                    type="button"
                    disabled={availableScopeQuestions.length === 0 || isSharingQuizTelegram}
                    onClick={() => void handleSendInteractiveExamToTelegram(availableScopeQuestions)}
                    className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 disabled:opacity-50"
                  >
                    <Send className="w-3.5 h-3.5 shrink-0" />
                    <span>
                      {isSharingQuizTelegram ? 'جاري الإرسال لتيليجرام...' : 'إرسال الاختبار لتيليجرام'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* ACTIVE QUIZ SESSION */}
            {sessionState === 'active' && currentQuestion && currentUserResp && (
              <div className="space-y-3 pb-2">
                {/* Sticky Progress & Timer Bar */}
                <div className="sticky top-0 z-20 -mx-3 px-3 py-2 sm:mx-0 sm:px-3.5 sm:rounded-2xl bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-b sm:border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 text-xs">
                  <div className="font-extrabold truncate">
                    <span>
                      {currentIdx + 1} / {sessionQuestions.length}
                    </span>
                    <span className="mx-1.5 text-slate-400">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {QUESTION_TYPE_LABELS[currentQuestion.type]}
                    </span>
                  </div>
                  <div className="flex items-center gap-2.5 font-mono tabular-nums shrink-0">
                    <span
                      className={`flex items-center gap-1 ${
                        timerMode === 'per_question' && questionRemainingSeconds !== null
                          ? questionRemainingSeconds <= 5
                            ? 'text-rose-500 font-extrabold'
                            : questionRemainingSeconds <= 10
                              ? 'text-amber-500 font-extrabold'
                              : 'text-emerald-600 dark:text-emerald-400 font-bold'
                          : timerMode === 'total' && remainingSeconds !== null
                            ? remainingSeconds <= 15
                              ? 'text-rose-500 font-extrabold'
                              : remainingSeconds <= 60
                                ? 'text-amber-500 font-extrabold'
                                : 'text-slate-600 dark:text-slate-300'
                            : 'text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      <Clock className="w-3.5 h-3.5 shrink-0" />
                      {timerMode === 'per_question' && questionRemainingSeconds !== null
                        ? `${Math.floor(questionRemainingSeconds / 60)}:${String(
                            questionRemainingSeconds % 60
                          ).padStart(2, '0')}`
                        : timerMode === 'total' && remainingSeconds !== null
                          ? `${Math.floor(remainingSeconds / 60)}:${String(
                              remainingSeconds % 60
                            ).padStart(2, '0')}`
                          : `${Math.floor(elapsedSeconds / 60)}:${String(
                              elapsedSeconds % 60
                            ).padStart(2, '0')}`}
                    </span>
                    <button
                      type="button"
                      onClick={() => setSessionState('setup')}
                      className="text-rose-500 font-sans font-bold hover:underline"
                    >
                      End
                    </button>
                  </div>
                </div>

                {questionDisplayMode === 'all' && sessionQuestions.length > 1 && (
                  <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                    {sessionQuestions.map((sq, sIdx) => {
                      const r = userResponses[sq.id];
                      const isAns = Boolean(
                        r &&
                          (r.selectedKeys.length > 0 ||
                            r.textAnswer.trim().length > 0 ||
                            Object.keys(r.matchingMap).length > 0 ||
                            r.selfGrade)
                      );
                      const isCur = sIdx === currentIdx;
                      return (
                        <button
                          key={sq.id}
                          type="button"
                          onClick={() => setCurrentIdx(sIdx)}
                          className={`h-8 min-w-[32px] px-2 rounded-xl text-xs font-extrabold border shrink-0 transition-colors ${
                            isCur
                              ? 'bg-emerald-600 text-white border-emerald-500 shadow-xs'
                              : isAns
                                ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/40'
                                : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {sIdx + 1}
                        </button>
                      );
                    })}
                  </div>
                )}

                {/* Question Stem & Image (Single Clean Surface — No Nested Thick Borders) */}
                <div className="space-y-3">
                  {currentSlideMeta && (
                    <div className="flex flex-wrap items-center gap-1.5">
                      <span
                        className={`inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold border ${
                          currentSlideMeta.kind === 'identify'
                            ? 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-500/40'
                            : 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/40'
                        }`}
                      >
                        {currentSlideMeta.kind === 'identify'
                          ? 'تحديد على الصورة · Identify'
                          : 'سؤال فهم على العينة · Conceptual'}
                      </span>
                      {currentSlideMeta.kind === 'identify' && currentSlideMeta.targetNumbers.length > 0 && (
                        <span className="inline-flex items-center gap-1 px-2.5 py-0.5 rounded-full text-[11px] font-extrabold bg-amber-400/20 text-amber-800 dark:text-amber-200 border border-amber-400/50">
                          المطلوب: {currentSlideMeta.targetNumbers.map((n) => `#${n}`).join(' ، ')}
                        </span>
                      )}
                    </div>
                  )}
                  <p
                    dir="auto"
                    className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-relaxed text-left"
                  >
                    {currentQuestion.questionEn}
                  </p>
                  {currentQuestion.questionAr && (
                    <p dir="auto" className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {currentQuestion.questionAr}
                    </p>
                  )}

                  {currentQuestion.imageUrl && (() => {
                    const activeSrc = offlineQuestionImgSrc || currentQuestion.imageUrl || '';
                    const qMasks = currentQuestion.occlusionMasks || [];
                    const qRevealed = revealedMasksByQuestion[currentQuestion.id] || [];
                    const allMasksShown = qMasks.length > 0 && qRevealed.length >= qMasks.length;
                    const canShowImg =
                      !questionImgFailed &&
                      Boolean(offlineQuestionImgSrc || !currentQuestion.imageUrl.startsWith('idb://'));

                    return (
                      <div className="space-y-1.5">
                        <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-950 text-center">
                          {isResolvingOfflineImg &&
                          currentQuestion.imageUrl.startsWith('idb://') &&
                          !offlineQuestionImgSrc ? (
                            <div className="p-8 text-center text-xs font-bold text-slate-400">
                              جاري تحميل صورة السلايد...
                            </div>
                          ) : canShowImg ? (
                            <div
                              onClick={() =>
                                setZoomedSlideMedia({
                                  src: activeSrc,
                                  fileName: `UMEDT_Slide_${currentIdx + 1}.png`
                                })
                              }
                              className="relative inline-block max-w-full leading-none cursor-zoom-in align-top"
                            >
                              <img
                                src={activeSrc}
                                alt="Clinical slide"
                                referrerPolicy="no-referrer"
                                onError={() => setQuestionImgFailed(true)}
                                className="block max-w-full max-h-[52dvh] w-auto h-auto mx-auto select-none"
                              />
                              {qMasks.map((m, mIdx) => {
                                const isMaskRev = qRevealed.includes(m.id);
                                const isTarget =
                                  currentSlideMeta?.kind === 'identify' &&
                                  Boolean(currentSlideMeta.targetMaskIds.includes(m.id));
                                return (
                                  <button
                                    key={m.id}
                                    type="button"
                                    onPointerDown={(e) => {
                                      e.stopPropagation();
                                      maskLongPressFiredRef.current = false;
                                      maskPointerDraggedRef.current = false;
                                      maskPointerStartRef.current = { x: e.clientX, y: e.clientY };
                                      if (maskLongPressTimerRef.current !== null) {
                                        window.clearTimeout(maskLongPressTimerRef.current);
                                      }
                                      maskLongPressTimerRef.current = window.setTimeout(() => {
                                        if (maskPointerDraggedRef.current) return;
                                        maskLongPressFiredRef.current = true;
                                        if (isSlideMaskRevealLocked) {
                                          showToast('كشف التسميات مقفل أثناء الاختبار الرسمي', 'info');
                                          return;
                                        }
                                        try { navigator.vibrate?.(18); } catch { /* ignore */ }
                                        toggleSingleOcclusionMask(currentQuestion.id, m.id);
                                        const labelTxt =
                                          [m.label, m.labelAr].filter(Boolean).join(' — ') ||
                                          `السهم #${mIdx + 1}`;
                                        showToast(`#${mIdx + 1}: ${labelTxt}`, 'info');
                                      }, 450);
                                    }}
                                    onPointerMove={(e) => {
                                      if (!maskPointerStartRef.current) return;
                                      const dist = Math.hypot(
                                        e.clientX - maskPointerStartRef.current.x,
                                        e.clientY - maskPointerStartRef.current.y
                                      );
                                      if (dist > 9) {
                                        maskPointerDraggedRef.current = true;
                                        if (maskLongPressTimerRef.current !== null) {
                                          window.clearTimeout(maskLongPressTimerRef.current);
                                          maskLongPressTimerRef.current = null;
                                        }
                                      }
                                    }}
                                    onPointerUp={(e) => {
                                      e.stopPropagation();
                                      maskPointerStartRef.current = null;
                                      if (maskLongPressTimerRef.current !== null) {
                                        window.clearTimeout(maskLongPressTimerRef.current);
                                        maskLongPressTimerRef.current = null;
                                      }
                                    }}
                                    onPointerLeave={() => {
                                      maskPointerStartRef.current = null;
                                      if (maskLongPressTimerRef.current !== null) {
                                        window.clearTimeout(maskLongPressTimerRef.current);
                                        maskLongPressTimerRef.current = null;
                                      }
                                    }}
                                    onPointerCancel={() => {
                                      maskPointerStartRef.current = null;
                                      maskPointerDraggedRef.current = true;
                                      if (maskLongPressTimerRef.current !== null) {
                                        window.clearTimeout(maskLongPressTimerRef.current);
                                        maskLongPressTimerRef.current = null;
                                      }
                                    }}
                                    onContextMenu={(e) => {
                                      e.preventDefault();
                                      e.stopPropagation();
                                      if (isSlideMaskRevealLocked) {
                                        showToast('كشف التسميات مقفل أثناء الاختبار الرسمي', 'info');
                                        return;
                                      }
                                      toggleSingleOcclusionMask(currentQuestion.id, m.id);
                                      const labelTxt =
                                        [m.label, m.labelAr].filter(Boolean).join(' — ') ||
                                        `السهم #${mIdx + 1}`;
                                      showToast(`#${mIdx + 1}: ${labelTxt}`, 'info');
                                    }}
                                    onClick={(e) => {
                                      e.stopPropagation();
                                      maskLongPressFiredRef.current = false;
                                      maskPointerDraggedRef.current = false;
                                    }}
                                    style={{
                                      left: `${m.x}%`,
                                      top: `${m.y}%`,
                                      width: `${m.w}%`,
                                      height: `${m.h}%`,
                                      transform: m.angle ? `rotate(${m.angle}deg)` : undefined,
                                      transformOrigin: 'center center'
                                    }}
                                    className={`absolute flex items-center justify-center rounded-[4px] border overflow-visible transition-all ${
                                      isMaskRev
                                        ? isTarget
                                          ? 'bg-transparent border-amber-400/80 border-dashed ring-1 ring-amber-400/40'
                                          : 'bg-transparent border-emerald-400/45 border-dashed'
                                        : isTarget
                                          ? 'bg-slate-950 border-amber-400 ring-1 ring-amber-400/80 shadow-md z-10'
                                          : 'bg-slate-950/95 border-slate-500/75 shadow-xs'
                                    }`}
                                  >
                                    {!isMaskRev && (
                                      <span
                                        className={`pointer-events-none inline-flex items-center justify-center min-w-[18px] h-[16px] px-1 rounded-full text-[10px] font-black leading-none shadow-md ${
                                          isTarget
                                            ? 'bg-amber-400 text-slate-950 border border-amber-200'
                                            : 'bg-slate-800 text-slate-100 border border-slate-500/80'
                                        }`}
                                      >
                                        {mIdx + 1}
                                      </span>
                                    )}
                                  </button>
                                );
                              })}
                            </div>
                          ) : (
                            <div className="p-4 text-center space-y-2">
                              <p className="text-xs text-slate-300">
                                Unable to load image directly in the app (an internet connection may be required).
                              </p>
                              <a
                                href={currentQuestion.imageUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                              >
                                View Source Image
                              </a>
                            </div>
                          )}
                        </div>

                        {canShowImg && (
                          <div className="flex items-center justify-end gap-1.5 px-0.5">
                            {qMasks.length > 0 && (
                              isSlideMaskRevealLocked ? (
                                <span
                                  className="h-7 px-2.5 rounded-lg border border-amber-500/35 bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold inline-flex items-center gap-1"
                                  title="كشف التسميات مقفل أثناء الاختبار الرسمي"
                                >
                                  <Lock className="w-3 h-3" />
                                  <span>مقفل أثناء الاختبار</span>
                                </span>
                              ) : (
                                <button
                                  type="button"
                                  onClick={() => toggleAllOcclusionMasks(currentQuestion.id, qMasks)}
                                  className={`h-7 px-2 rounded-lg border text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors ${
                                    allMasksShown
                                      ? 'bg-emerald-600 text-white border-emerald-600'
                                      : 'bg-slate-100 dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                                  }`}
                                  title="إظهار / إخفاء أسماء الأسهم"
                                >
                                  {allMasksShown ? (
                                    <EyeOff className="w-3.5 h-3.5" />
                                  ) : (
                                    <Eye className="w-3.5 h-3.5" />
                                  )}
                                  <span className="font-mono text-[10px]">
                                    {qRevealed.length}/{qMasks.length}
                                  </span>
                                </button>
                              )
                            )}


                          </div>
                        )}
                      </div>
                    );
                  })()}

                  {/* Options for Single Choice / Multiple Select / True-False / Image-Based MCQ */}
                  {(currentQuestion.type === 'single_choice' ||
                    currentQuestion.type === 'multiple_select' ||
                    currentQuestion.type === 'true_false' ||
                    (currentQuestion.type === 'image_based' &&
                      (currentQuestion.options?.length || 0) >= 2)) && (
                    <div className="space-y-2 pt-2">
                      {currentQuestion.options.map((opt) => {
                        const isSelected = currentUserResp.selectedKeys.includes(opt.key);
                        const isCorrectOption = currentQuestion.correctOptionKeys.includes(
                          opt.key
                        );

                        let borderStyle =
                          'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800';
                        if (isCurrentQuestionRevealed) {
                          if (isCorrectOption) {
                            borderStyle =
                              'bg-emerald-500/15 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                          } else if (isSelected && !isCorrectOption) {
                            borderStyle =
                              'bg-rose-500/15 border-rose-500 text-rose-900 dark:text-rose-200';
                          }
                        } else if (isSelected) {
                          borderStyle =
                            'bg-emerald-500/10 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                        }

                        return (
                          <button
                            key={opt.key}
                            type="button"
                            disabled={isCurrentQuestionRevealed}
                            onClick={() => {
                              const isMulti = currentQuestion.type === 'multiple_select';
                              const nextKeys = isMulti
                                ? isSelected
                                  ? currentUserResp.selectedKeys.filter((k) => k !== opt.key)
                                  : [...currentUserResp.selectedKeys, opt.key]
                                : [opt.key];

                              setUserResponses((prev) => ({
                                ...prev,
                                [currentQuestion.id]: {
                                  ...currentUserResp,
                                  selectedKeys: nextKeys,
                                  revealedInstant:
                                    gradingMode === 'instant' && !isMulti
                                      ? true
                                      : currentUserResp.revealedInstant
                                }
                              }));
                              if (
                                gradingMode === 'instant' &&
                                !isMulti &&
                                currentQuestion.occlusionMasks &&
                                currentQuestion.occlusionMasks.length > 0
                              ) {
                                revealAllOcclusionMasksForQuestion(
                                  currentQuestion.id,
                                  currentQuestion.occlusionMasks
                                );
                              }
                              if (!isMulti) {
                                scheduleAutoAdvance(gradingMode === 'instant' ? 1100 : 600);
                              }
                            }}
                            className={`w-full min-h-[48px] p-3.5 rounded-2xl border text-left flex items-center justify-between gap-3 transition-colors ${borderStyle}`}
                          >
                            <div className="flex items-center gap-3 min-w-0">
                              <span className="w-7 h-7 rounded-xl bg-slate-100 dark:bg-slate-800 font-mono text-xs font-extrabold flex items-center justify-center shrink-0">
                                {opt.key}
                              </span>
                              <div className="min-w-0">
                                <p
                                  dir="ltr"
                                  className="text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
                                >
                                  {opt.textEn}
                                </p>
                                {opt.textAr && (
                                  <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400">
                                    {opt.textAr}
                                  </p>
                                )}
                              </div>
                            </div>
                            {isCurrentQuestionRevealed && isCorrectOption && (
                              <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                            )}
                            {isCurrentQuestionRevealed && isSelected && !isCorrectOption && (
                              <XCircle className="w-5 h-5 text-rose-500 shrink-0" />
                            )}
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {/* Fill in the Blank, Short Answer & Practical Slide Spotter (Write OR Guess & Reveal) */}
                  {(currentQuestion.type === 'fill_blank' ||
                    currentQuestion.type === 'short_answer' ||
                    (currentQuestion.type === 'image_based' &&
                      (!currentQuestion.options || currentQuestion.options.length < 2))) && (
                    <div className="space-y-2.5 pt-2">
                      <MobileSafeInput
                        type="text"

                        disabled={isCurrentQuestionRevealed}
                        value={currentUserResp.textAnswer}
                        onValueChange={(val) =>
                          setUserResponses((prev) => ({
                            ...prev,
                            [currentQuestion.id]: {
                              ...currentUserResp,
                              textAnswer: val
                            }
                          }))
                        }
                        dir="auto"
                        placeholder="اكتب إجابتك أو اضغط إظهار الحل..."
                        className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-bold focus:outline-none focus:border-emerald-500"
                      />
                      {!isCurrentQuestionRevealed && (
                        <div dir="rtl" className="flex flex-wrap items-center justify-start gap-2">
                          {currentUserResp.textAnswer.trim() && (
                            <button
                              type="button"
                              onClick={() => {
                                setUserResponses((prev) => ({
                                  ...prev,
                                  [currentQuestion.id]: {
                                    ...currentUserResp,
                                    revealedInstant: true
                                  }
                                }));
                                revealAllOcclusionMasksForQuestion(
                                  currentQuestion.id,
                                  currentQuestion.occlusionMasks
                                );
                              }}
                              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                            >
                              <Check className="w-3.5 h-3.5" />
                              <span>تحقق من إجابتي</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => {
                              setUserResponses((prev) => ({
                                ...prev,
                                [currentQuestion.id]: {
                                  ...currentUserResp,
                                  revealedInstant: true
                                }
                              }));
                              revealAllOcclusionMasksForQuestion(
                                currentQuestion.id,
                                currentQuestion.occlusionMasks
                              );
                            }}
                            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
                          >
                            <Eye className="w-3.5 h-3.5" />
                            <span>توقّعت الإجابة — إظهار الحل</span>
                          </button>
                        </div>
                      )}
                      {isCurrentQuestionRevealed && (
                        <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                          <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                            تقييمك الذاتي لهذا السلايد:
                          </span>
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setUserResponses((prev) => ({
                                  ...prev,
                                  [currentQuestion.id]: {
                                    ...currentUserResp,
                                    selfGrade: 'correct'
                                  }
                                }));
                                scheduleAutoAdvance(550);
                              }}
                              className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 border transition-colors ${
                                currentUserResp.selfGrade === 'correct'
                                  ? 'bg-emerald-600 text-white border-emerald-600'
                                  : 'bg-white dark:bg-slate-900 border-emerald-500/40 text-emerald-700 dark:text-emerald-300 hover:bg-emerald-500/10'
                              }`}
                            >
                              <ThumbsUp className="w-3.5 h-3.5" />
                              <span>أجبت صح</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setUserResponses((prev) => ({
                                  ...prev,
                                  [currentQuestion.id]: {
                                    ...currentUserResp,
                                    selfGrade: 'incorrect'
                                  }
                                }));
                                scheduleAutoAdvance(550);
                              }}
                              className={`min-h-[36px] px-3 py-1 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 border transition-colors ${
                                currentUserResp.selfGrade === 'incorrect'
                                  ? 'bg-rose-600 text-white border-rose-600'
                                  : 'bg-white dark:bg-slate-900 border-rose-500/40 text-rose-700 dark:text-rose-300 hover:bg-rose-500/10'
                              }`}
                            >
                              <ThumbsDown className="w-3.5 h-3.5" />
                              <span>أخطأت</span>
                            </button>
                          </div>
                        </div>
                      )}
                    </div>
                  )}

                  {/* Matching Question Type */}
                  {currentQuestion.type === 'matching' &&
                    currentQuestion.matchingPairs && (
                      <div className="space-y-2.5 pt-2">
                        {currentQuestion.matchingPairs.map((pair) => {
                          const allRightChoices = currentQuestion.matchingPairs!.map(
                            (p) => p.rightEn
                          );
                          const selectedRight =
                            currentUserResp.matchingMap[pair.id] || '';
                          return (
                            <div
                              key={pair.id}
                              className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-2 items-center"
                            >
                              <div>
                                <p
                                  dir="auto"
                                  className="text-xs font-extrabold text-slate-900 dark:text-white text-left"
                                >
                                  {pair.leftEn}
                                </p>
                                {pair.leftAr && (
                                  <p dir="auto" className="text-[11px] text-slate-500">{pair.leftAr}</p>
                                )}
                              </div>
                              <select
                                dir="auto"
                                disabled={isCurrentQuestionRevealed}
                                value={selectedRight}
                                onChange={(e) =>
                                  setUserResponses((prev) => ({
                                    ...prev,
                                    [currentQuestion.id]: {
                                      ...currentUserResp,
                                      matchingMap: {
                                        ...currentUserResp.matchingMap,
                                        [pair.id]: e.target.value
                                      }
                                    }
                                  }))
                                }
                                className="w-full min-h-[42px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                              >
                                <option value="">-- Select matching answer --</option>
                                {allRightChoices.map((rc) => (
                                  <option key={rc} value={rc}>
                                    {rc}
                                  </option>
                                ))}
                              </select>
                            </div>
                          );
                        })}
                      </div>
                    )}

                  {/* Check Answer Button for Multiple Select / Matching in Instant Mode */}
                  {gradingMode === 'instant' &&
                    !currentUserResp.revealedInstant &&
                    (currentQuestion.type === 'multiple_select' ||
                      currentQuestion.type === 'matching') && (
                      <button
                        type="button"
                        onClick={() =>
                          setUserResponses((prev) => ({
                            ...prev,
                            [currentQuestion.id]: {
                              ...currentUserResp,
                              revealedInstant: true
                            }
                          }))
                        }
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                      >
                        Check Answer
                      </button>
                    )}

                  {/* Instant Explanation & Linked Dictionary Terms */}
                  {isCurrentQuestionRevealed && (() => {
                    const isPureGuessReveal =
                      !currentUserResp.selfGrade &&
                      !currentUserResp.textAnswer.trim() &&
                      (currentQuestion.type === 'short_answer' ||
                        currentQuestion.type === 'fill_blank' ||
                        (currentQuestion.type === 'image_based' &&
                          (!currentQuestion.options || currentQuestion.options.length < 2)));
                    const modelAnswerDisplay =
                      (currentQuestion.options?.length || 0) >= 2 &&
                      currentQuestion.correctOptionKeys?.length
                        ? currentQuestion.correctOptionKeys.join(', ')
                        : (currentQuestion.acceptableAnswers || [])[0] || '';
                    return (
                    <div
                      className={`p-4 rounded-2xl border space-y-2 mt-3 ${
                        isPureGuessReveal
                          ? 'bg-sky-500/10 border-sky-500/30'
                          : isCurrentQuestionCorrect
                            ? 'bg-emerald-500/10 border-emerald-500/30'
                            : 'bg-rose-500/10 border-rose-500/30'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-extrabold">
                        {isPureGuessReveal ? (
                          <>
                            <Eye className="w-4 h-4 text-sky-500 shrink-0" />
                            <span dir="auto" className="text-sky-800 dark:text-sky-300">
                              الإجابة النموذجية:{' '}
                              {modelAnswerDisplay || 'راجع الشرح أدناه'}
                            </span>
                          </>
                        ) : isCurrentQuestionCorrect ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                            <span dir="auto" className="text-emerald-800 dark:text-emerald-300">
                              Correct Answer!{modelAnswerDisplay ? ` (${modelAnswerDisplay})` : ''}
                            </span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                            <span dir="auto" className="text-rose-800 dark:text-rose-300">
                              Incorrect — Correct Answer:{' '}
                              {modelAnswerDisplay}
                            </span>
                          </>
                        )}
                      </div>
                      <StructuredExplanationView
                        text={currentQuestion.explanationEn}
                        dir="ltr"
                        primaryAnswer={modelAnswerDisplay}
                        highlightTerms={[
                          ...(currentQuestion.acceptableAnswers || []),
                          ...(currentQuestion.occlusionMasks || []).map((m) => m.label || '')
                        ]}
                      />
                      {currentQuestion.explanationAr &&
                        currentQuestion.explanationAr !== currentQuestion.explanationEn && (
                          <div className="pt-1.5 border-t border-slate-200/60 dark:border-slate-800/70">
                            <StructuredExplanationView
                              text={currentQuestion.explanationAr}
                              dir="rtl"
                              muted
                              highlightTerms={[
                                ...(currentQuestion.occlusionMasks || []).map((m) => m.labelAr || '')
                              ]}
                            />
                          </div>
                        )}

                      {currentQuestion.linkedTermIds &&
                        currentQuestion.linkedTermIds.length > 0 && (
                          <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center flex-wrap gap-1.5">
                            <span className="text-[11px] text-slate-500">
                              Linked Dictionary Terms:
                            </span>
                            {currentQuestion.linkedTermIds.map((tid) => {
                              const tObj = termByIdMap.get(tid);
                              if (!tObj) return null;
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  onClick={() => onOpenTermDetail(tid)}
                                  dir="auto"
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:border-emerald-500"
                                >
                                  {tObj.term} {tObj.translation ? `(${tObj.translation})` : ''}
                                </button>
                              );
                            })}
                          </div>
                        )}
                    </div>
                    );
                  })()}
                </div>

                {/* Sticky Navigation Controls */}
                <div className="sticky bottom-0 z-20 -mx-3 px-3 py-2.5 sm:mx-0 sm:px-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-xs border-t sm:border-t-0 border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold"
                  >
                    Previous Question
                  </button>

                  {currentIdx < sessionQuestions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(sessionQuestions.length - 1, i + 1))
                      }
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-950 text-xs font-extrabold"
                    >
                      Next Question
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={finishAndGradeQuizSession}
                      className="min-h-[44px] px-6 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                    >
                      Finish & Grade Quiz
                    </button>
                  )}
                </div>
              </div>
            )}

            {/* FINISHED QUIZ SUMMARY & MISTAKE REVIEW */}
            {sessionState === 'finished' && completedAttempt && (
              <div className="space-y-4">
                <div className="p-6 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-3">
                  <Award className="w-10 h-10 text-emerald-500 mx-auto" />
                  <h3 className="text-xl font-extrabold text-slate-900 dark:text-white">
                    Final Score: {completedAttempt.scorePercent}%
                  </h3>
                  {activeExamPackage && (
                    <p dir="auto" className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                      {activeExamPackage.titleEn || activeExamPackage.titleAr} · Passing Score:{' '}
                      {activeExamPackage.passingScorePercent ??
                        activeExamPackage.passingPercent ??
                        60}
                      %{' '}
                      {completedAttempt.scorePercent >=
                      (activeExamPackage.passingScorePercent ??
                        activeExamPackage.passingPercent ??
                        60)
                        ? '(Passed)'
                        : '(Needs Review)'}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    Correct: {completedAttempt.correctCount} · Wrong:{' '}
                    {completedAttempt.wrongCount} · Duration:{' '}
                    {completedAttempt.durationSeconds}s
                  </p>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => startQuizSession()}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>Retake Quiz</span>
                    </button>

                    {completedAttempt.wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const failedIds = new Set(
                            completedAttempt.answers
                              .filter((a) => !a.isCorrect)
                              .map((a) => a.questionId)
                          );
                          const failedQs = sessionQuestions.filter((q) =>
                            failedIds.has(q.id)
                          );
                          startQuizSession(failedQs);
                        }}
                        className="min-h-[44px] px-4 py-2 rounded-xl bg-rose-600 text-white text-xs font-extrabold flex items-center gap-1.5"
                      >
                        <span>Retry Mistakes Only ({completedAttempt.wrongCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSessionState('setup')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                    >
                      New Quiz
                    </button>

                    <button
                      type="button"
                      disabled={isSharingQuizTelegram}
                      onClick={() => void handleSendInteractiveExamToTelegram(sessionQuestions)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      <span>
                        {isSharingQuizTelegram ? 'Sending...' : 'Send Exam to Telegram'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Detailed Review of All Questions in Session */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                    Answer Review & Explanations:
                  </h4>
                  {sessionQuestions.map((q, idx) => {
                    const ans = completedAttempt.answers.find(
                      (a) => a.questionId === q.id
                    );
                    const ok = Boolean(ans?.isCorrect);
                    return (
                      <div
                        key={q.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <p
                            dir="auto"
                            className="text-xs font-extrabold text-slate-900 dark:text-white text-left"
                          >
                            {idx + 1}. {q.questionEn}
                          </p>
                          <span
                            className={`text-[11px] font-bold shrink-0 ${
                              ok
                                ? 'text-emerald-600 dark:text-emerald-400'
                                : 'text-rose-600 dark:text-rose-400'
                            }`}
                          >
                            {ok ? 'Correct' : 'Wrong'}
                          </span>
                        </div>
                        <p
                          dir="ltr"
                          className="text-xs text-emerald-700 dark:text-emerald-300 font-mono text-left"
                        >
                          Correct:{' '}
                          {q.correctOptionKeys?.length
                            ? q.correctOptionKeys.join(', ')
                            : (q.acceptableAnswers || [])[0] || ''}
                        </p>
                        <StructuredExplanationView
                          text={q.explanationEn}
                          dir="ltr"
                          muted
                          highlightTerms={[
                            ...(q.acceptableAnswers || []),
                            ...(q.occlusionMasks || []).map((m) => m.label || '')
                          ]}
                        />
                        {q.explanationAr && q.explanationAr !== q.explanationEn && (
                          <div className="pt-1.5 border-t border-slate-200/50 dark:border-slate-800/60">
                            <StructuredExplanationView
                              text={q.explanationAr}
                              dir="rtl"
                              muted
                              highlightTerms={[
                                ...(q.occlusionMasks || []).map((m) => m.labelAr || '')
                              ]}
                            />
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            TAB 2: QUESTION BUILDER & IMPORTER (MANUAL / BULK TEXT / JSON FILE)
           ==================================================================== */}
        {activeTab === 'builder' && (
          <div className="space-y-5">
            {/* Target Hierarchy Assignment */}
            <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500 block">
                  Block:
                </label>
                <select
                  dir="auto"
                  value={targetBlockId}
                  onChange={(e) => setTargetBlockId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  {blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.titleEn || b.titleAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500 block">
                  Subject:
                </label>
                <select
                  dir="auto"
                  value={targetSubjectId}
                  onChange={(e) => setTargetSubjectId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.titleEn || s.titleAr}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500 block">
                  Topic (اختياري):
                </label>
                <select
                  dir="auto"
                  value={targetTopicId}
                  onChange={(e) => setTargetTopicId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  <option value="">Standalone — بدون ربط بموضوع محدد</option>
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.titleEn || t.title || t.titleAr}
                    </option>
                  ))}
                </select>
              </div>
            </div>

            {/* 3 Input Method Sub-Tabs */}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                onClick={() => setInputMode('manual')}
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                  inputMode === 'manual'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <Plus className="w-4 h-4" />
                <span>Manual Entry</span>
              </button>

              <button
                type="button"
                onClick={() => setInputMode('paste_text')}
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                  inputMode === 'paste_text'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <FileText className="w-4 h-4" />
                <span>Bulk Paste</span>
              </button>

              <button
                type="button"
                onClick={() => setInputMode('file_import')}
                className={`min-h-[42px] px-4 py-2 rounded-xl border text-xs font-bold flex items-center gap-1.5 ${
                  inputMode === 'file_import'
                    ? 'bg-slate-900 text-white border-slate-900 dark:bg-white dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                <Upload className="w-4 h-4" />
                <span>Import File</span>
              </button>
            </div>

            {/* MODE 1: MANUAL BUILDER */}
            {inputMode === 'manual' && (
              <form
                onSubmit={handleSaveManualQuestion}
                className="p-4 sm:p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4"
              >
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">Question Type:</label>
                    <select
                      value={manualType}
                      onChange={(e) => {
                        const nextType = e.target.value as UnifiedQuestionType;
                        setManualType(nextType);
                        if (nextType === 'true_false') {
                          setManualCorrectKeys(['T']);
                        } else if (nextType === 'single_choice') {
                          setManualCorrectKeys(['A']);
                        }
                      }}
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                    >
                      {(Object.keys(QUESTION_TYPE_LABELS) as UnifiedQuestionType[]).map(
                        (qt) => (
                          <option key={qt} value={qt}>
                            {QUESTION_TYPE_LABELS[qt]}
                          </option>
                        )
                      )}
                    </select>
                  </div>

                  {(manualType === 'image_based' ||
                    manualType === 'short_answer' ||
                    manualType === 'fill_blank' ||
                    manualType === 'single_choice') && (
                    <div className="space-y-2 sm:col-span-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <label className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                          <ImageIcon className="w-3.5 h-3.5 text-emerald-500" />
                          <span>صورة السلايد أو الشريحة (اختياري أو للأسئلة المصوّرة)</span>
                        </label>
                        <div className="flex items-center gap-1.5">
                          <input
                            ref={slideUploadInputRef}
                            type="file"
                            accept="image/*"
                            onChange={handleUploadSlideImage}
                            className="hidden"
                          />
                          <button
                            type="button"
                            onClick={() => slideUploadInputRef.current?.click()}
                            className="min-h-[32px] px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1"
                          >
                            <Upload className="w-3 h-3" />
                            <span>رفع صورة من الجهاز</span>
                          </button>
                          {manualImageUrl && (
                            <button
                              type="button"
                              onClick={() => setManualImageUrl('')}
                              className="min-h-[32px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-bold"
                            >
                              إزالة
                            </button>
                          )}
                        </div>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        <MobileSafeInput
                          type="text"
                          dir="ltr"
                          value={manualImageUrl}
                          onValueChange={setManualImageUrl}
                          placeholder="أو الصق رابط الصورة https://... أو data:image/..."
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={manualImageCaption}
                          onValueChange={setManualImageCaption}
                          placeholder="وصف مختصر للشريحة (اختياري)..."
                          className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                      </div>

                      {manualImageUrl && (
                        <div className="space-y-1.5">
                          <div className="rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900 max-h-40 flex items-center justify-center">
                            <img
                              src={manualImageUrl}
                              alt="Slide preview"
                              className="max-h-40 object-contain"
                            />
                          </div>
                          <div className="flex items-center justify-end">
                            <button
                              type="button"
                              onClick={() => setIsEditingManualMasks(true)}
                              className="h-8 px-3 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 border border-emerald-500/40 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1.5"
                            >
                              <Pencil className="w-3.5 h-3.5" />
                              <span>
                                {manualOcclusionMasks.length > 0
                                  ? `تعديل تغطية المسميات (${manualOcclusionMasks.length})`
                                  : 'تغطية مسميات الصورة قبل الحفظ'}
                              </span>
                            </button>
                          </div>
                        </div>
                      )}

                      {manualType === 'image_based' && (
                        <div className="flex flex-wrap items-center gap-1.5 pt-1">
                          <button
                            type="button"
                            onClick={() => setManualImageSpotterMode(true)}
                            className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-extrabold border transition-colors ${
                              manualImageSpotterMode
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            سلايد عملي (كتابة أو توقّع وإظهار)
                          </button>
                          <button
                            type="button"
                            onClick={() => setManualImageSpotterMode(false)}
                            className={`min-h-[34px] px-3 py-1 rounded-xl text-[11px] font-extrabold border transition-colors ${
                              !manualImageSpotterMode
                                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            سؤال مصوّر بخيارات (MCQ)
                          </button>
                        </div>
                      )}
                    </div>
                  )}
                </div>

                <div className="space-y-2">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      Question:
                    </label>
                    <MobileSafeTextarea
                      rows={3}
                      dir="auto"
                      required
                      value={manualQuestionEn}
                      onValueChange={setManualQuestionEn}
                      placeholder="Write the question..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                  <details className="rounded-xl border border-slate-200/80 dark:border-slate-800 px-3 py-2 bg-slate-50/50 dark:bg-slate-950/40">
                    <summary className="text-[11px] font-bold text-slate-500 cursor-pointer select-none">
                      Optional: Arabic Translation
                    </summary>
                    <div className="pt-2">
                      <MobileSafeTextarea
                        rows={2}
                        dir="auto"
                        value={manualQuestionAr}
                        onValueChange={setManualQuestionAr}
                        placeholder="Optional Arabic translation..."
                        className="w-full p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                      />
                    </div>
                  </details>
                </div>

                {/* Options editor for MCQ / Multi-select / Image-based MCQ */}
                {(manualType === 'single_choice' ||
                  manualType === 'multiple_select' ||
                  (manualType === 'image_based' && !manualImageSpotterMode)) && (
                  <div className="space-y-2">
                    <label className="text-xs font-bold block">
                      Options (select correct answer(s)):
                    </label>
                    {manualOptions.map((opt, idx) => {
                      const isChecked = manualCorrectKeys.includes(opt.key);
                      return (
                        <div key={opt.key} className="flex items-center gap-2 min-w-0 w-full">
                          <button
                            type="button"
                            onClick={() => {
                              if (manualType === 'multiple_select') {
                                setManualCorrectKeys((prev) =>
                                  isChecked
                                    ? prev.filter((k) => k !== opt.key)
                                    : [...prev, opt.key]
                                );
                              } else {
                                setManualCorrectKeys([opt.key]);
                              }
                            }}
                            className={`min-h-[40px] min-w-[40px] shrink-0 rounded-xl font-mono text-xs font-extrabold border ${
                              isChecked
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            {opt.key}
                          </button>
                          <MobileSafeInput
                            type="text"
                            dir="auto"
                            value={opt.textEn}
                            onValueChange={(val) => {
                              setManualOptions((prev) =>
                                prev.map((item, i) =>
                                  i === idx ? { ...item, textEn: val } : item
                                )
                              );
                            }}
                            placeholder={`Option ${opt.key}...`}
                            className="flex-1 min-w-0 w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {manualType === 'true_false' && (
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold">Correct Answer:</span>
                    <button
                      type="button"
                      onClick={() => setManualCorrectKeys(['T'])}
                      className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border ${
                        manualCorrectKeys.includes('T')
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      True
                    </button>
                    <button
                      type="button"
                      onClick={() => setManualCorrectKeys(['F'])}
                      className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border ${
                        manualCorrectKeys.includes('F')
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      False
                    </button>
                  </div>
                )}

                {(manualType === 'fill_blank' ||
                  manualType === 'short_answer' ||
                  (manualType === 'image_based' && manualImageSpotterMode)) && (
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      Accepted Answers (separate synonyms with | ):
                    </label>
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={manualAcceptableText}
                      onValueChange={setManualAcceptableText}
                      placeholder="e.g., von Willebrand factor | vWF"
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                )}

                {manualType === 'matching' && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between">
                      <label className="text-xs font-bold">Matching Pairs:</label>
                      <button
                        type="button"
                        onClick={() =>
                          setManualMatchingPairs((prev) => [
                            ...prev,
                            { id: `p-${Date.now()}`, leftEn: '', rightEn: '' }
                          ])
                        }
                        className="text-xs text-emerald-600 font-bold"
                      >
                        + Add Pair
                      </button>
                    </div>
                    {manualMatchingPairs.map((pair, pIdx) => (
                      <div key={pair.id} className="grid grid-cols-2 gap-2">
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={pair.leftEn}
                          onValueChange={(val) => {
                            setManualMatchingPairs((prev) =>
                              prev.map((item, i) =>
                                i === pIdx ? { ...item, leftEn: val } : item
                              )
                            );
                          }}
                          placeholder="Left item..."
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={pair.rightEn}
                          onValueChange={(val) => {
                            setManualMatchingPairs((prev) =>
                              prev.map((item, i) =>
                                i === pIdx ? { ...item, rightEn: val } : item
                              )
                            );
                          }}
                          placeholder="Correct match (Right)..."
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      Scientific Explanation (English):
                    </label>
                    <MobileSafeTextarea
                      rows={2}
                      dir="auto"
                      value={manualExplanationEn}
                      onValueChange={setManualExplanationEn}
                      placeholder="Explain why the answer is correct..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      Arabic Explanation (Optional):
                    </label>
                    <MobileSafeTextarea
                      rows={2}
                      dir="auto"
                      value={manualExplanationAr}
                      onValueChange={setManualExplanationAr}
                      placeholder="Optional Arabic explanation..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                >
                  Validate & Save Question
                </button>
              </form>
            )}

            {/* MODE 2: BULK PASTE TEXT */}
            {inputMode === 'paste_text' && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-end">
                  <button
                    type="button"
                    onClick={() => setBulkPasteText(BULK_QUIZ_TEXT_TEMPLATE)}
                    className="text-xs font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    Restore Sample Template
                  </button>
                </div>

                <MobileSafeTextarea
                  rows={10}
                  dir="auto"
                  value={bulkPasteText}
                  onValueChange={setBulkPasteText}
                  className="w-full p-3.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed text-left"
                />

                <div className="flex justify-end">
                  <button
                    type="button"
                    onClick={handleValidateBulkText}
                    className="min-h-[44px] px-5 py-2.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-2"
                  >
                    <Eye className="w-4 h-4" />
                    <span>Validate & Preview</span>
                  </button>
                </div>
              </div>
            )}

            {/* MODE 3: FILE IMPORT (JSON Primary + CSV/TXT) */}
            {inputMode === 'file_import' && (
              <div className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <input
                  ref={fileImportInputRef}
                  type="file"
                  accept=".zip,.json,.txt,.csv,application/zip,application/x-zip-compressed"
                  onChange={(ev) => void handleImportQuestionsFile(ev)}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileImportInputRef.current?.click()}
                  className="min-h-[48px] px-5 py-3 rounded-2xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>Choose File (.zip / .json / .txt / .csv)</span>
                </button>
                <p dir="rtl" className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  يدعم ملفات ZIP التي تحتوي على questions.json مع مجلد صور السلايدات (images/)، ويتم ربط الصور تلقائياً للعمل أوفلاين.
                </p>
              </div>
            )}

            {/* VALIDATION REPORT & INTERACTIVE LIVE PREVIEW BEFORE SAVING */}
            {validationReport && (
              <div className="p-4 sm:p-5 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <h4 className="text-xs font-extrabold flex items-center gap-2">
                    {validationReport.valid ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <AlertTriangle className="w-4 h-4 text-amber-500" />
                    )}
                    <span>
                      Validation & Preview Report ({stagedPreviewQuestions.length} valid ·{' '}
                      {validationReport.issues.length} warning/error)
                    </span>
                  </h4>

                  {stagedPreviewQuestions.length > 0 && (
                    <div className="flex items-center gap-2 flex-wrap">
                      {stagedPreviewQuestions.some((sq) => Boolean(sq.imageUrl?.trim())) && (
                        <button
                          type="button"
                          onClick={() => setPrepSlidesMode('staged')}
                          className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-900 dark:bg-slate-800 border border-emerald-500/40 text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
                        >
                          <Pencil className="w-3.5 h-3.5" />
                          <span>تجهيز السلايدات قبل الحفظ</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={handleCommitStagedQuestions}
                        className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                      >
                        Confirm & Save Questions ({stagedPreviewQuestions.length})
                      </button>
                    </div>
                  )}
                </div>

                {validationReport.issues.length > 0 && (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto">
                    {validationReport.issues.map((iss, idx) => (
                      <div
                        key={idx}
                        className={`p-3 rounded-xl text-xs border ${
                          iss.severity === 'error'
                            ? 'bg-rose-500/10 border-rose-500/30 text-rose-700 dark:text-rose-300'
                            : 'bg-amber-500/10 border-amber-500/30 text-amber-700 dark:text-amber-300'
                        }`}
                      >
                        <p className="font-bold">{iss.messageAr}</p>
                        {iss.rawSnippet && (
                          <p dir="ltr" className="text-[11px] font-mono opacity-80 mt-0.5">
                            {iss.rawSnippet}
                          </p>
                        )}
                      </div>
                    ))}
                  </div>
                )}

                {stagedPreviewQuestions.length > 0 && (
                  <div className="space-y-2.5 max-h-72 overflow-y-auto pt-2 border-t border-slate-100 dark:border-slate-800">
                    {stagedPreviewQuestions.map((sq, sIdx) => (
                      <div
                        key={sq.id}
                        className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                            Question #{sIdx + 1} · {QUESTION_TYPE_LABELS[sq.type]}
                          </span>
                          <button
                            type="button"
                            onClick={() =>
                              setStagedPreviewQuestions((prev) =>
                                prev.filter((_, i) => i !== sIdx)
                              )
                            }
                            className="text-rose-500 text-xs font-bold"
                          >
                            Exclude
                          </button>
                        </div>
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={sq.questionEn}
                          onValueChange={(val) => {
                            setStagedPreviewQuestions((prev) =>
                              prev.map((item, i) =>
                                i === sIdx ? { ...item, questionEn: val } : item
                              )
                            );
                          }}
                          className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                        />
                        <div className="text-[11px] font-mono text-slate-500" dir="ltr">
                          Correct:{' '}
                          {sq.correctOptionKeys?.length
                            ? sq.correctOptionKeys.join(', ')
                            : (sq.acceptableAnswers || []).join(' | ')}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            )}
          </div>
        )}

        {/* ====================================================================
            TAB 3: ATTEMPT HISTORY & QUESTION BANK MANAGEMENT
           ==================================================================== */}
        {activeTab === 'history' && (
          <div className="space-y-5">
            {attempts.length === 0 ? (
              <div className="p-8 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-center space-y-2">
                <BookOpen className="w-8 h-8 text-slate-400 mx-auto" />
                <p className="text-xs font-bold text-slate-600 dark:text-slate-300">
                  No quizzes completed yet. Start a new quiz to track your scores and progress here.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                  Previous Quiz Results ({attempts.length}):
                </h3>
                {attempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div>
                      <h4 dir="auto" className="text-xs font-extrabold text-left">
                        {att.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        Score: {att.scorePercent}% ({att.correctCount}/{att.totalQuestions}) ·
                        Mistakes: {att.wrongCount} · {att.completedAt.slice(0, 10)}
                      </p>
                    </div>
                    {att.wrongCount > 0 && (
                      <button
                        type="button"
                        onClick={() => {
                          const wrongIds = new Set(
                            att.answers.filter((a) => !a.isCorrect).map((a) => a.questionId)
                          );
                          const retryPool = questions.filter((q) => wrongIds.has(q.id));
                          setActiveTab('runner');
                          startQuizSession(retryPool);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-xs font-bold"
                      >
                        Retry Mistakes ({att.wrongCount})
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Question Bank Browser with Delete option */}
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                Saved Question Bank ({questions.length} questions):
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {questions.slice(0, 40).map((q) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p dir="auto" className="text-xs font-bold truncate text-left">
                        {q.questionEn}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {QUESTION_TYPE_LABELS[q.type]} · Answer:{' '}
                        {q.correctOptionKeys?.length
                          ? q.correctOptionKeys.join(', ')
                          : (q.acceptableAnswers || []).join(' | ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(q.id)}
                      className="min-h-[36px] min-w-[36px] rounded-xl text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0"
                      title="Delete Question"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                ))}
              </div>
            </div>
          </div>
        )}
      </div>
      <SmoothImageLightbox
        media={
          zoomedSlideMedia
            ? {
                ...zoomedSlideMedia,
                occlusionMasks: currentQuestion?.occlusionMasks,
                targetMaskIds: currentSlideMeta?.kind === 'identify' ? currentSlideMeta.targetMaskIds : [],
                lockMasks: isSlideMaskRevealLocked,
                revealedMaskIds: currentQuestion
                  ? revealedMasksByQuestion[currentQuestion.id] || []
                  : [],
                onToggleMask: currentQuestion
                  ? (maskId) => toggleSingleOcclusionMask(currentQuestion.id, maskId)
                  : undefined,
                onToggleAllMasks:
                  currentQuestion && currentQuestion.occlusionMasks?.length
                    ? () =>
                        toggleAllOcclusionMasks(
                          currentQuestion.id,
                          currentQuestion.occlusionMasks || []
                        )
                    : undefined
              }
            : null
        }
        onClose={() => setZoomedSlideMedia(null)}
        showToast={showToast}
      />
      <SlideOcclusionEditorModal
        isOpen={Boolean(editingOcclusionState)}
        imageSrc={editingOcclusionState?.imageSrc || ''}
        initialMasks={editingOcclusionState?.masks || []}
        onSave={(updatedMasks) => {
          if (editingOcclusionState) {
            handleSaveEditedOcclusionMasks(editingOcclusionState.questionId, updatedMasks);
          }
        }}
        onClose={() => setEditingOcclusionState(null)}
      />
      <SlideOcclusionEditorModal
        isOpen={isEditingManualMasks && Boolean(manualImageUrl)}
        imageSrc={manualImageUrl}
        initialMasks={manualOcclusionMasks}
        onSave={(updated) => {
          setManualOcclusionMasks(updated);
          setIsEditingManualMasks(false);
        }}
        onClose={() => setIsEditingManualMasks(false)}
      />
      <SlideOcclusionPrepModal
        isOpen={Boolean(prepSlidesMode)}
        slides={prepSlidesMode === 'staged' ? stagedPreviewQuestions : baseScopeQuestions}
        onUpdateQuestionMasks={(qId, updatedMasks) => {
          const cleanMasks = updatedMasks.length > 0 ? updatedMasks : undefined;
          if (prepSlidesMode === 'staged') {
            setStagedPreviewQuestions((prev) =>
              prev.map((q) => (q.id === qId ? { ...q, occlusionMasks: cleanMasks } : q))
            );
          } else {
            handleSaveEditedOcclusionMasks(qId, updatedMasks);
          }
        }}
        onClose={() => setPrepSlidesMode(null)}
      />
    </div>
  );
});
