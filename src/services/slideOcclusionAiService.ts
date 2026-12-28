import { SlideOcclusionMask } from '../types/lexicon';
import {
  DEFAULT_GEMINI_MODEL,
  DEFAULT_OPENAI_BASE_URL,
  DEFAULT_OPENAI_MODEL,
  loadAiExplanationConfig
} from './termExplanationService';
import { normalizeOcclusionMasks } from '../utils/slideOcclusionUtils';
import { refineOcclusionMasksToTextInkAsync } from '../utils/slideOcclusionTightener';

export interface AiDetectSlideMasksResult {
  ok: boolean;
  masks: SlideOcclusionMask[];
  sourceLabel?: string;
  errorMessage?: string;
}

const VISION_MASK_PROMPT = [
  'You are an ultra-precise medical pathology & anatomy slide OCR + spatial bounding-box detector.',
  'Task: Detect EVERY visible text label, arrow annotation, legend callout, or diagnosis caption overlaid on this medical slide image.',
  'CRITICAL PRECISION RULES:',
  '1. Return ONLY a valid JSON array with NO markdown fences and NO extra commentary.',
  '2. Format each detected text label as:',
  '   {"box_2d":[ymin,xmin,ymax,xmax],"label":"exact English text","labelAr":"الترجمة الطبية العربية الدقيقة","angle":0}',
  '3. Use normalized integer coordinates on a 0 to 1000 scale: ymin, xmin, ymax, xmax.',
  '4. TIGHT-FIT TEXT INK ONLY: Hug the exact outer ink pixels of the printed characters with almost zero empty tissue margin around the text — NEVER inflate a box into surrounding histology/anatomy tissue.',
  '5. NEVER place a box on empty tissue, stained cells, blank background, arrow shafts, arrow tips, or areas without readable printed text — cover ONLY actual printed words/letters!',
  '6. NEVER merge two separate labels into one wide box. If a single label wraps tightly onto 2 lines directly stacked, cover that tight text block only.',
  '7. DIAGONAL / TILTED TEXT: If a text label is rotated/diagonal (e.g., tilted -35 deg along a vessel wall), DO NOT return a huge axis-aligned square! Instead return the tight rotated strip dimensions using {"x":0-100,"y":0-100,"w":text_length_pct,"h":line_height_pct,"angle":-35,"label":"...","labelAr":"..."} so only the thin rotated text strip is covered.',
  '8. Ignore tiny photographer/copyright watermarks in extreme corners unless they state the diagnosis.',
  '9. If there are NO text labels on the slide, return [].'
].join('\n');

async function imageSrcToVisionBase64Async(
  imageSrc: string
): Promise<{ mimeType: string; base64: string }> {
  // Fast path: already a data URL — keep under ~1600px ONLY for the temporary AI vision API payload
  // (never mutates the stored original full-resolution slide image!).
  const fetchBlob = async (): Promise<Blob> => {
    const res = await fetch(imageSrc);
    if (!res.ok) throw new Error(`Failed to read slide image (${res.status})`);
    return res.blob();
  };

  if (typeof document !== 'undefined' && typeof Image !== 'undefined') {
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.crossOrigin = 'anonymous';
        el.onload = () => resolve(el);
        el.onerror = () => reject(new Error('Image decode failed'));
        el.src = imageSrc;
      });
      const maxDim = 1600;
      const w = img.naturalWidth || img.width;
      const h = img.naturalHeight || img.height;
      if (w > 0 && h > 0) {
        const scale = Math.min(1, maxDim / Math.max(w, h));
        const cw = Math.max(1, Math.round(w * scale));
        const ch = Math.max(1, Math.round(h * scale));
        const canvas = document.createElement('canvas');
        canvas.width = cw;
        canvas.height = ch;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, cw, ch);
          const dataUrl = canvas.toDataURL('image/jpeg', 0.92);
          const comma = dataUrl.indexOf(',');
          if (comma !== -1) {
            return { mimeType: 'image/jpeg', base64: dataUrl.slice(comma + 1) };
          }
        }
      }
    } catch {
      // Fall through to raw data URL / blob extraction
    }
  }

  if (imageSrc.startsWith('data:')) {
    const match = /^data:([^;,]+);base64,(.+)$/i.exec(imageSrc);
    if (match) {
      return { mimeType: match[1] || 'image/jpeg', base64: match[2] };
    }
  }

  const blob = await fetchBlob();
  const base64 = await new Promise<string>((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const s = String(reader.result || '');
      const comma = s.indexOf(',');
      resolve(comma !== -1 ? s.slice(comma + 1) : s);
    };
    reader.onerror = () => reject(new Error('FileReader failed'));
    reader.readAsDataURL(blob);
  });
  return { mimeType: blob.type || 'image/jpeg', base64 };
}

function extractJsonArrayFromAiText(rawText: string): unknown[] {
  const cleaned = String(rawText || '')
    .trim()
    .replace(/^```(?:json)?\s*/i, '')
    .replace(/```\s*$/i, '')
    .trim();

  try {
    const parsed = JSON.parse(cleaned);
    if (Array.isArray(parsed)) return parsed;
    if (parsed && typeof parsed === 'object') {
      const obj = parsed as Record<string, unknown>;
      if (Array.isArray(obj.masks)) return obj.masks;
      if (Array.isArray(obj.occlusionMasks)) return obj.occlusionMasks;
      if (Array.isArray(obj.labels)) return obj.labels;
    }
  } catch {
    // Try extracting the outermost JSON array
    const start = cleaned.indexOf('[');
    const end = cleaned.lastIndexOf(']');
    if (start !== -1 && end > start) {
      const slice = cleaned.slice(start, end + 1);
      const parsed = JSON.parse(slice);
      if (Array.isArray(parsed)) return parsed;
    }
  }
  return [];
}

