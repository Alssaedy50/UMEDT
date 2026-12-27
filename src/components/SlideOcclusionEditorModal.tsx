import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Eye, EyeOff, Undo2, Trash2, Check, X, Tag } from 'lucide-react';
import { SlideOcclusionMask } from '../types/lexicon';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';

interface SlideOcclusionEditorModalProps {
  isOpen: boolean;
  imageSrc: string;
  initialMasks: SlideOcclusionMask[];
  onSave: (masks: SlideOcclusionMask[]) => void;
  onClose: () => void;
}

export const SlideOcclusionEditorModal: React.FC<SlideOcclusionEditorModalProps> = ({
  isOpen,
  imageSrc,
  initialMasks,
  onSave,
  onClose
}) => {
  useAndroidBackHandler(isOpen, () => {
    onClose();
    return true;
  }, BACK_PRIORITY.MODAL);

  const [masks, setMasks] = useState<SlideOcclusionMask[]>(initialMasks);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [peekMode, setPeekMode] = useState<boolean>(false);
  const [draftBox, setDraftBox] = useState<{ x: number; y: number; w: number; h: number } | null>(null);

  const frameRef = useRef<HTMLDivElement | null>(null);
  const dragStartRef = useRef<{ xPct: number; yPct: number } | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMasks(initialMasks.map((m) => ({ ...m })));
      setSelectedId(null);
      setPeekMode(false);
      setDraftBox(null);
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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    // Ignore clicks on existing mask buttons (handled by their own click handler)
    if ((e.target as HTMLElement)?.closest('[data-mask-box="1"]')) return;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    dragStartRef.current = pt;
    setSelectedId(null);
    setDraftBox({ x: pt.xPct, y: pt.yPct, w: 0, h: 0 });
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragStartRef.current) return;
    const pt = getRelativePercent(e.clientX, e.clientY);
    if (!pt) return;
    const x = Math.min(dragStartRef.current.xPct, pt.xPct);
    const y = Math.min(dragStartRef.current.yPct, pt.yPct);
    const w = Math.abs(pt.xPct - dragStartRef.current.xPct);
    const h = Math.abs(pt.yPct - dragStartRef.current.yPct);
    setDraftBox({ x, y, w, h });
  };

  const handlePointerUp = () => {
    if (!dragStartRef.current || !draftBox) {
      dragStartRef.current = null;
      setDraftBox(null);
      return;
    }
    const { x, y, w, h } = draftBox;
    dragStartRef.current = null;
    setDraftBox(null);
    if (w >= 2.2 && h >= 1.8) {
      const newMask: SlideOcclusionMask = {
        id: `mask-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        x: Math.round(x * 100) / 100,
        y: Math.round(y * 100) / 100,
        w: Math.round(w * 100) / 100,
        h: Math.round(h * 100) / 100
      };
      setMasks((prev) => [...prev, newMask]);
      setSelectedId(newMask.id);
    }
  };

  const selectedMask = masks.find((m) => m.id === selectedId) || null;

  const updateSelectedLabel = (field: 'label' | 'labelAr', value: string) => {
    if (!selectedId) return;
    setMasks((prev) =>
      prev.map((m) => (m.id === selectedId ? { ...m, [field]: value } : m))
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
            اسحب بإصبعك لرسم مربع تغطية · انقر على مربع لتسميته أو حذفه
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

      {/* Interactive Image Drawing Stage (Flush Wrapper — Zero Letterbox Drift!) */}
      <div className="flex-1 overflow-auto flex items-center justify-center p-2.5 sm:p-4">
        <div
          ref={frameRef}
          onPointerDown={handlePointerDown}
          onPointerMove={handlePointerMove}
          onPointerUp={handlePointerUp}
          onPointerCancel={handlePointerUp}
          className="relative inline-block max-w-full leading-none touch-none cursor-crosshair rounded-lg overflow-hidden border border-slate-700 shadow-2xl"
        >
          <img
            src={imageSrc}
            alt="Occlusion Editor"
            draggable={false}
            className="block max-w-full max-h-[66dvh] w-auto h-auto pointer-events-none select-none"
          />

          {masks.map((m, idx) => {
            const isSel = m.id === selectedId;
            return (
              <button
                key={m.id}
                type="button"
                data-mask-box="1"
                onClick={(e) => {
                  e.stopPropagation();
                  setSelectedId(isSel ? null : m.id);
                }}
                style={{
                  left: `${m.x}%`,
                  top: `${m.y}%`,
                  width: `${m.w}%`,
                  height: `${m.h}%`
                }}
                className={`absolute flex items-center justify-center rounded-[4px] border transition-colors ${
                  isSel
                    ? 'border-amber-400 ring-2 ring-amber-400/50 bg-emerald-900/80'
                    : peekMode
                      ? 'border-emerald-400/80 bg-emerald-950/25'
                      : 'border-emerald-400/70 bg-slate-950/92'
                }`}
              >
                <span className="text-[10px] font-extrabold text-emerald-300 leading-none drop-shadow">
                  {idx + 1}
                </span>
              </button>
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
              className="absolute border-2 border-dashed border-emerald-400 bg-emerald-500/30 rounded-[4px] pointer-events-none"
            />
          )}
        </div>
      </div>

      {/* Selected Mask Term Label Editor (for Long-Press Notification) */}
      {selectedMask && (
        <div className="shrink-0 px-3 py-2 bg-slate-900/95 border-t border-slate-800 space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-amber-300 inline-flex items-center gap-1">
              <Tag className="w-3.5 h-3.5" />
              <span>اسم المصطلح للمربع #{masks.findIndex((x) => x.id === selectedMask.id) + 1} (يظهر عند النقر المطوّل)</span>
            </span>
            <button
              type="button"
              onClick={deleteSelectedMask}
              className="h-7 px-2.5 rounded-lg bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white text-[11px] font-extrabold inline-flex items-center gap-1"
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
              onChange={(e) => updateSelectedLabel('label', e.target.value)}
              placeholder="Term name (e.g., Internal elastic lamina)"
              className="w-full h-9 px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
            />
            <input
              type="text"
              dir="rtl"
              value={selectedMask.labelAr || ''}
              onChange={(e) => updateSelectedLabel('labelAr', e.target.value)}
              placeholder="الاسم بالعربي (اختياري)"
              className="w-full h-9 px-3 rounded-xl bg-slate-950 border border-slate-700 text-xs font-bold text-white focus:outline-none focus:border-emerald-500"
            />
          </div>
        </div>
      )}

      {/* Compact Bottom Action Strip */}
      <div className="shrink-0 px-3 py-2.5 bg-slate-900 border-t border-slate-800 flex items-center justify-center gap-2">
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
          <span>{peekMode ? 'إخفاء المعاينة' : 'معاينة تحت المربعات'}</span>
        </button>
        <button
          type="button"
          disabled={masks.length === 0}
          onClick={() => {
            setMasks((prev) => prev.slice(0, -1));
            setSelectedId(null);
          }}
          className="h-8 px-3 rounded-full bg-slate-800 hover:bg-slate-700 text-slate-200 border border-slate-700 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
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
          className="h-8 px-3 rounded-full bg-rose-600/20 hover:bg-rose-600 text-rose-300 hover:text-white border border-rose-500/30 text-xs font-extrabold inline-flex items-center gap-1 disabled:opacity-40"
        >
          <Trash2 className="w-3.5 h-3.5" />
          <span>مسح الكل</span>
        </button>
      </div>
    </div>,
    document.body
  );
};
