import React, { useEffect, useRef, useState } from 'react';
import { Download, RotateCw, RotateCcw, X, Check } from 'lucide-react';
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

    // 1. Data URL (100% original bytes, zero quality loss)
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

    // 2. Blob URL or HTTP(S) URL: fetch raw original bytes without re-encoding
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
  const stageRef = useRef<HTMLDivElement | null>(null);
  const contentRef = useRef<HTMLDivElement | null>(null);

  // Direct mutable transform state (ZERO React re-renders during 60/120fps pinch & pan!)
  const transformRef = useRef({ scale: 1, x: 0, y: 0, rotate: 0 });
  const rafRef = useRef<number | null>(null);
  const pointersRef = useRef<Map<number, { x: number; y: number }>>(new Map());
  const pinchStartRef = useRef<{
    dist: number;
    scale: number;
    x: number;
    y: number;
    midX: number;
    midY: number;
  } | null>(null);
  const panStartRef = useRef<{ x: number; y: number; startX: number; startY: number } | null>(null);
  const lastTapRef = useRef<number>(0);

  const [isSaving, setIsSaving] = useState(false);
  const [savedOk, setSavedOk] = useState(false);

  const applyTransformNow = (withSmoothTransition = false) => {
    const el = contentRef.current;
    if (!el) return;
    const { scale, x, y, rotate } = transformRef.current;
    el.style.transition = withSmoothTransition ? 'transform 180ms cubic-bezier(0.22, 1, 0.36, 1)' : 'none';
    el.style.transform = `translate3d(${x}px, ${y}px, 0) scale(${scale}) rotate(${rotate}deg)`;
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

  useEffect(() => {
    if (!media) return;
    transformRef.current = { scale: 1, x: 0, y: 0, rotate: 0 };
    pointersRef.current.clear();
    pinchStartRef.current = null;
    panStartRef.current = null;
    setSavedOk(false);
    setIsSaving(false);
    applyTransformNow(false);

    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, [media, onClose]);

  if (!media) return null;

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

  return (
    <div
      className="fixed inset-0 z-[220] bg-black/95 flex flex-col select-none overflow-hidden"
      onClick={(e) => e.stopPropagation()}
    >
      {/* Fullscreen Smooth Gesture Stage (60/120fps direct GPU transform) */}
      <div
        ref={stageRef}
        className="flex-1 w-full h-full overflow-hidden flex items-center justify-center touch-none cursor-grab active:cursor-grabbing"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture(e.pointerId);
          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

          if (pointersRef.current.size === 2) {
            const pts = Array.from(pointersRef.current.values());
            const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            const rect = stageRef.current?.getBoundingClientRect();
            const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
            const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
            const midX = (pts[0].x + pts[1].x) / 2 - centerX;
            const midY = (pts[0].y + pts[1].y) / 2 - centerY;
            pinchStartRef.current = {
              dist,
              scale: transformRef.current.scale,
              x: transformRef.current.x,
              y: transformRef.current.y,
              midX,
              midY
            };
            panStartRef.current = null;
          } else if (pointersRef.current.size === 1) {
            const now = Date.now();
            if (now - lastTapRef.current < 270) {
              lastTapRef.current = 0;
              if (transformRef.current.scale > 1.15) {
                transformRef.current = {
                  ...transformRef.current,
                  scale: 1,
                  x: 0,
                  y: 0
                };
              } else {
                const rect = stageRef.current?.getBoundingClientRect();
                const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
                const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
                const tapX = e.clientX - centerX;
                const tapY = e.clientY - centerY;
                const targetScale = 2.6;
                transformRef.current = {
                  ...transformRef.current,
                  scale: targetScale,
                  x: -tapX * (targetScale - 1) * 0.6,
                  y: -tapY * (targetScale - 1) * 0.6
                };
              }
              applyTransformNow(true);
              panStartRef.current = null;
            } else {
              lastTapRef.current = now;
              panStartRef.current = {
                x: e.clientX,
                y: e.clientY,
                startX: transformRef.current.x,
                startY: transformRef.current.y
              };
            }
          }
        }}
        onPointerMove={(e) => {
          if (!pointersRef.current.has(e.pointerId)) return;
          pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

          if (pointersRef.current.size === 2 && pinchStartRef.current) {
            const pts = Array.from(pointersRef.current.values());
            const dist = Math.max(1, Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y));
            const ps = pinchStartRef.current;
            const rawScale = ps.scale * (dist / ps.dist);
            const nextScale = Math.min(6, Math.max(1, rawScale));
            const ratio = nextScale / ps.scale;

            const rect = stageRef.current?.getBoundingClientRect();
            const centerX = rect ? rect.left + rect.width / 2 : window.innerWidth / 2;
            const centerY = rect ? rect.top + rect.height / 2 : window.innerHeight / 2;
            const curMidX = (pts[0].x + pts[1].x) / 2 - centerX;
            const curMidY = (pts[0].y + pts[1].y) / 2 - centerY;

            // Focal-point zoom around the two fingers
            const nextX = curMidX - (ps.midX - ps.x) * ratio;
            const nextY = curMidY - (ps.midY - ps.y) * ratio;

            transformRef.current = {
              ...transformRef.current,
              scale: nextScale,
              x: nextScale <= 1.01 ? 0 : nextX,
              y: nextScale <= 1.01 ? 0 : nextY
            };
            scheduleTransform();
          } else if (pointersRef.current.size === 1 && panStartRef.current) {
            const dx = e.clientX - panStartRef.current.x;
            const dy = e.clientY - panStartRef.current.y;
            if (transformRef.current.scale > 1.02) {
              transformRef.current = {
                ...transformRef.current,
                x: panStartRef.current.startX + dx,
                y: panStartRef.current.startY + dy
              };
              scheduleTransform();
            }
          }
        }}
        onPointerUp={(e) => {
          pointersRef.current.delete(e.pointerId);
          if (pointersRef.current.size < 2) {
            pinchStartRef.current = null;
          }
          if (pointersRef.current.size === 1) {
            const remaining = Array.from(pointersRef.current.values())[0];
            panStartRef.current = {
              x: remaining.x,
              y: remaining.y,
              startX: transformRef.current.x,
              startY: transformRef.current.y
            };
          } else {
            panStartRef.current = null;
            if (transformRef.current.scale <= 1.02) {
              transformRef.current = { ...transformRef.current, scale: 1, x: 0, y: 0 };
              applyTransformNow(true);
            }
          }
        }}
        onPointerCancel={(e) => {
          pointersRef.current.delete(e.pointerId);
          pinchStartRef.current = null;
          panStartRef.current = null;
        }}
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
            willChange: 'transform'
          }}
          className="max-w-full max-h-full flex items-center justify-center"
        >
          {media.svgHtml ? (
            <div
              className="w-[94vw] max-w-[900px] bg-white rounded-xl p-2 shadow-2xl [&>svg]:w-full [&>svg]:h-auto"
              dangerouslySetInnerHTML={{ __html: media.svgHtml }}
            />
          ) : (
            <img
              src={media.src}
              alt={media.caption || 'Preview'}
              draggable={false}
              decoding="async"
              className="max-w-[100vw] max-h-[88dvh] object-contain pointer-events-none"
            />
          )}
        </div>
      </div>

      {/* Fixed Tiny Bottom Control Bar (No +/- zoom buttons, fixed small size at bottom) */}
      <div
        className="fixed bottom-4 left-1/2 -translate-x-1/2 z-[225] flex items-center gap-1.5 px-2.5 py-1.5 rounded-full bg-slate-900/90 border border-white/15 shadow-2xl"
        style={{ paddingBottom: 'max(0.375rem, env(safe-area-inset-bottom))' }}
      >
        <button
          type="button"
          disabled={isSaving}
          onClick={() => void handleSave()}
          className="h-8 w-8 rounded-full bg-white/10 hover:bg-emerald-600 text-white inline-flex items-center justify-center transition-colors disabled:opacity-50"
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
          className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition-colors"
          title="تدوير"
          aria-label="Rotate"
        >
          <RotateCw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={() => resetView(true)}
          className="h-8 w-8 rounded-full bg-white/10 hover:bg-white/20 text-white inline-flex items-center justify-center transition-colors"
          title="إعادة ضبط"
          aria-label="Reset view"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>

        <button
          type="button"
          onClick={onClose}
          className="h-8 w-8 rounded-full bg-rose-600/90 hover:bg-rose-500 text-white inline-flex items-center justify-center transition-colors"
          title="إغلاق"
          aria-label="Close"
        >
          <X className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
};
