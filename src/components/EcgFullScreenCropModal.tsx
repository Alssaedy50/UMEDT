import React, { useRef, useState } from 'react';
import {
  Activity,
  Grid3X3,
  Maximize2,
  RotateCcw,
  RotateCw,
  SlidersHorizontal,
  X,
  ZoomIn
} from 'lucide-react';
import type { EcgScanLayoutMode } from '../services/ecgImageAnalyzerService';

interface EcgFullScreenCropModalProps {
  open: boolean;
  imageUrl: string;
  imgDims: { width: number; height: number } | null;
  isRotating: boolean;
  layoutMode: EcgScanLayoutMode;
  cropTopPct: number;
  cropBottomPct: number;
  cropLeftPct: number;
  cropRightPct: number;
  rotationDeg: number;
  onImageLoad: (dims: { width: number; height: number }) => void;
  onClose: () => void;
  onRotate90: (dir: 'left' | 'right') => void;
  onLayoutChange: (mode: EcgScanLayoutMode) => void;
  onCropChange: (next: { top: number; bottom: number; left: number; right: number }) => void;
  onRotationDegChange: (deg: number) => void;
  onResetCrop: () => void;
  onScan: () => void;
}

type DragHandle = 'move' | 'n' | 's' | 'w' | 'e' | 'nw' | 'ne' | 'sw' | 'se';

const LAYOUT_OPTIONS: ReadonlyArray<{ id: EcgScanLayoutMode; short: string; label: string }> = [
  { id: 'grid_4x3', short: '4×3', label: '4×3' },
  { id: 'grid_4x3_rhythm', short: '4×3+II', label: '4×3 + II' },
  { id: 'grid_6x2', short: '6×2', label: '6×2' },
  { id: 'grid_6x2_rhythm', short: '6×2+II', label: '6×2 + II' },
  { id: 'grid_4x3_3rhythm', short: '3+3', label: '6-Row (3+3)' },
  { id: 'stacked_4_rows', short: '4-Row', label: '4-Row Stack' },
  { id: 'single', short: 'Single', label: 'Single / Custom' }
];

const clamp = (val: number, min: number, max: number) => Math.max(min, Math.min(max, val));
const roundHalf = (val: number) => Math.round(val * 2) / 2;

