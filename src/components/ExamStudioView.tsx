import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Play,
  Plus,
  Upload,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Pencil,
  Trash2,
  Download,
  Search,
  X,
  Check,
  SlidersHorizontal
} from 'lucide-react';
import {
  DictionaryTerm,
  QuizAttemptRecord,
  SlideOcclusionMask,
  TopicArticle,
  UnifiedQuizQuestion
} from '../types/lexicon';
import {
  loadMedicalBlocks,
  loadMedicalSubjects
} from '../services/learningHierarchyService';
import {
  loadQuizAttempts,
  loadQuizQuestions,
  saveQuizAttempts,
  saveQuizQuestions
} from '../services/quizEngineService';
import { getLocalMediaRecord, saveLocalMediaRecord } from '../services/mediaStorageService';
import { generateStandaloneExamHtmlDocument } from '../services/standaloneExportService';
import { executeVerifiedExportDownload } from '../services/exportDownloadService';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { MobileSafeInput, MobileSafeTextarea } from './MobileSafeInput';
import { QuizCenterModal } from './QuizCenterModal';
import { SlideOcclusionPrepModal } from './SlideOcclusionPrepModal';
import { SlideOcclusionEditorModal } from './SlideOcclusionEditorModal';
import { QuestionImportWorkflowModal } from './QuestionImportWorkflowModal';
import { AiContentGuideModal } from './AiContentGuideModal';

export type ExamStudioScope = 'all' | 'theoretical' | 'practical_slides';

interface ExamStudioViewProps {
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  scope?: ExamStudioScope;
  showToast: (message: string, tone?: 'success' | 'info') => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
}

interface QuestionBankGroup {
  id: string;
  title: string;
  subtitle?: string;
  topicId?: string;
  subjectId?: string;
  blockId?: string;
  questions: UnifiedQuizQuestion[];
  slidesCount: number;
  maskedSlidesCount: number;
  lastScorePercent?: number;
}

interface QuestionEditorDraft {
  id?: string;
  topicId: string;
  type: UnifiedQuizQuestion['type'];
  questionEn: string;
  questionAr: string;
  options: Array<{ key: string; textEn: string; textAr: string }>;
  correctOptionKeys: string[];
  acceptableAnswersText: string;
  explanationEn: string;
  explanationAr: string;
  imageUrl: string;
  imagePreviewSrc: string;
  occlusionMasks: SlideOcclusionMask[];
}

const DEFAULT_OPTIONS = [
  { key: 'A', textEn: '', textAr: '' },
  { key: 'B', textEn: '', textAr: '' },
  { key: 'C', textEn: '', textAr: '' },
  { key: 'D', textEn: '', textAr: '' }
];

function createEmptyDraft(topicId = ''): QuestionEditorDraft {
  return {
    topicId,
    type: 'single_choice',
    questionEn: '',
    questionAr: '',
    options: DEFAULT_OPTIONS.map((o) => ({ ...o })),
    correctOptionKeys: ['A'],
    acceptableAnswersText: '',
    explanationEn: '',
    explanationAr: '',
    imageUrl: '',
    imagePreviewSrc: '',
    occlusionMasks: []
  };
}

