import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Sparkles,
  Loader2,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Square,
  Image as ImageIcon,
  Minimize2
} from 'lucide-react';
import { SlideOcclusionMask, UnifiedQuizQuestion } from '../types/lexicon';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { getLocalMediaRecord } from '../services/mediaStorageService';
import { detectSlideOcclusionMasksWithAiAsync } from '../services/slideOcclusionAiService';
import { refineOcclusionMasksToTextInkAsync } from '../utils/slideOcclusionTightener';
import { SlideOcclusionEditorModal } from './SlideOcclusionEditorModal';

interface SlideOcclusionPrepModalProps {
  isOpen: boolean;
  slides: UnifiedQuizQuestion[];
  previewDataUrls?: Record<string, string>;
  onUpdateQuestionMasks: (questionId: string, masks: SlideOcclusionMask[]) => void;
  onClose: () => void;
}

export const SlideOcclusionPrepModal: React.FC<SlideOcclusionPrepModalProps> = ({
  isOpen,
  slides,
  previewDataUrls,
  onUpdateQuestionMasks,
  onClose
}) => {
  useAndroidBackHandler(
    isOpen,
    () => {
      onClose();
      return true;
    },
    BACK_PRIORITY.MODAL
  );

  const [resolvedUrls, setResolvedUrls] = useState<Record<string, string>>({});
  const [editingSlide, setEditingSlide] = useState<{
    questionId: string;
    imageSrc: string;
    masks: SlideOcclusionMask[];
  } | null>(null);
  const [isBatchRunning, setIsBatchRunning] = useState<boolean>(false);
  const [filterMode, setFilterMode] = useState<'all' | 'unmasked'>('all');
  const [batchProgress, setBatchProgress] = useState<{
    current: number;
    total: number;
    maskedNow: number;
    errors: number;
    lastMessage?: string;
  } | null>(null);
  const cancelBatchRef = useRef<boolean>(false);

  const imageSlides = useMemo(
    () => slides.filter((q) => Boolean(q.imageUrl?.trim())),
    [slides]
  );

  const maskedCount = useMemo(
    () => imageSlides.filter((q) => (q.occlusionMasks?.length || 0) > 0).length,
    [imageSlides]
  );
  const unmaskedSlides = useMemo(
    () => imageSlides.filter((q) => (q.occlusionMasks?.length || 0) === 0),
    [imageSlides]
  );

  // Resolve idb:// slide images lazily into memory object URLs for crisp preview
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;
    const createdObjUrls: string[] = [];

    const resolveAll = async () => {
      const nextMap: Record<string, string> = {};
      for (const q of imageSlides) {
        const raw = q.imageUrl?.trim() || '';
        if (!raw) continue;
        if (previewDataUrls && previewDataUrls[raw]) {
          nextMap[q.id] = previewDataUrls[raw];
          continue;
        }
        if (raw.startsWith('idb://')) {
          const key = raw.slice('idb://'.length);
          try {
            const rec = await getLocalMediaRecord(key);
            if (cancelled) return;
            if (rec?.dataUrl) {
              nextMap[q.id] = rec.dataUrl;
            }
          } catch {
            // ignore missing media
          }
        } else {
          nextMap[q.id] = raw;
        }
      }
      if (!cancelled) {
        setResolvedUrls(nextMap);
      }
    };

    void resolveAll();

    return () => {
      cancelled = true;
      for (const u of createdObjUrls) {
        try {
          URL.revokeObjectURL(u);
        } catch {
          // ignore
        }
      }
    };
  }, [isOpen, imageSlides, previewDataUrls]);

  if (!isOpen || typeof document === 'undefined') return null;

  const resolveSingleImageAsync = async (q: UnifiedQuizQuestion): Promise<string | null> => {
    if (resolvedUrls[q.id]) return resolvedUrls[q.id];
    const raw = q.imageUrl?.trim() || '';
    if (!raw) return null;
    if (previewDataUrls && previewDataUrls[raw]) return previewDataUrls[raw];
    if (raw.startsWith('idb://')) {
      const rec = await getLocalMediaRecord(raw.slice('idb://'.length));
      if (rec?.dataUrl) {
        setResolvedUrls((prev) => ({ ...prev, [q.id]: rec.dataUrl }));
        return rec.dataUrl;
      }
      return null;
    }
    return raw;
  };

  const handleBatchAutoMask = async () => {
    if (isBatchRunning || unmaskedSlides.length === 0) return;
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let maskedNow = 0;
    let errors = 0;
    let lastErrorMsg = '';

    setBatchProgress({
      current: 0,
      total: unmaskedSlides.length,
      maskedNow: 0,
      errors: 0,
      lastMessage: 'جاري بدء التغطية التلقائية...'
    });

    for (let i = 0; i < unmaskedSlides.length; i += 1) {
      if (cancelBatchRef.current) break;
      const q = unmaskedSlides[i];
      setBatchProgress({
        current: i + 1,
        total: unmaskedSlides.length,
        maskedNow,
        errors,
        lastMessage: `جاري تحليل سلايد ${i + 1} من ${unmaskedSlides.length}...`
      });

      const imgSrc = await resolveSingleImageAsync(q);
      if (!imgSrc) {
        errors += 1;
        continue;
      }
      const res = await detectSlideOcclusionMasksWithAiAsync(imgSrc);
      if (!res.ok) {
        errors += 1;
        lastErrorMsg = res.errorMessage || 'تعذّر الاتصال بمزوّد الذكاء الاصطناعي.';
        // Stop early if API key is missing so we don't spam errors
        if (lastErrorMsg.includes('مفتاح')) {
          break;
        }
      } else if (res.masks.length > 0) {
        onUpdateQuestionMasks(q.id, res.masks);
        maskedNow += 1;
      }
    }

    setIsBatchRunning(false);
    setBatchProgress({
      current: unmaskedSlides.length,
      total: unmaskedSlides.length,
      maskedNow,
      errors,
      lastMessage: cancelBatchRef.current
        ? `تم إيقاف التغطية التلقائية (تمت تغطية ${maskedNow} سلايد).`
        : lastErrorMsg && maskedNow === 0
          ? lastErrorMsg
          : `اكتمل التجهيز: تمت تغطية ${maskedNow} سلايد تلقائياً${errors > 0 ? ` (${errors} تعذّر تحليلها)` : ''}.`
    });
  };

  const handleBatchTightenMasks = async () => {
    const maskedSlides = imageSlides.filter((q) => (q.occlusionMasks?.length || 0) > 0);
    if (isBatchRunning || maskedSlides.length === 0) return;
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let updatedSlides = 0;
    let totalRefined = 0;
    let totalRotated = 0;
    let totalRemovedEmpty = 0;

    for (let i = 0; i < maskedSlides.length; i += 1) {
      if (cancelBatchRef.current) break;
      const q = maskedSlides[i];
      setBatchProgress({
        current: i + 1,
        total: maskedSlides.length,
        maskedNow: updatedSlides,
        errors: 0,
        lastMessage: `جاري تضييق وتنظيف المربعات: سلايد ${i + 1} من ${maskedSlides.length}...`
      });
      const imgSrc = await resolveSingleImageAsync(q);
      if (!imgSrc || !q.occlusionMasks?.length) continue;
      const res = await refineOcclusionMasksToTextInkAsync(imgSrc, q.occlusionMasks, {
        dropEmptyMasks: true
      });
      if (res.refinedCount > 0 || res.removedEmptyCount > 0) {
        onUpdateQuestionMasks(q.id, res.masks);
        updatedSlides += 1;
        totalRefined += res.refinedCount;
        totalRotated += res.rotatedCount;
        totalRemovedEmpty += res.removedEmptyCount;
      }
    }

    setIsBatchRunning(false);
    const summaryParts: string[] = [];
    if (totalRefined > 0) summaryParts.push(`تضييق ${totalRefined} مربع على النص`);
    if (totalRotated > 0) summaryParts.push(`تدوير ${totalRotated} نص مائل`);
    if (totalRemovedEmpty > 0) summaryParts.push(`إزالة ${totalRemovedEmpty} مربع فارغ بدون كتابة`);
    setBatchProgress({
      current: maskedSlides.length,
      total: maskedSlides.length,
      maskedNow: updatedSlides,
      errors: 0,
      lastMessage:
        summaryParts.length > 0
          ? `تم ${summaryParts.join(' + ')} في ${updatedSlides} سلايد ✓`
          : 'جميع المربعات الحالية مضبوطة بدقة على حدود النص بالفعل ✓'
    });
  };

  const handleOpenEditorForSlide = async (q: UnifiedQuizQuestion) => {
    const src = await resolveSingleImageAsync(q);
    if (!src) return;
    setEditingSlide({
      questionId: q.id,
      imageSrc: src,
      masks: q.occlusionMasks || []
    });
  };

  return createPortal(
    <div
      dir="rtl"
      className="fixed inset-0 z-[9995] bg-slate-950/96 flex flex-col overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Top Bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3.5 py-3 bg-slate-900 border-b border-slate-800">
        <div className="min-w-0">
          <div className="text-sm font-extrabold text-white truncate">
            تجهيز وإخفاء مسميات السلايدات ({maskedCount} / {imageSlides.length} مغطّى)
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            جهّز كل الصور وأخفِ الأسماء هنا قبل بدء الاختبار
          </div>
        </div>
        <button
          type="button"
          onClick={onClose}
          className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
        >
          <span>تم</span>
          <X className="w-3.5 h-3.5" />
        </button>
      </div>

      {/* Batch AI Auto-Mask Action Strip */}
      <div className="shrink-0 px-3.5 py-2.5 bg-slate-900/80 border-b border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs font-bold text-slate-300">
            {unmaskedSlides.length > 0
              ? `يوجد ${unmaskedSlides.length} سلايد بدون مربعات تغطية`
              : 'جميع السلايدات مغطّاة وجاهزة للاختبار ✓'}
          </div>
          {isBatchRunning ? (
            <button
              type="button"
              onClick={() => {
                cancelBatchRef.current = true;
              }}
              className="h-8 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
            >
              <Square className="w-3 h-3 fill-current" />
              <span>إيقاف</span>
            </button>
          ) : (
            <div className="flex items-center gap-1.5 flex-wrap">
              {maskedCount > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchTightenMasks()}
                  className="h-8 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>تضييق الكل على النص</span>
                </button>
              )}
              {unmaskedSlides.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchAutoMask()}
                  className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تغطية غير المغطّى (AI)</span>
                </button>
              )}
            </div>
          )}
        </div>

        {batchProgress && (
          <div className="px-3 py-1.5 rounded-xl bg-slate-950 border border-slate-800 text-[11px] font-bold text-emerald-300 flex items-center gap-2">
            {isBatchRunning && <Loader2 className="w-3.5 h-3.5 animate-spin shrink-0" />}
            <span className="truncate">{batchProgress.lastMessage}</span>
          </div>
        )}
      </div>

      {/* Quick Filter Strip */}
      {unmaskedSlides.length > 0 && (
        <div className="shrink-0 px-3.5 py-2 bg-slate-950 border-b border-slate-800 flex items-center gap-2">
          <button
            type="button"
            onClick={() => setFilterMode('all')}
            className={`h-7 px-3 rounded-full text-[11px] font-extrabold border ${
              filterMode === 'all'
                ? 'bg-emerald-600 text-white border-emerald-500'
                : 'bg-slate-900 text-slate-300 border-slate-700'
            }`}
          >
            الكل ({imageSlides.length})
          </button>
          <button
            type="button"
            onClick={() => setFilterMode('unmasked')}
            className={`h-7 px-3 rounded-full text-[11px] font-extrabold border ${
              filterMode === 'unmasked'
                ? 'bg-amber-500 text-slate-950 border-amber-400'
                : 'bg-slate-900 text-amber-300 border-amber-500/40'
            }`}
          >
            غير المغطّى فقط ({unmaskedSlides.length})
          </button>
        </div>
      )}

      {/* Slides List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {imageSlides.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            لا توجد أسئلة صور في هذا النطاق.
          </div>
        ) : (
          (filterMode === 'unmasked' ? unmaskedSlides : imageSlides).map((q, idx) => {
            const count = q.occlusionMasks?.length || 0;
            const thumb = resolvedUrls[q.id];
            const titleText =
              (q.acceptableAnswers && q.acceptableAnswers[0]) ||
              q.imageCaption ||
              q.questionEn ||
              `سلايد #${idx + 1}`;
            return (
              <div
                key={q.id}
                className="p-2.5 rounded-2xl bg-slate-900 border border-slate-800 flex items-center gap-3"
              >
                <div className="w-16 h-12 rounded-xl bg-slate-950 border border-slate-800 overflow-hidden shrink-0 flex items-center justify-center">
                  {thumb ? (
                    <img
                      src={thumb}
                      alt={`Slide ${idx + 1}`}
                      className="w-full h-full object-cover"
                    />
                  ) : (
                    <ImageIcon className="w-4 h-4 text-slate-600" />
                  )}
                </div>

                <div className="min-w-0 flex-1 space-y-1">
                  <div className="text-xs font-extrabold text-white truncate" dir="auto">
                    #{idx + 1} · {titleText}
                  </div>
                  <div className="flex items-center gap-1.5 text-[11px] font-bold">
                    {count > 0 ? (
                      <span className="inline-flex items-center gap-1 text-emerald-400">
                        <CheckCircle2 className="w-3.5 h-3.5" />
                        <span>{count} مربع تغطية جاهز</span>
                      </span>
                    ) : (
                      <span className="inline-flex items-center gap-1 text-amber-400">
                        <AlertCircle className="w-3.5 h-3.5" />
                        <span>بدون تغطية بعد</span>
                      </span>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => void handleOpenEditorForSlide(q)}
                  className="h-9 px-3 rounded-xl bg-slate-800 hover:bg-emerald-600 text-slate-100 text-xs font-extrabold inline-flex items-center gap-1.5 shrink-0 border border-slate-700"
                >
                  <Pencil className="w-3.5 h-3.5" />
                  <span>{count > 0 ? 'تعديل' : 'تغطية'}</span>
                </button>
              </div>
            );
          })
        )}
      </div>

      {editingSlide && (
        <SlideOcclusionEditorModal
          isOpen={true}
          imageSrc={editingSlide.imageSrc}
          initialMasks={editingSlide.masks}
          onSave={(updated) => {
            onUpdateQuestionMasks(editingSlide.questionId, updated);
            setEditingSlide(null);
          }}
          onClose={() => setEditingSlide(null)}
        />
      )}
    </div>,
    document.body
  );
};
