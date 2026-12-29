import { sanitizeSvgHtml } from '../utils/svgSanitizer';
import React, { useEffect, useRef, useState } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { createPortal } from 'react-dom';
import { Download, RotateCw, RotateCcw, X, Check, Eye, EyeOff } from 'lucide-react';
import { SlideOcclusionMask } from '../types/lexicon';
import {
  base64ToUint8Array,
  prepareAndDownloadFile,
  triggerDirectHttpUrlDownload
} from '../utils/downloadHelper';

export interface SmoothLightboxMedia {
  src: string;
  svgHtml?: string;
  caption?: string;
  fileName?: string;
  occlusionMasks?: SlideOcclusionMask[];
  targetMaskIds?: string[];
  lockMasks?: boolean;
  revealedMaskIds?: string[];
  onToggleMask?: (maskId: string) => void;
  onToggleAllMasks?: () => void;
}

interface SmoothImageLightboxProps {
  media: SmoothLightboxMedia | null;
  onClose: () => void;
  showToast?: (message: string, type?: string) => void;
}

function sanitizeImageFileName(base: string, ext: string): string {
  const clean = (base || 'UMEDT_Image')
    .trim()
    .replace(/[^\w\u0600-\u06FF.-]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 64);
  const stem = clean || `UMEDT_Image_${Date.now()}`;
  return stem.toLowerCase().endsWith(`.${ext}`) ? stem : `${stem}.${ext}`;
}

export async function saveMediaImageToPhone(
  media: SmoothLightboxMedia,
  showToast?: (message: string, type?: string) => void
): Promise<boolean> {
  try {
    if (media.svgHtml && !media.src) {
      const filename = sanitizeImageFileName(media.fileName || media.caption || 'UMEDT_Diagram', 'svg');
      const res = await prepareAndDownloadFile({
        filename,
        content: media.svgHtml,
        mime: 'image/svg+xml'
      });
      showToast?.(
        res.verified ? `تم حفظ الرسم في الهاتف (${res.filename})` : res.messageAr || 'تم حفظ الرسم',
        'success'
      );
      return true;
    }

    const src = (media.src || '').trim();
    if (!src) return false;

    if (src.startsWith('data:')) {
      const commaIdx = src.indexOf(',');
      if (commaIdx > 0) {
        const header = src.slice(5, commaIdx);
        const mime = header.split(';')[0] || 'image/png';
        const ext =
          mime.includes('jpeg') || mime.includes('jpg')
            ? 'jpg'
            : mime.includes('webp')
            ? 'webp'
            : mime.includes('gif')
            ? 'gif'
            : mime.includes('svg')
            ? 'svg'
            : 'png';
        const isBase64 = header.includes(';base64');
        const payload = src.slice(commaIdx + 1);
        const content: Uint8Array | string = isBase64
          ? base64ToUint8Array(payload)
          : decodeURIComponent(payload);
        const filename = sanitizeImageFileName(
          media.fileName || media.caption || `UMEDT_Image_${Date.now()}`,
          ext
        );
        const res = await prepareAndDownloadFile({ filename, content, mime });
        showToast?.(
          res.verified ? `تم حفظ الصورة في الهاتف (${res.filename})` : res.messageAr || 'تم حفظ الصورة',
          'success'
        );
        return true;
      }
    }

    try {
      const resp = await fetch(src);
      if (resp.ok) {
        const blob = await resp.blob();
        const mime = blob.type || 'image/jpeg';
        const ext =
          mime.includes('png')
            ? 'png'
            : mime.includes('webp')
            ? 'webp'
            : mime.includes('gif')
            ? 'gif'
            : mime.includes('svg')
            ? 'svg'
            : 'jpg';
        const bytes = new Uint8Array(await blob.arrayBuffer());
        const filename = sanitizeImageFileName(
          media.fileName || media.caption || `UMEDT_Image_${Date.now()}`,
          ext
        );
        const res = await prepareAndDownloadFile({ filename, content: bytes, mime });
        showToast?.(
          res.verified ? `تم حفظ الصورة في الهاتف (${res.filename})` : res.messageAr || 'تم حفظ الصورة',
          'success'
        );
        return true;
      }
    } catch {
      // Fall back to direct URL download on Android
    }

    if (/^https?:\/\//i.test(src)) {
      const filename = sanitizeImageFileName(
        media.fileName || media.caption || `UMEDT_Image_${Date.now()}`,
        'jpg'
      );
      triggerDirectHttpUrlDownload(src, filename);
      showToast?.('بدأ تحميل الصورة إلى الهاتف', 'success');
      return true;
    }

    return false;
  } catch {
    showToast?.('تعذر حفظ الصورة حالياً', 'warning');
    return false;
  }
}

