import React, { useMemo, useRef, useState } from 'react';
import { Ruler, Eye, EyeOff, RotateCcw } from 'lucide-react';
import type { EcgGeneratedStrip } from '../services/ecgGeneratorService';

interface EcgInteractiveViewerProps {
  strip: EcgGeneratedStrip;
  showCalipersDefault?: boolean;
  hideAutoCalcInExam?: boolean;
  showVisualClue?: boolean;
  compact?: boolean;
}

export const EcgInteractiveViewer: React.FC<EcgInteractiveViewerProps> = ({
  strip,
  showCalipersDefault = false,
  hideAutoCalcInExam = false,
  showVisualClue = false,
  compact = false
}) => {
  const [calipersActive, setCalipersActive] = useState(showCalipersDefault);
  const [hideCalc, setHideCalc] = useState(hideAutoCalcInExam);
  const [pinA, setPinA] = useState<number>(() => Math.min(strip.widthMm - 25, 35));
  const [pinB, setPinB] = useState<number>(() => Math.min(strip.widthMm - 10, 55));
  const [draggingPin, setDraggingPin] = useState<'A' | 'B' | null>(null);

  // Automatic 2-finger pinch zoom & double-tap zoom (no manual zoom buttons)
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastTapRef = useRef(0);
  const pinchRef = useRef<{ dist: number; startScale: number } | null>(null);
  const panDragRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  const totalHeightMm = strip.leads.length * strip.heightMmPerLead;

  const caliperStats = useMemo(() => {
    const distMm = Math.abs(pinB - pinA);
    const largeBoxes = distMm / 5;
    const ms = Math.round(distMm * 40);
    const bpm = distMm > 1.5 ? Math.round(1500 / distMm) : 0;
    return {
      distMm: Number(distMm.toFixed(1)),
      largeBoxes: Number(largeBoxes.toFixed(2)),
      ms,
      bpm
    };
  }, [pinA, pinB]);

  const clientXToMm = (clientX: number): number => {
    const svg = svgRef.current;
    if (!svg) return 35;
    const rect = svg.getBoundingClientRect();
    if (rect.width <= 0) return 35;
    const rel = (clientX - rect.left) / rect.width;
    return Math.max(10, Math.min(strip.widthMm - 2, rel * strip.widthMm));
  };

  const handlePointerDownSvg = (e: React.PointerEvent<SVGSVGElement>) => {
    if (calipersActive) {
      const xMm = clientXToMm(e.clientX);
      const dA = Math.abs(xMm - pinA);
      const dB = Math.abs(xMm - pinB);
      if (Math.min(dA, dB) < 7) {
        e.stopPropagation();
        (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
        setDraggingPin(dA <= dB ? 'A' : 'B');
        return;
      }
    }

    // Double-tap auto zoom toggle
    const now = Date.now();
    if (now - lastTapRef.current < 280) {
      lastTapRef.current = 0;
      if (scale > 1.05) {
        setScale(1);
        setPan({ x: 0, y: 0 });
      } else {
        setScale(2.1);
      }
      return;
    }
    lastTapRef.current = now;

    if (scale > 1.05) {
      panDragRef.current = { x: e.clientX, y: e.clientY, startX: pan.x, startY: pan.y };
    }
  };

  const handlePointerMoveSvg = (e: React.PointerEvent<SVGSVGElement>) => {
    if (draggingPin) {
      const xMm = clientXToMm(e.clientX);
      if (draggingPin === 'A') setPinA(Number(xMm.toFixed(1)));
      else setPinB(Number(xMm.toFixed(1)));
      return;
    }
    if (panDragRef.current && scale > 1.05) {
      const dx = e.clientX - panDragRef.current.x;
      const dy = e.clientY - panDragRef.current.y;
      const maxX = ((scale - 1) * (containerRef.current?.clientWidth || 320)) / 2;
      const maxY = ((scale - 1) * (containerRef.current?.clientHeight || 160)) / 2;
      setPan({
        x: Math.max(-maxX, Math.min(maxX, panDragRef.current.startX + dx)),
        y: Math.max(-maxY, Math.min(maxY, panDragRef.current.startY + dy))
      });
    }
  };

  const handlePointerUpSvg = () => {
    setDraggingPin(null);
    panDragRef.current = null;
  };

  const handleTouchStart = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      pinchRef.current = { dist: Math.hypot(dx, dy), startScale: scale };
    }
  };

  const handleTouchMove = (e: React.TouchEvent<HTMLDivElement>) => {
    if (e.touches.length === 2 && pinchRef.current) {
      const dx = e.touches[0].clientX - e.touches[1].clientX;
      const dy = e.touches[0].clientY - e.touches[1].clientY;
      const dist = Math.hypot(dx, dy);
      if (pinchRef.current.dist > 10) {
        const nextScale = Math.max(1, Math.min(3.5, pinchRef.current.startScale * (dist / pinchRef.current.dist)));
        setScale(Number(nextScale.toFixed(2)));
        if (nextScale <= 1.02) setPan({ x: 0, y: 0 });
      }
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const gridIdSmall = `ecg-grid-s-${strip.seed}`;
  const gridIdLarge = `ecg-grid-l-${strip.seed}`;

  return (
    <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-[#fff7f7] dark:bg-[#120b0d] overflow-hidden shadow-xs select-none">
      {/* Compact Icon-First Top Strip Bar */}
      <div className="flex items-center justify-between px-2.5 py-1.5 bg-rose-50/90 dark:bg-rose-950/40 border-b border-rose-200/70 dark:border-rose-900/40">
        <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300">
          <span>25mm/s</span>
          <span className="opacity-40">•</span>
          <span>10mm/mV</span>
          {scale > 1.05 && (
            <>
              <span className="opacity-40">•</span>
              <span>{scale.toFixed(1)}x</span>
            </>
          )}
        </div>

        <div className="flex items-center gap-1">
          {calipersActive && (
            <button
              type="button"
              onClick={() => setHideCalc((v) => !v)}
              title={hideCalc ? 'إظهار الحساب التلقائي' : 'إخفاء الحساب التلقائي (وضع اختبار)'}
              aria-label="تبديل عرض حساب الفرجار"
              className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
                hideCalc
                  ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                  : 'text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40'
              }`}
            >
              {hideCalc ? <EyeOff className="w-3.5 h-3.5" /> : <Eye className="w-3.5 h-3.5" />}
            </button>
          )}
          <button
            type="button"
            onClick={() => setCalipersActive((v) => !v)}
            title="الفرجار الرقمي لقياس المسافات"
            aria-label="الفرجار الرقمي"
            className={`w-7 h-7 rounded-lg flex items-center justify-center transition-colors ${
              calipersActive
                ? 'bg-rose-600 text-white shadow-xs'
                : 'text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40'
            }`}
          >
            <Ruler className="w-3.5 h-3.5" />
          </button>
          {scale > 1.05 && (
            <button
              type="button"
              onClick={() => {
                setScale(1);
                setPan({ x: 0, y: 0 });
              }}
              title="إعادة ضبط التكبير"
              aria-label="إعادة ضبط التكبير"
              className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40"
            >
              <RotateCcw className="w-3.5 h-3.5" />
            </button>
          )}
        </div>
      </div>

      {/* Live Caliper Readout Bar (only when calipers active) */}
      {calipersActive && (
        <div
          dir="ltr"
          className="flex items-center justify-center gap-3 px-2.5 py-1 bg-slate-900/95 text-emerald-300 text-[11px] font-mono border-b border-slate-800"
        >
          <span>{caliperStats.distMm} mm</span>
          <span className="opacity-40">|</span>
          <span>{caliperStats.largeBoxes} Box</span>
          {!hideCalc && (
            <>
              <span className="opacity-40">|</span>
              <span>{caliperStats.ms} ms</span>
              <span className="opacity-40">|</span>
              <span className="text-amber-300 font-extrabold">
                {caliperStats.bpm > 0 ? `${caliperStats.bpm} bpm` : '--'}
              </span>
            </>
          )}
        </div>
      )}

      {/* Interactive ECG Paper Viewport */}
      <div
        ref={containerRef}
        onTouchStart={handleTouchStart}
        onTouchMove={handleTouchMove}
        onTouchEnd={handleTouchEnd}
        className={`relative w-full overflow-hidden touch-none ${compact ? 'min-h-[135px]' : 'min-h-[175px]'}`}
      >
        <div
          style={{
            transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
            transformOrigin: 'center center',
            transition: draggingPin || pinchRef.current ? 'none' : 'transform 140ms ease-out'
          }}
        >
          <svg
            ref={svgRef}
            viewBox={`0 0 ${strip.widthMm} ${totalHeightMm}`}
            className="w-full h-auto block cursor-grab active:cursor-grabbing"
            onPointerDown={handlePointerDownSvg}
            onPointerMove={handlePointerMoveSvg}
            onPointerUp={handlePointerUpSvg}
            onPointerCancel={handlePointerUpSvg}
          >
            <defs>
              <pattern id={gridIdSmall} width="1" height="1" patternUnits="userSpaceOnUse">
                <path
                  d="M 1 0 L 0 0 0 1"
                  fill="none"
                  className="stroke-rose-300/55 dark:stroke-rose-900/50"
                  strokeWidth="0.08"
                />
              </pattern>
              <pattern id={gridIdLarge} width="5" height="5" patternUnits="userSpaceOnUse">
                <rect width="5" height="5" fill={`url(#${gridIdSmall})`} />
                <path
                  d="M 5 0 L 0 0 0 5"
                  fill="none"
                  className="stroke-rose-400/75 dark:stroke-rose-800/75"
                  strokeWidth="0.18"
                />
              </pattern>
            </defs>

            {/* Standard ECG Paper Grid */}
            <rect x="0" y="0" width={strip.widthMm} height={totalHeightMm} fill={`url(#${gridIdLarge})`} />

            {/* Post-Answer Visual Clue Highlight */}
            {showVisualClue && (
              <rect
                x={strip.clueRangeMm[0]}
                y={0}
                width={Math.max(8, strip.clueRangeMm[1] - strip.clueRangeMm[0])}
                height={totalHeightMm}
                className="fill-amber-400/20 stroke-amber-500/70"
                strokeWidth="0.35"
                strokeDasharray="1.2 0.8"
              />
            )}

            {/* Lead Traces */}
            {strip.leads.map((lead, idx) => {
              const yOffset = idx * strip.heightMmPerLead;
              return (
                <g key={lead.leadName} transform={`translate(0, ${yOffset})`}>
                  {idx > 0 && (
                    <line
                      x1="0"
                      y1="0"
                      x2={strip.widthMm}
                      y2="0"
                      className="stroke-rose-500/40"
                      strokeWidth="0.25"
                    />
                  )}
                  <text
                    x="11.5"
                    y="4.2"
                    fontSize="3.2"
                    fontWeight="700"
                    className="fill-slate-800/80 dark:fill-rose-200/85 font-mono"
                  >
                    {lead.leadName}
                  </text>
                  <path
                    d={lead.pathD}
                    fill="none"
                    className="stroke-slate-950 dark:stroke-emerald-300"
                    strokeWidth="0.46"
                    strokeLinecap="round"
                    strokeLinejoin="round"
                  />
                </g>
              );
            })}

            {/* Interactive Digital Calipers Overlay */}
            {calipersActive && (
              <g>
                <rect
                  x={Math.min(pinA, pinB)}
                  y={0}
                  width={Math.abs(pinB - pinA)}
                  height={totalHeightMm}
                  className="fill-sky-500/15"
                />
                {[
                  { id: 'A', x: pinA },
                  { id: 'B', x: pinB }
                ].map((pin) => (
                  <g key={pin.id}>
                    <line
                      x1={pin.x}
                      y1={0}
                      x2={pin.x}
                      y2={totalHeightMm}
                      className="stroke-sky-600 dark:stroke-sky-400"
                      strokeWidth="0.55"
                    />
                    <circle
                      cx={pin.x}
                      cy={totalHeightMm - 3.5}
                      r="2.4"
                      className="fill-sky-600 dark:fill-sky-400"
                    />
                  </g>
                ))}
              </g>
            )}
          </svg>
        </div>
      </div>
    </div>
  );
};