/**
 * Automatically detects arrow/diagram text labels on a medical slide using the user's configured
 * AI Vision provider (prefers Gemini 2.5 Flash native box_2d 0-1000 grounding, with OpenAI-compatible Vision fallback).
 */
export async function detectSlideOcclusionMasksWithAiAsync(
  imageSrc: string
): Promise<AiDetectSlideMasksResult> {
  if (!imageSrc) {
    return { ok: false, masks: [], errorMessage: 'لا توجد صورة سلايد صالحة للتحليل.' };
  }

  const cfg = loadAiExplanationConfig();
  const geminiProfile = cfg.profiles?.gemini;
  const activeProfile = cfg.profiles?.[cfg.activeProfile];

  // Prefer Gemini if configured (best native box_2d spatial grounding), else active profile
  const useGemini =
    (cfg.provider === 'gemini' && Boolean(cfg.apiKey?.trim())) ||
    Boolean(geminiProfile?.apiKey?.trim());

  const apiKey = useGemini
    ? (geminiProfile?.apiKey || cfg.apiKey || '').trim()
    : (activeProfile?.apiKey || cfg.apiKey || '').trim();

  if (!apiKey) {
    return {
      ok: false,
      masks: [],
      errorMessage:
        'الرجاء إضافة مفتاح Gemini API (أو مزوّد ذكاء اصطناعي يدعم الصور) من الإعدادات → AI Explanations لتفعيل الكشف التلقائي.'
    };
  }

  let payload: { mimeType: string; base64: string };
  try {
    payload = await imageSrcToVisionBase64Async(imageSrc);
  } catch (err) {
    return {
      ok: false,
      masks: [],
      errorMessage:
        err instanceof Error
          ? `تعذّر تجهيز الصورة للتحليل: ${err.message}`
          : 'تعذّر قراءة الصورة للتحليل.'
    };
  }

  try {
    if (useGemini) {
      const model = (geminiProfile?.model || cfg.model || DEFAULT_GEMINI_MODEL).trim();
      const endpoint = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(
        model
      )}:generateContent?key=${encodeURIComponent(apiKey)}`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          contents: [
            {
              role: 'user',
              parts: [
                { text: VISION_MASK_PROMPT },
                {
                  inline_data: {
                    mime_type: payload.mimeType,
                    data: payload.base64
                  }
                }
              ]
            }
          ],
          generationConfig: {
            temperature: 0.1,
            responseMimeType: 'application/json'
          }
        })
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          masks: [],
          errorMessage: `فشل الاتصال بـ Gemini Vision (HTTP ${res.status})${errBody ? ': ' + errBody.slice(0, 120) : ''}`
        };
      }

      const data = await res.json();
      const text =
        data?.candidates?.[0]?.content?.parts
          ?.map((p: { text?: string }) => p.text || '')
          .join('\n') || '';

      const rawArr = extractJsonArrayFromAiText(text);
      const rawMasks = normalizeOcclusionMasks(rawArr, `ai-${Date.now()}`, {
        padBox2dPct: 0.25,
        sortReadingOrder: true
      });
      const refined = await refineOcclusionMasksToTextInkAsync(imageSrc, rawMasks);
      return {
        ok: true,
        masks: refined.masks,
        sourceLabel: `Gemini Vision (${model})`
      };
    } else {
      const baseUrl = (activeProfile?.baseUrl || cfg.baseUrl || DEFAULT_OPENAI_BASE_URL)
        .trim()
        .replace(/\/+$/, '');
      const model = (activeProfile?.model || cfg.model || DEFAULT_OPENAI_MODEL).trim();
      const endpoint = baseUrl.endsWith('/chat/completions')
        ? baseUrl
        : `${baseUrl}/chat/completions`;

      const res = await fetch(endpoint, {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          Authorization: `Bearer ${apiKey}`
        },
        body: JSON.stringify({
          model,
          temperature: 0.1,
          messages: [
            {
              role: 'user',
              content: [
                { type: 'text', text: VISION_MASK_PROMPT },
                {
                  type: 'image_url',
                  image_url: {
                    url: `data:${payload.mimeType};base64,${payload.base64}`
                  }
                }
              ]
            }
          ]
        })
      });

      if (!res.ok) {
        const errBody = await res.text().catch(() => '');
        return {
          ok: false,
          masks: [],
          errorMessage: `فشل الاتصال بمزوّد الرؤية (HTTP ${res.status})${errBody ? ': ' + errBody.slice(0, 120) : ''}`
        };
      }

      const data = await res.json();
      const text = data?.choices?.[0]?.message?.content || '';
      const rawArr = extractJsonArrayFromAiText(text);
      const rawMasks = normalizeOcclusionMasks(rawArr, `ai-${Date.now()}`, {
        padBox2dPct: 0.25,
        sortReadingOrder: true
      });
      const refined = await refineOcclusionMasksToTextInkAsync(imageSrc, rawMasks);
      return {
        ok: true,
        masks: refined.masks,
        sourceLabel: `AI Vision (${model})`
      };
    }
  } catch (err) {
    return {
      ok: false,
      masks: [],
      errorMessage:
        err instanceof Error
          ? `خطأ أثناء الكشف التلقائي: ${err.message}`
          : 'حدث خطأ غير متوقع أثناء الكشف التلقائي.'
    };
  }
}