export const ExamStudioView: React.FC<ExamStudioViewProps> = ({
  topics,
  terms,
  scope = 'all',
  showToast,
  onSubPageOpenChange
}) => {
  const [questions, setQuestions] = useState<UnifiedQuizQuestion[]>(() => loadQuizQuestions(topics, terms));
  const [attempts, setAttempts] = useState<QuizAttemptRecord[]>(() => loadQuizAttempts());
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [isActionMenuOpen, setIsActionMenuOpen] = useState<boolean>(false);

  // Studio Popups & Modals
  const [activeExamBank, setActiveExamBank] = useState<QuestionBankGroup | null>(null);
  const [prepBank, setPrepBank] = useState<QuestionBankGroup | null>(null);
  const [managingBankId, setManagingBankId] = useState<string | null>(null);
  const [bankQuestionSearch, setBankQuestionSearch] = useState<string>('');
  const [isImportModalOpen, setIsImportModalOpen] = useState<boolean>(false);
  const [isAiGuideOpen, setIsAiGuideOpen] = useState<boolean>(false);
  const [editorDraft, setEditorDraft] = useState<QuestionEditorDraft | null>(null);
  const [isEditingDraftMasks, setIsEditingDraftMasks] = useState<boolean>(false);
  const [isExportingBankId, setIsExportingBankId] = useState<string | null>(null);
  const slideFileInputRef = useRef<HTMLInputElement | null>(null);

  const blocks = useMemo(() => loadMedicalBlocks(), []);
  const subjects = useMemo(() => loadMedicalSubjects(), []);

  useEffect(() => {
    const hasOverlay = Boolean(
      activeExamBank || prepBank || managingBankId || isImportModalOpen || isAiGuideOpen || editorDraft
    );
    onSubPageOpenChange?.(hasOverlay);
    return () => onSubPageOpenChange?.(false);
  }, [
    activeExamBank,
    prepBank,
    managingBankId,
    isImportModalOpen,
    isAiGuideOpen,
    editorDraft,
    onSubPageOpenChange
  ]);

  useAndroidBackHandler(
    Boolean(managingBankId) && !editorDraft && !isEditingDraftMasks,
    () => {
      setManagingBankId(null);
      return true;
    },
    BACK_PRIORITY.MODAL
  );

  useAndroidBackHandler(
    Boolean(editorDraft) && !isEditingDraftMasks,
    () => {
      setEditorDraft(null);
      return true;
    },
    BACK_PRIORITY.MODAL + 2
  );

  const persistQuestions = (next: UnifiedQuizQuestion[]) => {
    setQuestions(next);
    saveQuizQuestions(next);
  };

  const persistAttempts = (next: QuizAttemptRecord[]) => {
    setAttempts(next);
    saveQuizAttempts(next);
  };

  const scopedQuestions = useMemo(() => {
    if (scope === 'theoretical') {
      return questions.filter((q) => !q.imageUrl?.trim());
    }
    if (scope === 'practical_slides') {
      return questions.filter((q) => Boolean(q.imageUrl?.trim()));
    }
    return questions;
  }, [questions, scope]);

  // Group scoped questions into clean banks by Topic, or by independent bank name (sourceLabel) when unassigned
  const banks = useMemo<QuestionBankGroup[]>(() => {
    const topicMap = new Map(topics.map((t) => [t.id, t]));
    const grouped = new Map<string, { title: string; list: UnifiedQuizQuestion[]; topic?: TopicArticle }>();

    for (const q of scopedQuestions) {
      if (q.topicId && topicMap.has(q.topicId)) {
        const topic = topicMap.get(q.topicId)!;
        const entry = grouped.get(topic.id) || { title: topic.title, list: [], topic };
        entry.list.push(q);
        grouped.set(topic.id, entry);
      } else {
        const rawLabel = (q.sourceLabel || '').replace(/\.(zip|json|csv|txt)$/i, '').trim();
        const bankTitle = rawLabel || 'بنك الأسئلة المستقل (Standalone)';
        const key = q.bankGroupId
          ? `standalone::id::${q.bankGroupId}`
          : `standalone::${bankTitle.toLowerCase()}`;
        const entry = grouped.get(key) || { title: bankTitle, list: [] };
        entry.list.push(q);
        grouped.set(key, entry);
      }
    }

    const result: QuestionBankGroup[] = [];
    for (const [key, entry] of grouped.entries()) {
      const { topic, list, title } = entry;
      const slides = list.filter((q) => Boolean(q.imageUrl?.trim()));
      const maskedSlides = slides.filter((q) => (q.occlusionMasks?.length || 0) > 0);
      const latestAttempt = attempts.find((a) =>
        topic ? Boolean(a.topicIds && a.topicIds.includes(topic.id)) : false
      );
      result.push({
        id: key,
        title,
        subtitle: topic
          ? topic.titleEn && topic.titleEn !== topic.title
            ? topic.titleEn
            : undefined
          : 'بنك مستقل',
        topicId: topic?.id,
        subjectId: topic?.subjectId,
        blockId: topic?.subjectId
          ? subjects.find((s) => s.id === topic.subjectId)?.blockId
          : undefined,
        questions: list,
        slidesCount: slides.length,
        maskedSlidesCount: maskedSlides.length,
        lastScorePercent: latestAttempt && (latestAttempt.correctCount > 0 || latestAttempt.wrongCount > 0) ? latestAttempt.scorePercent : undefined
      });
    }

    result.sort((a, b) => b.questions.length - a.questions.length);
    return result;
  }, [scopedQuestions, topics, subjects, attempts]);

  const filteredBanks = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    if (!q) return banks;
    return banks.filter((b) => b.title.toLowerCase().includes(q));
  }, [banks, searchQuery]);

  const managingBank = useMemo(
    () => (managingBankId ? banks.find((b) => b.id === managingBankId) || null : null),
    [banks, managingBankId]
  );

  const managingBankQuestions = useMemo(() => {
    if (!managingBank) return [];
    const q = bankQuestionSearch.trim().toLowerCase();
    if (!q) return managingBank.questions;
    return managingBank.questions.filter(
      (item) =>
        (item.questionEn || '').toLowerCase().includes(q) ||
        (item.questionAr || '').toLowerCase().includes(q) ||
        (item.acceptableAnswers || []).some((a) => a.toLowerCase().includes(q))
    );
  }, [managingBank, bankQuestionSearch]);

  const handleUpdateQuestionMasks = (questionId: string, nextMasks: SlideOcclusionMask[]) => {
    const cleanMasks = nextMasks.length > 0 ? nextMasks : undefined;
    const next = questions.map((q) =>
      q.id === questionId ? { ...q, occlusionMasks: cleanMasks } : q
    );
    persistQuestions(next);
    // Keep prepBank live in sync
    setPrepBank((prev) =>
      prev
        ? {
            ...prev,
            questions: prev.questions.map((q) =>
              q.id === questionId ? { ...q, occlusionMasks: cleanMasks } : q
            )
          }
        : null
    );
  };

  const openEditorForQuestion = async (q?: UnifiedQuizQuestion, defaultTopicId = '') => {
    if (!q) {
      const base = createEmptyDraft(defaultTopicId);
      if (scope === 'practical_slides') base.type = 'image_based';
      setEditorDraft(base);
      return;
    }
    let previewSrc = q.imageUrl || '';
    if (previewSrc.startsWith('idb://')) {
      try {
        const rec = await getLocalMediaRecord(previewSrc.slice('idb://'.length));
        if (rec?.dataUrl) previewSrc = rec.dataUrl;
      } catch {
        // ignore
      }
    }
    setEditorDraft({
      id: q.id,
      topicId: q.topicId || '',
      type: q.type,
      questionEn: q.questionEn || '',
      questionAr: q.questionAr || '',
      options:
        q.options && q.options.length >= 2
          ? q.options.map((o) => ({ key: o.key, textEn: o.textEn || '', textAr: o.textAr || '' }))
          : DEFAULT_OPTIONS.map((o) => ({ ...o })),
      correctOptionKeys: q.correctOptionKeys ? [...q.correctOptionKeys] : ['A'],
      acceptableAnswersText: (q.acceptableAnswers || []).join(' | '),
      explanationEn: q.explanationEn || '',
      explanationAr: q.explanationAr || '',
      imageUrl: q.imageUrl || '',
      imagePreviewSrc: previewSrc,
      occlusionMasks: q.occlusionMasks ? q.occlusionMasks.map((m) => ({ ...m })) : []
    });
  };

  const handleDraftSlideUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file || !editorDraft) return;
    e.target.value = '';
    const reader = new FileReader();
    reader.onload = async () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (!dataUrl) return;
      const mediaKey = `slide_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      try {
        await saveLocalMediaRecord({
          id: mediaKey,
          mediaType: 'image',
          mimeType: file.type || 'image/jpeg',
          fileName: file.name,
          sizeBytes: file.size,
          dataUrl,
          createdAt: new Date().toISOString()
        });
        setEditorDraft((prev) =>
          prev
            ? {
                ...prev,
                type: 'image_based',
                imageUrl: `idb://${mediaKey}`,
                imagePreviewSrc: dataUrl
              }
            : null
        );
      } catch {
        setEditorDraft((prev) =>
          prev
            ? {
                ...prev,
                type: 'image_based',
                imageUrl: dataUrl,
                imagePreviewSrc: dataUrl
              }
            : null
        );
      }
    };
    reader.readAsDataURL(file);
  };

  const handleSaveEditorDraft = () => {
    if (!editorDraft) return;
    const stemEn = editorDraft.questionEn.trim();
    const stemAr = editorDraft.questionAr.trim();
    if (!stemEn && !stemAr) {
      showToast('الرجاء كتابة نص السؤال أولاً.', 'info');
      return;
    }

    const topic = topics.find((t) => t.id === editorDraft.topicId);
    const subjectId = topic?.subjectId;
    const blockId = subjectId ? subjects.find((s) => s.id === subjectId)?.blockId : undefined;

    const isChoiceType =
      editorDraft.type === 'single_choice' ||
      editorDraft.type === 'multiple_select' ||
      editorDraft.type === 'true_false';

    const cleanOptions = isChoiceType
      ? editorDraft.type === 'true_false'
        ? [
            { key: 'A', textEn: 'True', textAr: 'صحيح' },
            { key: 'B', textEn: 'False', textAr: 'خطأ' }
          ]
        : editorDraft.options
            .filter((o) => o.textEn.trim() || o.textAr.trim())
            .map((o) => ({
              key: o.key,
              textEn: o.textEn.trim() || o.textAr.trim(),
              ...(o.textAr.trim() ? { textAr: o.textAr.trim() } : {})
            }))
      : [];

    const acceptableAnswers = editorDraft.acceptableAnswersText
      .split(/\||\n/)
      .map((s) => s.trim())
      .filter(Boolean);

    const nowIso = new Date().toISOString();
    const builtQuestion: UnifiedQuizQuestion = {
      id: editorDraft.id || `q_studio_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      type: editorDraft.type,
      questionEn: stemEn || stemAr,
      ...(stemAr ? { questionAr: stemAr } : {}),
      options: cleanOptions,
      correctOptionKeys: isChoiceType ? editorDraft.correctOptionKeys : [],
      ...(acceptableAnswers.length > 0 ? { acceptableAnswers } : {}),
      explanationEn: editorDraft.explanationEn.trim() || editorDraft.explanationAr.trim(),
      ...(editorDraft.explanationAr.trim() ? { explanationAr: editorDraft.explanationAr.trim() } : {}),
      ...(editorDraft.imageUrl ? { imageUrl: editorDraft.imageUrl } : {}),
      ...(editorDraft.occlusionMasks.length > 0 ? { occlusionMasks: editorDraft.occlusionMasks } : {}),
      ...(topic ? { topicId: topic.id } : {}),
      ...(subjectId ? { subjectId } : {}),
      ...(blockId ? { blockId } : {}),
      linkedTermIds: [],
      difficulty: 'medium',
      createdAt: nowIso
    };

    const next = editorDraft.id
      ? questions.map((item) => (item.id === editorDraft.id ? { ...item, ...builtQuestion } : item))
      : [builtQuestion, ...questions];

    persistQuestions(next);
    setEditorDraft(null);
    showToast(editorDraft.id ? 'تم حفظ تعديلات السؤال بنجاح.' : 'تمت إضافة السؤال إلى البنك بنجاح.');
  };

  const handleDeleteQuestion = (questionId: string) => {
    const next = questions.filter((q) => q.id !== questionId);
    persistQuestions(next);
    showToast('تم حذف السؤال من البنك.', 'info');
  };

  const handleExportBankHtml = async (bank: QuestionBankGroup) => {
    if (isExportingBankId) return;
    setIsExportingBankId(bank.id);
    try {
      const resolvedQuestions: UnifiedQuizQuestion[] = [];
      for (const q of bank.questions) {
        if (q.imageUrl?.startsWith('idb://')) {
          try {
            const rec = await getLocalMediaRecord(q.imageUrl.slice('idb://'.length));
            resolvedQuestions.push(rec?.dataUrl ? { ...q, imageUrl: rec.dataUrl } : q);
          } catch {
            resolvedQuestions.push(q);
          }
        } else {
          resolvedQuestions.push(q);
        }
      }

      const built = generateStandaloneExamHtmlDocument({
        titleEn: bank.title,
        titleAr: bank.title,
        questions: resolvedQuestions,
        attempts: [],
        terms,
        timerMode: 'none',
        durationMinutes: 0
      });

      const safeSlug = bank.title.replace(/[^a-zA-Z0-9\u0600-\u06FF_-]+/g, '_').slice(0, 40) || 'Exam';
      await executeVerifiedExportDownload({
        fileName: `UMEDT_${safeSlug}_Exam.html`,
        content: built.htmlString,
        format: 'html',
        recordsCount: built.recordsCount,
        deliveryMode: 'download',
        titleAr: bank.title
      });
      showToast(`تم تصدير اختبار "${bank.title}" بنجاح كملف متصفح نظيف.`);
    } catch {
      showToast('تعذّر تصدير ملف الاختبار.', 'info');
    } finally {
      setIsExportingBankId(null);
    }
  };

  const isSlidesScope = scope === 'practical_slides';
  const accentBtnClass = isSlidesScope
    ? 'bg-indigo-600 hover:bg-indigo-500 text-white'
    : 'bg-emerald-600 hover:bg-emerald-500 text-white';

  return (
    <div dir="rtl" className="space-y-3 pb-6">
      {/* Compact Single-Row Toolbar (Search + Count Pill + Popover Actions) */}
      <div className="flex items-center gap-2">
        <div className="relative flex-1 min-w-0">
          <Search className="w-3.5 h-3.5 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <MobileSafeInput
            value={searchQuery}
            onValueChange={setSearchQuery}
            placeholder={isSlidesScope ? 'بحث في الشرائح...' : 'بحث في البنوك...'}
            className="w-full h-9 pr-8 pl-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
          />
        </div>

        <span
          className="h-9 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 text-[11px] font-extrabold text-slate-600 dark:text-slate-300 inline-flex items-center shrink-0"
          title={`${banks.length} بنك · ${scopedQuestions.length} سؤال`}
        >
          {scopedQuestions.length}
        </span>

        <div className="relative shrink-0">
          <button
            type="button"
            onClick={() => setIsActionMenuOpen((v) => !v)}
            title="إضافة أو استيراد"
            aria-label="إجراءات البنك"
            className={`w-9 h-9 rounded-xl inline-flex items-center justify-center shadow-xs transition-colors ${accentBtnClass}`}
          >
            <Plus className={`w-4 h-4 transition-transform ${isActionMenuOpen ? 'rotate-45' : ''}`} />
          </button>

          {isActionMenuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setIsActionMenuOpen(false)} />
              <div className="absolute left-0 top-10 z-40 w-44 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    void openEditorForQuestion(undefined, '');
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Plus className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  <span>{isSlidesScope ? 'إضافة شريحة' : 'إضافة سؤال'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    setIsImportModalOpen(true);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Upload className="w-3.5 h-3.5 text-sky-500 shrink-0" />
                  <span>استيراد بنك</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setIsActionMenuOpen(false);
                    setIsAiGuideOpen(true);
                  }}
                  className="w-full px-2.5 py-2 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2"
                >
                  <Sparkles className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>توليد AI</span>
                </button>
              </div>
            </>
          )}
        </div>
      </div>

      {/* Compact Question Banks List */}
      {filteredBanks.length === 0 ? (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 text-center space-y-3">
          <div className={`w-10 h-10 mx-auto rounded-xl flex items-center justify-center ${isSlidesScope ? 'bg-indigo-500/12 text-indigo-500' : 'bg-emerald-500/12 text-emerald-500'}`}>
            {isSlidesScope ? <ImageIcon className="w-5 h-5" /> : <Layers className="w-5 h-5" />}
          </div>
          <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
            {scopedQuestions.length === 0
              ? isSlidesScope
                ? 'لا توجد بنوك شرائح عملية بعد'
                : 'لا توجد بنوك أسئلة نظرية بعد'
              : 'لا توجد نتائج مطابقة'}
          </p>
          {scopedQuestions.length === 0 && (
            <div className="flex items-center justify-center gap-2">
              <button
                type="button"
                onClick={() => setIsImportModalOpen(true)}
                className={`h-8 px-3 rounded-xl text-xs font-extrabold inline-flex items-center gap-1.5 ${accentBtnClass}`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>استيراد</span>
              </button>
              <button
                type="button"
                onClick={() => void openEditorForQuestion(undefined, '')}
                className="h-8 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>إضافة</span>
              </button>
            </div>
          )}
        </div>
      ) : (
        <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
          {filteredBanks.map((bank) => (
            <article
              key={bank.id}
              className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 p-3 shadow-xs space-y-2.5"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0 flex-1">
                  <h2
                    className="text-sm font-extrabold text-slate-900 dark:text-white truncate"
                    dir="auto"
                  >
                    {bank.title}
                  </h2>
                </div>
                <div className="flex items-center gap-1.5 shrink-0 text-[11px] font-extrabold">
                  <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200">
                    {bank.questions.length} س
                  </span>
                  {bank.slidesCount > 0 && (
                    <span
                      className={`px-2 py-0.5 rounded-lg inline-flex items-center gap-1 ${
                        bank.maskedSlidesCount === bank.slidesCount
                          ? 'bg-emerald-500/12 text-emerald-600 dark:text-emerald-400'
                          : 'bg-amber-500/12 text-amber-600 dark:text-amber-400'
                      }`}
                      title={`الشرائح المغطاة: ${bank.maskedSlidesCount}/${bank.slidesCount}`}
                    >
                      <ImageIcon className="w-3 h-3" />
                      <span>{bank.maskedSlidesCount}/{bank.slidesCount}</span>
                    </span>
                  )}
                  {typeof bank.lastScorePercent === 'number' && (
                    <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-600 dark:text-emerald-400">
                      {bank.lastScorePercent}%
                    </span>
                  )}
                </div>
              </div>

              {/* Compact Icon-First Action Bar */}
              <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
                <button
                  type="button"
                  onClick={() => setActiveExamBank(bank)}
                  className={`flex-1 h-8 px-3 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors ${accentBtnClass}`}
                >
                  <Play className="w-3.5 h-3.5 fill-current" />
                  <span>{isSlidesScope ? 'تدريب' : 'بدء'}</span>
                </button>

                {bank.slidesCount > 0 && (
                  <button
                    type="button"
                    onClick={() => setPrepBank(bank)}
                    className="h-8 w-8 rounded-xl bg-indigo-500/12 hover:bg-indigo-500/20 text-indigo-600 dark:text-indigo-300 inline-flex items-center justify-center shrink-0"
                    title="تجهيز أقنعة الشرائح"
                    aria-label="تجهيز أقنعة الشرائح"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setManagingBankId(bank.id);
                    setBankQuestionSearch('');
                  }}
                  className="h-8 w-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center shrink-0"
                  title="إدارة الأسئلة"
                  aria-label="إدارة الأسئلة"
                >
                  <SlidersHorizontal className="w-3.5 h-3.5" />
                </button>

                <button
                  type="button"
                  disabled={isExportingBankId === bank.id}
                  onClick={() => void handleExportBankHtml(bank)}
                  className="h-8 w-8 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                  title="تصدير HTML مستقل"
                  aria-label="تصدير HTML مستقل"
                >
                  <Download className="w-3.5 h-3.5" />
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      {/* 1. Pure Exam Runner Modal (Zero Authoring / Mask-Edit Clutter) */}
      {activeExamBank && (
        <QuizCenterModal
          isOpen={true}
          pureExamMode={true}
          onClose={() => setActiveExamBank(null)}
          blocks={blocks}
          subjects={subjects}
          topics={topics}
          terms={terms}
          questions={activeExamBank.questions}
          attempts={attempts}
          initialScopeType="all"
          initialTopicId={activeExamBank.topicId}
          onSaveQuestions={(updatedBankQs) => {
            const byId = new Map(updatedBankQs.map((q) => [q.id, q]));
            const existingIds = new Set(questions.map((q) => q.id));
            const merged = questions.map((q) => byId.get(q.id) || q);
            for (const uq of updatedBankQs) {
              if (!existingIds.has(uq.id)) merged.unshift(uq);
            }
            persistQuestions(merged);
          }}
          onSaveAttempt={(attempt) => persistAttempts([attempt, ...attempts])}
          onDeleteQuestion={handleDeleteQuestion}
          onOpenTermDetail={() => {}}
          showToast={showToast}
        />
      )}

      {/* 2. Pre-Exam Slide Prep & Tightener Modal (Strictly inside Studio) */}
      <SlideOcclusionPrepModal
        isOpen={Boolean(prepBank)}
        slides={prepBank ? prepBank.questions : []}
        onUpdateQuestionMasks={handleUpdateQuestionMasks}
        onClose={() => setPrepBank(null)}
      />

      {/* 3. Unified Question Import Modal */}
      <QuestionImportWorkflowModal
        isOpen={isImportModalOpen}
        onClose={() => setIsImportModalOpen(false)}
        blocks={blocks}
        subjects={subjects}
        topics={topics}
        terms={terms}
        scope={scope}
        existingQuestions={questions}
        onCommitQuestions={(merged, addedCount) => {
          persistQuestions(merged);
          showToast(`تم حفظ ${addedCount} سؤال جديد في استوديو الاختبارات.`);
        }}
        showToast={showToast}
      />

      {/* 4. AI Question Prompt Guide Modal */}
      <AiContentGuideModal
        isOpen={isAiGuideOpen}
        onClose={() => setIsAiGuideOpen(false)}
        initialMode="questions"
        questionScope={scope}
        showToast={showToast}
      />

      {/* 5. Popup Modal: Manage / Edit Bank Questions */}
      {managingBank &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            className="fixed inset-0 z-[9970] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
            onClick={() => setManagingBankId(null)}
          >
            <div
              className="w-full max-w-2xl max-h-[88dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <div className="min-w-0">
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate" dir="auto">
                    إدارة أسئلة: {managingBank.title}
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {managingBank.questions.length} سؤال في هذا البنك
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  <button
                    type="button"
                    onClick={() => void openEditorForQuestion(undefined, managingBank.topicId || '')}
                    className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1"
                  >
                    <Plus className="w-3.5 h-3.5" />
                    <span>إضافة سؤال</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setManagingBankId(null)}
                    className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              <div className="p-3 border-b border-slate-100 dark:border-slate-800">
                <MobileSafeInput
                  value={bankQuestionSearch}
                  onValueChange={setBankQuestionSearch}
                  placeholder="بحث داخل أسئلة هذا البنك..."
                  className="w-full h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
                />
              </div>

              <div className="flex-1 overflow-y-auto p-3 space-y-2">
                {managingBankQuestions.map((q, idx) => (
                  <div
                    key={q.id}
                    className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2.5"
                  >
                    <div className="min-w-0 space-y-1">
                      <div className="flex items-center gap-1.5 flex-wrap text-[10px] font-extrabold">
                        <span className="text-emerald-600 dark:text-emerald-400">#{idx + 1}</span>
                        <span className="px-2 py-0.5 rounded-md bg-slate-200/70 dark:bg-slate-800 text-slate-700 dark:text-slate-300">
                          {q.type === 'image_based' ? 'سلايد عملي' : q.type}
                        </span>
                        {q.imageUrl && (
                          <span className="px-2 py-0.5 rounded-md bg-sky-500/12 text-sky-600 dark:text-sky-400">
                            {q.occlusionMasks?.length || 0} مربع تغطية
                          </span>
                        )}
                      </div>
                      <div
                        className="text-xs font-bold text-slate-900 dark:text-white line-clamp-2"
                        dir="auto"
                      >
                        {q.questionEn || q.questionAr}
                      </div>
                      {q.acceptableAnswers && q.acceptableAnswers.length > 0 && (
                        <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 truncate" dir="auto">
                          الإجابة: {q.acceptableAnswers[0]}
                        </div>
                      )}
                    </div>

                    <div className="flex items-center gap-1 shrink-0">
                      <button
                        type="button"
                        onClick={() => void openEditorForQuestion(q)}
                        className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500 hover:text-emerald-500 inline-flex items-center justify-center"
                        title="تعديل السؤال"
                      >
                        <Pencil className="w-3.5 h-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={() => handleDeleteQuestion(q.id)}
                        className="w-8 h-8 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-rose-500 hover:bg-rose-500 hover:text-white inline-flex items-center justify-center"
                        title="حذف السؤال"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 6. Popup Modal: Add / Edit Single Question */}
      {editorDraft &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            dir="rtl"
            className="fixed inset-0 z-[9975] bg-slate-950/85 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
            onClick={() => setEditorDraft(null)}
          >
            <div
              className="w-full max-w-xl max-h-[90dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
              onClick={(e) => e.stopPropagation()}
            >
              <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  {editorDraft.id ? 'تعديل السؤال' : 'إضافة سؤال جديد'}
                </h3>
                <button
                  type="button"
                  onClick={() => setEditorDraft(null)}
                  className="w-8 h-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 overflow-y-auto p-4 space-y-3.5">
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <div>
                    <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                      نوع السؤال
                    </label>
                    <select
                      value={editorDraft.type}
                      onChange={(e) =>
                        setEditorDraft((prev) =>
                          prev ? { ...prev, type: e.target.value as UnifiedQuizQuestion['type'] } : null
                        )
                      }
                      className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                    >
                      <option value="single_choice">اختيار من متعدد (Single Choice)</option>
                      <option value="multiple_select">اختيار متعدد (Multiple Select)</option>
                      <option value="true_false">صح أو خطأ (True / False)</option>
                      <option value="short_answer">إجابة قصيرة (Short Answer)</option>
                      <option value="image_based">سلايد عملي / صورة (Practical Slide)</option>
                    </select>
                  </div>

                  <div>
                    <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                      البنك / الموضوع
                    </label>
                    <select
                      value={editorDraft.topicId}
                      onChange={(e) =>
                        setEditorDraft((prev) => (prev ? { ...prev, topicId: e.target.value } : null))
                      }
                      className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                    >
                      <option value="">بنك مستقل (Standalone)</option>
                      {topics.map((t) => (
                        <option key={t.id} value={t.id}>
                          {t.title}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                    نص السؤال (English)
                  </label>
                  <MobileSafeTextarea
                    value={editorDraft.questionEn}
                    onValueChange={(v) =>
                      setEditorDraft((prev) => (prev ? { ...prev, questionEn: v } : null))
                    }
                    rows={2}
                    placeholder="Write the question stem..."
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                    نص السؤال بالعربية (اختياري)
                  </label>
                  <MobileSafeInput
                    value={editorDraft.questionAr}
                    onValueChange={(v) =>
                      setEditorDraft((prev) => (prev ? { ...prev, questionAr: v } : null))
                    }
                    placeholder="الترجمة أو الصياغة العربية..."
                    className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>

                {/* Slide Image Upload & Occlusion Editor */}
                <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <span className="text-xs font-extrabold text-slate-800 dark:text-slate-200">
                      صورة السلايد وتغطية المسميات
                    </span>
                    <div className="flex items-center gap-1.5">
                      <input
                        ref={slideFileInputRef}
                        type="file"
                        accept="image/*"
                        onChange={(e) => void handleDraftSlideUpload(e)}
                        className="hidden"
                      />
                      <button
                        type="button"
                        onClick={() => slideFileInputRef.current?.click()}
                        className="h-8 px-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-100 text-[11px] font-extrabold"
                      >
                        {editorDraft.imagePreviewSrc ? 'تغيير الصورة' : 'رفع صورة سلايد'}
                      </button>
                      {editorDraft.imagePreviewSrc && (
                        <button
                          type="button"
                          onClick={() => setIsEditingDraftMasks(true)}
                          className="h-8 px-2.5 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-extrabold"
                        >
                          تغطية المسميات ({editorDraft.occlusionMasks.length})
                        </button>
                      )}
                    </div>
                  </div>
                  {editorDraft.imagePreviewSrc && (
                    <img
                      src={editorDraft.imagePreviewSrc}
                      alt="Slide preview"
                      className="max-h-40 mx-auto rounded-xl border border-slate-200 dark:border-slate-800 object-contain"
                    />
                  )}
                </div>

                {/* Options for MCQ / Multi / True-False */}
                {(editorDraft.type === 'single_choice' || editorDraft.type === 'multiple_select') && (
                  <div className="space-y-2">
                    <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400">
                      الخيارات (اضغط على الحرف لتحديد الإجابة الصحيحة)
                    </label>
                    {editorDraft.options.map((opt, idx) => {
                      const isCorrect = editorDraft.correctOptionKeys.includes(opt.key);
                      return (
                        <div key={opt.key} className="flex items-center gap-2">
                          <button
                            type="button"
                            onClick={() =>
                              setEditorDraft((prev) => {
                                if (!prev) return null;
                                const has = prev.correctOptionKeys.includes(opt.key);
                                const nextKeys =
                                  prev.type === 'multiple_select'
                                    ? has
                                      ? prev.correctOptionKeys.filter((k) => k !== opt.key)
                                      : [...prev.correctOptionKeys, opt.key]
                                    : [opt.key];
                                return { ...prev, correctOptionKeys: nextKeys };
                              })
                            }
                            className={`w-8 h-8 rounded-xl text-xs font-extrabold shrink-0 border ${
                              isCorrect
                                ? 'bg-emerald-600 text-white border-emerald-600'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                            }`}
                          >
                            {opt.key}
                          </button>
                          <MobileSafeInput
                            value={opt.textEn}
                            onValueChange={(v) =>
                              setEditorDraft((prev) =>
                                prev
                                  ? {
                                      ...prev,
                                      options: prev.options.map((item, i) =>
                                        i === idx ? { ...item, textEn: v } : item
                                      )
                                    }
                                  : null
                              )
                            }
                            placeholder={`Option ${opt.key}`}
                            className="flex-1 h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                          />
                        </div>
                      );
                    })}
                  </div>
                )}

                {editorDraft.type === 'true_false' && (
                  <div className="flex items-center gap-2">
                    {['A', 'B'].map((k) => (
                      <button
                        key={k}
                        type="button"
                        onClick={() =>
                          setEditorDraft((prev) => (prev ? { ...prev, correctOptionKeys: [k] } : null))
                        }
                        className={`flex-1 h-9 rounded-xl text-xs font-extrabold border ${
                          editorDraft.correctOptionKeys.includes(k)
                            ? 'bg-emerald-600 text-white border-emerald-600'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 border-slate-200 dark:border-slate-700'
                        }`}
                      >
                        {k === 'A' ? 'True / صحيح' : 'False / خطأ'}
                      </button>
                    ))}
                  </div>
                )}

                {(editorDraft.type === 'short_answer' || editorDraft.type === 'image_based') && (
                  <div>
                    <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                      الإجابات المقبولة (افصل بين المرادفات بعلامة |)
                    </label>
                    <MobileSafeInput
                      value={editorDraft.acceptableAnswersText}
                      onValueChange={(v) =>
                        setEditorDraft((prev) =>
                          prev ? { ...prev, acceptableAnswersText: v } : null
                        )
                      }
                      placeholder="Giant cell arteritis | Temporal arteritis | GCA"
                      className="w-full h-9 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                )}

                <div>
                  <label className="block text-[11px] font-extrabold text-slate-600 dark:text-slate-400 mb-1">
                    الشرح / التعليل (اختياري)
                  </label>
                  <MobileSafeTextarea
                    value={editorDraft.explanationAr || editorDraft.explanationEn}
                    onValueChange={(v) =>
                      setEditorDraft((prev) => (prev ? { ...prev, explanationAr: v } : null))
                    }
                    rows={2}
                    placeholder="اكتب شرح الإجابة الصحيحة..."
                    className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                  />
                </div>
              </div>

              <div className="shrink-0 p-3.5 border-t border-slate-200 dark:border-slate-800 flex items-center justify-end gap-2">
                <button
                  type="button"
                  onClick={() => setEditorDraft(null)}
                  className="h-9 px-4 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold"
                >
                  إلغاء
                </button>
                <button
                  type="button"
                  onClick={handleSaveEditorDraft}
                  className="h-9 px-5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Check className="w-4 h-4" />
                  <span>حفظ السؤال</span>
                </button>
              </div>
            </div>
          </div>,
          document.body
        )}

      {/* 7. Slide Occlusion Editor for Draft inside Studio Popup */}
      <SlideOcclusionEditorModal
        isOpen={isEditingDraftMasks && Boolean(editorDraft?.imagePreviewSrc)}
        imageSrc={editorDraft?.imagePreviewSrc || ''}
        initialMasks={editorDraft?.occlusionMasks || []}
        onSave={(updatedMasks) => {
          setEditorDraft((prev) => (prev ? { ...prev, occlusionMasks: updatedMasks } : null));
          setIsEditingDraftMasks(false);
        }}
        onClose={() => setIsEditingDraftMasks(false)}
      />
    </div>
  );
};
