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

interface NativeOrientationBridge {
  setScreenOrientation?: (mode: 'landscape' | 'portrait' | 'unspecified') => void;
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
  const [viewport, setViewport] = useState(() => ({
    w: typeof window !== 'undefined' ? window.innerWidth : 390,
    h: typeof window !== 'undefined' ? window.innerHeight : 844
  }));

  // Unified zero-jitter Pointer Events zoom/pan state (no Touch+Pointer collision)
  const [scale, setScale] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [isInteracting, setIsInteracting] = useState(false);

  const containerRef = useRef<HTMLDivElement | null>(null);
  const svgRef = useRef<SVGSVGElement | null>(null);

  const activePointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStateRef = useRef<{
    startDist: number;
    startScale: number;
    startMidX: number;
    startMidY: number;
    startPanX: number;
    startPanY: number;
  } | null>(null);
  const panStateRef = useRef<{
    pointerId: number;
    startX: number;
    startY: number;
    startPanX: number;
    startPanY: number;
    moved: boolean;
  } | null>(null);
  const tapMetaRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });

  const colWidthMm = (strip.widthMm - 10) / 4;
  const numRows = useMemo(() => {
    if (strip.layout !== '12lead') return 1;
    const maxRow = strip.leads.reduce((mx, l) => Math.max(mx, l.gridRow), 0);
    return Math.max(1, maxRow + 1);
  }, [strip.layout, strip.leads]);
  const rowHeightMm = strip.layout === '12lead' ? strip.heightMm / numRows : strip.heightMm;

  const activeViewBox = useMemo(() => {
    if (focusedLead) return focusedLead;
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
  const draggingPinRef = useRef<{ pin: 'A' | 'B'; pointerId: number } | null>(null);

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
      setViewport({ w: window.innerWidth, h: window.innerHeight });
    };
    window.addEventListener('resize', onResize);
    window.addEventListener('orientationchange', onResize);
    return () => {
      window.removeEventListener('resize', onResize);
      window.removeEventListener('orientationchange', onResize);
    };
  }, []);

  // True Native Android Hardware Landscape rotation (with web screen.orientation + fixed CSS fallback)
  useEffect(() => {
    if (!fullscreenLandscape) return;
    const bridge = (window as unknown as { UMEDAndroidBridge?: NativeOrientationBridge })
      .UMEDAndroidBridge;
    const orientationApi = (
      screen as unknown as { orientation?: { lock?: (o: string) => Promise<void>; unlock?: () => void } }
    ).orientation;

    try {
      bridge?.setScreenOrientation?.('landscape');
    } catch {
      // Ignore native bridge error
    }
    try {
      orientationApi?.lock?.('landscape')?.catch(() => {});
    } catch {
      // Ignore web lock error
    }

    return () => {
      try {
        bridge?.setScreenOrientation?.('unspecified');
      } catch {
        // Ignore native unlock error
      }
      try {
        orientationApi?.unlock?.();
      } catch {
        // Ignore web unlock error
      }
    };
  }, [fullscreenLandscape]);

  useAndroidBackHandler(
    fullscreenLandscape,
    () => {
      setScale(1);
      setPan({ x: 0, y: 0 });
      setFullscreenLandscape(false);
    },
    BACK_PRIORITY.MODAL
  );

  const isPortraitViewport = viewport.h > viewport.w;
  const isCssRotated = fullscreenLandscape && isPortraitViewport;

  const clampPan = (nx: number, ny: number, targetScale: number) => {
    if (targetScale <= 1.02) return { x: 0, y: 0 };
    const el = containerRef.current;
    const cw = el?.clientWidth || (isCssRotated ? viewport.h : viewport.w);
    const ch = el?.clientHeight || (isCssRotated ? viewport.w : 220);
    const maxX = ((targetScale - 1) * cw) / 2;
    const maxY = ((targetScale - 1) * ch) / 2;
    return {
      x: Math.max(-maxX, Math.min(maxX, nx)),
      y: Math.max(-maxY, Math.min(maxY, ny))
    };
  };

  const mapDeltaToLocal = (rawDx: number, rawDy: number) => {
    // When container is rotated +90deg clockwise in CSS fallback, screen +Y maps to local +X, screen -X maps to local +Y
    if (isCssRotated) {
      return { dx: rawDy, dy: -rawDx };
    }
    return { dx: rawDx, dy: rawDy };
  };

  const clientPointToMm = (clientX: number, clientY: number): number => {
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

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    e.currentTarget.setPointerCapture(e.pointerId);
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2 fingers -> pure pinch-zoom + 2-finger pan (immediately cancels 1-finger pan/caliper/double-tap)
    if (activePointersRef.current.size === 2) {
      draggingPinRef.current = null;
      panStateRef.current = null;
      tapMetaRef.current = { time: 0, x: 0, y: 0 };
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      pinchStateRef.current = {
        startDist: Math.max(12, dist),
        startScale: scale,
        startMidX: (pts[0].x + pts[1].x) / 2,
        startMidY: (pts[0].y + pts[1].y) / 2,
        startPanX: pan.x,
        startPanY: pan.y
      };
      setIsInteracting(true);
      return;
    }

    if (activePointersRef.current.size > 2) return;

    // 1 finger: check Digital Caliper pins first
    if (calipersActive) {
      const xMm = clientPointToMm(e.clientX, e.clientY);
      const hitRadius = Math.max(4, activeViewBox.w * 0.06);
      const dA = Math.abs(xMm - pinA);
      const dB = Math.abs(xMm - pinB);
      if (Math.min(dA, dB) < hitRadius) {
        draggingPinRef.current = { pin: dA <= dB ? 'A' : 'B', pointerId: e.pointerId };
        setIsInteracting(true);
        return;
      }
    }

    // Double-tap zoom toggle (only if close in space & time)
    const now = Date.now();
    const tapDist = Math.hypot(e.clientX - tapMetaRef.current.x, e.clientY - tapMetaRef.current.y);
    if (now - tapMetaRef.current.time < 280 && tapDist < 28) {
      tapMetaRef.current = { time: 0, x: 0, y: 0 };
      panStateRef.current = null;
      if (scale > 1.05) {
        setScale(1);
        setPan({ x: 0, y: 0 });
      } else {
        setScale(2.1);
        setPan({ x: 0, y: 0 });
      }
      return;
    }
    tapMetaRef.current = { time: now, x: e.clientX, y: e.clientY };

    // Start 1-finger pan when zoomed
    if (scale > 1.05) {
      panStateRef.current = {
        pointerId: e.pointerId,
        startX: e.clientX,
        startY: e.clientY,
        startPanX: pan.x,
        startPanY: pan.y,
        moved: false
      };
      setIsInteracting(true);
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!activePointersRef.current.has(e.pointerId)) return;
    activePointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    // 2-finger pinch zoom + simultaneous midpoint pan
    if (activePointersRef.current.size === 2 && pinchStateRef.current) {
      const pts = Array.from(activePointersRef.current.values());
      const dist = Math.hypot(pts[0].x - pts[1].x, pts[0].y - pts[1].y);
      const midX = (pts[0].x + pts[1].x) / 2;
      const midY = (pts[0].y + pts[1].y) / 2;

      const ratio = dist / pinchStateRef.current.startDist;
      const nextScale = Math.max(1, Math.min(4.0, Number((pinchStateRef.current.startScale * ratio).toFixed(3))));
      const { dx, dy } = mapDeltaToLocal(
        midX - pinchStateRef.current.startMidX,
        midY - pinchStateRef.current.startMidY
      );
      setScale(nextScale);
      setPan(
        clampPan(
          pinchStateRef.current.startPanX + dx,
          pinchStateRef.current.startPanY + dy,
          nextScale
        )
      );
      return;
    }

    // Caliper drag
    if (draggingPinRef.current && draggingPinRef.current.pointerId === e.pointerId) {
      const xMm = clientPointToMm(e.clientX, e.clientY);
      if (draggingPinRef.current.pin === 'A') setPinA(Number(xMm.toFixed(1)));
      else setPinB(Number(xMm.toFixed(1)));
      return;
    }

    // 1-finger pan
    if (panStateRef.current && panStateRef.current.pointerId === e.pointerId && scale > 1.05) {
      const rawDx = e.clientX - panStateRef.current.startX;
      const rawDy = e.clientY - panStateRef.current.startY;
      if (Math.hypot(rawDx, rawDy) > 4) {
        panStateRef.current.moved = true;
      }
      const { dx, dy } = mapDeltaToLocal(rawDx, rawDy);
      setPan(
        clampPan(
          panStateRef.current.startPanX + dx,
          panStateRef.current.startPanY + dy,
          scale
        )
      );
    }
  };

  const handlePointerUpOrCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    activePointersRef.current.delete(e.pointerId);
    if (draggingPinRef.current?.pointerId === e.pointerId) {
      draggingPinRef.current = null;
    }
    if (panStateRef.current?.pointerId === e.pointerId) {
      panStateRef.current = null;
    }
    if (activePointersRef.current.size < 2) {
      pinchStateRef.current = null;
    }
    if (activePointersRef.current.size === 0) {
      setIsInteracting(false);
    }
  };

  const paperSpeed = strip.paperSpeedMmPerSec || 25;
  const caliperStats = useMemo(() => {
    const distMm = Math.abs(pinB - pinA);
    const largeBoxes = distMm / 5;
    const ms = Math.round(distMm * (1000 / paperSpeed));
    const bpm = distMm > 1.5 ? Math.round((60 * paperSpeed) / distMm) : 0;
    return {
      distMm: Number(distMm.toFixed(1)),
      largeBoxes: Number(largeBoxes.toFixed(2)),
      ms,
      bpm
    };
  }, [pinA, pinB, paperSpeed]);

  const gridIdSmall = `ecg-gs-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const gridIdLarge = `ecg-gl-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const pinScaleFactor = Math.max(0.35, Math.min(1, activeViewBox.w / 220));

  const renderEcgSvg = () => (
    <div
      ref={containerRef}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={handlePointerUpOrCancel}
      onPointerCancel={handlePointerUpOrCancel}
      className={`relative w-full overflow-hidden touch-none flex items-center justify-center ${
        fullscreenLandscape ? 'flex-1 min-h-0 h-full' : ''
      }`}
    >
      <div
        className={`w-full ${fullscreenLandscape ? 'h-full flex items-center justify-center' : ''}`}
        style={{
          transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${scale})`,
          transformOrigin: 'center center',
          transition: isInteracting ? 'none' : 'transform 140ms ease-out',
          willChange: 'transform'
        }}
      >
        <svg
          ref={svgRef}
          viewBox={`${activeViewBox.x} ${activeViewBox.y} ${activeViewBox.w} ${activeViewBox.h}`}
          preserveAspectRatio="xMidYMid meet"
          className={`block select-none ${
            fullscreenLandscape ? 'w-full h-full' : 'w-full h-auto'
          } ${scale > 1.05 ? 'cursor-grab active:cursor-grabbing' : ''}`}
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
                    y2={rowHeightMm * Math.min(3, numRows)}
                    className="stroke-rose-500/45"
                    strokeWidth="0.3"
                    strokeDasharray="1.5 1.2"
                  />
                );
              })}
              {numRows >= 4 && (
                <line
                  x1={0}
                  y1={rowHeightMm * 3}
                  x2={strip.widthMm}
                  y2={rowHeightMm * 3}
                  className="stroke-rose-500/55"
                  strokeWidth="0.35"
                />
              )}
            </g>
          )}

          {/* Post-Answer Visual Clue Highlight */}
          {showVisualClue && !focusedLead && (
            <rect
              x={strip.clueRangeMm[0]}
              y={strip.layout === '12lead' ? rowHeightMm * (numRows - 1) : 0}
              width={Math.max(8, strip.clueRangeMm[1] - strip.clueRangeMm[0])}
              height={rowHeightMm}
              className="fill-amber-400/20 stroke-amber-500/75"
              strokeWidth="0.35"
              strokeDasharray="1.2 0.8"
            />
          )}

          {/* All Leads & Tap-to-Focus Cells */}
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
                      if (panStateRef.current?.moved || activePointersRef.current.size > 0) return;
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
        <span className="truncate">
          {focusedLead ? `Lead ${focusedLead.leadName}` : strip.layout === '12lead' ? '12-Lead' : 'Lead II'}
        </span>
        <span className="opacity-40">•</span>
        <span>{paperSpeed}mm/s</span>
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
      <div className="fixed inset-0 z-[100] bg-[#120b0d] overflow-hidden">
        <div
          className="bg-[#fff7f7] dark:bg-[#120b0d] flex flex-col overflow-hidden"
          style={
            isCssRotated
              ? {
                  position: 'fixed',
                  top: '50%',
                  left: '50%',
                  width: `${viewport.h}px`,
                  height: `${viewport.w}px`,
                  transform: 'translate(-50%, -50%) rotate(90deg)',
                  transformOrigin: 'center center'
                }
              : {
                  position: 'fixed',
                  inset: 0,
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
