import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  Eye,
  EyeOff,
  Undo2,
  Trash2,
  Check,
  X,
  Tag,
  Sparkles,
  Loader2,
  RotateCw,
  Minimize2,
  Plus,
  ZoomIn,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { SlideOcclusionMask } from '../types/lexicon';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { detectSlideOcclusionMasksWithAiAsync } from '../services/slideOcclusionAiService';
import { refineOcclusionMasksToTextInkAsync } from '../utils/slideOcclusionTightener';

interface SlideOcclusionEditorModalProps {
  isOpen: boolean;
  imageSrc: string;
  initialMasks: SlideOcclusionMask[];
  onSave: (masks: SlideOcclusionMask[]) => void;
  onClose: () => void;
}

type ResizeHandle = 'nw' | 'ne' | 'sw' | 'se';

type InteractionState =
  | {
      mode: 'move';
      maskId: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      snapshot: SlideOcclusionMask[];
    }
  | {
      mode: 'resize';
      maskId: string;
      handle: ResizeHandle;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
      snapshot: SlideOcclusionMask[];
    };

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

export const SlideOcclusionEditorModal: React.FC<SlideOcclusionEditorModalProps> = ({
  isOpen,
  imageSrc,
  initialMasks,
  onSave,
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

  const [masks, setMasks] = useState<SlideOcclusionMask[]>(initialMasks);
  const [undoStack, setUndoStack] = useState<SlideOcclusionMask[][]>([]);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [peekMode, setPeekMode] = useState<boolean>(false);
  const [zoomLevel, setZoomLevel] = useState<1 | 2 | 3>(1);
  const [showLabelsPanel, setShowLabelsPanel] = useState<boolean>(false);
  const [isDetectingAi, setIsDetectingAi] = useState<boolean>(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const interactionRef = useRef<InteractionState | null>(null);
  const movedDuringPointerRef = useRef<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setMasks(initialMasks.map((m) => ({ ...m })));
      setUndoStack([]);
      setSelectedId(null);
      setPeekMode(false);
      setZoomLevel(1);
      setShowLabelsPanel(false);
      setIsDetectingAi(false);
      setAiStatusMsg(null);
    }
  }, [isOpen, initialMasks]);

  if (!isOpen || typeof document === 'undefined') return null;

  const pushUndo = (snapshot: SlideOcclusionMask[]) => {
    setUndoStack((prev) => [...prev.slice(-24), snapshot.map((m) => ({ ...m }))]);
  };

  const getRelativePercent = (clientX: number, clientY: number) => {
    const el = frameRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const xPct = clamp(((clientX - rect.left) / rect.width) * 100, 0, 100);
    const yPct = clamp(((clientY - rect.top) / rect.height) * 100, 0, 100);
    return { xPct, yPct };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;

    // 1. Check if grabbing a corner resize handle (with generous invisible touch target)
    const handleEl = target?.closest('[data-resize-handle]') as HTMLElement | null;
    if (handleEl) {
      const handle = handleEl.getAttribute('data-resize-handle') as ResizeHandle | null;
      const maskId = handleEl.getAttribute('data-mask-id');
      const m = masks.find((item) => item.id === maskId);
      if (handle && m) {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        movedDuringPointerRef.current = false;
        interactionRef.current = {
          mode: 'resize',
          maskId: m.id,
          handle,
          startX: pt.xPct,
          startY: pt.yPct,
          origX: m.x,
          origY: m.y,
          origW: m.w,
          origH: m.h,
          snapshot: masks.map((item) => ({ ...item }))
        };
        return;
      }
    }

    // 2. Check if pressing on an existing mask box (select + drag to move)
    const boxEl = target?.closest('[data-mask-box="1"]') as HTMLElement | null;
    if (boxEl) {
      const maskId = boxEl.getAttribute('data-mask-id');
      const m = masks.find((item) => item.id === maskId);
      if (m) {
        e.stopPropagation();
        e.currentTarget.setPointerCapture(e.pointerId);
        setSelectedId(m.id);
        movedDuringPointerRef.current = false;
        interactionRef.current = {
          mode: 'move',
          maskId: m.id,
          startX: pt.xPct,
          startY: pt.yPct,
          origX: m.x,
          origY: m.y,
          origW: m.w,
          origH: m.h,
          snapshot: masks.map((item) => ({ ...item }))
        };
        return;
      }
    }

    // 3. Empty canvas touch: NEVER auto-create a box (prevents accidental boxes on mobile!)
    // When zoomed in, allow native scrolling of the stage container.
    interactionRef.current = null;
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const inter = interactionRef.current;
    if (!inter) return;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;

    const dx = pt.xPct - inter.startX;
    const dy = pt.yPct - inter.startY;
    if (Math.abs(dx) > 0.25 || Math.abs(dy) > 0.25) {
      movedDuringPointerRef.current = true;
    }

    if (inter.mode === 'move') {
      const nextX = clamp(inter.origX + dx, 0, 100 - inter.origW);
      const nextY = clamp(inter.origY + dy, 0, 100 - inter.origH);
      setMasks((prev) =>
        prev.map((m) =>
          m.id === inter.maskId ? { ...m, x: round2(nextX), y: round2(nextY) } : m
        )
      );
      return;
    }

    if (inter.mode === 'resize') {
      const minW = 2.0;
      const minH = 1.6;
      let left = inter.origX;
      let top = inter.origY;
      let right = inter.origX + inter.origW;
      let bottom = inter.origY + inter.origH;

      if (inter.handle === 'nw' || inter.handle === 'sw') {
        left = clamp(inter.origX + dx, 0, right - minW);
      }
      if (inter.handle === 'ne' || inter.handle === 'se') {
        right = clamp(inter.origX + inter.origW + dx, left + minW, 100);
      }
      if (inter.handle === 'nw' || inter.handle === 'ne') {
        top = clamp(inter.origY + dy, 0, bottom - minH);
      }
      if (inter.handle === 'sw' || inter.handle === 'se') {
        bottom = clamp(inter.origY + inter.origH + dy, top + minH, 100);
      }

      setMasks((prev) =>
        prev.map((m) =>
          m.id === inter.maskId
            ? {
                ...m,
                x: round2(left),
                y: round2(top),
                w: round2(right - left),
                h: round2(bottom - top)
              }
            : m
        )
      );
    }
  };

  const handleStagePointerUp = () => {
    const inter = interactionRef.current;
    interactionRef.current = null;
    if (inter && movedDuringPointerRef.current) {
      pushUndo(inter.snapshot);
    }
    movedDuringPointerRef.current = false;
  };

  const handleAddNewMask = () => {
    pushUndo(masks);
    const offset = (masks.length % 5) * 2.5;
    const newMask: SlideOcclusionMask = {
      id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
      x: round2(clamp(38 + offset, 5, 72)),
      y: round2(clamp(44 + offset, 5, 84)),
      w: 22,
      h: 7
    };
    setMasks((prev) => [...prev, newMask]);
    setSelectedId(newMask.id);
    setAiStatusMsg({
      type: 'info',
      text: 'تم إضافة مربع جديد في المنتصف — اسحبه أو استخدم أزرار الطول والعرض والأسهم بالأسفل لضبطه بدقة.'
    });
  };

  const handleAiAutoDetect = async () => {
    if (isDetectingAi) return;
    setIsDetectingAi(true);
    setAiStatusMsg({ type: 'info', text: 'جاري تحليل السلايد بدقة عالية وكشف مواقع المصطلحات...' });
    const res = await detectSlideOcclusionMasksWithAiAsync(imageSrc);
    setIsDetectingAi(false);
    if (!res.ok) {
      setAiStatusMsg({ type: 'error', text: res.errorMessage || 'تعذّر الكشف التلقائي.' });
      return;
    }
    if (res.masks.length === 0) {
      setAiStatusMsg({
        type: 'info',
        text: 'لم يتم العثور على نصوص أو مسميات أسهم ظاهرة في هذه الصورة.'
      });
      return;
    }
    pushUndo(masks);
    setMasks(res.masks);
    setSelectedId(res.masks[0]?.id || null);
    setAiStatusMsg({
      type: 'success',
      text: `تم كشف وتغطية ${res.masks.length} مصطلح تلقائياً عبر ${res.sourceLabel || 'AI'} — اختر أي مربع لضبط أبعاده بدقة`
    });
  };

  const handleTightenMasksToText = async () => {
    if (masks.length === 0 || isDetectingAi) return;
    setIsDetectingAi(true);
    const res = await refineOcclusionMasksToTextInkAsync(imageSrc, masks);
    setIsDetectingAi(false);
    if (res.refinedCount > 0 || res.removedEmptyCount > 0) {
      pushUndo(masks);
      setMasks(res.masks);
      const parts: string[] = [];
      if (res.refinedCount > 0) parts.push(`تضييق ${res.refinedCount} مربع على النص`);
      if (res.rotatedCount > 0) parts.push(`تدوير ${res.rotatedCount} نص مائل`);
      if (res.removedEmptyCount > 0) parts.push(`إزالة ${res.removedEmptyCount} مربع فارغ بدون كتابة`);
      setAiStatusMsg({
        type: 'success',
        text: `تم ${parts.join(' + ')} — اضغط حفظ لتأكيد التعديل`
      });
    } else {
      setAiStatusMsg({
        type: 'info',
        text: 'المربعات الحالية مضبوطة بالفعل على حدود النص.'
      });
    }
  };

  const selectedMask = masks.find((m) => m.id === selectedId) || null;

  const updateSelectedGeometry = (
    updater: (m: SlideOcclusionMask) => SlideOcclusionMask,
    recordUndo = false
  ) => {
    if (!selectedId) return;
    if (recordUndo) {
      pushUndo(masks);
    }
    setMasks((prev) =>
      prev.map((m) => (m.id === selectedId ? updater(m) : m))
    );
  };

  const adjustWidth = (nextW: number, recordUndo = false) => {
    updateSelectedGeometry((m) => {
      const clampedW = round2(clamp(nextW, 2.0, 96));
      const centerX = m.x + m.w / 2;
      const nextX = round2(clamp(centerX - clampedW / 2, 0, 100 - clampedW));
      return { ...m, x: nextX, w: clampedW };
    }, recordUndo);
  };

  const adjustHeight = (nextH: number, recordUndo = false) => {
    updateSelectedGeometry((m) => {
      const clampedH = round2(clamp(nextH, 1.6, 80));
      const centerY = m.y + m.h / 2;
      const nextY = round2(clamp(centerY - clampedH / 2, 0, 100 - clampedH));
      return { ...m, y: nextY, h: clampedH };
    }, recordUndo);
  };

  const nudgeSelected = (dx: number, dy: number) => {
    updateSelectedGeometry((m) => ({
      ...m,
      x: round2(clamp(m.x + dx, 0, 100 - m.w)),
      y: round2(clamp(m.y + dy, 0, 100 - m.h))
    }), true);
  };

  const updateSelectedField = (
    field: 'label' | 'labelAr' | 'angle',
    value: string | number | undefined
  ) => {
    if (!selectedId) return;
    setMasks((prev) =>
      prev.map((m) => {
        if (m.id !== selectedId) return m;
        if (field === 'angle') {
          const num = Number(value || 0);
          return {
            ...m,
            angle: Math.abs(num) >= 0.5 ? clamp(num, -45, 45) : undefined
          };
        }
        return { ...m, [field]: String(value || '') };
      })
    );
  };

  const deleteSelectedMask = () => {
    if (!selectedId) return;
    pushUndo(masks);
    setMasks((prev) => prev.filter((m) => m.id !== selectedId));
    setSelectedId(null);
  };

  const handleUndo = () => {
    if (undoStack.length === 0) return;
    const prevSnapshot = undoStack[undoStack.length - 1];
    setUndoStack((stack) => stack.slice(0, -1));
    setMasks(prevSnapshot);
    if (selectedId && !prevSnapshot.some((m) => m.id === selectedId)) {
      setSelectedId(null);
    }
    setAiStatusMsg({ type: 'info', text: 'تم التراجع عن الخطوة الأخيرة.' });
  };

  const cycleZoom = () => {
    setZoomLevel((z) => (z === 1 ? 2 : z === 2 ? 3 : 1));
  };

  const nudgeStep = zoomLevel === 1 ? 0.5 : zoomLevel === 2 ? 0.3 : 0.15;

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] bg-slate-950/96 flex flex-col select-none overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Compact Top Bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-900 border-b border-slate-800">
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-extrabold text-white truncate">
            محرر تغطية السلايد ({masks.length})
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            اضغط على مربع لتحديده وتحريكه · استخدم أزرار الأبعاد بالأسفل للدقة
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={cycleZoom}
            className={`h-8 px-2.5 rounded-xl text-xs font-extrabold inline-flex items-center gap-1 border ${
              zoomLevel > 1
                ? 'bg-sky-600 text-white border-sky-500'
                : 'bg-slate-800 text-slate-200 border-slate-700'
            }`}
            title="تكبير الصورة للتعديل الدقيق"
          >
            <ZoomIn className="w-3.5 h-3.5" />
            <span>{zoomLevel}x</span>
          </button>
          <button
            type="button"
            onClick={() => onSave(masks)}
            className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1"
          >
            <Check className="w-3.5 h-3.5" />
            <span>حفظ</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white inline-flex items-center justify-center"
            aria-label="Close"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* AI / Status Banner */}
      {aiStatusMsg && (
        <div
          dir="rtl"
          className={`shrink-0 px-3 py-1.5 text-[11px] font-bold flex items-center justify-between gap-2 border-b ${
            aiStatusMsg.type === 'success'
              ? 'bg-emerald-950/80 text-emerald-200 border-emerald-800/60'
              : aiStatusMsg.type === 'error'
                ? 'bg-rose-950/80 text-rose-200 border-rose-800/60'
                : 'bg-slate-900 text-slate-200 border-slate-800'
          }`}
        >
          <span className="truncate">{aiStatusMsg.text}</span>
          <button
            type="button"
            onClick={() => setAiStatusMsg(null)}
            className="text-slate-400 hover:text-white shrink-0"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Interactive Image Stage (Zoomable + Scrollable, Zero Accidental Draw!) */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-2.5 sm:p-4">
        <div
          ref={frameRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={
            zoomLevel > 1
              ? { width: `${zoomLevel * 100}%`, maxWidth: 'none' }
              : undefined
          }
          className={`relative inline-block leading-none rounded-lg overflow-visible border border-slate-700 shadow-2xl ${
            zoomLevel === 1 ? 'max-w-full' : ''
          }`}
        >
          <img
            src={imageSrc}
            alt="Occlusion Editor"
            draggable={false}
            className={`block pointer-events-none select-none rounded-lg ${
              zoomLevel === 1
                ? 'max-w-full max-h-[54dvh] w-auto h-auto'
                : 'w-full h-auto'
            }`}
          />

          {masks.map((m, idx) => {
            const isSel = m.id === selectedId;
            return (
              <div
                key={m.id}
                data-mask-box="1"
                data-mask-id={m.id}
                style={{
                  left: `${m.x}%`,
                  top: `${m.y}%`,
                  width: `${m.w}%`,
                  height: `${m.h}%`,
                  transform: m.angle ? `rotate(${m.angle}deg)` : undefined,
                  transformOrigin: 'center center'
                }}
                className={`absolute flex items-center justify-center rounded-[4px] border cursor-move touch-none transition-colors ${
                  isSel
                    ? 'border-amber-400 ring-2 ring-amber-400/70 bg-emerald-900/55 z-20'
                    : peekMode
                      ? 'border-emerald-400/80 bg-emerald-950/25 z-10'
                      : 'border-emerald-400/70 bg-slate-950/92 z-10'
                }`}
              >
                <span className="text-[10px] font-extrabold text-emerald-300 leading-none drop-shadow pointer-events-none">
                  {idx + 1}
                </span>

                {/* Corner Resize Handles: Sleek 10px visual dot inside generous 32px invisible touch target */}
                {isSel && (
                  <>
                    <span
                      data-resize-handle="nw"
                      data-mask-id={m.id}
                      className="absolute -top-4 -left-4 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none z-30"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950 shadow" />
                    </span>
                    {m.w >= 10 && m.h >= 4.5 && (
                      <span
                        data-resize-handle="ne"
                        data-mask-id={m.id}
                        className="absolute -top-4 -right-4 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none z-30"
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950 shadow" />
                      </span>
                    )}
                    {m.w >= 10 && m.h >= 4.5 && (
                      <span
                        data-resize-handle="sw"
                        data-mask-id={m.id}
                        className="absolute -bottom-4 -left-4 w-8 h-8 flex items-center justify-center cursor-nesw-resize touch-none z-30"
                      >
                        <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950 shadow" />
                      </span>
                    )}
                    <span
                      data-resize-handle="se"
                      data-mask-id={m.id}
                      className="absolute -bottom-4 -right-4 w-8 h-8 flex items-center justify-center cursor-nwse-resize touch-none z-30"
                    >
                      <span className="w-2.5 h-2.5 rounded-full bg-amber-400 border border-slate-950 shadow" />
                    </span>
                  </>
                )}
              </div>
            );
          })}
        </div>
      </div>

      {/* Precision Geometry + Label Control Panel for Selected Mask */}
      {selectedMask && (
        <div
          dir="rtl"
          className="shrink-0 px-3 py-2 bg-slate-900/95 border-t border-slate-800 space-y-2 max-h-[38dvh] overflow-y-auto"
        >
          {/* Header Row: Mask index + Nudge Arrows + Label Toggle + Delete */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <span className="text-[11px] font-extrabold text-amber-300 inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5 shrink-0" />
              <span>المربع #{masks.findIndex((x) => x.id === selectedMask.id) + 1}</span>
            </span>

            {/* Precision Nudge Pad */}
            <div className="flex items-center gap-1" dir="ltr">
              <button
                type="button"
                onClick={() => nudgeSelected(-nudgeStep, 0)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك لليسار"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(0, -nudgeStep)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك للأعلى"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(0, nudgeStep)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك للأسفل"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(nudgeStep, 0)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك لليمين"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => setShowLabelsPanel((v) => !v)}
                className="h-7 px-2 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 text-[10px] font-bold inline-flex items-center gap-1"
              >
                <span>المسمى</span>
                {showLabelsPanel ? (
                  <ChevronDown className="w-3 h-3" />
                ) : (
                  <ChevronUp className="w-3 h-3" />
                )}
              </button>
              <button
                type="button"
                onClick={deleteSelectedMask}
                className="h-7 px-2.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
              >
                <Trash2 className="w-3 h-3" />
                <span>حذف</span>
              </button>
            </div>
          </div>

          {/* Precision Width & Height Sliders + Fine Step Buttons */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
            <div className="flex items-center gap-1.5 bg-slate-950/70 px-2 py-1.5 rounded-xl border border-slate-800">
              <span className="text-[10px] font-extrabold text-emerald-300 w-10 shrink-0">
                العرض
              </span>
              <button
                type="button"
                onClick={() => adjustWidth(selectedMask.w - 0.6, true)}
                className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold shrink-0"
              >
                -
              </button>
              <input
                type="range"
                min={2}
                max={85}
                step={0.5}
                value={selectedMask.w}
                onChange={(e) => adjustWidth(Number(e.target.value), false)}
                className="flex-1 accent-emerald-500 h-1.5"
              />
              <button
                type="button"
                onClick={() => adjustWidth(selectedMask.w + 0.6, true)}
                className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold shrink-0"
              >
                +
              </button>
              <span className="text-[10px] font-mono font-bold text-slate-300 w-9 text-center shrink-0">
                {selectedMask.w.toFixed(1)}%
              </span>
            </div>

            <div className="flex items-center gap-1.5 bg-slate-950/70 px-2 py-1.5 rounded-xl border border-slate-800">
              <span className="text-[10px] font-extrabold text-sky-300 w-10 shrink-0">
                الارتفاع
              </span>
              <button
                type="button"
                onClick={() => adjustHeight(selectedMask.h - 0.5, true)}
                className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold shrink-0"
              >
                -
              </button>
              <input
                type="range"
                min={1.6}
                max={55}
                step={0.4}
                value={selectedMask.h}
                onChange={(e) => adjustHeight(Number(e.target.value), false)}
                className="flex-1 accent-sky-500 h-1.5"
              />
              <button
                type="button"
                onClick={() => adjustHeight(selectedMask.h + 0.5, true)}
                className="w-6 h-6 rounded-md bg-slate-800 hover:bg-slate-700 text-white text-xs font-extrabold shrink-0"
              >
                +
              </button>
              <span className="text-[10px] font-mono font-bold text-slate-300 w-9 text-center shrink-0">
                {selectedMask.h.toFixed(1)}%
              </span>
            </div>
          </div>

          {/* Rotation Slider */}
          <div className="flex items-center gap-2">
            <RotateCw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <span className="text-[10px] font-bold text-slate-300 shrink-0">
              الميل: {selectedMask.angle ? `${selectedMask.angle}°` : '0°'}
            </span>
            <input
              type="range"
              min={-45}
              max={45}
              step={1}
              value={selectedMask.angle || 0}
              onChange={(e) => updateSelectedField('angle', Number(e.target.value))}
              className="flex-1 accent-amber-500 h-1.5"
            />
            {Boolean(selectedMask.angle) && (
              <button
                type="button"
                onClick={() => updateSelectedField('angle', 0)}
                className="h-6 px-2 rounded-md bg-slate-800 hover:bg-slate-700 text-[10px] font-extrabold text-slate-200"
              >
                0°
              </button>
            )}
          </div>

          {/* Collapsible Term Name Inputs */}
          {showLabelsPanel && (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
              <input
                type="text"
                dir="auto"
                value={selectedMask.label || ''}
                onChange={(e) => updateSelectedField('label', e.target.value)}
                placeholder="Term name (e.g., Internal elastic lamina)"
                className="w-full h-8 px-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                dir="rtl"
                value={selectedMask.labelAr || ''}
                onChange={(e) => updateSelectedField('labelAr', e.target.value)}
                placeholder="الاسم بالعربي (اختياري)"
                className="w-full h-8 px-2.5 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}
        </div>
      )}

      {/* Compact Bottom Action Strip */}
      <div className="shrink-0 px-2.5 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center justify-center flex-wrap gap-1.5">
        <button
          type="button"
          onClick={handleAddNewMask}
          className="h-8 px-3 rounded-full bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-400/50 text-xs font-extrabold inline-flex items-center gap-1"
        >
          <Plus className="w-3.5 h-3.5" />
          <span>إضافة مربع</span>
        </button>
        <button
          type="button"
          disabled={isDetectingAi}
          onClick={handleAiAutoDetect}
          className="h-8 px-3 rounded-full bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-60"
        >
          {isDetectingAi ? (
            <Loader2 className="w-3.5 h-3.5 animate-spin" />
          ) : (
            <Sparkles className="w-3.5 h-3.5" />
          )}
          <span>{isDetectingAi ? 'جاري الكشف...' : 'كشف AI'}</span>
        </button>
        <button
          type="button"
          disabled={isDetectingAi || masks.length === 0}
          onClick={() => void handleTightenMasksToText()}
          className="h-8 px-3 rounded-full bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-500/40 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>تضييق</span>
        </button>
        <button
          type="button"
          onClick={() => setPeekMode((v) => !v)}
          className={`h-8 px-3 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 border ${
            peekMode
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-800 text-slate-200 border-slate-700'
          }`}
        >
          {peekMode ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
          <span>{peekMode ? 'إخفاء' : 'معاينة'}</span>
        </button>
        <button
          type="button"
          disabled={undoStack.length === 0}
          onClick={handleUndo}
          className="h-8 px-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Undo2 className="w-3.5 h-3.5" />
          <span>تراجع</span>
        </button>
        <button
          type="button"
          disabled={masks.length === 0}
          onClick={() => {
            pushUndo(masks);
            setMasks([]);
            setSelectedId(null);
          }}
          className="h-8 px-2.5 rounded-full bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>مسح</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
