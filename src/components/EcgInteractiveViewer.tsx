import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ruler, Eye, EyeOff, RotateCcw, Maximize2, X, ArrowLeft } from 'lucide-react';
import type { EcgGeneratedStrip, EcgLeadTrace } from '../services/ecgGeneratorService';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';

interface EcgInteractiveViewerProps {
  strip: EcgGeneratedStrip;
  showCalipersDefault?: boolean;
  hideAutoCalcInExam?: boolean;
  showVisualClue?: boolean;
  compact?: boolean;
  timerBadge?: React.ReactNode;
}

interface FocusedLeadBox {
  leadName: string;
  x: number;
  y: number;
  w: number;
  h: number;
}

export const EcgInteractiveViewer: React.FC<EcgInteractiveViewerProps> = ({
  strip,
  showCalipersDefault = false,
  hideAutoCalcInExam = false,
  showVisualClue = false,
  timerBadge
}) => {
  const [calipersActive, setCalipersActive] = useState(showCalipersDefault);
  const [hideCalc, setHideCalc] = useState(hideAutoCalcInExam);
  const [fullscreenLandscape, setFullscreenLandscape] = useState(false);
  const [focusedLead, setFocusedLead] = useState<FocusedLeadBox | null>(null);
  const [isPortraitViewport, setIsPortraitViewport] = useState(() =>
    typeof window !== 'undefined' ? window.innerHeight > window.innerWidth : true
  );

  // Automatic 2-finger pinch zoom & double-tap zoom (no manual zoom buttons)
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);
  const lastTapRef = useRef(0);
  const pinchRef = useRef<{ dist: number; startScale: number } | null>(null);
  const panDragRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);

  const colWidthMm = (strip.widthMm - 10) / 4;
  const rowHeightMm = strip.layout === '12lead' ? strip.heightMm / 4 : strip.heightMm;

  const activeViewBox = useMemo(() => {
    if (focusedLead) {
      return focusedLead;
    }
    return {
      leadName: strip.layout === '12lead' ? '12-Lead' : 'Lead II',
      x: 0,
      y: 0,
      w: strip.widthMm,
      h: strip.heightMm
    };
  }, [focusedLead, strip.layout, strip.widthMm, strip.heightMm]);

  const [pinA, setPinA] = useState<number>(() => Math.min(strip.widthMm - 25, 35));
  const [pinB, setPinB] = useState<number>(() => Math.min(strip.widthMm - 10, 55));
  const [draggingPin, setDraggingPin] = useState<'A' | 'B' | null>(null);

  // Reset focus & smart caliper defaults cleanly whenever the strip or focused lead changes
  useEffect(() => {
    setFocusedLead(null);
    setScale(1);
    setPan({ x: 0, y: 0 });
  }, [strip.seed, strip.layout]);

  useEffect(() => {
    const startX = activeViewBox.x + Math.min(18, activeViewBox.w * 0.22);
    const span = Math.min(20, activeViewBox.w * 0.34);
    const clampedA = Number(Math.max(activeViewBox.x + 2, startX).toFixed(1));
    const clampedB = Number(
      Math.min(activeViewBox.x + activeViewBox.w - 2, clampedA + span).toFixed(1)
    );
    setPinA(clampedA);
    setPinB(clampedB);
  }, [activeViewBox.x, activeViewBox.w, strip.seed]);

  useEffect(() => {
    setHideCalc(hideAutoCalcInExam);
  }, [hideAutoCalcInExam]);

  useEffect(() => {
    const onResize = () => {
      setIsPortraitViewport(window.innerHeight > window.innerWidth);
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Attempt native screen orientation lock when entering Fullscreen Landscape (with seamless CSS fallback)
  useEffect(() => {
    if (!fullscreenLandscape) return;
    const orientationApi = (
      screen as unknown as { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }
    ).orientation;
    try {
      orientationApi?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Fallback to CSS rotated full-screen landscape
    }
    return () => {
      try {
        orientationApi?.unlock?.();
      } catch {
        // Ignore unlock errors
      }
    };
  }, [fullscreenLandscape]);

  useAndroidBackHandler(
    fullscreenLandscape,
    () => {
      setFullscreenLandscape(false);
    },
    BACK_PRIORITY.MODAL
  );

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

  const clientPointToMm = (clientX: number, clientY: number, isCssRotated: boolean): number => {
    const svg = svgRef.current;
    if (!svg) return activeViewBox.x + 15;
    const rect = svg.getBoundingClientRect();
    let rel = 0.5;
    if (isCssRotated) {
      if (rect.height <= 0) return activeViewBox.x + 15;
      rel = (clientY - rect.top) / rect.height;
    } else {
      if (rect.width <= 0) return activeViewBox.x + 15;
      rel = (clientX - rect.left) / rect.width;
    }
    const mm = activeViewBox.x + rel * activeViewBox.w;
    return Math.max(activeViewBox.x + 1, Math.min(activeViewBox.x + activeViewBox.w - 1, mm));
  };

  const isCssRotated = fullscreenLandscape && isPortraitViewport;

  const focusSingleLead = (lead: EcgLeadTrace) => {
    if (strip.layout !== '12lead') return;
    if (lead.gridCol === -1) {
      setFocusedLead({
        leadName: lead.leadName,
        x: 0,
        y: lead.gridRow * rowHeightMm,
        w: strip.widthMm,
        h: rowHeightMm
      });
    } else {
      const x = lead.gridCol === 0 ? 0 : 10 + lead.gridCol * colWidthMm;
      const w = lead.gridCol === 0 ? 10 + colWidthMm : colWidthMm;
      setFocusedLead({
        leadName: lead.leadName,
        x,
        y: lead.gridRow * rowHeightMm,
        w,
        h: rowHeightMm
      });
    }
    setScale(1);
    setPan({ x: 0, y: 0 });
  };

  const handlePointerDownSvg = (e: React.PointerEvent<SVGSVGElement>) => {
    if (calipersActive) {
      const xMm = clientPointToMm(e.clientX, e.clientY, isCssRotated);
      const hitRadius = Math.max(4, activeViewBox.w * 0.055);
      const dA = Math.abs(xMm - pinA);
      const dB = Math.abs(xMm - pinB);
      if (Math.min(dA, dB) < hitRadius) {
        e.stopPropagation();
        (e.currentTarget as SVGSVGElement).setPointerCapture(e.pointerId);
        setDraggingPin(dA <= dB ? 'A' : 'B');
        return;
      }
    }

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
      const xMm = clientPointToMm(e.clientX, e.clientY, isCssRotated);
      if (draggingPin === 'A') setPinA(Number(xMm.toFixed(1)));
      else setPinB(Number(xMm.toFixed(1)));
      return;
    }
    if (panDragRef.current && scale > 1.05) {
      const rawDx = e.clientX - panDragRef.current.x;
      const rawDy = e.clientY - panDragRef.current.y;
      const dx = isCssRotated ? rawDy : rawDx;
      const dy = isCssRotated ? -rawDx : rawDy;
      const maxX = ((scale - 1) * (containerRef.current?.clientWidth || 320)) / 2;
      const maxY = ((scale - 1) * (containerRef.current?.clientHeight || 180)) / 2;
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
        const nextScale = Math.max(
          1,
          Math.min(3.8, pinchRef.current.startScale * (dist / pinchRef.current.dist))
        );
        setScale(Number(nextScale.toFixed(2)));
        if (nextScale <= 1.02) setPan({ x: 0, y: 0 });
      }
    }
  };

  const handleTouchEnd = () => {
    pinchRef.current = null;
  };

  const gridIdSmall = `ecg-gs-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const gridIdLarge = `ecg-gl-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const pinScaleFactor = Math.max(0.35, Math.min(1, activeViewBox.w / 220));

  const renderEcgSvg = () => (
    <div
      ref={containerRef}
      onTouchStart={handleTouchStart}
      onTouchMove={handleTouchMove}
      onTouchEnd={handleTouchEnd}
      className={`relative w-full overflow-hidden touch-none flex items-center justify-center ${
        fullscreenLandscape ? 'flex-1 h-full' : ''
      }`}
    >
      <div
        className="w-full"
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
          transformOrigin: 'center center',
          transition: draggingPin || pinchRef.current ? 'none' : 'transform 140ms ease-out'
        }}
      >
        <svg
          ref={svgRef}
          viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
          className="w-full h-auto max-h-full block cursor-grab active:cursor-grabbing"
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
                strokeWidth="0.09"
              />
            </pattern>
            <pattern id={gridIdLarge} width="5" height="5" patternUnits="userSpaceOnUse">
              <rect width="5" height="5" fill={`url(#${gridIdSmall})`} />
              <path
                d="M 5 0 L 0 0 0 5"
                fill="none"
                className="stroke-rose-400/75 dark:stroke-rose-800/75"
                strokeWidth="0.2"
              />
            </pattern>
          </defs>

          {/* Standard 25 mm/s ECG Grid */}
          <rect x="0" y="0" width={strip.widthMm} height={strip.heightMm} fill={`url(#${gridIdLarge})`} />

          {/* 12-Lead Column & Row Separators */}
          {strip.layout === '12lead' && (
            <g>
              {[1, 2, 3].map((c) => {
                const x = 10 + c * colWidthMm;
                return (
                  <line
                    key={`col-${c}`}
                    x1={x}
                    y1={0}
                    x2={x}
                    y2={rowHeightMm * 3}
                    className="stroke-rose-500/45"
                    strokeWidth="0.3"
                    strokeDasharray="1.5 1.2"
                  />
                );
              })}
              <line
                x1={0}
                y1={rowHeightMm * 3}
                x2={strip.widthMm}
                y2={rowHeightMm * 3}
                className="stroke-rose-500/55"
                strokeWidth="0.35"
              />
            </g>
          )}

          {/* Post-Answer Visual Clue Highlight */}
          {showVisualClue && !focusedLead && (
            <rect
              x={strip.clueRangeMm[0]}
              y={strip.layout === '12lead' ? rowHeightMm * 3 : 0}
              width={Math.max(8, strip.clueRangeMm[1] - strip.clueRangeMm[0])}
              height={rowHeightMm}
              className="fill-amber-400/20 stroke-amber-500/75"
              strokeWidth="0.35"
              strokeDasharray="1.2 0.8"
            />
          )}

          {/* All Leads & Tap-to-Focus Labels */}
          {strip.leads.map((lead) => {
            const labelX = lead.gridCol <= 0 ? 11.5 : 10 + lead.gridCol * colWidthMm + 1.5;
            const labelY = lead.gridRow * rowHeightMm + 4.1;
            const cellX = lead.gridCol <= 0 ? 0 : 10 + lead.gridCol * colWidthMm;
            const cellW =
              lead.gridCol === -1
                ? strip.widthMm
                : lead.gridCol === 0
                  ? 10 + colWidthMm
                  : colWidthMm;
            const canTapFocus = strip.layout === '12lead' && !focusedLead && !calipersActive && scale <= 1.05;

            return (
              <g key={`${lead.leadName}-${lead.gridCol}-${lead.gridRow}`}>
                {canTapFocus && (
                  <rect
                    x={cellX}
                    y={lead.gridRow * rowHeightMm}
                    width={cellW}
                    height={rowHeightMm}
                    fill="transparent"
                    className="cursor-pointer hover:fill-rose-500/5"
                    onClick={(e) => {
                      e.stopPropagation();
                      focusSingleLead(lead);
                    }}
                  />
                )}
                <text
                  x={labelX}
                  y={labelY}
                  fontSize={focusedLead ? '2.4' : strip.layout === '12lead' ? '3.3' : '3.2'}
                  fontWeight="800"
                  className="fill-slate-900/90 dark:fill-rose-200/95 font-mono pointer-events-none"
                >
                  {lead.leadName}
                </text>
                <path
                  d={lead.pathD}
                  fill="none"
                  className="stroke-slate-950 dark:stroke-emerald-300 pointer-events-none"
                  strokeWidth={focusedLead ? '0.34' : strip.layout === '12lead' ? '0.5' : '0.48'}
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
                y={activeViewBox.y}
                width={Math.abs(pinB - pinA)}
                height={activeViewBox.h}
                className="fill-sky-500/15"
              />
              {[
                { id: 'A', x: pinA },
                { id: 'B', x: pinB }
              ].map((pin) => (
                <g key={pin.id}>
                  <line
                    x1={pin.x}
                    y1={activeViewBox.y}
                    x2={pin.x}
                    y2={activeViewBox.y + activeViewBox.h}
                    className="stroke-sky-600 dark:stroke-sky-400"
                    strokeWidth={0.65 * pinScaleFactor}
                  />
                  <circle
                    cx={pin.x}
                    cy={activeViewBox.y + activeViewBox.h - 3.2 * pinScaleFactor}
                    r={2.8 * pinScaleFactor}
                    className="fill-sky-600 dark:fill-sky-400"
                  />
                </g>
              ))}
            </g>
          )}
        </svg>
      </div>
    </div>
  );

  const toolbar = (
    <div className="flex items-center justify-between gap-1.5 px-2.5 py-1.5 bg-rose-50/95 dark:bg-rose-950/60 border-b border-rose-200/70 dark:border-rose-900/50 shrink-0">
      <div className="flex items-center gap-1.5 text-[10px] font-mono font-bold text-rose-700 dark:text-rose-300 min-w-0">
        {focusedLead ? (
          <button
            type="button"
            onClick={() => {
              setFocusedLead(null);
              setScale(1);
              setPan({ x: 0, y: 0 });
            }}
            className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-rose-600 text-white text-[10px] font-sans font-extrabold whitespace-nowrap"
          >
            <ArrowLeft className="w-3 h-3" />
            <span>12-Lead</span>
          </button>
        ) : null}
        <span className="truncate">{focusedLead ? `Lead ${focusedLead.leadName}` : strip.layout === '12lead' ? '12-Lead' : 'Lead II'}</span>
        <span className="opacity-40">•</span>
        <span>25mm/s</span>
        <span className="opacity-40 hidden sm:inline">•</span>
        <span className="hidden sm:inline">10mm/mV</span>
        {scale > 1.05 && (
          <>
            <span className="opacity-40">•</span>
            <span>{scale.toFixed(1)}x</span>
          </>
        )}
      </div>

      <div className="flex items-center gap-1 shrink-0">
        {timerBadge}
        {calipersActive && (
          <button
            type="button"
            onClick={() => setHideCalc((v) => !v)}
            title={hideCalc ? 'Show auto calculation' : 'Hide auto calculation (Exam Mode)'}
            aria-label="Toggle caliper calculation"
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
          title="Digital Calipers"
          aria-label="Toggle Digital Calipers"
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
            title="Reset zoom"
            aria-label="Reset zoom"
            className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40"
          >
            <RotateCcw className="w-3.5 h-3.5" />
          </button>
        )}
        <button
          type="button"
          onClick={() => {
            setScale(1);
            setPan({ x: 0, y: 0 });
            setFullscreenLandscape((v) => !v);
          }}
          title={fullscreenLandscape ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
          aria-label={fullscreenLandscape ? 'Exit Fullscreen' : 'Fullscreen Landscape'}
          className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40"
        >
          {fullscreenLandscape ? <X className="w-4 h-4" /> : <Maximize2 className="w-3.5 h-3.5" />}
        </button>
      </div>
    </div>
  );

  const caliperBar = calipersActive && (
    <div
      dir="ltr"
      className="flex items-center justify-center gap-3 px-2.5 py-1 bg-slate-900/95 text-emerald-300 text-[11px] font-mono border-b border-slate-800 shrink-0"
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
  );

  if (fullscreenLandscape) {
    return (
      <div className="fixed inset-0 z-[100] bg-[#120b0d] flex items-center justify-center overflow-hidden">
        <div
          className="bg-[#fff7f7] dark:bg-[#120b0d] flex flex-col overflow-hidden"
          style={
            isCssRotated
              ? {
                  width: '100dvh',
                  height: '100dvw',
                  transform: 'rotate(90deg)',
                  transformOrigin: 'center center'
                }
              : {
                  width: '100dvw',
                  height: '100dvh'
                }
          }
        >
          {toolbar}
          {caliperBar}
          {renderEcgSvg()}
        </div>
      </div>
    );
  }

  return (
    <div className="rounded-2xl border border-rose-200/80 dark:border-rose-900/50 bg-[#fff7f7] dark:bg-[#120b0d] overflow-hidden shadow-xs select-none">
      {toolbar}
      {caliperBar}
      {renderEcgSvg()}
    </div>
  );
};
