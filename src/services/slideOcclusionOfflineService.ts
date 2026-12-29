import type { SlideOcclusionMask } from '../types/lexicon';

export interface OfflineSlideMaskResult {
  ok: boolean;
  engine: 'opencv_offline' | 'web_fallback';
  masks: SlideOcclusionMask[];
  errorMessage?: string;
}

interface UmedSlideBridge {
  detectSlideTextMasksOffline?: (base64Image: string) => string;
}

/**
 * 100% Offline Slide Text-Label Auto-Mask Service powered by Native C++ OpenCV 4.10.0 on Android.
 * Requires zero internet connection and zero API key.
 */
export async function detectSlideOcclusionMasksOfflineAsync(
  imageDataUrl: string
): Promise<OfflineSlideMaskResult> {
  if (!imageDataUrl || !imageDataUrl.trim()) {
    return {
      ok: false,
      engine: 'opencv_offline',
      masks: [],
      errorMessage: 'Image source is empty.'
    };
  }

  // Yield 1 animation frame so UI spinners paint smoothly
  await new Promise<void>((resolve) => setTimeout(resolve, 20));

  try {
    const bridge = (window as unknown as { UMEDAndroidBridge?: UmedSlideBridge })
      .UMEDAndroidBridge;
    if (bridge && typeof bridge.detectSlideTextMasksOffline === 'function') {
      const raw = bridge.detectSlideTextMasksOffline(imageDataUrl);
      if (raw) {
        const parsed = JSON.parse(raw) as {
          ok?: boolean;
          engine?: string;
          error?: string;
          masks?: Array<{
            id?: string;
            x?: number;
            y?: number;
            w?: number;
            h?: number;
            angle?: number;
          }>;
        };
        if (parsed && parsed.ok && Array.isArray(parsed.masks)) {
          const stamp = Date.now();
          const masks: SlideOcclusionMask[] = parsed.masks
            .filter(
              (m) =>
                typeof m.x === 'number' &&
                typeof m.y === 'number' &&
                typeof m.w === 'number' &&
                typeof m.h === 'number'
            )
            .map((m, idx) => ({
              id: `cv-${stamp}-${idx + 1}`,
              x: Number(m.x),
              y: Number(m.y),
              w: Number(m.w),
              h: Number(m.h),
              ...(typeof m.angle === 'number' && Math.abs(m.angle) >= 1
                ? { angle: Number(m.angle) }
                : {})
            }));
          return {
            ok: true,
            engine: 'opencv_offline',
            masks
          };
        }
        return {
          ok: false,
          engine: 'opencv_offline',
          masks: [],
          errorMessage: parsed?.error || 'OpenCV could not detect text labels on this slide.'
        };
      }
    }
  } catch (err) {
    return {
      ok: false,
      engine: 'opencv_offline',
      masks: [],
      errorMessage: err instanceof Error ? err.message : 'Native OpenCV slide error'
    };
  }

  return {
    ok: false,
    engine: 'web_fallback',
    masks: [],
    errorMessage: 'Offline OpenCV slide detection is available inside the Android app.'
  };
}