export const SmoothImageLightbox: React.FC<SmoothImageLightboxProps> = ({
  media,
  onClose,
  showToast
}) => {
  useAndroidBackHandler(Boolean(media), () => { onClose(); return true; }, BACK_PRIORITY.LIGHTBOX);

  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  const transformRef = useRef({ scale: 1, x: 0, y: 0, rotate: 0 });
  const rafRef = useRef<number | null>(null);
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    x: number;
    y: number;
    midX: number;
    midY: number;
  } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const lastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  const [isSaving, setIsSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);
  const [termBanner, setTermBanner] = useState<string | null>(null);
  const termBannerTimerRef = useRef<number | null>(null);
  const longPressTimerRef = useRef<number | null>(null);
  const tapCandidateRef = useRef<{ maskId: string; maskIdx: number; x: number; y: number; firedLong: boolean } | null>(null);
  const mediaRef = useRef(media);
  mediaRef.current = media;

  const showTermBanner = (text: string) => {
    setTermBanner(text);
    if (termBannerTimerRef.current !== null) window.clearTimeout(termBannerTimerRef.current);
    termBannerTimerRef.current = window.setTimeout(() => {
      setTermBanner(null);
      termBannerTimerRef.current = null;
    }, 2800);
  };

  const applyTransformNow = (withSmoothTransition = false) => {
    const el = contentRef.current;
    if (!el) return;
    const { scale, x, y, rotate } = transformRef.current;
    el.style.transition = withSmoothTransition
      ? 'transform 190ms cubic-bezier(0.22, 1, 0.36, 1)'
      : 'none';
    el.style.transform = `translate3d(${x.toFixed(2)}px, ${y.toFixed(2)}px, 0) scale(${scale.toFixed(4)}) rotate(${rotate}deg)`;
  };

  const scheduleTransform = () => {
    if (rafRef.current !== null) return;
    rafRef.current = window.requestAnimationFrame(() => {
      rafRef.current = null;
      applyTransformNow(false);
    });
  };

  const resetView = (smooth = true) => {
    transformRef.current = { scale: 1, x: 0, y: 0, rotate: 0 };
    applyTransformNow(smooth);
  };

  // Lock Android WebView viewport zoom while Lightbox is open so fixed bottom buttons NEVER scale!
  useEffect(() => {
    if (!media) return;
    const viewportMeta = document.querySelector('meta[name="viewport"]');
    const prevViewportContent = viewportMeta?.getAttribute('content') || '';
    if (viewportMeta) {
      viewportMeta.setAttribute(
        'content',
        'width=device-width, initial-scale=1.0, minimum-scale=1.0, maximum-scale=1.0, user-scalable=no, viewport-fit=cover'
      );
    }
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';

    transformRef.current = { scale: 1, x: 0, y: 0, rotate: 0 };
    pinchStartRef.current = null;
    panStartRef.current = null;
    setSavedOk(false);
    setIsSaving(false);
    setTermBanner(null);
    applyTransformNow(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onCloseRef.current();
    };
    window.addEventListener('keydown', onKeyDown);

    return () => {
      window.removeEventListener('keydown', onKeyDown);
      document.body.style.overflow = prevOverflow;
      if (viewportMeta && prevViewportContent) {
        viewportMeta.setAttribute('content', prevViewportContent);
      }
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      if (termBannerTimerRef.current !== null) {
        window.clearTimeout(termBannerTimerRef.current);
        termBannerTimerRef.current = null;
      }
    };
  }, [media?.src, media?.svgHtml]);

  // Native non-passive touch listeners for silky 60/120fps Android WebView pinch & pan
  useEffect(() => {
    const stage = stageRef.current;
    if (!media || !stage) return;

    let cachedBounds = { cx: window.innerWidth / 2, cy: window.innerHeight / 2, w: window.innerWidth, h: window.innerHeight };
    const refreshBounds = () => {
      const rect = stage.getBoundingClientRect();
      cachedBounds = {
        cx: rect.left + rect.width / 2,
        cy: rect.top + rect.height / 2,
        w: rect.width || window.innerWidth,
        h: rect.height || window.innerHeight
      };
    };
    refreshBounds();
    window.addEventListener('resize', refreshBounds);

    const clampPan = (nx: number, ny: number, scale: number) => {
      if (scale <= 1) return { x: 0, y: 0 };
      // Smooth continuous bounds starting from 0 at scale=1 (zero jump discontinuity!)
      const maxX = (cachedBounds.w * (scale - 1)) / 2 + Math.min(48, (scale - 1) * 48);
      const maxY = (cachedBounds.h * (scale - 1)) / 2 + Math.min(48, (scale - 1) * 48);
      return {
        x: Math.min(maxX, Math.max(-maxX, nx)),
        y: Math.min(maxY, Math.max(-maxY, ny))
      };
    };

    const stopPendingTransition = () => {
      const el = contentRef.current;
      if (el) el.style.transition = 'none';
    };

    const onTouchStart = (e: TouchEvent) => {
      e.stopPropagation();
      refreshBounds();
      stopPendingTransition();

      if (longPressTimerRef.current !== null) {
        window.clearTimeout(longPressTimerRef.current);
        longPressTimerRef.current = null;
      }
      tapCandidateRef.current = null;

      if (e.touches.length === 2) {
        e.preventDefault();
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        pinchStartRef.current = {
          dist,
          scale: transformRef.current.scale,
          x: transformRef.current.x,
          y: transformRef.current.y,
          midX: (t0.clientX + t1.clientX) / 2 - cachedBounds.cx,
          midY: (t0.clientY + t1.clientY) / 2 - cachedBounds.cy
        };
        panStartRef.current = null;
        lastTapRef.current = { time: 0, x: 0, y: 0 };
      } else if (e.touches.length === 1) {
        e.preventDefault();
        const t0 = e.touches[0];
        const hitMaskEl = (e.target as HTMLElement | null)?.closest?.('[data-lb-mask-id]') as HTMLElement | null;
        if (hitMaskEl) {
          const mId = hitMaskEl.getAttribute('data-lb-mask-id') || '';
          const mIdx = Number(hitMaskEl.getAttribute('data-lb-mask-idx') || '0');
          tapCandidateRef.current = { maskId: mId, maskIdx: mIdx, x: t0.clientX, y: t0.clientY, firedLong: false };
          longPressTimerRef.current = window.setTimeout(() => {
            if (!tapCandidateRef.current || tapCandidateRef.current.maskId !== mId) return;
            tapCandidateRef.current.firedLong = true;
            try { navigator.vibrate?.(18); } catch { /* ignore */ }
            if (mediaRef.current?.lockMasks) { showTermBanner('كشف التسميات مقفل أثناء الاختبار الرسمي'); return; }
              mediaRef.current?.onToggleMask?.(mId);
            const found = (mediaRef.current?.occlusionMasks || []).find((m) => m.id === mId);
            const labelText = found
              ? [found.label, found.labelAr].filter(Boolean).join(' — ') || `السهم #${mIdx + 1}`
              : `السهم #${mIdx + 1}`;
            showTermBanner(`#${mIdx + 1}: ${labelText}`);
          }, 450);
        }
        const now = Date.now();
        const tapDist = Math.hypot(t0.clientX - lastTapRef.current.x, t0.clientY - lastTapRef.current.y);
        if (now - lastTapRef.current.time < 280 && tapDist < 44) {
          lastTapRef.current = { time: 0, x: 0, y: 0 };
          if (transformRef.current.scale > 1.15) {
            transformRef.current = { ...transformRef.current, scale: 1, x: 0, y: 0 };
          } else {
            const targetScale = 2.5;
            const clamped = clampPan(
              -(t0.clientX - cachedBounds.cx) * (targetScale - 1) * 0.55,
              -(t0.clientY - cachedBounds.cy) * (targetScale - 1) * 0.55,
              targetScale
            );
            transformRef.current = {
              ...transformRef.current,
              scale: targetScale,
              x: clamped.x,
              y: clamped.y
            };
          }
          applyTransformNow(true);
          panStartRef.current = null;
        } else {
          lastTapRef.current = { time: now, x: t0.clientX, y: t0.clientY };
          panStartRef.current = {
            x: t0.clientX,
            y: t0.clientY,
            startX: transformRef.current.x,
            startY: transformRef.current.y
          };
        }
      }
    };

    const onTouchMove = (e: TouchEvent) => {
      e.preventDefault();
      e.stopPropagation();
      if (e.touches.length === 2 && pinchStartRef.current) {
        const t0 = e.touches[0];
        const t1 = e.touches[1];
        const dist = Math.max(10, Math.hypot(t1.clientX - t0.clientX, t1.clientY - t0.clientY));
        const ps = pinchStartRef.current;
        const rawScale = ps.scale * (dist / ps.dist);
        const nextScale = Math.min(6, Math.max(0.88, rawScale));
        const ratio = nextScale / ps.scale;
        const curMidX = (t0.clientX + t1.clientX) / 2 - cachedBounds.cx;
        const curMidY = (t0.clientY + t1.clientY) / 2 - cachedBounds.cy;
        const rawX = curMidX - (ps.midX - ps.x) * ratio;
        const rawY = curMidY - (ps.midY - ps.y) * ratio;
        const clamped = nextScale > 1 ? clampPan(rawX, rawY, nextScale) : { x: 0, y: 0 };

        transformRef.current = {
          ...transformRef.current,
          scale: nextScale,
          x: clamped.x,
          y: clamped.y
        };
        scheduleTransform();
      } else if (e.touches.length === 1 && panStartRef.current) {
        const t0 = e.touches[0];
        if (tapCandidateRef.current && Math.hypot(t0.clientX - tapCandidateRef.current.x, t0.clientY - tapCandidateRef.current.y) > 9) {
          if (longPressTimerRef.current !== null) {
            window.clearTimeout(longPressTimerRef.current);
            longPressTimerRef.current = null;
          }
          tapCandidateRef.current = null;
        }
        if (transformRef.current.scale > 1.01) {
          const clamped = clampPan(
            panStartRef.current.startX + (t0.clientX - panStartRef.current.x),
            panStartRef.current.startY + (t0.clientY - panStartRef.current.y),
            transformRef.current.scale
          );
          transformRef.current = {
            ...transformRef.current,
            x: clamped.x,
            y: clamped.y
          };
          scheduleTransform();
        }
      }
    };

    const onTouchEnd = (e: TouchEvent) => {
      e.stopPropagation();
      if (e.touches.length < 2) {
        pinchStartRef.current = null;
      }
      if (e.touches.length === 1) {
        const t0 = e.touches[0];
        panStartRef.current = {
          x: t0.clientX,
          y: t0.clientY,
          startX: transformRef.current.x,
          startY: transformRef.current.y
        };
      } else if (e.touches.length === 0) {
        if (longPressTimerRef.current !== null) {
          window.clearTimeout(longPressTimerRef.current);
          longPressTimerRef.current = null;
        }
        tapCandidateRef.current = null;
        panStartRef.current = null;
        if (transformRef.current.scale <= 1.03) {
          transformRef.current = { ...transformRef.current, scale: 1, x: 0, y: 0 };
          applyTransformNow(true);
        } else {
          const clamped = clampPan(transformRef.current.x, transformRef.current.y, transformRef.current.scale);
          if (clamped.x !== transformRef.current.x || clamped.y !== transformRef.current.y) {
            transformRef.current = { ...transformRef.current, x: clamped.x, y: clamped.y };
            applyTransformNow(true);
          }
        }
      }
    };

    stage.addEventListener('touchstart', onTouchStart, { passive: false });
    stage.addEventListener('touchmove', onTouchMove, { passive: false });
    stage.addEventListener('touchend', onTouchEnd, { passive: false });
    stage.addEventListener('touchcancel', onTouchEnd, { passive: false });

    return () => {
      window.removeEventListener('resize', refreshBounds);
      stage.removeEventListener('touchstart', onTouchStart);
      stage.removeEventListener('touchmove', onTouchMove);
      stage.removeEventListener('touchend', onTouchEnd);
      stage.removeEventListener('touchcancel', onTouchEnd);
    };
  }, [media?.src, media?.svgHtml]);

  if (!media || typeof document === 'undefined') return null;

  const handleSave = async () => {
    if (isSaving) return;
    setIsSaving(true);
    try {
      const ok = await saveMediaImageToPhone(media, showToast);
      if (ok) {
        setSavedOk(true);
        window.setTimeout(() => setSavedOk(false), 1800);
      }
    } finally {
      setIsSaving(false);
    }
  };

  return createPortal(
    <div
      className="fixed inset-0 z-[9999] bg-black/95 flex flex-col select-none overflow-hidden"
      style={{ touchAction: 'none' }}
      onClick={(e) => e.stopPropagation()}
      onDoubleClick={(e) => e.stopPropagation()}
      onTouchStart={(e) => e.stopPropagation()}
      onTouchMove={(e) => e.stopPropagation()}
      onTouchEnd={(e) => e.stopPropagation()}
    >
      {/* Fullscreen Smooth Gesture Stage */}
      <div
        ref={stageRef}
        className="flex-1 w-full h-full overflow-hidden flex items-center justify-center cursor-grab active:cursor-grabbing"
        style={{ touchAction: 'none' }}
        onWheel={(e) => {
          e.preventDefault();
          const delta = e.deltaY < 0 ? 1.18 : 0.85;
          const nextScale = Math.min(6, Math.max(1, transformRef.current.scale * delta));
          transformRef.current = {
            ...transformRef.current,
            scale: nextScale,
            x: nextScale <= 1.01 ? 0 : transformRef.current.x,
            y: nextScale <= 1.01 ? 0 : transformRef.current.y
          };
          applyTransformNow(false);
        }}
      >
        <div
          ref={contentRef}
          style={{
            transformOrigin: 'center center',
            willChange: 'transform',
            backfaceVisibility: 'hidden',
            WebkitBackfaceVisibility: 'hidden'
          }}
          className="max-w-full max-h-full flex items-center justify-center"
        >
          {media.svgHtml ? (
            <div
              className="w-[94vw] max-w-[900px] bg-white rounded-xl p-2 shadow-2xl [&>svg]:w-full [&>svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: sanitizeSvgHtml(media.svgHtml) }}
            />
          ) : (
            <div className="relative inline-block leading-none">
              <img
                src={media.src}
                alt="Slide Preview"
                draggable={false}
                decoding="async"
                className="block max-w-[100vw] max-h-[86dvh] w-auto h-auto object-contain pointer-events-none"
              />
              {(media.occlusionMasks || []).map((m, idx) => {
                const isRevealed = (media.revealedMaskIds || []).includes(m.id);
                const isTarget = Array.isArray(media.targetMaskIds) ? media.targetMaskIds.includes(m.id) : Boolean(m.isTarget);
                return (
                  <button
                    key={m.id}
                    type="button"
                    data-lb-mask-id={m.id}
                    data-lb-mask-idx={idx}
                    onClick={(e) => {
                      e.stopPropagation();
                    }}
                    onContextMenu={(e) => {
                      e.preventDefault();
                      e.stopPropagation();
                      if (media.lockMasks) {
                        showTermBanner('كشف التسميات مقفل أثناء الاختبار الرسمي');
                        return;
                      }
                      media.onToggleMask?.(m.id);
                      const labelText = [m.label, m.labelAr].filter(Boolean).join(' — ') || `السهم #${idx + 1}`;
                      showTermBanner(`#${idx + 1}: ${labelText}`);
                    }}
                    style={{
                      left: `${m.x}%`,
                      top: `${m.y}%`,
                      width: `${m.w}%`,
                      height: `${m.h}%`,
                      transform: m.angle ? `rotate(${m.angle}deg)` : undefined,
                      transformOrigin: 'center center'
                    }}
                    className={`absolute flex items-center justify-center rounded-[4px] border overflow-visible transition-all ${
                      isRevealed
                        ? isTarget
                          ? 'bg-transparent border-amber-400/80 border-dashed ring-1 ring-amber-400/40'
                          : 'bg-transparent border-emerald-400/45 border-dashed'
                        : isTarget
                          ? 'bg-slate-950 border-amber-400 ring-1 ring-amber-400/80 shadow-md z-10'
                          : 'bg-slate-950/95 border-slate-500/75 shadow-xs'
                    }`}
                  >
                    {!isRevealed && (
                      <span
                        className={`pointer-events-none inline-flex items-center justify-center min-w-[18px] h-[16px] px-1 rounded-full text-[10px] font-black leading-none shadow-md ${
                          isTarget
                            ? 'bg-amber-400 text-slate-950 border border-amber-200'
                            : 'bg-slate-800 text-slate-100 border border-slate-500/80'
                        }`}
                      >
                        {idx + 1}
                      </span>
                    )}
                  </button>
                );
              })}
            </div>
          )}
        </div>
      </div>

      {/* Long-press Term Name Notification Banner */}
      {termBanner && (
        <div
          dir="auto"
          className="fixed top-4 left-1/2 -translate-x-1/2 z-[10001] max-w-[90vw] px-3.5 py-2 rounded-2xl bg-emerald-950/95 border border-emerald-400/50 text-emerald-100 text-xs font-extrabold shadow-2xl text-center"
        >
          {termBanner}
        </div>
      )}

      {/* Fixed Tiny Bottom Control Bar (Locked Size — NEVER Scales with Image!) */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[10000] flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/90 border border-white/15 shadow-2xl"
        style={{ touchAction: 'manipulation' }}
      >
        {(media.occlusionMasks?.length || 0) > 0 && media.onToggleAllMasks && !media.lockMasks && (
          <button
            type="button"
            onClick={() => media.onToggleAllMasks?.()}
            className={`h-7 w-7 rounded-full inline-flex items-center justify-center transition-colors ${
              (media.revealedMaskIds?.length || 0) >= (media.occlusionMasks?.length || 0)
                ? 'bg-emerald-600 text-white'
                : 'bg-white/10 hover:bg-emerald-600/80 text-white'
            }`}
            title="إظهار / إخفاء كل أسماء الأسهم"
            aria-label="Toggle all arrow labels"
          >
            {(media.revealedMaskIds?.length || 0) >= (media.occlusionMasks?.length || 0) ? (
              <EyeOff className="w-3.5 h-3.5" />
            ) : (
              <Eye className="w-3.5 h-3.5" />
            )}
          </button>
        )}

        <button
          type="button"
          disabled={isSaving}
          onClick={() => void handleSave()}
          className="h-7 w-7 rounded-full bg-white/10 hover:bg-emerald-600 text-white inline-flex items-center justify-center transition-colors disabled:opacity-50"
          title="حفظ الصورة في الهاتف"
          aria-label="Save image to phone"
        >
          {savedOk ? <Check className="w-3.5 h-3.5 text-emerald-300" /> : <Download className="w-3.5 h-3.5" />}
        </button>

        <button
          type="button"
          onClick={() => {
            transformRef.current = {
              ...transformRef.current,
              rotate: (transformRef.current.rotate + 90) % 360
            };
            applyTransformNow(true);
          }}
          className="h-7 w-7 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition-colors"
          title="تدوير"
          aria-label="Rotate"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => resetView(true)}
          className="h-7 w-7 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition-colors"
          title="إعادة ضبط"
          aria-label="Reset view"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="h-7 w-7 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white inline-flex items-center justify-center transition-colors"
          title="إغلاق"
          aria-label="Close"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>,
    document.body
  );
};
