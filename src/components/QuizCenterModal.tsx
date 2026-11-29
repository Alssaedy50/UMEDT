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
  BookOpen,
  Award,
  Check,
  Download,
  Send
} from 'lucide-react';
import {
  DictionaryTerm,
  TopicArticle,
  MedicalBlock,
  MedicalSubject,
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
import { getLocalMediaRecord } from '../services/mediaStorageService';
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
  multiple_select: 'Multiple Select (اختيار متعدد)',
  true_false: 'True / False (صح أو خطأ)',
  matching: 'Matching (مطابقة الأزواج)',
  fill_blank: 'Fill in the Blank (أكمل الفراغ)',
  short_answer: 'Short Answer (إجابة قصيرة)',
  image_based: 'Image-Based Question (سؤال مصوّر)'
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
    'topic' | 'subject' | 'block' | 'multi-topic' | 'mistakes-retry' | 'all'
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
  const [timerMinutes, setTimerMinutes] = useState<number>(0); // 0 = untimed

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
      }
    >
  >({});
  const [elapsedSeconds, setElapsedSeconds] = useState<number>(0);
  const [remainingSeconds, setRemainingSeconds] = useState<number | null>(null);
  const [completedAttempt, setCompletedAttempt] = useState<QuizAttemptRecord | null>(
    null
  );
  const [isSharingQuizTelegram, setIsSharingQuizTelegram] = useState<boolean>(false);

  const timerIntervalRef = useRef<number | null>(null);
  const fileImportInputRef = useRef<HTMLInputElement | null>(null);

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
    setTimerMinutes(examDur);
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
      `تم ربط ${unlinkedQuestions.length} سؤال بموضوع «${targetTopic.titleAr || targetTopic.titleEn || targetTopic.title}» بنجاح.`
    );
  };

  const handleDeleteAllUnlinkedQuestions = () => {
    if (unlinkedQuestions.length === 0) return;
    const unlinkedIdSet = new Set(unlinkedQuestions.map((q) => q.id));
    const remaining = questions.filter((q) => !unlinkedIdSet.has(q.id));
    commitReplacedQuestions(remaining);
    setConfirmDeleteUnlinked(false);
    showToast(`تم حذف ${unlinkedQuestions.length} سؤال غير مرتبط من بنك الأسئلة.`);
  };

  // Pool of available questions for the chosen scope
  const availableScopeQuestions = useMemo(() => {
    if (scopeType === 'all') {
      return questions;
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
    selectedTopicId,
    selectedSubjectId,
    selectedBlockId,
    multiSelectedTopicIds
  ]);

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
        if (prev <= 1) {
          return 0;
        }
        return prev - 1;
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
  const [questionImgFailed, setQuestionImgFailed] = useState<boolean>(false);

  useEffect(() => {
    let cancelled = false;
    setQuestionImgFailed(false);
    setOfflineQuestionImgSrc(null);
    const imgUrl = activeSessionQuestion?.imageUrl?.trim() || '';
    if (!isOpen || !imgUrl) return;
    const key = imgUrl.startsWith('idb://')
      ? imgUrl.slice(6).trim()
      : /^https?:\/\//i.test(imgUrl)
      ? `idb-${computeDeterministicFastHashHex(imgUrl).slice(0, 16)}`
      : '';
    if (!key) return;
    void getLocalMediaRecord(key).then((rec) => {
      if (!cancelled && rec?.dataUrl) {
        setOfflineQuestionImgSrc(rec.dataUrl);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, activeSessionQuestion?.id, activeSessionQuestion?.imageUrl]);

  const startQuizSession = (customQuestionList?: UnifiedQuizQuestion[]) => {
    const sourcePool = customQuestionList || availableScopeQuestions;
    if (sourcePool.length === 0) {
      showToast('لا توجد أسئلة مضافة في هذا النطاق بعد. يمكنك إضافة أو استيراد أسئلة من التبويب الثاني.', 'info');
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
    setElapsedSeconds(0);
    setRemainingSeconds(timerMinutes > 0 ? timerMinutes * 60 : null);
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
      scopeType: scopeType === 'all' ? 'multi-topic' : scopeType,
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
    showToast(`اكتمل الاختبار! النتيجة: ${record.scorePercent}% (${record.correctCount}/${record.totalQuestions})`);
  };

  useEffect(() => {
    if (sessionState === 'active' && remainingSeconds === 0) {
      finishAndGradeQuizSession();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [remainingSeconds, sessionState]);

  const buildInteractiveExamExportPayload = (sourcePool: UnifiedQuizQuestion[]) => {
    const scopeTitleAr = activeExamPackage
      ? activeExamPackage.titleAr || activeExamPackage.titleEn
      : scopeType === 'topic'
        ? topics.find((t) => t.id === selectedTopicId)?.titleAr ||
          topics.find((t) => t.id === selectedTopicId)?.titleEn ||
          'اختبار موضوع طبي'
        : scopeType === 'subject'
          ? subjects.find((s) => s.id === selectedSubjectId)?.titleAr ||
            subjects.find((s) => s.id === selectedSubjectId)?.titleEn ||
            'اختبار مادة دراسية'
          : scopeType === 'block'
            ? blocks.find((b) => b.id === selectedBlockId)?.titleAr ||
              blocks.find((b) => b.id === selectedBlockId)?.titleEn ||
              'اختبار بلوك طبي'
            : 'اختبار طبي تفاعلي — UMEDT';

    const built = generateStandaloneExamHtmlDocument({
      titleAr: scopeTitleAr,
      titleEn: activeExamPackage?.titleEn || 'UMEDT Interactive Medical Exam',
      exam: activeExamPackage,
      questions: sourcePool,
      attempts,
      terms,
      durationMinutes: timerMinutes > 0 ? timerMinutes : activeExamPackage?.durationMinutes || 0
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

  const handleDownloadInteractiveExamHtml = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0) {
      showToast('لا توجد أسئلة لتصديرها في هذا النطاق.', 'info');
      return;
    }
    const built = buildInteractiveExamExportPayload(sourcePool);
    const res = await executeVerifiedExportDownload({
      fileName: built.fileName,
      content: built.htmlText,
      format: 'html',
      recordsCount: built.recordsCount,
      deliveryMode: 'download',
      titleAr: built.titleAr
    });
    showToast(res.messageAr, res.success ? 'success' : 'info');
  };

  const handleSendInteractiveExamToTelegram = async (sourcePool: UnifiedQuizQuestion[]) => {
    if (sourcePool.length === 0) {
      showToast('لا توجد أسئلة لإرسالها في هذا النطاق.', 'info');
      return;
    }
    setIsSharingQuizTelegram(true);
    try {
      const built = buildInteractiveExamExportPayload(sourcePool);
      const res = await sendInteractiveFileToTelegram({
        fileName: built.fileName,
        content: built.htmlText,
        mimeType: 'text/html;charset=utf-8',
        titleAr: built.titleAr,
        scopeLabel: 'اختبار تفاعلي مستقل (HTML)',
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
        options: manualOptions,
        correctOptionKeys: manualCorrectKeys,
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
      const firstErr = check.issues[0]?.messageAr || 'يرجى التحقق من اكتمال حقول السؤال';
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
      showToast('هذا السؤال موجود مسبقاً في بنك الاختبارات.', 'info');
      return;
    }

    onSaveQuestions([check.normalized]);
    setManualQuestionEn('');
    setManualQuestionAr('');
    setManualExplanationEn('');
    setManualExplanationAr('');
    setManualAcceptableText('');
    setValidationReport(null);
    showToast('تم التحقق من السؤال وحفظه في بنك الاختبارات بنجاح');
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
      showToast(`تم فحص النص بنجاح: ${report.questions.length} سؤال جاهز للمعاينة والحفظ`);
    } else {
      showToast(
        `تم اكتشاف ${report.issues.filter((i) => i.severity === 'error').length} أخطاء تحتاج للتصحيح قبل الحفظ`,
        'info'
      );
    }
  };

  const handleImportQuestionsFile = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const content = typeof reader.result === 'string' ? reader.result : '';
      const report = parseAndValidateQuestionsJsonOrCsv(content, file.name, {
        blockId: targetBlockId,
        subjectId: targetSubjectId,
        topicId: targetTopicId,
        terms
      });
      setValidationReport(report);
      setStagedPreviewQuestions(report.questions);
      if (report.valid) {
        showToast(
          `تم تحليل الملف "${file.name}": ${report.questions.length} سؤال جاهز للمعاينة`
        );
      } else {
        showToast(`يوجد أخطاء في الملف "${file.name}"، راجع التقرير أدناه`, 'info');
      }
    };
    reader.readAsText(file);
    e.target.value = '';
  };

  const handleCommitStagedQuestions = () => {
    if (stagedPreviewQuestions.length === 0) {
      showToast('لا توجد أسئلة صالحة للحفظ', 'info');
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
      showToast(`جميع الأسئلة (${skippedCount}) موجودة مسبقاً دون تكرار.`, 'info');
      setStagedPreviewQuestions([]);
      setValidationReport(null);
      return;
    }

    onSaveQuestions(stagedPreviewQuestions);
    const dupSuffix = skippedCount > 0 ? ` (تم تجاهل ${skippedCount} مكرر)` : '';
    showToast(`تم حفظ ${addedCount + updatedCount} سؤال في قاعدة البيانات بنجاح${dupSuffix}`);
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

  const isCurrentQuestionCorrect =
    currentQuestion && currentUserResp
      ? evaluateQuizQuestionAnswer(currentQuestion, currentUserResp)
      : false;

  return (
    <div
      onClick={() => {
        if (!hasProtectedQuizState) {
          onClose();
        }
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-4xl max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 space-y-4 sm:space-y-5 shadow-2xl"
      >

        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-200 dark:border-slate-800 pb-3">
          <div className="min-w-0 flex-1">
            <h2 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug">
              منظومة الاختبارات الطبية التفاعلية
            </h2>
            <p className="text-[11px] sm:text-xs text-slate-500 dark:text-slate-400 mt-0.5 leading-relaxed">
              {questions.length} سؤال تفاعلي · {attempts.length} اختبار مكتمل · يدعم 7 أنماط أسئلة مع التصحيح والتفسير الفوري
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] min-w-[40px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 hover:text-rose-500 flex items-center justify-center text-slate-600 dark:text-slate-300 shrink-0 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Segmented Control Tabs - Concise labels that never clip on mobile */}
        <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
          <button
            type="button"
            onClick={() => setActiveTab('runner')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'runner'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            بدء اختبار
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('builder')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'builder'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            إضافة أسئلة
          </button>
          <button
            type="button"
            onClick={() => setActiveTab('history')}
            className={`min-h-[42px] px-2 py-2 rounded-xl text-xs font-extrabold transition-all text-center ${
              activeTab === 'history'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
            }`}
          >
            النتائج ({attempts.length})
          </button>
        </div>

        {/* ====================================================================
            TAB 1: INTERACTIVE TEST RUNNER
           ==================================================================== */}
        {activeTab === 'runner' && (
          <div className="space-y-5">
            {sessionState === 'setup' && (
              <div className="space-y-4">
                {/* Scope Selection */}
                <div className="space-y-2">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                    1. اختر نطاق الاختبار:
                  </label>
                  <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-6 gap-2">
                    {(
                      [
                        { key: 'topic', label: 'موضوع واحد' },
                        { key: 'subject', label: 'مادة كاملة' },
                        { key: 'block', label: 'بلوك كامل' },
                        { key: 'multi-topic', label: 'عدة مواضيع' },
                        { key: 'mistakes-retry', label: 'إعادة الأخطاء' },
                        { key: 'all', label: `كل الأسئلة (${questions.length})` }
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
                          يوجد {unlinkedQuestions.length} سؤال غير مرتبط بموضوع محلي محدد
                        </div>
                        <p className="text-[11px] opacity-90 leading-relaxed">
                          تم استيراد هذه الأسئلة بدون معرّف موضوع مطابق لمواضيعك المحلية. يمكنك ربطها بالموضوع المحدد حالياً أو حذفها.
                        </p>
                      </div>
                    </div>
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        onClick={handleLinkUnlinkedToSelectedTopic}
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold transition-colors"
                      >
                        ربط بالموضوع المحدد (
                        {topics.find((t) => t.id === selectedTopicId)?.titleAr ||
                          topics.find((t) => t.id === selectedTopicId)?.titleEn ||
                          topics[0]?.titleAr ||
                          topics[0]?.titleEn}
                        )
                      </button>
                      {confirmDeleteUnlinked ? (
                        <>
                          <button
                            type="button"
                            onClick={handleDeleteAllUnlinkedQuestions}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold"
                          >
                            تأكيد حذف {unlinkedQuestions.length} سؤال
                          </button>
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteUnlinked(false)}
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold"
                          >
                            إلغاء
                          </button>
                        </>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setConfirmDeleteUnlinked(true)}
                          className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 text-rose-700 dark:text-rose-300 text-xs font-extrabold transition-colors"
                        >
                          حذف غير المرتبطة
                        </button>
                      )}
                    </div>
                  </div>
                )}

                {/* Target Dropdown or Multi-Topic Checkboxes */}
                {scopeType === 'topic' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      الموضوع المحدد:
                    </label>
                    <select
                      dir="auto"
                      value={selectedTopicId}
                      onChange={(e) => setSelectedTopicId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.titleAr || t.subtitle || t.titleEn || t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'subject' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      المادة الدراسية (Subject):
                    </label>
                    <select
                      dir="auto"
                      value={selectedSubjectId}
                      onChange={(e) => setSelectedSubjectId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {subjects.map((s) => (
                        <option key={s.id} value={s.id}>
                          {s.titleAr || s.titleEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'block' && (
                  <div className="space-y-1.5">
                    <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                      البلوك الطبي (Block):
                    </label>
                    <select
                      dir="auto"
                      value={selectedBlockId}
                      onChange={(e) => setSelectedBlockId(e.target.value)}
                      className="w-full min-h-[46px] px-4 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white focus:outline-none focus:border-emerald-500"
                    >
                      {blocks.map((b) => (
                        <option key={b.id} value={b.id}>
                          {b.titleAr || b.titleEn}
                        </option>
                      ))}
                    </select>
                  </div>
                )}

                {scopeType === 'multi-topic' && (
                  <div className="space-y-2 p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 max-h-52 overflow-y-auto">
                    <div className="flex items-center justify-between">
                      <span className="text-xs font-bold">
                        اختر المواضيع المراد دمجها في اختبار واحد ({multiSelectedTopicIds.length}):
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
                          ? 'إلغاء تحديد الكل'
                          : 'تحديد الكل'}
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
                            className={`w-full min-h-[42px] px-3 py-2 rounded-xl border text-right text-xs flex items-center justify-between gap-2 ${
                              checked
                                ? 'bg-emerald-500/10 border-emerald-500 font-bold'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span className="truncate">
                              {t.titleAr || t.title} ({t.titleEn})
                            </span>
                            {checked && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                )}

                {/* Quiz Settings Grid */}
                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3">
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      عدد الأسئلة (المتوفر: {availableScopeQuestions.length})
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
                          الكل ({availableScopeQuestions.length})
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      نظام التصحيح
                    </label>
                    <select
                      value={gradingMode}
                      onChange={(e) =>
                        setGradingMode(e.target.value as 'instant' | 'exam')
                      }
                      className="w-full min-h-[42px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
                    >
                      <option value="instant">تصحيح فوري بعد كل سؤال</option>
                      <option value="exam">تصحيح في نهاية الاختبار</option>
                    </select>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-400 block">
                      المؤقت الزمني (اختياري)
                    </label>
                    <select
                      value={timerMinutes}
                      onChange={(e) => setTimerMinutes(Number(e.target.value))}
                      className="w-full min-h-[42px] px-4 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold text-slate-900 dark:text-white"
                    >
                      <option value={0}>بدون مؤقت (مفتوح)</option>
                      <option value={5}>5 دقائق</option>
                      <option value={10}>10 دقائق</option>
                      <option value={20}>20 دقيقة</option>
                      <option value={35}>35 دقيقة</option>
                    </select>
                  </div>

                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2 flex flex-col justify-center">
                    <button
                      type="button"
                      onClick={() => setRandomizeQuestions((v) => !v)}
                      className="flex items-center justify-between text-xs font-bold"
                    >
                      <span className="flex items-center gap-1.5">
                        <Shuffle className="w-3.5 h-3.5 text-emerald-500" />
                        <span>ترتيب عشوائي للأسئلة</span>
                      </span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        {randomizeQuestions ? 'مفعّل' : 'إيقاف'}
                      </span>
                    </button>
                    <button
                      type="button"
                      onClick={() => setRandomizeOptions((v) => !v)}
                      className="flex items-center justify-between text-xs font-bold"
                    >
                      <span>خلط الخيارات</span>
                      <span className="font-mono text-emerald-600 dark:text-emerald-400">
                        {randomizeOptions ? 'مفعّل' : 'إيقاف'}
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
                    بدء الاختبار الآن ({Math.min(desiredCount, availableScopeQuestions.length)} سؤال)
                  </span>
                </button>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    disabled={availableScopeQuestions.length === 0}
                    onClick={() => void handleDownloadInteractiveExamHtml(availableScopeQuestions)}
                    className="min-h-[44px] px-4 py-2 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Download className="w-4 h-4 shrink-0" />
                    <span>تصدير اختبار تفاعلي (HTML)</span>
                  </button>
                  <button
                    type="button"
                    disabled={availableScopeQuestions.length === 0 || isSharingQuizTelegram}
                    onClick={() => void handleSendInteractiveExamToTelegram(availableScopeQuestions)}
                    className="min-h-[44px] px-4 py-2 rounded-2xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 disabled:opacity-50"
                  >
                    <Send className="w-4 h-4 shrink-0" />
                    <span>
                      {isSharingQuizTelegram
                        ? 'جاري الإرسال إلى تليجرام...'
                        : 'إرسال الاختبار مباشرة إلى تليجرام'}
                    </span>
                  </button>
                </div>
              </div>
            )}

            {/* ACTIVE QUIZ SESSION */}
            {sessionState === 'active' && currentQuestion && currentUserResp && (
              <div className="space-y-4">
                {/* Progress & Timer Bar */}
                <div className="flex items-center justify-between gap-2 p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs">
                  <div className="font-extrabold">
                    <span>
                      السؤال {currentIdx + 1} من {sessionQuestions.length}
                    </span>
                    <span className="mx-2 text-slate-400">·</span>
                    <span className="text-emerald-600 dark:text-emerald-400">
                      {QUESTION_TYPE_LABELS[currentQuestion.type]}
                    </span>
                  </div>
                  <div className="flex items-center gap-3 font-mono tabular-nums">
                    <span className="flex items-center gap-1 text-slate-600 dark:text-slate-300">
                      <Clock className="w-3.5 h-3.5 text-emerald-500" />
                      {remainingSeconds !== null
                        ? `المتبقي: ${Math.floor(remainingSeconds / 60)}:${String(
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
                      إنهاء
                    </button>
                  </div>
                </div>

                {/* Question Stem & Image */}
                <div className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                  <p
                    dir="ltr"
                    className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-relaxed text-left"
                  >
                    {currentQuestion.questionEn}
                  </p>
                  {currentQuestion.questionAr && (
                    <p className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed">
                      {currentQuestion.questionAr}
                    </p>
                  )}

                  {currentQuestion.imageUrl && (
                    <div className="rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-slate-900">
                      {!questionImgFailed ? (
                        <img
                          src={offlineQuestionImgSrc || currentQuestion.imageUrl}
                          alt={currentQuestion.imageCaption || 'Question medical diagram'}
                          referrerPolicy="no-referrer"
                          onError={() => setQuestionImgFailed(true)}
                          className="w-full max-h-72 object-contain mx-auto"
                        />
                      ) : (
                        <div className="p-4 text-center space-y-2">
                          <p className="text-xs text-slate-300">
                            تعذر تحميل الصورة مباشرة داخل التطبيق (قد يتطلب اتصالاً بالإنترنت).
                          </p>
                          <a
                            href={currentQuestion.imageUrl}
                            target="_blank"
                            rel="noopener noreferrer"
                            className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-bold"
                          >
                            عرض الصورة من المصدر
                          </a>
                        </div>
                      )}
                      {currentQuestion.imageCaption && (
                        <p className="p-2.5 text-center text-[11px] text-slate-300 bg-slate-950/90">
                          {currentQuestion.imageCaption}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Options for Single Choice / Multiple Select / True-False / Image-Based */}
                  {(currentQuestion.type === 'single_choice' ||
                    currentQuestion.type === 'multiple_select' ||
                    currentQuestion.type === 'true_false' ||
                    currentQuestion.type === 'image_based') && (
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
                                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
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

                  {/* Fill in the Blank & Short Answer */}
                  {(currentQuestion.type === 'fill_blank' ||
                    currentQuestion.type === 'short_answer') && (
                    <div className="space-y-2 pt-2">
                      <MobileSafeInput
                        type="text"
                        dir="auto"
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
                        placeholder="اكتب إجابتك العلمية هنا (بالإنجليزية أو العربية)..."
                        className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-sm font-bold focus:outline-none focus:border-emerald-500"
                      />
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
                                  dir="ltr"
                                  className="text-xs font-extrabold text-slate-900 dark:text-white text-left"
                                >
                                  {pair.leftEn}
                                </p>
                                {pair.leftAr && (
                                  <p className="text-[11px] text-slate-500">{pair.leftAr}</p>
                                )}
                              </div>
                              <select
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
                                <option value="">-- اختر المطابقة الصحيحة --</option>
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

                  {/* Check Answer Button for Multiple Select / Fill Blank / Short Answer / Matching in Instant Mode */}
                  {gradingMode === 'instant' &&
                    !currentUserResp.revealedInstant &&
                    currentQuestion.type !== 'single_choice' &&
                    currentQuestion.type !== 'true_false' &&
                    currentQuestion.type !== 'image_based' && (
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
                        تحقق من الإجابة الآن
                      </button>
                    )}

                  {/* Instant Explanation & Linked Dictionary Terms */}
                  {isCurrentQuestionRevealed && (
                    <div
                      className={`p-4 rounded-2xl border space-y-2 mt-3 ${
                        isCurrentQuestionCorrect
                          ? 'bg-emerald-500/10 border-emerald-500/30'
                          : 'bg-rose-500/10 border-rose-500/30'
                      }`}
                    >
                      <div className="flex items-center gap-2 text-xs font-extrabold">
                        {isCurrentQuestionCorrect ? (
                          <>
                            <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                            <span className="text-emerald-800 dark:text-emerald-300">
                              إجابة صحيحة!
                            </span>
                          </>
                        ) : (
                          <>
                            <XCircle className="w-4 h-4 text-rose-500" />
                            <span className="text-rose-800 dark:text-rose-300">
                              إجابة غير صحيحة — الإجابة النموذجية:{' '}
                              {currentQuestion.correctOptionKeys?.length
                                ? currentQuestion.correctOptionKeys.join(', ')
                                : (currentQuestion.acceptableAnswers || []).join(' / ')}
                            </span>
                          </>
                        )}
                      </div>
                      <p
                        dir="ltr"
                        className="text-xs text-slate-800 dark:text-slate-200 leading-relaxed text-left"
                      >
                        {currentQuestion.explanationEn}
                      </p>
                      {currentQuestion.explanationAr &&
                        currentQuestion.explanationAr !== currentQuestion.explanationEn && (
                          <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                            {currentQuestion.explanationAr}
                          </p>
                        )}

                      {currentQuestion.linkedTermIds &&
                        currentQuestion.linkedTermIds.length > 0 && (
                          <div className="pt-2 border-t border-slate-200/60 dark:border-slate-800 flex items-center flex-wrap gap-1.5">
                            <span className="text-[11px] text-slate-500">
                              المصطلحات المرتبطة بالسؤال:
                            </span>
                            {currentQuestion.linkedTermIds.map((tid) => {
                              const tObj = termByIdMap.get(tid);
                              if (!tObj) return null;
                              return (
                                <button
                                  key={tid}
                                  type="button"
                                  onClick={() => onOpenTermDetail(tid)}
                                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-bold text-emerald-700 dark:text-emerald-400 hover:border-emerald-500"
                                >
                                  {tObj.term} ({tObj.translation})
                                </button>
                              );
                            })}
                          </div>
                        )}
                    </div>
                  )}
                </div>

                {/* Navigation Controls */}
                <div className="flex items-center justify-between gap-3">
                  <button
                    type="button"
                    disabled={currentIdx === 0}
                    onClick={() => setCurrentIdx((i) => Math.max(0, i - 1))}
                    className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 disabled:opacity-40 text-xs font-bold"
                  >
                    السؤال السابق
                  </button>

                  {currentIdx < sessionQuestions.length - 1 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setCurrentIdx((i) => Math.min(sessionQuestions.length - 1, i + 1))
                      }
                      className="min-h-[44px] px-5 py-2 rounded-xl bg-slate-900 text-white dark:bg-white dark:text-slate-950 text-xs font-extrabold"
                    >
                      السؤال التالي
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={finishAndGradeQuizSession}
                      className="min-h-[44px] px-6 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                    >
                      إنهاء الاختبار وعرض النتيجة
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
                    النتيجة النهائية: {completedAttempt.scorePercent}%
                  </h3>
                  {activeExamPackage && (
                    <p className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                      {activeExamPackage.titleAr || activeExamPackage.titleEn} · نسبة النجاح:{' '}
                      {activeExamPackage.passingScorePercent ??
                        activeExamPackage.passingPercent ??
                        60}
                      %{' '}
                      {completedAttempt.scorePercent >=
                      (activeExamPackage.passingScorePercent ??
                        activeExamPackage.passingPercent ??
                        60)
                        ? '(ناجح)'
                        : '(يحتاج مراجعة)'}
                    </p>
                  )}
                  <p className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                    إجابات صحيحة: {completedAttempt.correctCount} · إجابات خاطئة:{' '}
                    {completedAttempt.wrongCount} · المدة:{' '}
                    {completedAttempt.durationSeconds} ثانية
                  </p>

                  <div className="flex flex-wrap items-center justify-center gap-2.5 pt-2">
                    <button
                      type="button"
                      onClick={() => startQuizSession()}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                    >
                      <RotateCcw className="w-4 h-4" />
                      <span>إعادة الاختبار</span>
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
                        <span>إعادة الأسئلة الخاطئة فقط ({completedAttempt.wrongCount})</span>
                      </button>
                    )}

                    <button
                      type="button"
                      onClick={() => setSessionState('setup')}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold"
                    >
                      اختبار جديد
                    </button>

                    <button
                      type="button"
                      disabled={isSharingQuizTelegram}
                      onClick={() => void handleSendInteractiveExamToTelegram(sessionQuestions)}
                      className="min-h-[44px] px-4 py-2 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-50"
                    >
                      <Send className="w-4 h-4 shrink-0" />
                      <span>
                        {isSharingQuizTelegram ? 'جاري الإرسال...' : 'إرسال الاختبار لتليجرام'}
                      </span>
                    </button>
                  </div>
                </div>

                {/* Detailed Review of All Questions in Session */}
                <div className="space-y-2.5">
                  <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                    مراجعة الإجابات والتفسير العلمي:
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
                            dir="ltr"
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
                            {ok ? 'صحيحة' : 'خاطئة'}
                          </span>
                        </div>
                        <p
                          dir="ltr"
                          className="text-xs text-emerald-700 dark:text-emerald-300 font-mono text-left"
                        >
                          Correct:{' '}
                          {q.correctOptionKeys?.length
                            ? q.correctOptionKeys.join(', ')
                            : (q.acceptableAnswers || []).join(' | ')}
                        </p>
                        <p
                          dir="ltr"
                          className="text-xs text-slate-600 dark:text-slate-400 text-left"
                        >
                          {q.explanationEn}
                        </p>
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
                  البلوك المرتبط (Block):
                </label>
                <select
                  value={targetBlockId}
                  onChange={(e) => setTargetBlockId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  {blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.titleAr && b.titleAr !== b.titleEn
                        ? `${b.titleAr} — ${b.titleEn}`
                        : b.titleAr || b.titleEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500 block">
                  المادة المرتبطة (Subject):
                </label>
                <select
                  value={targetSubjectId}
                  onChange={(e) => setTargetSubjectId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  {subjects.map((s) => (
                    <option key={s.id} value={s.id}>
                      {s.titleAr && s.titleAr !== s.titleEn
                        ? `${s.titleAr} — ${s.titleEn}`
                        : s.titleAr || s.titleEn}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1">
                <label className="text-[11px] font-bold text-slate-500 block">
                  الموضوع المرتبط (Topic):
                </label>
                <select
                  value={targetTopicId}
                  onChange={(e) => setTargetTopicId(e.target.value)}
                  className="w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  {topics.map((t) => (
                    <option key={t.id} value={t.id}>
                      {t.titleEn || t.title}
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
                <span>1. إدخال يدوي سؤالاً بسؤال</span>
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
                <span>2. لصق مجموعة أسئلة كنص (مع قالب جاهز)</span>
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
                <span>3. استيراد ملف (JSON صيغة أساسية / CSV / TXT)</span>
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
                    <label className="text-xs font-bold block">نوع السؤال:</label>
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

                  {manualType === 'image_based' && (
                    <div className="space-y-1">
                      <label className="text-xs font-bold block">رابط الصورة التشخيصية:</label>
                      <MobileSafeInput
                        type="text"
                        dir="ltr"
                        value={manualImageUrl}
                        onValueChange={setManualImageUrl}
                        placeholder="https://... or data:image/..."
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                      />
                    </div>
                  )}
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      نص السؤال بالإنجليزية (Academic English Question):
                    </label>
                    <MobileSafeTextarea
                      rows={3}
                      dir="auto"
                      required
                      value={manualQuestionEn}
                      onValueChange={setManualQuestionEn}
                      placeholder="Write the clinical question stem in English..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      ترجمة السؤال بالعربية (اختياري):
                    </label>
                    <MobileSafeTextarea
                      rows={3}
                      dir="auto"
                      value={manualQuestionAr}
                      onValueChange={setManualQuestionAr}
                      placeholder="ترجمة السؤال بالعربية..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                </div>

                {/* Options editor for MCQ / Multi-select / Image-based */}
                {(manualType === 'single_choice' ||
                  manualType === 'multiple_select' ||
                  manualType === 'image_based') && (
                  <div className="space-y-2">
                    <label className="text-xs font-bold block">
                      الخيارات (حدد الخيار أو الخيارات الصحيحة):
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
                            placeholder={`Option ${opt.key} in English...`}
                            className="flex-1 min-w-0 w-full min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {manualType === 'true_false' && (
                  <div className="flex items-center gap-3">
                    <span className="text-xs font-bold">الإجابة الصحيحة:</span>
                    <button
                      type="button"
                      onClick={() => setManualCorrectKeys(['T'])}
                      className={`min-h-[40px] px-4 py-1.5 rounded-xl text-xs font-bold border ${
                        manualCorrectKeys.includes('T')
                          ? 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      True (صحيح)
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
                      False (خطأ)
                    </button>
                  </div>
                )}

                {(manualType === 'fill_blank' || manualType === 'short_answer') && (
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      الإجابات المقبولة (افصل بين المرادفات بعلامة | ):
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
                      <label className="text-xs font-bold">أزواج المطابقة (Matching Pairs):</label>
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
                        + إضافة زوج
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
                          placeholder="العنصر الأول (Left)..."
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
                          placeholder="المطابقة الصحيحة (Right)..."
                          className="min-h-[40px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                        />
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div className="space-y-1">
                    <label className="text-xs font-bold block">
                      التفسير العلمي (Explanation in English):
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
                      التفسير بالعربية (اختياري):
                    </label>
                    <MobileSafeTextarea
                      rows={2}
                      dir="auto"
                      value={manualExplanationAr}
                      onValueChange={setManualExplanationAr}
                      placeholder="شرح سبب الإجابة بالعربية..."
                      className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                </div>

                <button
                  type="submit"
                  className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                >
                  فحص وحفظ السؤال في بنك الاختبارات
                </button>
              </form>
            )}

            {/* MODE 2: BULK PASTE TEXT */}
            {inputMode === 'paste_text' && (
              <div className="p-4 sm:p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <p className="text-xs text-slate-600 dark:text-slate-300">
                    الصق مجموعة أسئلة دفعة واحدة وفق القالب القياسي (أو صيغة Q01. ... Answer: B)، ثم اضغط على فحص ومعاينة قبل الحفظ:
                  </p>
                  <button
                    type="button"
                    onClick={() => setBulkPasteText(BULK_QUIZ_TEXT_TEMPLATE)}
                    className="text-xs font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    استعادة القالب التوضيحي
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
                    <span>فحص صحة الأسئلة وعرض المعاينة</span>
                  </button>
                </div>
              </div>
            )}

            {/* MODE 3: FILE IMPORT (JSON Primary + CSV/TXT) */}
            {inputMode === 'file_import' && (
              <div className="p-5 rounded-3xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-4">
                <div className="space-y-1">
                  <h4 className="text-xs font-extrabold">
                    استيراد ملف أسئلة (JSON كصيغة أساسية، أو TXT / CSV)
                  </h4>
                  <p className="text-xs text-slate-500">
                    سيقوم النظام بفحص جميع الأسئلة والخيارات والإجابات تلقائياً وعرض تقرير الأخطاء والمعاينة قبل إضافتها لقاعدة البيانات.
                  </p>
                </div>

                <input
                  ref={fileImportInputRef}
                  type="file"
                  accept=".json,.txt,.csv"
                  onChange={handleImportQuestionsFile}
                  className="hidden"
                />

                <button
                  type="button"
                  onClick={() => fileImportInputRef.current?.click()}
                  className="min-h-[48px] px-5 py-3 rounded-2xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-2"
                >
                  <Upload className="w-4 h-4" />
                  <span>اختيار ملف أسئلة من الجهاز (.json / .txt / .csv)</span>
                </button>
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
                      تقرير الفحص والمعاينة قبل الحفظ ({stagedPreviewQuestions.length} سؤال صالح ·{' '}
                      {validationReport.issues.length} تنبيه/خطأ)
                    </span>
                  </h4>

                  {stagedPreviewQuestions.length > 0 && (
                    <button
                      type="button"
                      onClick={handleCommitStagedQuestions}
                      className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                    >
                      تأكيد وحفظ الأسئلة ({stagedPreviewQuestions.length})
                    </button>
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
                            سؤال #{sIdx + 1} · {QUESTION_TYPE_LABELS[sq.type]}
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
                            استبعاد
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
                  لم تقم بإجراء أي اختبار بعد. ابدأ اختباراً جديداً ليتم حفظ نتيجتك وسجل تقدمك هنا.
                </p>
              </div>
            ) : (
              <div className="space-y-2.5">
                <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                  سجل نتائج الاختبارات السابقة ({attempts.length}):
                </h3>
                {attempts.map((att) => (
                  <div
                    key={att.id}
                    className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap"
                  >
                    <div>
                      <h4 dir="ltr" className="text-xs font-extrabold text-left">
                        {att.title}
                      </h4>
                      <p className="text-[11px] text-slate-500 mt-0.5 font-mono tabular-nums">
                        الدرجة: {att.scorePercent}% ({att.correctCount}/{att.totalQuestions}) ·
                        الأخطاء: {att.wrongCount} · {att.completedAt.slice(0, 10)}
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
                        إعادة الأسئلة الخاطئة ({att.wrongCount})
                      </button>
                    )}
                  </div>
                ))}
              </div>
            )}

            {/* Question Bank Browser with Delete option */}
            <div className="space-y-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <h3 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                بنك الأسئلة المحفوظ حالياً ({questions.length} سؤال):
              </h3>
              <div className="space-y-2 max-h-64 overflow-y-auto">
                {questions.slice(0, 40).map((q) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0">
                      <p dir="ltr" className="text-xs font-bold truncate text-left">
                        {q.questionEn}
                      </p>
                      <p className="text-[11px] text-slate-500">
                        {QUESTION_TYPE_LABELS[q.type]} · الإجابة:{' '}
                        {q.correctOptionKeys?.length
                          ? q.correctOptionKeys.join(', ')
                          : (q.acceptableAnswers || []).join(' | ')}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={() => onDeleteQuestion(q.id)}
                      className="min-h-[36px] min-w-[36px] rounded-xl text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0"
                      title="حذف السؤال"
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
    </div>
  );
});
