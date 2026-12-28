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
  Minimize2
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
      mode: 'draw';
      startX: number;
      startY: number;
    }
  | {
      mode: 'move';
      maskId: string;
      startX: number;
      startY: number;
      origX: number;
      origY: number;
      origW: number;
      origH: number;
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
    };

function round2(v: number): number {
  return Math.round(v * 100) / 100;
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
  const [undoSnapshot, setUndoSnapshot] = useState<SlideOcclusionMask[] | null>(null);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [peekMode, setPeekMode] = useState<boolean>(false);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(
    null
  );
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
      setUndoSnapshot(null);
      setSelectedId(null);
      setPeekMode(false);
      setDraftBox(null);
      setIsDetectingAi(false);
      setAiStatusMsg(null);
    }
  }, [isOpen, initialMasks]);

  if (!isOpen || typeof document === 'undefined') return null;

  const getRelativePercent = (clientX: number, clientY: number) => {
    const el = frameRef.current;
    if (!el) return null;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0 || rect.height <= 0) return null;
    const xPct = Math.max(0, Math.min(100, ((clientX - rect.left) / rect.width) * 100));
    const yPct = Math.max(0, Math.min(100, ((clientY - rect.top) / rect.height) * 100));
    return { xPct, yPct };
  };

  const handleStagePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    const target = e.target as HTMLElement | null;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;

    // 1. Check if grabbing a corner resize handle of the selected box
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
          origH: m.h
        };
        return;
      }
    }

    // 2. Check if pressing on an existing mask box (select + drag to move!)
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
          origH: m.h
        };
        return;
      }
    }

    // 3. Otherwise start drawing a brand new mask box
    e.currentTarget.setPointerCapture(e.pointerId);
    movedDuringPointerRef.current = false;
    interactionRef.current = {
      mode: 'draw',
      startX: pt.xPct,
      startY: pt.yPct
    };
    setSelectedId(null);
    setDraftBox({ x: pt.xPct, y: pt.yPct, w: 0, h: 0 });
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const inter = interactionRef.current;
    if (!inter) return;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;

    const dx = pt.xPct - inter.startX;
    const dy = pt.yPct - inter.startY;
    if (Math.abs(dx) > 0.35 || Math.abs(dy) > 0.35) {
      movedDuringPointerRef.current = true;
    }

    if (inter.mode === 'draw') {
      const x = Math.min(inter.startX, pt.xPct);
      const y = Math.min(inter.startY, pt.yPct);
      const w = Math.abs(pt.xPct - inter.startX);
      const h = Math.abs(pt.yPct - inter.startY);
      setDraftBox({ x, y, w, h });
      return;
    }

    if (inter.mode === 'move') {
      const nextX = Math.max(0, Math.min(100 - inter.origW, inter.origX + dx));
      const nextY = Math.max(0, Math.min(100 - inter.origH, inter.origY + dy));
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
        left = Math.max(0, Math.min(right - minW, inter.origX + dx));
      }
      if (inter.handle === 'ne' || inter.handle === 'se') {
        right = Math.min(100, Math.max(left + minW, inter.origX + inter.origW + dx));
      }
      if (inter.handle === 'nw' || inter.handle === 'ne') {
        top = Math.max(0, Math.min(bottom - minH, inter.origY + dy));
      }
      if (inter.handle === 'sw' || inter.handle === 'se') {
        bottom = Math.min(100, Math.max(top + minH, inter.origY + inter.origH + dy));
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
    if (!inter) {
      setDraftBox(null);
      return;
    }

    if (inter.mode === 'draw' && draftBox) {
      const { x, y, w, h } = draftBox;
      setDraftBox(null);
      if (w >= 2.0 && h >= 1.6) {
        const newMask: SlideOcclusionMask = {
          id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          x: round2(x),
          y: round2(y),
          w: round2(w),
          h: round2(h)
        };
        setMasks((prev) => [...prev, newMask]);
        setSelectedId(newMask.id);
      }
    } else {
      setDraftBox(null);
    }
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
    setUndoSnapshot(masks.map((m) => ({ ...m })));
    setMasks(res.masks);
    setSelectedId(res.masks[0]?.id || null);
    setAiStatusMsg({
      type: 'success',
      text: `تم كشف وتغطية ${res.masks.length} مصطلح تلقائياً عبر ${res.sourceLabel || 'AI'} — يمكنك تعديل أي مربع بالسحب أو الزوايا`
    });
  };

  const handleTightenMasksToText = async () => {
    if (masks.length === 0 || isDetectingAi) return;
    setIsDetectingAi(true);
    const res = await refineOcclusionMasksToTextInkAsync(imageSrc, masks);
    setIsDetectingAi(false);
    if (res.refinedCount > 0 || res.removedEmptyCount > 0) {
      setUndoSnapshot(masks.map((m) => ({ ...m })));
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
            angle: Math.abs(num) >= 0.5 ? Math.max(-45, Math.min(45, num)) : undefined
          };
        }
        return { ...m, [field]: String(value || '') };
      })
    );
  };

  const deleteSelectedMask = () => {
    if (!selectedId) return;
    setMasks((prev) => prev.filter((m) => m.id !== selectedId));
    setSelectedId(null);
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] bg-slate-950/96 flex flex-col select-none overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Compact Top Bar */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-2.5 bg-slate-900 border-b border-slate-800">
        <div className="min-w-0">
          <div className="text-xs sm:text-sm font-extrabold text-white truncate">
            تغطية أسماء الأسهم ({masks.length})
          </div>
          <div className="text-[10px] text-slate-400 truncate">
            اسحب للرسم · اسحب المربع لتحريكه · عدّل الزوايا أو زاوية الميل
          </div>
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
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

      {/* AI Auto-Detect Status Banner */}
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

      {/* Interactive Image Drawing Stage (Flush Wrapper — Zero Letterbox Drift!) */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-2.5 sm:p-4">
        <div
          ref={frameRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          className="relative inline-block max-w-full leading-none touch-none cursor-crosshair rounded-lg overflow-hidden border border-slate-700 shadow-2xl"
        >
          <img
            src={imageSrc}
            alt="Occlusion Editor"
            draggable={false}
            className="block max-w-full max-h-[62dvh] w-auto h-auto pointer-events-none select-none"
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
                className={`absolute flex items-center justify-center rounded-[4px] border cursor-move transition-colors ${
                  isSel
                    ? 'border-amber-400 ring-2 ring-amber-400/60 bg-emerald-900/75 z-20'
                    : peekMode
                      ? 'border-emerald-400/80 bg-emerald-950/25 z-10'
                      : 'border-emerald-400/70 bg-slate-950/92 z-10'
                }`}
              >
                <span className="text-[10px] font-extrabold text-emerald-300 leading-none drop-shadow pointer-events-none">
                  {idx + 1}
                </span>

                {/* Sleek Corner Resize Handles (2 diagonal on compact boxes, 4 on larger boxes) */}
                {isSel && (
                  <>
                    <span
                      data-resize-handle="nw"
                      data-mask-id={m.id}
                      className="absolute -top-1.5 -left-1.5 w-2.5 h-2.5 rounded-full bg-amber-400/95 border border-slate-950 shadow cursor-nwse-resize"
                    />
                    {m.w >= 11 && m.h >= 5 && (
                      <span
                        data-resize-handle="ne"
                        data-mask-id={m.id}
                        className="absolute -top-1.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-amber-400/95 border border-slate-950 shadow cursor-nesw-resize"
                      />
                    )}
                    {m.w >= 11 && m.h >= 5 && (
                      <span
                        data-resize-handle="sw"
                        data-mask-id={m.id}
                        className="absolute -bottom-1.5 -left-1.5 w-2.5 h-2.5 rounded-full bg-amber-400/95 border border-slate-950 shadow cursor-nesw-resize"
                      />
                    )}
                    <span
                      data-resize-handle="se"
                      data-mask-id={m.id}
                      className="absolute -bottom-1.5 -right-1.5 w-2.5 h-2.5 rounded-full bg-amber-400/95 border border-slate-950 shadow cursor-nwse-resize"
                    />
                  </>
                )}
              </div>
            );
          })}

          {draftBox && (
            <div
              style={{
                left: `${draftBox.x}%`,
                top: `${draftBox.y}%`,
                width: `${draftBox.w}%`,
                height: `${draftBox.h}%`
              }}
              className="absolute border-2 border-dashed border-emerald-400 bg-emerald-500/30 rounded-[4px] pointer-events-none z-30"
            />
          )}
        </div>
      </div>

      {/* Selected Mask Term Label + Rotation Angle Editor */}
      {selectedMask && (
        <div className="shrink-0 px-3 py-2 bg-slate-900/95 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-amber-300 inline-flex items-center gap-1 truncate">
              <Tag className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">
                المربع #{masks.findIndex((x) => x.id === selectedMask.id) + 1} (النقر المطوّل + زاوية الميل)
              </span>
            </span>
            <button
              type="button"
              onClick={deleteSelectedMask}
              className="h-7 px-2.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[11px] font-extrabold inline-flex items-center gap-1 shrink-0"
            >
              <Trash2 className="w-3 h-3" />
              <span>حذف</span>
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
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
          <div className="flex items-center gap-2">
            <RotateCw className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
            <span className="text-[11px] font-bold text-slate-300 shrink-0">
              الميل: {selectedMask.angle ? `${selectedMask.angle}°` : '0°'}
            </span>
            <input
              type="range"
              min={-45}
              max={45}
              step={1}
              value={selectedMask.angle || 0}
              onChange={(e) => updateSelectedField('angle', Number(e.target.value))}
              className="flex-1 accent-emerald-500 h-1.5"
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
        </div>
      )}

      {/* Compact Bottom Action Strip */}
      <div className="shrink-0 px-2.5 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center justify-center flex-wrap gap-1.5">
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
          <span>{isDetectingAi ? 'جاري الكشف...' : 'كشف تلقائي AI'}</span>
        </button>
        <button
          type="button"
          disabled={isDetectingAi || masks.length === 0}
          onClick={() => void handleTightenMasksToText()}
          className="h-8 px-3 rounded-full bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-500/40 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-40"
        >
          <Minimize2 className="w-3.5 h-3.5" />
          <span>تضييق على النص</span>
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
          <span>{peekMode ? 'إخفاء المعاينة' : 'معاينة'}</span>
        </button>
        <button
          type="button"
          disabled={masks.length === 0 && !undoSnapshot}
          onClick={() => {
            if (undoSnapshot) {
              setMasks(undoSnapshot);
              setUndoSnapshot(null);
              setSelectedId(null);
              setAiStatusMsg({ type: 'info', text: 'تم التراجع واستعادة المربعات السابقة.' });
            } else {
              setMasks((prev) => prev.slice(0, -1));
              setSelectedId(null);
            }
          }}
          className="h-8 px-2.5 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Undo2 className="w-3.5 h-3.5" />
          <span>تراجع</span>
        </button>
        <button
          type="button"
          disabled={masks.length === 0}
          onClick={() => {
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
