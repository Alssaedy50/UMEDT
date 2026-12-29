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
  Cpu,
  Loader2,
  RotateCw,
  Minimize2,
  Plus,
  ArrowUp,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  MoveHorizontal,
  MoveVertical
} from 'lucide-react';
import { SlideOcclusionMask } from '../types/lexicon';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { detectSlideOcclusionMasksWithAiAsync } from '../services/slideOcclusionAiService';
import { detectSlideOcclusionMasksOfflineAsync } from '../services/slideOcclusionOfflineService';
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
  const [zoomScale, setZoomScale] = useState<number>(1);
  const [showLabelsPanel, setShowLabelsPanel] = useState<boolean>(false);
  const [isDetectingAi, setIsDetectingAi] = useState<boolean>(false);
  const [aiStatusMsg, setAiStatusMsg] = useState<{
    type: 'success' | 'error' | 'info';
    text: string;
  } | null>(null);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<HTMLDivElement | null>(null);
  const interactionRef = useRef<InteractionState | null>(null);
  const movedDuringPointerRef = useRef<boolean>(false);
  const zoomScaleRef = useRef<number>(1);
  const pinchStartRef = useRef<{ dist: number; scale: number } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  useEffect(() => {
    zoomScaleRef.current = zoomScale;
  }, [zoomScale]);

  useEffect(() => {
    if (isOpen) {
      setMasks(initialMasks.map((m) => ({ ...m })));
      setUndoStack([]);
      setSelectedId(null);
      setPeekMode(false);
      setZoomScale(1);
      zoomScaleRef.current = 1;
      setShowLabelsPanel(false);
      setIsDetectingAi(false);
      setAiStatusMsg(null);
    }
  }, [isOpen, initialMasks]);

  // Automatic pinch-to-zoom (2 fingers) + double-tap zoom on empty image area + wheel zoom
  useEffect(() => {
    if (!isOpen) return;
    const stage = stageRef.current;
    if (!stage) return;

    const onTouchStart = (e: TouchEvent) => {
      if (e.touches.length === 2) {
        e.preventDefault();
        interactionRef.current = null;
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        pinchStartRef.current = {
          dist: Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY)),
          scale: zoomScaleRef.current
        };
      } else if (e.touches.length === 1) {
        const target = e.target as HTMLElement | null;
        const onControl = Boolean(target?.closest('[data-mask-box="1"], [data-resize-handle]'));
        if (!onControl) {
          const t0 = e.touches[0];
          const now = Date.now();
          const dist = Math.hypot(t0.clientX - lastTapRef.current.x, t0.clientY - lastTapRef.current.y);
          if (now - lastTapRef.current.time < 280 && dist < 40) {
            lastTapRef.current = { time: 0, x: 0, y: 0 };
            setZoomScale((prev) => (prev > 1.25 ? 1 : 2.2));
          } else {
            lastTapRef.current = { time: now, x: t0.clientX, y: t0.clientY };
          }
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      if (e.touches.length === 2 && pinchStartRef.current) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const next = round2(clamp(pinchStartRef.current.scale * (dist / pinchStartRef.current.dist), 1, 3.5));
        setZoomScale(next);
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
    };

    const onWheel = (e: WheelEvent) => {
      if (e.ctrlKey || e.metaKey) {
        e.preventDefault();
        const delta = e.deltaY < 0 ? 1.15 : 0.87;
        setZoomScale((prev) => round2(clamp(prev * delta, 1, 3.5)));
      }
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: false });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: true });
    stage.addEventListener('touchcancel', onTouchEnd, { passive: true });
    stage.addEventListener('wheel', onWheel, { passive: false });

    return () => {
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
      stage.removeEventListener('touchcancel', onTouchEnd);
      stage.removeEventListener('wheel', onWheel);
    };
  }, [isOpen]);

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
    if (pinchStartRef.current) return;
    const target = e.target as HTMLElement | null;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;

    // 1. Corner resize handle (generous 32px touch target)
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

    // 2. Existing mask box (select + drag to move)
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

    // 3. Empty canvas touch: NEVER auto-create a box (lets user pan/pinch-zoom cleanly)
    interactionRef.current = null;
  };

  const handleStagePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (pinchStartRef.current) return;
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
  };

  const handleAiAutoDetect = async () => {
    if (isDetectingAi) return;
    setIsDetectingAi(true);
    setAiStatusMsg({ type: 'info', text: 'جاري تحليل السلايد وكشف مواقع المصطلحات...' });
    const res = await detectSlideOcclusionMasksWithAiAsync(imageSrc);
    setIsDetectingAi(false);
    if (!res.ok) {
      setAiStatusMsg({ type: 'error', text: res.errorMessage || 'تعذّر الكشف التلقائي.' });
      return;
    }
    if (res.masks.length === 0) {
      setAiStatusMsg({
        type: 'info',
        text: 'لم يتم العثور على نصوص ظاهرة في هذه الصورة.'
      });
      return;
    }
    pushUndo(masks);
    setMasks(res.masks);
    setSelectedId(res.masks[0]?.id || null);
    setAiStatusMsg({
      type: 'success',
      text: `تم كشف ${res.masks.length} مصطلح تلقائياً`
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
      setAiStatusMsg({
        type: 'success',
        text: `تم تضييق ${res.refinedCount} مربع على النص`
      });
    } else {
      setAiStatusMsg({
        type: 'info',
        text: 'المربعات مضبوطة بالفعل على النص.'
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
    setMasks((prev) => prev.map((m) => (m.id === selectedId ? updater(m) : m)));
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
    updateSelectedGeometry(
      (m) => ({
        ...m,
        x: round2(clamp(m.x + dx, 0, 100 - m.w)),
        y: round2(clamp(m.y + dy, 0, 100 - m.h))
      }),
      true
    );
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
  };

  const nudgeStep = zoomScale <= 1.2 ? 0.5 : zoomScale <= 2.2 ? 0.3 : 0.15;

  return createPortal(
    <div
      className="fixed inset-0 z-[9998] bg-slate-950/96 flex flex-col select-none overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Ultra-Compact Top Bar (Icon-Only Actions) */}
      <div className="shrink-0 flex items-center justify-between gap-2 px-3 py-1.5 bg-slate-900 border-b border-slate-800">
        <div className="text-xs font-extrabold text-white truncate">
          ({masks.length})
          {zoomScale > 1.05 && (
            <span className="ms-1.5 text-[10px] font-mono text-sky-400">
              {zoomScale.toFixed(1)}x
            </span>
          )}
        </div>
        <div className="flex items-center gap-1.5 shrink-0">
          <button
            type="button"
            onClick={() => onSave(masks)}
            className="h-8 w-8 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center"
            title="حفظ"
            aria-label="حفظ"
          >
            <Check className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={onClose}
            className="h-8 w-8 rounded-xl bg-slate-800 hover:bg-rose-600 text-slate-200 hover:text-white inline-flex items-center justify-center"
            title="إغلاق"
            aria-label="إغلاق"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      </div>

      {/* Status Banner */}
      {aiStatusMsg && (
        <div
          dir="rtl"
          className={`shrink-0 px-3 py-1 text-[11px] font-bold flex items-center justify-between gap-2 border-b ${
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
            aria-label="Close message"
          >
            <X className="w-3.5 h-3.5" />
          </button>
        </div>
      )}

      {/* Interactive Image Stage (Automatic Pinch-to-Zoom + Double-Tap Zoom, Zero Accidental Draw!) */}
      <div
        ref={stageRef}
        className="flex-1 overflow-auto flex items-center justify-center p-2"
      >
        <div
          ref={frameRef}
          onPointerDown={handleStagePointerDown}
          onPointerMove={handleStagePointerMove}
          onPointerUp={handleStagePointerUp}
          onPointerCancel={handleStagePointerUp}
          style={
            zoomScale > 1.02
              ? { width: `${zoomScale * 100}%`, maxWidth: 'none' }
              : undefined
          }
          className={`relative inline-block leading-none rounded-lg overflow-visible border border-slate-700 shadow-2xl ${
            zoomScale <= 1.02 ? 'max-w-full' : ''
          }`}
        >
          <img
            src={imageSrc}
            alt="Occlusion Editor"
            draggable={false}
            className={`block pointer-events-none select-none rounded-lg ${
              zoomScale <= 1.02
                ? 'max-w-full max-h-[64dvh] w-auto h-auto'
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

                {/* Sleek 10px visual dot inside generous 32px invisible touch target */}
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

      {/* Ultra-Compact Icon-Only Precision Panel for Selected Mask */}
      {selectedMask && (
        <div
          dir="rtl"
          className="shrink-0 px-2.5 py-1.5 bg-slate-900/95 border-t border-slate-800 space-y-1.5"
        >
          {/* Row 1: #idx + Nudge Arrows + Label Toggle + Delete */}
          <div className="flex items-center justify-between gap-1.5">
            <span className="text-[11px] font-mono font-extrabold text-amber-300 px-1.5">
              #{masks.findIndex((x) => x.id === selectedMask.id) + 1}
            </span>

            <div className="flex items-center gap-1" dir="ltr">
              <button
                type="button"
                onClick={() => nudgeSelected(-nudgeStep, 0)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك لليسار"
                aria-label="Move left"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(0, -nudgeStep)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك للأعلى"
                aria-label="Move up"
              >
                <ArrowUp className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(0, nudgeStep)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك للأسفل"
                aria-label="Move down"
              >
                <ArrowDown className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={() => nudgeSelected(nudgeStep, 0)}
                className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-200 inline-flex items-center justify-center"
                title="تحريك لليمين"
                aria-label="Move right"
              >
                <ArrowRight className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex items-center gap-1">
              <button
                type="button"
                onClick={() => setShowLabelsPanel((v) => !v)}
                className={`w-7 h-7 rounded-lg inline-flex items-center justify-center ${
                  showLabelsPanel
                    ? 'bg-emerald-600 text-white'
                    : 'bg-slate-800 hover:bg-slate-700 text-slate-200'
                }`}
                title="تعديل المسمى"
                aria-label="Edit label"
              >
                <Tag className="w-3.5 h-3.5" />
              </button>
              <button
                type="button"
                onClick={deleteSelectedMask}
                className="w-7 h-7 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white inline-flex items-center justify-center"
                title="حذف المربع"
                aria-label="Delete box"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            </div>
          </div>

          {/* Row 2: Compact Width & Height Sliders (Icons Only) */}
          <div className="grid grid-cols-2 gap-1.5">
            <div className="flex items-center gap-1 bg-slate-950/70 px-1.5 py-1 rounded-lg border border-slate-800">
              <MoveHorizontal className="w-3.5 h-3.5 text-emerald-400 shrink-0" />
              <button
                type="button"
                onClick={() => adjustWidth(selectedMask.w - 0.6, true)}
                className="w-5 h-5 rounded bg-slate-800 text-white text-[11px] font-extrabold shrink-0"
                aria-label="Decrease width"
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
                className="flex-1 min-w-0 accent-emerald-500 h-1.5"
              />
              <button
                type="button"
                onClick={() => adjustWidth(selectedMask.w + 0.6, true)}
                className="w-5 h-5 rounded bg-slate-800 text-white text-[11px] font-extrabold shrink-0"
                aria-label="Increase width"
              >
                +
              </button>
            </div>

            <div className="flex items-center gap-1 bg-slate-950/70 px-1.5 py-1 rounded-lg border border-slate-800">
              <MoveVertical className="w-3.5 h-3.5 text-sky-400 shrink-0" />
              <button
                type="button"
                onClick={() => adjustHeight(selectedMask.h - 0.5, true)}
                className="w-5 h-5 rounded bg-slate-800 text-white text-[11px] font-extrabold shrink-0"
                aria-label="Decrease height"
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
                className="flex-1 min-w-0 accent-sky-500 h-1.5"
              />
              <button
                type="button"
                onClick={() => adjustHeight(selectedMask.h + 0.5, true)}
                className="w-5 h-5 rounded bg-slate-800 text-white text-[11px] font-extrabold shrink-0"
                aria-label="Increase height"
              >
                +
              </button>
            </div>
          </div>

          {/* Row 3: Compact Rotation Slider */}
          <div className="flex items-center gap-1.5 px-1">
            <RotateCw className="w-3.5 h-3.5 text-amber-400 shrink-0" />
            <input
              type="range"
              min={-45}
              max={45}
              step={1}
              value={selectedMask.angle || 0}
              onChange={(e) => updateSelectedField('angle', Number(e.target.value))}
              className="flex-1 accent-amber-500 h-1.5"
            />
            <span className="text-[10px] font-mono font-bold text-slate-300 w-8 text-center shrink-0">
              {selectedMask.angle ? `${selectedMask.angle}°` : '0°'}
            </span>
          </div>

          {showLabelsPanel && (
            <div className="grid grid-cols-2 gap-1.5 pt-1 border-t border-slate-800/80">
              <input
                type="text"
                dir="auto"
                value={selectedMask.label || ''}
                onChange={(e) => updateSelectedField('label', e.target.value)}
                placeholder="Term (EN)"
                className="w-full h-7 px-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
              />
              <input
                type="text"
                dir="rtl"
                value={selectedMask.labelAr || ''}
                onChange={(e) => updateSelectedField('labelAr', e.target.value)}
                placeholder="المسمى بالعربي"
                className="w-full h-7 px-2 rounded-lg bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
              />
            </div>
          )}
        </div>
      )}

      {/* Ultra-Compact Single-Row Icon-Only Bottom Toolbar */}
      <div className="shrink-0 px-2.5 py-2 bg-slate-900 border-t border-slate-800 flex items-center justify-center gap-2">
        <button
          type="button"
          onClick={handleAddNewMask}
          className="h-9 w-9 rounded-full bg-amber-500/20 hover:bg-amber-500 text-amber-300 hover:text-slate-950 border border-amber-400/50 inline-flex items-center justify-center"
          title="إضافة مربع"
          aria-label="إضافة مربع"
        >
          <Plus className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={isDetectingAi}
          onClick={async () => {
            if (isDetectingAi) return;
            setIsDetectingAi(true);
            setAiStatusMsg({ type: 'info', text: 'جاري الكشف التلقائي أوفلاين (ML Kit OCR)...' });
            try {
              const res = await detectSlideOcclusionMasksOfflineAsync(imageSrc);
              if (!res.ok) {
                setAiStatusMsg({ type: 'error', text: res.errorMessage || 'تعذّر الكشف أوفلاين.' });
                return;
              }
              if (res.masks.length === 0) {
                setAiStatusMsg({ type: 'info', text: 'لم يتم العثور على نصوص واضحة؛ يمكنك الإضافة يدوياً.' });
                return;
              }
              pushUndo(masks);
              setMasks(res.masks);
              setSelectedId(res.masks[0]?.id || null);
              setAiStatusMsg({
                type: 'success',
                text: `تم اكتشاف ${res.masks.length} مربع نص أوفلاين (ML Kit OCR) ✓`
              });
            } finally {
              setIsDetectingAi(false);
            }
          }}
          className="h-9 w-9 rounded-full bg-cyan-600/20 hover:bg-cyan-600 text-cyan-300 hover:text-white border border-cyan-500/40 inline-flex items-center justify-center disabled:opacity-60"
          title="كشف تلقائي أوفلاين (ML Kit OCR)"
          aria-label="كشف تلقائي ML Kit OCR أوفلاين"
        >
          {isDetectingAi ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Cpu className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          disabled={isDetectingAi}
          onClick={handleAiAutoDetect}
          className="h-9 w-9 rounded-full bg-emerald-600/20 hover:bg-emerald-600 text-emerald-300 hover:text-white border border-emerald-500/40 inline-flex items-center justify-center disabled:opacity-60"
          title="كشف تلقائي بالذكاء الاصطناعي"
          aria-label="كشف تلقائي AI"
        >
          {isDetectingAi ? (
            <Loader2 className="w-4 h-4 animate-spin" />
          ) : (
            <Sparkles className="w-4 h-4" />
          )}
        </button>
        <button
          type="button"
          disabled={isDetectingAi || masks.length === 0}
          onClick={() => void handleTightenMasksToText()}
          className="h-9 w-9 rounded-full bg-sky-600/20 hover:bg-sky-600 text-sky-300 hover:text-white border border-sky-500/40 inline-flex items-center justify-center disabled:opacity-40"
          title="تضييق المربعات على النص"
          aria-label="تضييق على النص"
        >
          <Minimize2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          onClick={() => setPeekMode((v) => !v)}
          className={`h-9 w-9 rounded-full inline-flex items-center justify-center border ${
            peekMode
              ? 'bg-emerald-600 text-white border-emerald-500'
              : 'bg-slate-800 text-slate-200 border-slate-700'
          }`}
          title={peekMode ? 'إخفاء المعاينة' : 'معاينة النصوص'}
          aria-label={peekMode ? 'إخفاء المعاينة' : 'معاينة النصوص'}
        >
          {peekMode ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
        </button>
        <button
          type="button"
          disabled={undoStack.length === 0}
          onClick={handleUndo}
          className="h-9 w-9 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 inline-flex items-center justify-center disabled:opacity-40"
          title="تراجع"
          aria-label="تراجع"
        >
          <Undo2 className="w-4 h-4" />
        </button>
        <button
          type="button"
          disabled={masks.length === 0}
          onClick={() => {
            pushUndo(masks);
            setMasks([]);
            setSelectedId(null);
          }}
          className="h-9 w-9 rounded-full bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 inline-flex items-center justify-center disabled:opacity-40"
          title="مسح الكل"
          aria-label="مسح الكل"
        >
          <Trash2 className="w-4 h-4" />
        </button>
      </div>
    </div>,
    document.body
  );
};
