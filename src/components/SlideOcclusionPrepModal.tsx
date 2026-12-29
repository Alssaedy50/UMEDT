import React, { useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  X,
  Sparkles,
  Cpu,
  Loader2,
  Pencil,
  CheckCircle2,
  AlertCircle,
  Square,
  Image as ImageIcon,
  Minimize2,
  Layers
} from 'lucide-react';
import { SlideOcclusionMask, UnifiedQuizQuestion } from '../types/lexicon';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { getLocalMediaRecord } from '../services/mediaStorageService';
import { detectSlideOcclusionMasksWithAiAsync } from '../services/slideOcclusionAiService';
import { detectSlideOcclusionMasksOfflineAsync } from '../services/slideOcclusionOfflineService';
import { refineOcclusionMasksToTextInkAsync } from '../utils/slideOcclusionTightener';
import { SlideOcclusionEditorModal } from './SlideOcclusionEditorModal';

interface SlideOcclusionPrepModalProps {
  isOpen: boolean;
  slides: UnifiedQuizQuestion[];
  previewDataUrls?: Record<string, string>;
  onUpdateQuestionMasks: (questionId: string, masks: SlideOcclusionMask[]) => void;
  onClose: () => void;
}

interface UniqueSlideGroup {
  imageKey: string;
  primaryQuestion: UnifiedQuizQuestion;
  questionIds: string[];
  masks: SlideOcclusionMask[];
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
  const [editingGroup, setEditingGroup] = useState<{
    imageKey: string;
    questionIds: string[];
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

  // Deduplicate by unique imageUrl so N questions sharing 1 slide appear as 1 unique slide card
  const uniqueGroups = useMemo<UniqueSlideGroup[]>(() => {
    const map = new Map<string, UniqueSlideGroup>();
    for (const q of imageSlides) {
      const key = (q.imageUrl || '').trim();
      if (!key) continue;
      const existing = map.get(key);
      if (!existing) {
        map.set(key, {
          imageKey: key,
          primaryQuestion: q,
          questionIds: [q.id],
          masks: q.occlusionMasks && q.occlusionMasks.length > 0 ? q.occlusionMasks : []
        });
      } else {
        existing.questionIds.push(q.id);
        if (existing.masks.length === 0 && q.occlusionMasks && q.occlusionMasks.length > 0) {
          existing.masks = q.occlusionMasks;
        }
      }
    }
    return Array.from(map.values());
  }, [imageSlides]);

  const maskedGroups = useMemo(
    () => uniqueGroups.filter((g) => g.masks.length > 0),
    [uniqueGroups]
  );
  const unmaskedGroups = useMemo(
    () => uniqueGroups.filter((g) => g.masks.length === 0),
    [uniqueGroups]
  );

  const applyMasksToGroup = (group: Pick<UniqueSlideGroup, 'questionIds'>, masks: SlideOcclusionMask[]) => {
    for (const qId of group.questionIds) {
      const targetQuestion = imageSlides.find((q) => q.id === qId);
      const prevMasks = targetQuestion?.occlusionMasks || [];
      const prevTargetIds = new Set(prevMasks.filter((pm) => pm.isTarget).map((pm) => pm.id));
      const syncedMasks: SlideOcclusionMask[] = masks.map((m, idx) => {
        const hadOwnTarget =
          prevTargetIds.has(m.id) || Boolean(prevMasks[idx]?.isTarget && prevMasks[idx]?.id === m.id);
        const { isTarget: _droppedTarget, ...geomOnly } = m;
        return hadOwnTarget ? { ...geomOnly, isTarget: true } : geomOnly;
      });
      onUpdateQuestionMasks(qId, syncedMasks);
    }
  };

  // Resolve unique idb:// slide images lazily once per unique imageKey
  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    const resolveAll = async () => {
      const nextMap: Record<string, string> = {};
      for (const g of uniqueGroups) {
        const raw = g.imageKey;
        if (!raw) continue;
        if (previewDataUrls && previewDataUrls[raw]) {
          nextMap[raw] = previewDataUrls[raw];
          continue;
        }
        if (raw.startsWith('idb://')) {
          const key = raw.slice('idb://'.length);
          try {
            const rec = await getLocalMediaRecord(key);
            if (cancelled) return;
            if (rec?.dataUrl) {
              nextMap[raw] = rec.dataUrl;
            }
          } catch {
            // ignore missing media
          }
        } else {
          nextMap[raw] = raw;
        }
      }
      if (!cancelled) {
        setResolvedUrls(nextMap);
      }
    };

    void resolveAll();
    return () => {
      cancelled = true;
    };
  }, [isOpen, uniqueGroups, previewDataUrls]);

  if (!isOpen || typeof document === 'undefined') return null;

  const resolveSingleImageAsync = async (imageKey: string): Promise<string | null> => {
    if (resolvedUrls[imageKey]) return resolvedUrls[imageKey];
    if (!imageKey) return null;
    if (previewDataUrls && previewDataUrls[imageKey]) return previewDataUrls[imageKey];
    if (imageKey.startsWith('idb://')) {
      const rec = await getLocalMediaRecord(imageKey.slice('idb://'.length));
      if (rec?.dataUrl) {
        setResolvedUrls((prev) => ({ ...prev, [imageKey]: rec.dataUrl }));
        return rec.dataUrl;
      }
      return null;
    }
    return imageKey;
  };

  const handleBatchAutoMaskOffline = async () => {
    if (isBatchRunning || unmaskedGroups.length === 0) return;
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let maskedNow = 0;
    let errors = 0;
    let lastErrorMsg = '';

    setBatchProgress({
      current: 0,
      total: unmaskedGroups.length,
      maskedNow: 0,
      errors: 0,
      lastMessage: 'جاري بدء التغطية التلقائية أوفلاين (ML Kit OCR)...'
    });

    for (let i = 0; i < unmaskedGroups.length; i += 1) {
      if (cancelBatchRef.current) break;
      const g = unmaskedGroups[i];
      setBatchProgress({
        current: i + 1,
        total: unmaskedGroups.length,
        maskedNow,
        errors,
        lastMessage: `ML Kit OCR أوفلاين: تحليل صورة ${i + 1} من ${unmaskedGroups.length}...`
      });

      const imgSrc = await resolveSingleImageAsync(g.imageKey);
      if (!imgSrc) {
        errors += 1;
        continue;
      }
      const res = await detectSlideOcclusionMasksOfflineAsync(imgSrc);
      if (!res.ok) {
        errors += 1;
        lastErrorMsg = res.errorMessage || 'تعذّر تشغيل محرك ML Kit OCR أوفلاين.';
      } else if (res.masks.length > 0) {
        applyMasksToGroup(g, res.masks);
        maskedNow += 1;
      }
    }

    setIsBatchRunning(false);
    setBatchProgress({
      current: unmaskedGroups.length,
      total: unmaskedGroups.length,
      maskedNow,
      errors,
      lastMessage: cancelBatchRef.current
        ? `تم إيقاف التغطية أوفلاين (تمت تغطية ${maskedNow} صورة).`
        : lastErrorMsg && maskedNow === 0
          ? lastErrorMsg
          : `اكتمل التجهيز أوفلاين (ML Kit OCR): تمت تغطية ${maskedNow} صورة فريدة ومزامنتها تلقائياً ✓`
    });
  };

  const handleBatchAutoMaskAi = async () => {
    if (isBatchRunning || unmaskedGroups.length === 0) return;
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let maskedNow = 0;
    let errors = 0;
    let lastErrorMsg = '';

    setBatchProgress({
      current: 0,
      total: unmaskedGroups.length,
      maskedNow: 0,
      errors: 0,
      lastMessage: 'جاري بدء التغطية التلقائية (AI)...'
    });

    for (let i = 0; i < unmaskedGroups.length; i += 1) {
      if (cancelBatchRef.current) break;
      const g = unmaskedGroups[i];
      setBatchProgress({
        current: i + 1,
        total: unmaskedGroups.length,
        maskedNow,
        errors,
        lastMessage: `AI: تحليل صورة ${i + 1} من ${unmaskedGroups.length}...`
      });

      const imgSrc = await resolveSingleImageAsync(g.imageKey);
      if (!imgSrc) {
        errors += 1;
        continue;
      }
      const res = await detectSlideOcclusionMasksWithAiAsync(imgSrc);
      if (!res.ok) {
        errors += 1;
        lastErrorMsg = res.errorMessage || 'تعذّر الاتصال بمزوّد الذكاء الاصطناعي.';
        if (lastErrorMsg.includes('مفتاح')) {
          break;
        }
      } else if (res.masks.length > 0) {
        applyMasksToGroup(g, res.masks);
        maskedNow += 1;
      }
    }

    setIsBatchRunning(false);
    setBatchProgress({
      current: unmaskedGroups.length,
      total: unmaskedGroups.length,
      maskedNow,
      errors,
      lastMessage: cancelBatchRef.current
        ? `تم إيقاف التغطية التلقائية (تمت تغطية ${maskedNow} صورة).`
        : lastErrorMsg && maskedNow === 0
          ? lastErrorMsg
          : `اكتمل التجهيز (AI): تمت تغطية ${maskedNow} صورة فريدة${errors > 0 ? ` (${errors} تعذّر تحليلها)` : ''}.`
    });
  };

  const handleBatchTightenMasks = async () => {
    if (isBatchRunning || maskedGroups.length === 0) return;
    cancelBatchRef.current = false;
    setIsBatchRunning(true);
    let updatedSlides = 0;
    let totalRefined = 0;
    let totalRotated = 0;
    let totalRemovedEmpty = 0;

    for (let i = 0; i < maskedGroups.length; i += 1) {
      if (cancelBatchRef.current) break;
      const g = maskedGroups[i];
      setBatchProgress({
        current: i + 1,
        total: maskedGroups.length,
        maskedNow: updatedSlides,
        errors: 0,
        lastMessage: `جاري تضييق المربعات: صورة ${i + 1} من ${maskedGroups.length}...`
      });
      const imgSrc = await resolveSingleImageAsync(g.imageKey);
      if (!imgSrc || g.masks.length === 0) continue;
      const res = await refineOcclusionMasksToTextInkAsync(imgSrc, g.masks, {
        dropEmptyMasks: true
      });
      if (res.refinedCount > 0 || res.removedEmptyCount > 0) {
        applyMasksToGroup(g, res.masks);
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
    if (totalRemovedEmpty > 0) summaryParts.push(`إزالة ${totalRemovedEmpty} مربع فارغ`);
    setBatchProgress({
      current: maskedGroups.length,
      total: maskedGroups.length,
      maskedNow: updatedSlides,
      errors: 0,
      lastMessage:
        summaryParts.length > 0
          ? `تم ${summaryParts.join(' + ')} في ${updatedSlides} صورة ✓`
          : 'جميع المربعات الحالية مضبوطة بدقة على حدود النص بالفعل ✓'
    });
  };

  const handleOpenEditorForGroup = async (g: UniqueSlideGroup) => {
    const src = await resolveSingleImageAsync(g.imageKey);
    if (!src) return;
    setEditingGroup({
      imageKey: g.imageKey,
      questionIds: g.questionIds,
      imageSrc: src,
      masks: g.masks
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
            تجهيز السلايدات الفريدة ({maskedGroups.length} / {uniqueGroups.length} صورة مغطّاة)
          </div>
          <div className="text-[11px] text-slate-400 truncate">
            {uniqueGroups.length} صورة فريدة مرتبطة بـ {imageSlides.length} سؤال • أي تعديل يُطبّق تلقائياً على كل الأسئلة المشتركة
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

      {/* Batch OpenCV Offline + AI Auto-Mask Action Strip */}
      <div className="shrink-0 px-3.5 py-2.5 bg-slate-900/80 border-b border-slate-800 space-y-2">
        <div className="flex items-center justify-between gap-2 flex-wrap">
          <div className="text-xs font-bold text-slate-300">
            {unmaskedGroups.length > 0
              ? `يوجد ${unmaskedGroups.length} صورة فريدة بدون مربعات تغطية`
              : 'جميع الصور الفريدة مغطّاة وجاهزة للاختبار ✓'}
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
              {unmaskedGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchAutoMaskOffline()}
                  className="h-8 px-3 rounded-xl bg-cyan-600 hover:bg-cyan-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Cpu className="w-3.5 h-3.5" />
                  <span>تغطية أوفلاين (ML Kit OCR)</span>
                </button>
              )}
              {unmaskedGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchAutoMaskAi()}
                  className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>تغطية (AI)</span>
                </button>
              )}
              {maskedGroups.length > 0 && (
                <button
                  type="button"
                  onClick={() => void handleBatchTightenMasks()}
                  className="h-8 px-3 rounded-xl bg-sky-600 hover:bg-sky-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                >
                  <Minimize2 className="w-3.5 h-3.5" />
                  <span>تضييق الكل</span>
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
      {unmaskedGroups.length > 0 && (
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
            كل الصور ({uniqueGroups.length})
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
            غير المغطّى فقط ({unmaskedGroups.length})
          </button>
        </div>
      )}

      {/* Unique Slides List */}
      <div className="flex-1 overflow-y-auto p-3 space-y-2">
        {uniqueGroups.length === 0 ? (
          <div className="p-8 text-center text-xs text-slate-400">
            لا توجد أسئلة صور في هذا النطاق.
          </div>
        ) : (
          (filterMode === 'unmasked' ? unmaskedGroups : uniqueGroups).map((g, idx) => {
            const q = g.primaryQuestion;
            const count = g.masks.length;
            const linkedCount = g.questionIds.length;
            const thumb = resolvedUrls[g.imageKey];
            const titleText =
              (q.acceptableAnswers && q.acceptableAnswers[0]) ||
              q.imageCaption ||
              q.questionEn ||
              `سلايد #${idx + 1}`;
            return (
              <div
                key={g.imageKey}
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
                  <div className="flex items-center gap-1.5">
                    <div className="text-xs font-extrabold text-white truncate" dir="auto">
                      #{idx + 1} · {titleText}
                    </div>
                    {linkedCount > 1 && (
                      <span className="px-1.5 py-0.5 rounded-md bg-sky-500/20 text-sky-300 text-[10px] font-extrabold inline-flex items-center gap-0.5 shrink-0">
                        <Layers className="w-2.5 h-2.5" />
                        <span>{linkedCount} أسئلة</span>
                      </span>
                    )}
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
                  onClick={() => void handleOpenEditorForGroup(g)}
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

      {editingGroup && (
        <SlideOcclusionEditorModal
          isOpen={true}
          imageSrc={editingGroup.imageSrc}
          initialMasks={editingGroup.masks}
          onSave={(updated) => {
            applyMasksToGroup(editingGroup, updated);
            setEditingGroup(null);
          }}
          onClose={() => setEditingGroup(null)}
        />
      )}
    </div>,
    document.body
  );
};