export const EcgFullScreenCropModal: React.FC<EcgFullScreenCropModalProps> = ({
  open,
  imageUrl,
  imgDims,
  isRotating,
  layoutMode,
  cropTopPct,
  cropBottomPct,
  cropLeftPct,
  cropRightPct,
  rotationDeg,
  onImageLoad,
  onClose,
  onRotate90,
  onLayoutChange,
  onCropChange,
  onRotationDegChange,
  onResetCrop,
  onScan
}) => {
  const [showLayoutMenu, setShowLayoutMenu] = useState(false);
  const [showFineTune, setShowFineTune] = useState(false);
  const [zoomScale, setZoomScale] = useState<1 | 1.6 | 2.4>(1);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const dragRef = useRef<{
    handle: DragHandle;
    startX: number;
    startY: number;
    stageW: number;
    stageH: number;
    initTop: number;
    initBottom: number;
    initLeft: number;
    initRight: number;
  } | null>(null);

  if (!open) return null;

  const currentLayoutShort =
    LAYOUT_OPTIONS.find((o) => o.id === layoutMode)?.short ?? '4×3+II';
  const isPortraitGrid =
    Boolean(imgDims && imgDims.height > imgDims.width) && layoutMode !== 'single';

  const startDrag = (handle: DragHandle, e: React.PointerEvent<HTMLElement>) => {
    e.preventDefault();
    e.stopPropagation();
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 20 || rect.height < 20) return;
    e.currentTarget.setPointerCapture?.(e.pointerId);
    dragRef.current = {
      handle,
      startX: e.clientX,
      startY: e.clientY,
      stageW: rect.width,
      stageH: rect.height,
      initTop: cropTopPct,
      initBottom: cropBottomPct,
      initLeft: cropLeftPct,
      initRight: cropRightPct
    };
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLElement>) => {
    const d = dragRef.current;
    if (!d) return;
    e.preventDefault();
    const dxPct = ((e.clientX - d.startX) / d.stageW) * 100;
    const dyPct = ((e.clientY - d.startY) / d.stageH) * 100;
    const minSpanY = 8;
    const minSpanX = 12;

    let top = d.initTop;
    let bottom = d.initBottom;
    let left = d.initLeft;
    let right = d.initRight;

    if (d.handle === 'move') {
      const h = d.initBottom - d.initTop;
      const w = d.initRight - d.initLeft;
      top = clamp(d.initTop + dyPct, 0, 100 - h);
      bottom = top + h;
      left = clamp(d.initLeft + dxPct, 0, 100 - w);
      right = left + w;
    } else {
      if (d.handle.includes('n')) {
        top = clamp(d.initTop + dyPct, 0, d.initBottom - minSpanY);
      }
      if (d.handle.includes('s')) {
        bottom = clamp(d.initBottom + dyPct, d.initTop + minSpanY, 100);
      }
      if (d.handle.includes('w')) {
        left = clamp(d.initLeft + dxPct, 0, d.initRight - minSpanX);
      }
      if (d.handle.includes('e')) {
        right = clamp(d.initRight + dxPct, d.initLeft + minSpanX, 100);
      }
    }

    onCropChange({
      top: roundHalf(top),
      bottom: roundHalf(bottom),
      left: roundHalf(left),
      right: roundHalf(right)
    });
  };

  const endDrag = (e: React.PointerEvent<HTMLElement>) => {
    if (dragRef.current) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      dragRef.current = null;
    }
  };

  const cycleZoom = () => {
    setZoomScale((prev) => (prev === 1 ? 1.6 : prev === 1.6 ? 2.4 : 1));
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950 text-white flex flex-col select-none"
      style={{ paddingTop: 'env(safe-area-inset-top)', paddingBottom: 'env(safe-area-inset-bottom)' }}
    >
      {/* Ultra-Compact Top Icon Bar */}
      <div className="h-11 px-2 border-b border-slate-800/80 bg-slate-950/95 flex items-center justify-between gap-1 shrink-0 relative z-20">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={onClose}
            title="Close"
            aria-label="Close"
            className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 inline-flex items-center justify-center"
          >
            <X className="w-4 h-4" />
          </button>
          <button
            type="button"
            disabled={isRotating}
            onClick={() => onRotate90('left')}
            title="Rotate 90° Left"
            aria-label="Rotate 90° Left"
            className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 inline-flex items-center justify-center disabled:opacity-40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            disabled={isRotating}
            onClick={() => onRotate90('right')}
            title="Rotate 90° Right"
            aria-label="Rotate 90° Right"
            className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 inline-flex items-center justify-center disabled:opacity-40"
          >
            <RotateCw className="w-3.5 h-3.5" />
          </button>
          <button
            type="button"
            onClick={() => {
              setZoomScale(1);
              onResetCrop();
            }}
            title="Reset Crop & Tilt"
            aria-label="Reset Crop & Tilt"
            className="w-8 h-8 rounded-lg bg-slate-900 border border-slate-800 hover:bg-slate-800 text-slate-200 inline-flex items-center justify-center"
          >
            <Maximize2 className="w-3.5 h-3.5" />
          </button>
          {isPortraitGrid && (
            <button
              type="button"
              disabled={isRotating}
              onClick={() => onRotate90('left')}
              title="Portrait photo detected — tap to rotate 90°"
              className="h-8 px-2 rounded-lg bg-amber-500 text-slate-950 text-[10px] font-black whitespace-nowrap animate-pulse"
            >
              ↺ 90°
            </button>
          )}
        </div>

        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => {
              setShowLayoutMenu((v) => !v);
              setShowFineTune(false);
            }}
            title="Grid Layout"
            className={`h-8 px-2 rounded-lg border text-[10px] font-extrabold inline-flex items-center gap-1 whitespace-nowrap ${
              showLayoutMenu
                ? 'bg-emerald-600 border-emerald-500 text-white'
                : 'bg-slate-900 border-slate-800 text-emerald-300'
            }`}
          >
            <Grid3X3 className="w-3.5 h-3.5 shrink-0" />
            <span>{currentLayoutShort}</span>
          </button>
          <button
            type="button"
            onClick={cycleZoom}
            title="Zoom"
            className={`h-8 px-2 rounded-lg border text-[10px] font-mono font-extrabold inline-flex items-center gap-1 whitespace-nowrap ${
              zoomScale > 1
                ? 'bg-sky-600 border-sky-500 text-white'
                : 'bg-slate-900 border-slate-800 text-slate-200'
            }`}
          >
            <ZoomIn className="w-3.5 h-3.5 shrink-0" />
            <span>{zoomScale}×</span>
          </button>
          <button
            type="button"
            onClick={() => {
              setShowFineTune((v) => !v);
              setShowLayoutMenu(false);
            }}
            title="Fine-Tune Sliders"
            aria-label="Fine-Tune Sliders"
            className={`w-8 h-8 rounded-lg border inline-flex items-center justify-center ${
              showFineTune
                ? 'bg-rose-600 border-rose-500 text-white'
                : 'bg-slate-900 border-slate-800 text-slate-200'
            }`}
          >
            <SlidersHorizontal className="w-3.5 h-3.5" />
          </button>
        </div>
      </div>

      {/* Floating Compact Layout Selector Strip (Zero permanent space) */}
      {showLayoutMenu && (
        <div className="px-2 py-1.5 bg-slate-900/95 border-b border-slate-800 flex items-center gap-1.5 overflow-x-auto shrink-0 z-20">
          {LAYOUT_OPTIONS.map((m) => (
            <button
              key={m.id}
              type="button"
              onClick={() => {
                onLayoutChange(m.id);
                setShowLayoutMenu(false);
              }}
              className={`h-7 px-2.5 rounded-lg text-[10px] font-extrabold whitespace-nowrap shrink-0 ${
                layoutMode === m.id
                  ? 'bg-emerald-600 text-white'
                  : 'bg-slate-800 text-slate-300'
              }`}
            >
              {m.label}
            </button>
          ))}
        </div>
      )}

      {/* Maximum-Area Interactive Crop Canvas */}
      <div className="flex-1 min-h-0 overflow-auto bg-black relative flex items-center justify-center p-2">
        <div
          ref={stageRef}
          className="relative inline-block origin-center transition-transform duration-150"
          style={{
            width: zoomScale === 1 ? '100%' : `${Math.round(zoomScale * 100)}%`,
            maxWidth: zoomScale === 1 ? '100%' : 'none'
          }}
        >
          <div
            className="relative w-full origin-center"
            style={
              Math.abs(rotationDeg) > 0.05
                ? { transform: `rotate(${rotationDeg}deg)` }
                : undefined
            }
          >
            <img
              src={imageUrl}
              alt="Full-Screen ECG Precision Crop"
              draggable={false}
              className="w-full h-auto max-h-[80vh] object-contain block mx-auto pointer-events-none"
              style={zoomScale > 1 ? { maxHeight: 'none' } : undefined}
              onLoad={(e) => {
                const el = e.currentTarget;
                if (el.naturalWidth > 0 && el.naturalHeight > 0) {
                  onImageLoad({ width: el.naturalWidth, height: el.naturalHeight });
                }
              }}
            />

            {/* Interactive Touch Crop Frame */}
            <div
              onPointerDown={(e) => startDrag('move', e)}
              onPointerMove={handlePointerMove}
              onPointerUp={endDrag}
              onPointerCancel={endDrag}
              style={{
                top: `${cropTopPct}%`,
                height: `${Math.max(8, cropBottomPct - cropTopPct)}%`,
                left: `${cropLeftPct}%`,
                width: `${Math.max(12, cropRightPct - cropLeftPct)}%`,
                boxShadow: '0 0 0 9999px rgba(2, 6, 23, 0.56)',
                touchAction: 'none'
              }}
              className="absolute border-2 border-emerald-400 cursor-move"
            >
              {/* Grid Overlay */}
              <div className="pointer-events-none w-full h-full">
                {layoutMode === 'stacked_4_rows' ? (
                  <div className="w-full h-full grid grid-cols-1 grid-rows-4">
                    {['V1', 'V2', 'V3', 'Rhythm II'].map((ln) => (
                      <div
                        key={ln}
                        className="border border-amber-300/70 flex items-start justify-start p-0.5"
                      >
                        <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-amber-300">
                          {ln}
                        </span>
                      </div>
                    ))}
                  </div>
                ) : layoutMode === 'grid_6x2' || layoutMode === 'grid_6x2_rhythm' ? (
                  <div
                    className={`w-full h-full grid grid-cols-2 ${
                      layoutMode === 'grid_6x2_rhythm' ? 'grid-rows-7' : 'grid-rows-6'
                    }`}
                  >
                    {['I', 'V1', 'II', 'V2', 'III', 'V3', 'aVR', 'V4', 'aVL', 'V5', 'aVF', 'V6'].map(
                      (ln) => (
                        <div
                          key={ln}
                          className="border border-cyan-300/60 flex items-start justify-start p-0.5"
                        >
                          <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-cyan-300">
                            {ln}
                          </span>
                        </div>
                      )
                    )}
                    {layoutMode === 'grid_6x2_rhythm' && (
                      <div className="col-span-2 border border-amber-300/70 flex items-start justify-start p-0.5">
                        <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-amber-300">
                          Rhythm II
                        </span>
                      </div>
                    )}
                  </div>
                ) : layoutMode !== 'single' ? (
                  <div
                    className={`w-full h-full grid grid-cols-4 ${
                      layoutMode === 'grid_4x3_3rhythm'
                        ? 'grid-rows-6'
                        : layoutMode === 'grid_4x3_rhythm'
                          ? 'grid-rows-4'
                          : 'grid-rows-3'
                    }`}
                  >
                    {['I', 'aVR', 'V1', 'V4', 'II', 'aVL', 'V2', 'V5', 'III', 'aVF', 'V3', 'V6'].map(
                      (ln) => (
                        <div
                          key={ln}
                          className="border border-cyan-300/60 flex items-start justify-start p-0.5"
                        >
                          <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-cyan-300">
                            {ln}
                          </span>
                        </div>
                      )
                    )}
                    {layoutMode === 'grid_4x3_rhythm' && (
                      <div className="col-span-4 border border-amber-300/70 flex items-start justify-start p-0.5">
                        <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-amber-300">
                          Rhythm II
                        </span>
                      </div>
                    )}
                    {layoutMode === 'grid_4x3_3rhythm' &&
                      ['Rhythm V1', 'Rhythm II', 'Rhythm V5'].map((rl) => (
                        <div
                          key={rl}
                          className="col-span-4 border border-amber-300/70 flex items-start justify-start p-0.5"
                        >
                          <span className="px-1 rounded bg-slate-950/80 text-[8px] font-mono font-black text-amber-300">
                            {rl}
                          </span>
                        </div>
                      ))}
                  </div>
                ) : (
                  <div className="w-full h-full border border-dashed border-emerald-300/60 flex items-center justify-center">
                    <div className="w-full border-t border-emerald-300/40" />
                  </div>
                )}
              </div>

              {/* 4 Corner Handles (Large touch target) */}
              {(
                [
                  { id: 'nw', cls: '-top-3 -left-3 cursor-nwse-resize', dot: 'top-2 left-2 border-t-[3px] border-l-[3px]' },
                  { id: 'ne', cls: '-top-3 -right-3 cursor-nesw-resize', dot: 'top-2 right-2 border-t-[3px] border-r-[3px]' },
                  { id: 'sw', cls: '-bottom-3 -left-3 cursor-nesw-resize', dot: 'bottom-2 left-2 border-b-[3px] border-l-[3px]' },
                  { id: 'se', cls: '-bottom-3 -right-3 cursor-nwse-resize', dot: 'bottom-2 right-2 border-b-[3px] border-r-[3px]' }
                ] as const
              ).map((h) => (
                <div
                  key={h.id}
                  onPointerDown={(e) => startDrag(h.id, e)}
                  onPointerMove={handlePointerMove}
                  onPointerUp={endDrag}
                  onPointerCancel={endDrag}
                  style={{ touchAction: 'none' }}
                  className={`absolute w-7 h-7 ${h.cls} z-10`}
                >
                  <span className={`absolute w-3.5 h-3.5 border-emerald-300 ${h.dot}`} />
                </div>
              ))}

              {/* 4 Edge Handles */}
              <div
                onPointerDown={(e) => startDrag('n', e)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{ touchAction: 'none' }}
                className="absolute -top-2.5 left-1/2 -translate-x-1/2 w-12 h-5 flex items-center justify-center cursor-ns-resize z-10"
              >
                <span className="w-8 h-1 rounded-full bg-emerald-300 shadow" />
              </div>
              <div
                onPointerDown={(e) => startDrag('s', e)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{ touchAction: 'none' }}
                className="absolute -bottom-2.5 left-1/2 -translate-x-1/2 w-12 h-5 flex items-center justify-center cursor-ns-resize z-10"
              >
                <span className="w-8 h-1 rounded-full bg-emerald-300 shadow" />
              </div>
              <div
                onPointerDown={(e) => startDrag('w', e)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{ touchAction: 'none' }}
                className="absolute top-1/2 -translate-y-1/2 -left-2.5 w-5 h-12 flex items-center justify-center cursor-ew-resize z-10"
              >
                <span className="h-8 w-1 rounded-full bg-sky-300 shadow" />
              </div>
              <div
                onPointerDown={(e) => startDrag('e', e)}
                onPointerMove={handlePointerMove}
                onPointerUp={endDrag}
                onPointerCancel={endDrag}
                style={{ touchAction: 'none' }}
                className="absolute top-1/2 -translate-y-1/2 -right-2.5 w-5 h-12 flex items-center justify-center cursor-ew-resize z-10"
              >
                <span className="h-8 w-1 rounded-full bg-sky-300 shadow" />
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* On-Demand Floating Fine-Tune Drawer (Hidden by default) */}
      {showFineTune && (
        <div className="px-3 py-2 bg-slate-900/95 border-t border-slate-800 space-y-1.5 shrink-0 z-20">
          <div className="grid grid-cols-2 gap-x-3 gap-y-1">
            <label className="text-[10px] text-slate-300 flex items-center gap-1.5">
              <span className="w-11 shrink-0 font-mono">T {cropTopPct.toFixed(0)}%</span>
              <input
                type="range"
                min={0}
                max={85}
                step={0.5}
                value={cropTopPct}
                onChange={(e) =>
                  onCropChange({
                    top: Math.min(Number(e.target.value), cropBottomPct - 8),
                    bottom: cropBottomPct,
                    left: cropLeftPct,
                    right: cropRightPct
                  })
                }
                className="w-full accent-emerald-500 h-1.5"
              />
            </label>
            <label className="text-[10px] text-slate-300 flex items-center gap-1.5">
              <span className="w-11 shrink-0 font-mono">B {cropBottomPct.toFixed(0)}%</span>
              <input
                type="range"
                min={15}
                max={100}
                step={0.5}
                value={cropBottomPct}
                onChange={(e) =>
                  onCropChange({
                    top: cropTopPct,
                    bottom: Math.max(Number(e.target.value), cropTopPct + 8),
                    left: cropLeftPct,
                    right: cropRightPct
                  })
                }
                className="w-full accent-emerald-500 h-1.5"
              />
            </label>
            <label className="text-[10px] text-slate-300 flex items-center gap-1.5">
              <span className="w-11 shrink-0 font-mono">L {cropLeftPct.toFixed(0)}%</span>
              <input
                type="range"
                min={0}
                max={80}
                step={0.5}
                value={cropLeftPct}
                onChange={(e) =>
                  onCropChange({
                    top: cropTopPct,
                    bottom: cropBottomPct,
                    left: Math.min(Number(e.target.value), cropRightPct - 12),
                    right: cropRightPct
                  })
                }
                className="w-full accent-sky-500 h-1.5"
              />
            </label>
            <label className="text-[10px] text-slate-300 flex items-center gap-1.5">
              <span className="w-11 shrink-0 font-mono">R {cropRightPct.toFixed(0)}%</span>
              <input
                type="range"
                min={20}
                max={100}
                step={0.5}
                value={cropRightPct}
                onChange={(e) =>
                  onCropChange({
                    top: cropTopPct,
                    bottom: cropBottomPct,
                    left: cropLeftPct,
                    right: Math.max(Number(e.target.value), cropLeftPct + 12)
                  })
                }
                className="w-full accent-sky-500 h-1.5"
              />
            </label>
          </div>
          <label className="text-[10px] text-slate-300 flex items-center gap-2">
            <span className="w-16 shrink-0 font-mono">
              Tilt {rotationDeg >= 0 ? `+${rotationDeg.toFixed(1)}°` : `${rotationDeg.toFixed(1)}°`}
            </span>
            <input
              type="range"
              min={-10}
              max={10}
              step={0.5}
              value={rotationDeg}
              onChange={(e) => onRotationDegChange(Number(e.target.value))}
              className="w-full accent-rose-500 h-1.5"
            />
          </label>
        </div>
      )}

      {/* Ultra-Compact Bottom Action Bar */}
      <div className="h-12 px-2.5 border-t border-slate-800/80 bg-slate-950/95 flex items-center justify-between gap-2 shrink-0 z-20">
        <div className="flex items-center gap-1">
          <button
            type="button"
            onClick={() => onRotationDegChange(clamp(roundHalf(rotationDeg - 0.5), -10, 10))}
            className="h-7 px-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-mono font-bold text-slate-200"
            title="Tilt -0.5°"
          >
            -0.5°
          </button>
          <button
            type="button"
            onClick={() => onRotationDegChange(0)}
            className="h-7 px-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-mono font-extrabold text-rose-300 min-w-[44px]"
            title="Reset Tilt to 0°"
          >
            {rotationDeg >= 0 ? `+${rotationDeg.toFixed(1)}°` : `${rotationDeg.toFixed(1)}°`}
          </button>
          <button
            type="button"
            onClick={() => onRotationDegChange(clamp(roundHalf(rotationDeg + 0.5), -10, 10))}
            className="h-7 px-2 rounded-lg bg-slate-900 border border-slate-800 text-[10px] font-mono font-bold text-slate-200"
            title="Tilt +0.5°"
          >
            +0.5°
          </button>
        </div>

        <button
          type="button"
          onClick={onScan}
          className="h-9 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-sm whitespace-nowrap"
        >
          <Activity className="w-3.5 h-3.5" />
          <span>{layoutMode === 'single' ? 'Scan Strip' : 'Scan 12-Lead'}</span>
        </button>
      </div>
    </div>
  );
};
