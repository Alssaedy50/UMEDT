import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Ruler, Eye, EyeOff, RotateCcw, Maximize2, X, ArrowLeft, Download, Check, Monitor, FileText } from 'lucide-react';
import type { EcgGeneratedStrip, EcgLeadTrace } from '../services/ecgGeneratorService';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { getPublicExportAttributionFooter } from '../services/exportNoticeService';
import { maskSpoilerPatientInfo } from '../services/ecgGuidedCoachService';

interface EcgInteractiveViewerProps {
  strip: EcgGeneratedStrip;
  showCalipersDefault?: boolean;
  hideAutoCalcInExam?: boolean;
  showVisualClue?: boolean;
  compact?: boolean;
  timerBadge?: React.ReactNode;
  patientHeader?: string;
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
  timerBadge,
  patientHeader
}) => {
  const [calipersActive, setCalipersActive] = useState(showCalipersDefault);
  const [hideCalc, setHideCalc] = useState(hideAutoCalcInExam);
  const [hideHr, setHideHr] = useState(hideAutoCalcInExam);
  const rawPatientHeader = (patientHeader && patientHeader.trim()) || strip.patientDemographic?.label || '';
  const resolvedPatientHeader = hideHr ? maskSpoilerPatientInfo(rawPatientHeader, strip.condition?.nameEn) : rawPatientHeader;
  const [fullscreenLandscape, setFullscreenLandscape] = useState(false);
  const [focusedLead, setFocusedLead] = useState<FocusedLeadBox | null>(null);
  const [paperTheme, setPaperTheme] = useState<'hospital' | 'monitor'>('hospital');
  const [downloadingHd, setDownloadingHd] = useState(false);
  const [downloadedOk, setDownloadedOk] = useState(false);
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

  const numCols = useMemo(() => {
    if (strip.layout !== '12lead') return 1;
    const maxCol = strip.leads.reduce((mx, l) => (l.gridCol >= 0 ? Math.max(mx, l.gridCol) : mx), -1);
    return maxCol >= 0 ? maxCol + 1 : 4;
  }, [strip.layout, strip.leads]);
  const colWidthMm = (strip.widthMm - 10) / numCols;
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

  const [caliperMode, setCaliperMode] = useState<'time' | 'voltage'>('time');
  const [pinA, setPinA] = useState<number>(() => Math.min(strip.widthMm - 25, 35));
  const [pinB, setPinB] = useState<number>(() => Math.min(strip.widthMm - 10, 55));
  const [vPinA, setVPinA] = useState<number>(() => Math.max(4, strip.heightMm * 0.35));
  const [vPinB, setVPinB] = useState<number>(() => Math.min(strip.heightMm - 4, strip.heightMm * 0.35 + 10));
  const draggingPinRef = useRef<{
    pin: 'A' | 'B' | 'BAND' | 'VA' | 'VB' | 'VBAND';
    pointerId: number;
    startMm?: number;
    startA?: number;
    startB?: number;
  } | null>(null);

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
    const vStart = activeViewBox.y + Math.min(12, activeViewBox.h * 0.30);
    const vSpan = Math.min(10, activeViewBox.h * 0.28);
    setVPinA(Number(Math.max(activeViewBox.y + 2, vStart).toFixed(1)));
    setVPinB(Number(Math.min(activeViewBox.y + activeViewBox.h - 2, vStart + vSpan).toFixed(1)));
  }, [activeViewBox.x, activeViewBox.y, activeViewBox.w, activeViewBox.h, strip.seed]);

  useEffect(() => {
    setHideCalc(hideAutoCalcInExam);
    setHideHr(hideAutoCalcInExam);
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

  const clientPointToYMm = (clientX: number, clientY: number): number => {
    const svg = svgRef.current;
    if (!svg) return activeViewBox.y + 10;
    const rect = svg.getBoundingClientRect();
    let rel = 0.5;
    if (isCssRotated) {
      if (rect.width <= 0) return activeViewBox.y + 10;
      rel = (rect.right - clientX) / rect.width;
    } else {
      if (rect.height <= 0) return activeViewBox.y + 10;
      rel = (clientY - rect.top) / rect.height;
    }
    const mm = activeViewBox.y + rel * activeViewBox.h;
    return Math.max(activeViewBox.y + 1, Math.min(activeViewBox.y + activeViewBox.h - 1, mm));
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

    // 1 finger: check Digital Caliper pins & march-out band first
    if (calipersActive) {
      if (caliperMode === 'voltage') {
        const yMm = clientPointToYMm(e.clientX, e.clientY);
        const vHit = Math.max(2.5, activeViewBox.h * 0.06);
        const dVA = Math.abs(yMm - vPinA);
        const dVB = Math.abs(yMm - vPinB);
        if (Math.min(dVA, dVB) < vHit) {
          draggingPinRef.current = { pin: dVA <= dVB ? 'VA' : 'VB', pointerId: e.pointerId };
          setIsInteracting(true);
          return;
        }
        const vMin = Math.min(vPinA, vPinB);
        const vMax = Math.max(vPinA, vPinB);
        if (yMm > vMin && yMm < vMax) {
          draggingPinRef.current = { pin: 'VBAND', pointerId: e.pointerId, startMm: yMm, startA: vPinA, startB: vPinB };
          setIsInteracting(true);
          return;
        }
      } else {
        const xMm = clientPointToMm(e.clientX, e.clientY);
        const hitRadius = Math.max(4, activeViewBox.w * 0.06);
        const dA = Math.abs(xMm - pinA);
        const dB = Math.abs(xMm - pinB);
        if (Math.min(dA, dB) < hitRadius) {
          draggingPinRef.current = { pin: dA <= dB ? 'A' : 'B', pointerId: e.pointerId };
          setIsInteracting(true);
          return;
        }
        const xMin = Math.min(pinA, pinB);
        const xMax = Math.max(pinA, pinB);
        if (xMm > xMin && xMm < xMax) {
          draggingPinRef.current = { pin: 'BAND', pointerId: e.pointerId, startMm: xMm, startA: pinA, startB: pinB };
          setIsInteracting(true);
          return;
        }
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

    // Caliper drag (time pins, time march-out band, voltage pins, voltage band)
    if (draggingPinRef.current && draggingPinRef.current.pointerId === e.pointerId) {
      const drag = draggingPinRef.current;
      if (drag.pin === 'VA' || drag.pin === 'VB' || drag.pin === 'VBAND') {
        const yMm = clientPointToYMm(e.clientX, e.clientY);
        if (drag.pin === 'VA') setVPinA(Number(yMm.toFixed(1)));
        else if (drag.pin === 'VB') setVPinB(Number(yMm.toFixed(1)));
        else if (typeof drag.startMm === 'number' && typeof drag.startA === 'number' && typeof drag.startB === 'number') {
          let delta = yMm - drag.startMm;
          const minY = activeViewBox.y + 1;
          const maxY = activeViewBox.y + activeViewBox.h - 1;
          const lo = Math.min(drag.startA, drag.startB);
          const hi = Math.max(drag.startA, drag.startB);
          if (lo + delta < minY) delta = minY - lo;
          if (hi + delta > maxY) delta = maxY - hi;
          setVPinA(Number((drag.startA + delta).toFixed(1)));
          setVPinB(Number((drag.startB + delta).toFixed(1)));
        }
        return;
      }
      const xMm = clientPointToMm(e.clientX, e.clientY);
      if (drag.pin === 'A') setPinA(Number(xMm.toFixed(1)));
      else if (drag.pin === 'B') setPinB(Number(xMm.toFixed(1)));
      else if (drag.pin === 'BAND' && typeof drag.startMm === 'number' && typeof drag.startA === 'number' && typeof drag.startB === 'number') {
        let delta = xMm - drag.startMm;
        const minX = activeViewBox.x + 1;
        const maxX = activeViewBox.x + activeViewBox.w - 1;
        const lo = Math.min(drag.startA, drag.startB);
        const hi = Math.max(drag.startA, drag.startB);
        if (lo + delta < minX) delta = minX - lo;
        if (hi + delta > maxX) delta = maxX - hi;
        setPinA(Number((drag.startA + delta).toFixed(1)));
        setPinB(Number((drag.startB + delta).toFixed(1)));
      }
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
    const minX = Math.min(pinA, pinB);
    const maxX = Math.max(pinA, pinB);
    const rhythmLead =
      strip.leads.find((l) => l.leadName === 'Rhythm II' || l.gridCol === -1) ||
      strip.leads.find((l) => Array.isArray(l.rPeaksMm) && l.rPeaksMm.length > 0);
    const peaksInSpan = (rhythmLead?.rPeaksMm || []).filter((rx) => rx >= minX - 1.0 && rx <= maxX + 1.0);
    const beatsInSpan = peaksInSpan.length;
    const isMultiBeatWindow = ms > 2000 || beatsInSpan >= 3;

    let bpm = 0;
    let bpmLabel = '--';
    if (isMultiBeatWindow) {
      if (beatsInSpan >= 2) {
        const spanMm = peaksInSpan[beatsInSpan - 1] - peaksInSpan[0];
        const meanRrMs = spanMm > 1.5 ? (spanMm / (beatsInSpan - 1)) * (1000 / paperSpeed) : ms / beatsInSpan;
        bpm = meanRrMs > 0 ? Math.round(60000 / meanRrMs) : 0;
        bpmLabel = bpm > 0 ? `${beatsInSpan} R • ${bpm} bpm` : `${beatsInSpan} R`;
      } else {
        bpm = 0;
        bpmLabel = `${(ms / 1000).toFixed(1)}s window`;
      }
    } else {
      bpm = distMm > 1.5 ? Math.round((60 * paperSpeed) / distMm) : 0;
      bpmLabel = bpm > 0 ? `${bpm} bpm` : '--';
    }

    const vDistMm = Math.abs(vPinB - vPinA);
    const vMv = Number((vDistMm / 10).toFixed(2));
    return {
      distMm: Number(distMm.toFixed(1)),
      largeBoxes: Number(largeBoxes.toFixed(2)),
      ms,
      bpm,
      bpmLabel,
      beatsInSpan,
      isMultiBeatWindow,
      vDistMm: Number(vDistMm.toFixed(1)),
      vMv
    };
  }, [pinA, pinB, vPinA, vPinB, paperSpeed, strip.leads]);

  const gridIdSmall = `ecg-gs-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const gridIdLarge = `ecg-gl-${strip.seed}-${fullscreenLandscape ? 'fs' : 'in'}`;
  const pinScaleFactor = Math.max(0.35, Math.min(1, activeViewBox.w / 220));

  const isHospitalPaper = paperTheme === 'hospital';

  const handleDownloadHdPng = async () => {
    if (downloadingHd) return;
    setDownloadingHd(true);
    try {
      const headerMm = 11;
      const footerMm = 6;
      const totalW = strip.widthMm;
      const totalH = strip.heightMm + headerMm + footerMm;
      const pxPerMm = strip.layout === '12lead' ? 14 : 18; // ~3640px wide Ultra-HD 300+ DPI thermal paper
      const cw = Math.round(totalW * pxPerMm);
      const ch = Math.round(totalH * pxPerMm);
      const speedVal = strip.paperSpeedMmPerSec || 25;
      const escapeXml = (val: string) =>
        val.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
      const titleSafe = (strip.condition?.nameEn || '12-Lead ECG').replace(/[<>&"]/g, '');
      const patientNoSpoiler = resolvedPatientHeader
        .replace(/\s*\([^)]*(?:stemi|nstemi|angina|afib|flutter|block|tachy|brady|kalemia|pericarditis|ischemia|lbbb|rbbb|wpw|vtach|vfib)[^)]*\)/gi, '')
        .trim();
      const patientClean = patientNoSpoiler.replace(/\s+/g, ' ').trim();
      const patientFontSize = patientClean.length > 68 ? '2.55' : '3.0';
      const patientSafe = escapeXml(
        patientClean.length <= 96
          ? patientClean
          : `${patientClean.slice(0, 95).replace(/\s+\S*$/, '')}…`
      );
      const hrText = hideHr
        ? 'HR: --- (Exam)'
        : strip.heartRateBpm
          ? `HR: ${strip.heartRateBpm} bpm`
          : '';

      const leadRowCount = strip.leads.some((l) => l.gridCol === -1) ? Math.max(1, numRows - 1) : numRows;
      const ticksSvg = strip.layout === '12lead'
        ? Array.from({ length: Math.max(0, numCols - 1) }, (_, idx) => idx + 1).map((c) => {
            const x = 10 + c * colWidthMm;
            return Array.from({ length: leadRowCount }, (_, r) => {
              const yTop = headerMm + r * rowHeightMm + 1.2;
              return `<line x1="${x.toFixed(2)}" y1="${yTop.toFixed(2)}" x2="${x.toFixed(2)}" y2="${(yTop + 3.4).toFixed(2)}" stroke="#64748b" stroke-width="0.34" stroke-linecap="round"/>`;
            }).join('');
          }).join('')
        : '';

      const leadsSvg = strip.leads.map((lead) => {
        const lx = lead.gridCol <= 0 ? 11.5 : 10 + lead.gridCol * colWidthMm + 1.5;
        const ly = lead.gridRow * rowHeightMm + 4.3;
        return `<path d="${lead.pathD}" fill="none" stroke="#0b0f14" stroke-width="0.46" stroke-linecap="round" stroke-linejoin="round"/>` +
          `<text x="${lx.toFixed(2)}" y="${ly.toFixed(2)}" font-size="${strip.layout === '12lead' ? '3.3' : '3.2'}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="800" fill="#111827" paint-order="stroke" stroke="#fff7f5" stroke-width="1.3" stroke-linejoin="round">${lead.leadName}</text>`;
      }).join('');

      const marginDots = Array.from({ length: Math.floor(totalW / 5) + 1 }, (_, i) => {
        const x = i * 5;
        return `<line x1="${x}" y1="${headerMm}" x2="${x}" y2="${headerMm + 1.1}" stroke="#b91c1c" stroke-width="0.18"/>` +
          `<line x1="${x}" y1="${headerMm + strip.heightMm - 1.1}" x2="${x}" y2="${headerMm + strip.heightMm}" stroke="#b91c1c" stroke-width="0.18"/>`;
      }).join('');

      const svgDoc = `<?xml version="1.0" encoding="UTF-8"?>
<svg xmlns="http://www.w3.org/2000/svg" width="${cw}" height="${ch}" viewBox="0 0 ${totalW} ${totalH}">
  <defs>
    <pattern id="ecgSmall" width="1" height="1" patternUnits="userSpaceOnUse">
      <path d="M 1 0 L 0 0 0 1" fill="none" stroke="#eab0b5" stroke-width="0.13"/>
    </pattern>
    <pattern id="ecgLarge" width="5" height="5" patternUnits="userSpaceOnUse">
      <rect width="5" height="5" fill="url(#ecgSmall)"/>
      <path d="M 5 0 L 0 0 0 5" fill="none" stroke="#de6b73" stroke-width="0.24"/>
    </pattern>
  </defs>
  <rect x="0" y="0" width="${totalW}" height="${totalH}" fill="#fff7f5"/>
  <rect x="0" y="${headerMm}" width="${totalW}" height="${strip.heightMm}" fill="url(#ecgLarge)"/>
  <line x1="0" y1="${headerMm}" x2="${totalW}" y2="${headerMm}" stroke="#d95b63" stroke-width="0.3"/>
  <line x1="0" y1="${headerMm + strip.heightMm}" x2="${totalW}" y2="${headerMm + strip.heightMm}" stroke="#d95b63" stroke-width="0.3"/>
  ${marginDots}
  <text x="3" y="4.5" font-size="${patientFontSize}" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="800" fill="#111827">UMEDT CLINICAL 12-LEAD ECG${patientSafe ? `  |  ${patientSafe}` : ''}</text>
  <text x="3" y="8.4" font-size="2.5" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600" fill="#374151">${speedVal} mm/s • 10 mm/mV • 0.05–150 Hz • AC 50 Hz</text>
  <text x="${(totalW - 3).toFixed(1)}" y="4.5" text-anchor="end" font-size="2.7" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="700" fill="#111827">${hrText}</text>
  <text x="${(totalW - 3).toFixed(1)}" y="8.4" text-anchor="end" font-size="2.4" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600" fill="#4b5563">Standard Calibration: 10 mm = 1 mV  |  5 mm = ${speedVal === 50 ? '0.10' : '0.20'} s</text>
  <g transform="translate(0, ${headerMm})">
    ${leadsSvg}
  </g>
  ${ticksSvg}
  <text x="3" y="${(totalH - 2.0).toFixed(1)}" font-size="2.2" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600" fill="#4b5563">${escapeXml(getPublicExportAttributionFooter())} • ${speedVal} mm/s • 10 mm/mV • 300 DPI</text>
  <text x="${(totalW - 3).toFixed(1)}" y="${(totalH - 2.0).toFixed(1)}" text-anchor="end" font-size="2.2" font-family="ui-monospace, SFMono-Regular, Menlo, monospace" font-weight="600" fill="#4b5563">${strip.layout === '12lead' ? '4x3 + Rhythm II' : 'Lead II Rhythm Strip'}</text>
</svg>`;

      const svgBlob = new Blob([svgDoc], { type: 'image/svg+xml;charset=utf-8' });
      const svgUrl = URL.createObjectURL(svgBlob);
      const img = new Image();
      await new Promise<void>((resolve, reject) => {
        img.onload = () => resolve();
        img.onerror = (err) => reject(err);
        img.src = svgUrl;
      });
      const canvas = document.createElement('canvas');
      canvas.width = cw;
      canvas.height = ch;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D unavailable');
      ctx.fillStyle = '#fff7f5';
      ctx.fillRect(0, 0, cw, ch);
      ctx.drawImage(img, 0, 0, cw, ch);
      URL.revokeObjectURL(svgUrl);

      const pngBlob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((b) => resolve(b), 'image/png')
      );
      if (!pngBlob) throw new Error('PNG export failed');
      const pngBytes = new Uint8Array(await pngBlob.arrayBuffer());
      const slug = titleSafe.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 32) || 'ecg';
      await prepareAndDownloadFile({
        filename: `UMEDT-ECG-${slug}-HD.png`,
        content: pngBytes,
        mime: 'image/png'
      });
      setDownloadedOk(true);
      setTimeout(() => setDownloadedOk(false), 2200);
    } catch {
      // ignore export failure silently
    } finally {
      setDownloadingHd(false);
    }
  };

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
                stroke={isHospitalPaper ? '#f3b8bc' : '#4c0519'}
                strokeWidth="0.11"
              />
            </pattern>
            <pattern id={gridIdLarge} width="5" height="5" patternUnits="userSpaceOnUse">
              <rect width="5" height="5" fill={`url(#${gridIdSmall})`} />
              <path
                d="M 5 0 L 0 0 0 5"
                fill="none"
                stroke={isHospitalPaper ? '#de6b73' : '#881337'}
                strokeWidth="0.24"
              />
            </pattern>
          </defs>

          {/* Authentic Thermal Paper Base + 1mm/5mm Clinical Grid */}
          <rect x="0" y="0" width={strip.widthMm} height={strip.heightMm} fill={isHospitalPaper ? '#fff7f5' : '#120b0d'} />
          <rect x="0" y="0" width={strip.widthMm} height={strip.heightMm} fill={`url(#${gridIdLarge})`} />

          {/* Authentic GE/Philips Column Transition Ticks & Rhythm Divider */}
          {strip.layout === '12lead' && (
            <g>
              {Array.from({ length: Math.max(0, numCols - 1) }, (_, idx) => idx + 1).map((c) => {
                const x = 10 + c * colWidthMm;
                const leadRowCount = strip.leads.some((l) => l.gridCol === -1) ? Math.max(1, numRows - 1) : numRows;
                return (
                  <g key={`col-${c}`}>
                    {Array.from({ length: leadRowCount }, (_, r) => {
                      const yTop = r * rowHeightMm + 1.2;
                      return (
                        <line
                          key={`tick-${c}-${r}`}
                          x1={x}
                          y1={yTop}
                          x2={x}
                          y2={yTop + 3.4}
                          stroke={isHospitalPaper ? '#64748b' : '#fda4af'}
                          strokeWidth="0.34"
                          strokeLinecap="round"
                        />
                      );
                    })}
                  </g>
                );
              })}
              {numRows >= 4 && (
                <line
                  x1={0}
                  y1={rowHeightMm * 3}
                  x2={strip.widthMm}
                  y2={rowHeightMm * 3}
                  stroke={isHospitalPaper ? '#d95b63' : '#9f1239'}
                  strokeWidth="0.28"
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
                <path
                  d={lead.pathD}
                  fill="none"
                  stroke={isHospitalPaper ? '#0b0f14' : '#34d399'}
                  className="pointer-events-none"
                  strokeWidth={focusedLead ? '0.34' : strip.layout === '12lead' ? '0.48' : '0.46'}
                  strokeLinecap="round"
                  strokeLinejoin="round"
                />
                <text
                  x={labelX}
                  y={labelY}
                  fontSize={focusedLead ? '2.4' : strip.layout === '12lead' ? '3.3' : '3.2'}
                  fontWeight="800"
                  fill={isHospitalPaper ? '#111827' : '#fecdd3'}
                  paintOrder="stroke"
                  stroke={isHospitalPaper ? '#fff7f5' : '#120b0d'}
                  strokeWidth="1.2"
                  strokeLinejoin="round"
                  className="font-mono pointer-events-none"
                >
                  {lead.leadName}
                </text>
              </g>
            );
          })}

          {/* Interactive Digital Calipers Overlay (Time + March-out Guides OR Vertical Voltage) */}
          {calipersActive && caliperMode === 'time' && (
            <g>
              <rect
                x={Math.min(pinA, pinB)}
                y={activeViewBox.y}
                width={Math.abs(pinB - pinA)}
                height={activeViewBox.h}
                className="fill-sky-500/15"
              />
              {/* Subtle +1x / +2x march-out guide ticks for rhythm regularity checks */}
              {Math.abs(pinB - pinA) >= 3 && [1, 2].map((mult) => {
                const ghostX = Math.max(pinA, pinB) + Math.abs(pinB - pinA) * mult;
                if (ghostX >= activeViewBox.x + activeViewBox.w - 1) return null;
                return (
                  <line
                    key={`march-${mult}`}
                    x1={ghostX}
                    y1={activeViewBox.y}
                    x2={ghostX}
                    y2={activeViewBox.y + activeViewBox.h}
                    className="stroke-sky-500/45 dark:stroke-sky-400/40"
                    strokeWidth={0.45 * pinScaleFactor}
                    strokeDasharray={`${1.4 * pinScaleFactor} ${1.4 * pinScaleFactor}`}
                  />
                );
              })}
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
          {calipersActive && caliperMode === 'voltage' && (
            <g>
              <rect
                x={activeViewBox.x}
                y={Math.min(vPinA, vPinB)}
                width={activeViewBox.w}
                height={Math.abs(vPinB - vPinA)}
                className="fill-amber-500/15"
              />
              {[
                { id: 'VA', y: vPinA },
                { id: 'VB', y: vPinB }
              ].map((pin) => (
                <g key={pin.id}>
                  <line
                    x1={activeViewBox.x}
                    y1={pin.y}
                    x2={activeViewBox.x + activeViewBox.w}
                    y2={pin.y}
                    className="stroke-amber-600 dark:stroke-amber-400"
                    strokeWidth={0.65 * pinScaleFactor}
                  />
                  <circle
                    cx={activeViewBox.x + 4.2 * pinScaleFactor}
                    cy={pin.y}
                    r={2.8 * pinScaleFactor}
                    className="fill-amber-600 dark:fill-amber-400"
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
        {strip.heartRateBpm > 0 && (
          <button
            type="button"
            onClick={() => setHideHr((v) => !v)}
            title={hideHr ? 'Show HR' : 'Hide HR'}
            aria-label={hideHr ? 'Show Heart Rate' : 'Hide Heart Rate'}
            className={`h-7 px-1.5 rounded-lg flex items-center gap-1 text-[10px] font-mono font-extrabold transition-colors ${
              hideHr
                ? 'bg-amber-500/20 text-amber-700 dark:text-amber-300'
                : 'text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40'
            }`}
          >
            {hideHr ? <EyeOff className="w-3 h-3" /> : <Eye className="w-3 h-3" />}
            <span>HR</span>
          </button>
        )}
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
          onClick={handleDownloadHdPng}
          disabled={downloadingHd}
          title="Download Ultra-HD ECG Paper (PNG)"
          aria-label="Download Ultra-HD ECG Paper"
          className={`h-7 px-2 rounded-lg flex items-center gap-1 text-[10px] font-extrabold transition-colors ${
            downloadedOk
              ? 'bg-emerald-600 text-white'
              : 'text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40'
          }`}
        >
          {downloadedOk ? <Check className="w-3.5 h-3.5" /> : <Download className="w-3.5 h-3.5" />}
          <span className="hidden sm:inline">{downloadedOk ? 'Saved' : 'HD'}</span>
        </button>
        <button
          type="button"
          onClick={() => setPaperTheme((t) => (t === 'hospital' ? 'monitor' : 'hospital'))}
          title={isHospitalPaper ? 'Switch to Dark Monitor' : 'Switch to Hospital Paper'}
          aria-label="Toggle ECG Paper Theme"
          className="w-7 h-7 rounded-lg flex items-center justify-center text-rose-700 dark:text-rose-300 hover:bg-rose-200/60 dark:hover:bg-rose-900/40"
        >
          {isHospitalPaper ? <Monitor className="w-3.5 h-3.5" /> : <FileText className="w-3.5 h-3.5" />}
        </button>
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

  const clinicalHeaderBar = (resolvedPatientHeader || strip.heartRateBpm > 0) && (
    <div
      dir="ltr"
      className={`flex items-center justify-between gap-2 px-2.5 py-1 border-b text-[10px] font-mono font-bold shrink-0 ${
        isHospitalPaper
          ? 'bg-[#fff1ee] border-rose-200/80 text-slate-800'
          : 'bg-[#1a0f12] border-rose-950/70 text-rose-100'
      }`}
    >
      <span className="truncate">{resolvedPatientHeader || 'Adult 12-Lead ECG'}</span>
      <span className={`shrink-0 font-extrabold ${hideHr ? 'opacity-60' : isHospitalPaper ? 'text-rose-700' : 'text-emerald-300'}`}>
        {hideHr ? 'HR: ---' : strip.heartRateBpm > 0 ? `HR: ${strip.heartRateBpm} bpm` : ''}
      </span>
    </div>
  );

  const caliperBar = calipersActive && (
    <div
      dir="ltr"
      className="flex items-center justify-between gap-2 px-2.5 py-1 bg-slate-900/95 text-emerald-300 text-[11px] font-mono border-b border-slate-800 shrink-0"
    >
      <div className="inline-flex rounded-md bg-slate-800 p-0.5 shrink-0">
        <button
          type="button"
          onClick={() => setCaliperMode('time')}
          className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition ${
            caliperMode === 'time' ? 'bg-sky-500 text-slate-950' : 'text-slate-300'
          }`}
        >
          Time
        </button>
        <button
          type="button"
          onClick={() => setCaliperMode('voltage')}
          className={`px-1.5 py-0.5 rounded text-[9px] font-bold transition ${
            caliperMode === 'voltage' ? 'bg-amber-400 text-slate-950' : 'text-slate-300'
          }`}
        >
          mV
        </button>
      </div>
      {caliperMode === 'voltage' ? (
        <div className="flex items-center justify-center gap-2.5 flex-1">
          <span className="text-amber-300 font-extrabold">ΔY {caliperStats.vDistMm} mm</span>
          <span className="opacity-40">|</span>
          <span className="text-emerald-300 font-extrabold">{caliperStats.vMv.toFixed(2)} mV</span>
          <span className="hidden sm:inline text-[9px] text-slate-400">(10 mm/mV)</span>
        </div>
      ) : (
        <div className="flex items-center justify-center gap-2.5 flex-1">
          <span>{caliperStats.distMm} mm</span>
          <span className="opacity-40">|</span>
          <span>{caliperStats.largeBoxes} Box</span>
          {!hideCalc && (
            <>
              <span className="opacity-40">|</span>
              <span>{caliperStats.ms} ms</span>
              <span className="opacity-40">|</span>
              <span className="text-amber-300 font-extrabold">
                {caliperStats.bpmLabel}
              </span>
            </>
          )}
        </div>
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
          {clinicalHeaderBar}
          {caliperBar}
          {renderEcgSvg()}
        </div>
      </div>
    );
  }

  return (
    <div className={`rounded-2xl border overflow-hidden shadow-xs select-none ${
      isHospitalPaper
        ? 'border-rose-300/90 bg-[#fff7f5]'
        : 'border-rose-900/60 bg-[#120b0d]'
    }`}>
      {toolbar}
      {clinicalHeaderBar}
      {caliperBar}
      {renderEcgSvg()}
      {isHospitalPaper && (
        <div
          dir="ltr"
          className="flex items-center justify-between px-2.5 py-1 bg-[#fff1ee] border-t border-rose-200/80 text-[9px] font-mono font-bold text-slate-600"
        >
          <span>{paperSpeed} mm/s • 10 mm/mV • 0.05–150 Hz</span>
          <span>
            {strip.layout === '12lead'
              ? numCols === 2
                ? numRows >= 7
                  ? '12-Lead • 6×2 + Rhythm II'
                  : '12-Lead • 6×2'
                : numRows >= 4
                  ? '12-Lead • 4×3 + Rhythm II'
                  : '12-Lead • 4×3'
              : 'Lead II'}
          </span>
        </div>
      )}
    </div>
  );
};
