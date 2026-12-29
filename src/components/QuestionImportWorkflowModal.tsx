import React, { useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Upload,
  FileText,
  CheckCircle2,
  AlertCircle,
  Sparkles,
  Image as ImageIcon,
  ClipboardPaste
} from 'lucide-react';
import {
  DictionaryTerm,
  MedicalBlock,
  MedicalSubject,
  SlideOcclusionMask,
  TopicArticle,
  UnifiedQuizQuestion
} from '../types/lexicon';
import {
  mergeAndDeduplicateQuizQuestions,
  parseAndValidateQuestionsJsonOrCsv
} from '../services/quizEngineService';
import { extractQuizPackageFromZipBytesAsync } from '../services/aiUniversalImportService';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { MobileSafeTextarea } from './MobileSafeInput';
import { SlideOcclusionPrepModal } from './SlideOcclusionPrepModal';

interface QuestionImportWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  scope?: 'all' | 'theoretical' | 'practical_slides';
  blocks: MedicalBlock[];
  subjects: MedicalSubject[];
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  existingQuestions: UnifiedQuizQuestion[];
  initialTopicId?: string;
  onCommitQuestions: (mergedQuestions: UnifiedQuizQuestion[], addedCount: number) => void;
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

export const QuestionImportWorkflowModal: React.FC<QuestionImportWorkflowModalProps> = ({
  isOpen,
  onClose,
  scope = 'all',
  blocks,
  subjects,
  topics,
  terms,
  existingQuestions,
  initialTopicId,
  onCommitQuestions,
  showToast
}) => {
  useAndroidBackHandler(
    isOpen,
    () => {
      onClose();
      return true;
    },
    BACK_PRIORITY.MODAL
  );

  const [inputMode, setInputMode] = useState<'file' | 'paste'>('file');
  const [targetTopicId, setTargetTopicId] = useState<string>(initialTopicId || '');
  const [customBankName, setCustomBankName] = useState<string>('');
  const [pasteText, setPasteText] = useState<string>('');
  const [validationReport, setValidationReport] = useState<ReturnType<typeof parseAndValidateQuestionsJsonOrCsv> | null>(null);
  const [stagedQuestions, setStagedQuestions] = useState<UnifiedQuizQuestion[]>([]);
  const [isParsing, setIsParsing] = useState<boolean>(false);
  const [isPrepOpen, setIsPrepOpen] = useState<boolean>(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const selectedTopic = useMemo(
    () => topics.find((t) => t.id === targetTopicId) || null,
    [topics, targetTopicId]
  );
  const targetSubjectId = selectedTopic?.subjectId || '';
  const targetBlockId = useMemo(() => {
    if (!targetSubjectId) return '';
    return subjects.find((s) => s.id === targetSubjectId)?.blockId || '';
  }, [subjects, targetSubjectId]);

  const stagedSlides = useMemo(
    () => stagedQuestions.filter((q) => Boolean(q.imageUrl?.trim())),
    [stagedQuestions]
  );

  if (!isOpen || typeof document === 'undefined') return null;

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    setIsParsing(true);

    const inferredBankName = file.name.replace(/\.(zip|json|csv|txt)$/i, '').trim();
    if (inferredBankName) {
      setCustomBankName((prev) => prev.trim() || inferredBankName);
    }

    const isZip =
      file.name.toLowerCase().endsWith('.zip') ||
      file.type === 'application/zip' ||
      file.type === 'application/x-zip-compressed';

    try {
      if (isZip) {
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
        setStagedQuestions(report.questions);
        showToast(
          report.valid
            ? `تم تحليل "${file.name}": ${report.questions.length} سؤال${imageCount > 0 ? ` + ${imageCount} سلايد` : ''} جاهزة للحفظ.`
            : `توجد ملاحظات في "${file.name}" — راجع التقرير قبل الحفظ.`,
          report.valid ? 'success' : 'info'
        );
      } else {
        const content = await file.text();
        const report = parseAndValidateQuestionsJsonOrCsv(content, file.name, {
          blockId: targetBlockId || undefined,
          subjectId: targetSubjectId || undefined,
          topicId: targetTopicId || undefined,
          terms
        });
        setValidationReport(report);
        setStagedQuestions(report.questions);
        showToast(
          report.valid
            ? `تم تحليل "${file.name}": ${report.questions.length} سؤال جاهزة للحفظ.`
            : `توجد ملاحظات في "${file.name}" — راجع التقرير قبل الحفظ.`,
          report.valid ? 'success' : 'info'
        );
      }
    } catch {
      showToast(`تعذّر قراءة الملف "${file.name}".`, 'info');
    } finally {
      setIsParsing(false);
    }
  };

  const handleParsePasted = () => {
    const cleaned = pasteText.trim();
    if (!cleaned) {
      showToast('الرجاء لصق نص الأسئلة (JSON / TXT / CSV) أولاً.', 'info');
      return;
    }
    const report = parseAndValidateQuestionsJsonOrCsv(cleaned, 'pasted-questions.txt', {
      blockId: targetBlockId || undefined,
      subjectId: targetSubjectId || undefined,
      topicId: targetTopicId || undefined,
      terms
    });
    setValidationReport(report);
    setStagedQuestions(report.questions);
    showToast(
      report.valid
        ? `تم تحليل ${report.questions.length} سؤال جاهزة للحفظ.`
        : `توجد ملاحظات في النص الملصوق — راجع التقرير أدناه.`,
      report.valid ? 'success' : 'info'
    );
  };

  const handleUpdateStagedMasks = (questionId: string, nextMasks: SlideOcclusionMask[]) => {
    const cleanMasks = nextMasks.length > 0 ? nextMasks : undefined;
    setStagedQuestions((prev) =>
      prev.map((q) => (q.id === questionId ? { ...q, occlusionMasks: cleanMasks } : q))
    );
  };

  const handleCommit = () => {
    if (stagedQuestions.length === 0) {
      showToast('No valid questions to import.', 'info');
      return;
    }
    const scopedQuestions =
      scope === 'theoretical'
        ? stagedQuestions.filter((q) => q.type !== 'image_based' && !q.imageUrl?.trim())
        : scope === 'practical_slides'
          ? stagedQuestions.filter((q) => q.type === 'image_based' || Boolean(q.imageUrl?.trim()))
          : stagedQuestions;
    if (scopedQuestions.length === 0) {
      showToast(
        scope === 'theoretical'
          ? 'This file contains Practical Slides only — import it inside Practical Training > Slides.'
          : 'This file contains Theory questions only — import it inside Exams Studio.',
        'info'
      );
      return;
    }
    const cleanBankName = customBankName.trim();
    const importBankGroupId = `bank-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 6)}`;

    // Compute a clean, guaranteed-unique display title for standalone imports
    const rawBaseTitle = (
      cleanBankName ||
      stagedQuestions[0]?.sourceLabel ||
      'بنك أسئلة مستورد'
    )
      .replace(/\.(zip|json|csv|txt)$/i, '')
      .trim() || 'بنك أسئلة مستورد';

    const existingStandaloneLabels = new Set(
      existingQuestions
        .filter((eq) => !eq.topicId)
        .map((eq) => (eq.sourceLabel || '').replace(/\.(zip|json|csv|txt)$/i, '').trim().toLowerCase())
    );
    let finalStandaloneLabel = rawBaseTitle;
    if (!targetTopicId && existingStandaloneLabels.has(finalStandaloneLabel.toLowerCase())) {
      let suffix = 2;
      while (existingStandaloneLabels.has(`${rawBaseTitle} (${suffix})`.toLowerCase())) {
        suffix += 1;
      }
      finalStandaloneLabel = `${rawBaseTitle} (${suffix})`;
    }

    const preparedQuestions = scopedQuestions.map((q, idx) => {
      if (targetTopicId) {
        return {
          ...q,
          topicId: targetTopicId,
          subjectId: targetSubjectId || q.subjectId,
          blockId: targetBlockId || q.blockId
        };
      }
      // Isolated standalone bank: unique bankGroupId + scoped question ID so generic IDs (q1, q2) never collide across banks
      return {
        ...q,
        id: `${importBankGroupId}__${q.id || `q${idx + 1}`}`,
        topicId: undefined,
        subjectId: undefined,
        blockId: undefined,
        bankGroupId: importBankGroupId,
        sourceLabel: finalStandaloneLabel
      };
    });

    const mergedRes = mergeAndDeduplicateQuizQuestions(existingQuestions, preparedQuestions, {
      conflictPolicy: 'merge',
      blocks,
      subjects,
      topics,
      skipFuzzyTopicMatch: !targetTopicId
    });
    onCommitQuestions(mergedRes.mergedQuestions, mergedRes.addedQuestions.length);
    setValidationReport(null);
    setStagedQuestions([]);
    setPasteText('');
    setCustomBankName('');
    onClose();
  };

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-[9980] bg-slate-950/80 backdrop-blur-sm flex items-center justify-center p-2.5 sm:p-4"
      onClick={onClose}
    >
      <div
        className="w-full max-w-2xl max-h-[90dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="shrink-0 flex items-center justify-between gap-2 px-4 py-3.5 border-b border-slate-200 dark:border-slate-800">
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {scope === 'practical_slides' ? 'Import Practical Slides (OSPE)' : scope === 'theoretical' ? 'Import Theory Questions' : 'Import Question Banks'}
            </h2>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              {scope === 'practical_slides' ? 'ZIP (with Slide Images) · JSON · Paste' : 'JSON · TXT · CSV · ZIP or Direct Paste'}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-rose-500 hover:text-white flex items-center justify-center shrink-0 transition-colors"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          {/* Mode Switcher */}
          <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setInputMode('file')}
              className={`h-9 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                inputMode === 'file'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>استيراد ملف (.zip / .json / .txt / .csv)</span>
            </button>
            <button
              type="button"
              onClick={() => setInputMode('paste')}
              className={`h-9 rounded-xl text-xs font-extrabold inline-flex items-center justify-center gap-1.5 transition-all ${
                inputMode === 'paste'
                  ? 'bg-emerald-600 text-white shadow-sm'
                  : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>لصق نص / JSON</span>
            </button>
          </div>

          {/* Target Topic Picker */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-300">
              ربط البنك بموضوع (اختياري — يُترك فارغاً للاعتماد على ما داخل الملف أو كبنك مستقل):
            </label>
            <select
              value={targetTopicId}
              onChange={(e) => setTargetTopicId(e.target.value)}
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
            >
              <option value="">بنك مستقل باسمه (بدون ربط بموضوع)</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
            {!targetTopicId && (
              <input
                type="text"
                value={customBankName}
                onChange={(e) => setCustomBankName(e.target.value)}
                placeholder="اسم البنك المستقل (يُملأ تلقائياً من اسم الملف عند الاختيار)..."
                className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-emerald-500/40 text-xs font-bold text-slate-900 dark:text-white outline-none focus:border-emerald-500"
              />
            )}
          </div>

          {/* Input Surface */}
          {inputMode === 'file' ? (
            <div className="p-5 rounded-2xl border-2 border-dashed border-emerald-500/40 bg-emerald-500/5 text-center space-y-2.5">
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.json,.txt,.csv,application/zip,application/json,text/plain,text/csv"
                onChange={(e) => void handleFileSelected(e)}
                className="hidden"
              />
              <button
                type="button"
                disabled={isParsing}
                onClick={() => fileInputRef.current?.click()}
                className="h-11 px-5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center gap-2 shadow-sm disabled:opacity-60"
              >
                <Upload className="w-4 h-4" />
                <span>{isParsing ? 'جاري فحص الملف...' : 'اختيار ملف الأسئلة (.zip / .json / .txt / .csv)'}</span>
              </button>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                يدعم حزم ZIP التي تحتوي على questions.json ومجلد صور السلايدات (images/) بجودتها الأصلية للعمل أوفلاين.
              </p>
            </div>
          ) : (
            <div className="space-y-2.5">
              <MobileSafeTextarea
                value={pasteText}
                onValueChange={setPasteText}
                rows={7}
                placeholder="الصق هنا كود JSON أو نص الأسئلة أو CSV..."
                className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-white outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                onClick={handleParsePasted}
                className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <FileText className="w-4 h-4" />
                <span>تحليل ومعاينة الأسئلة</span>
              </button>
            </div>
          )}

          {/* Validation & Preview Report */}
          {validationReport && (
            <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  {validationReport.valid ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-amber-500 shrink-0" />
                  )}
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    نتيجة الفحص: {stagedQuestions.length} سؤال صالح · {validationReport.issues.length} ملاحظة
                  </span>
                </div>
                {stagedSlides.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsPrepOpen(true)}
                    className="h-8 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5"
                  >
                    <ImageIcon className="w-3.5 h-3.5" />
                    <span>تجهيز وتضييق السلايدات ({stagedSlides.length})</span>
                  </button>
                )}
              </div>

              {validationReport.issues.length > 0 && (
                <div className="max-h-24 overflow-y-auto space-y-1 text-[11px] text-amber-600 dark:text-amber-400 font-bold">
                  {validationReport.issues.slice(0, 6).map((err, i) => (
                    <div key={i}>• {err.messageAr}</div>
                  ))}
                </div>
              )}

              {stagedQuestions.length > 0 && (
                <div className="max-h-44 overflow-y-auto space-y-1.5">
                  {stagedQuestions.slice(0, 12).map((q, idx) => (
                    <div
                      key={q.id}
                      className="p-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400">
                          سؤال #{idx + 1} · {q.type === 'image_based' ? 'سلايد عملي' : q.type}
                        </div>
                        <div className="text-xs font-bold text-slate-800 dark:text-slate-200 truncate" dir="auto">
                          {q.questionEn || q.questionAr || q.acceptableAnswers?.[0] || 'سؤال طبي'}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setStagedQuestions((prev) => prev.filter((item) => item.id !== q.id))
                        }
                        className="text-[11px] font-extrabold text-rose-500 hover:text-rose-400 shrink-0"
                      >
                        استبعاد
                      </button>
                    </div>
                  ))}
                  {stagedQuestions.length > 12 && (
                    <div className="text-center text-[11px] font-bold text-slate-500">
                      + {stagedQuestions.length - 12} سؤال إضافي جاهز للحفظ
                    </div>
                  )}
                </div>
              )}

              <button
                type="button"
                disabled={stagedQuestions.length === 0}
                onClick={handleCommit}
                className="w-full h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold inline-flex items-center justify-center gap-2 disabled:opacity-40"
              >
                <Sparkles className="w-4 h-4" />
                <span>تأكيد وحفظ الأسئلة ({stagedQuestions.length})</span>
              </button>
            </div>
          )}
        </div>
      </div>

      <SlideOcclusionPrepModal
        isOpen={isPrepOpen}
        slides={stagedSlides}
        onUpdateQuestionMasks={handleUpdateStagedMasks}
        onClose={() => setIsPrepOpen(false)}
      />
    </div>,
    document.body
  );
};
