import { SlideOcclusionMask } from '../types/lexicon';

export interface NormalizeOcclusionOptions {
  /** Extra horizontal/vertical safety padding (in 0-100% units) applied when converting box_2d so edge letters never leak. */
  padBox2dPct?: number;
  /** Sort masks in natural reading order (top-to-bottom, left-to-right). */
  sortReadingOrder?: boolean;
}

function clamp(val: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, val));
}

function round2(val: number): number {
  return Math.round(val * 100) / 100;
}

function computeIoU(a: SlideOcclusionMask, b: SlideOcclusionMask): number {
  const x1 = Math.max(a.x, b.x);
  const y1 = Math.max(a.y, b.y);
  const x2 = Math.min(a.x + a.w, b.x + b.w);
  const y2 = Math.min(a.y + a.h, b.y + b.h);
  const interW = Math.max(0, x2 - x1);
  const interH = Math.max(0, y2 - y1);
  const interArea = interW * interH;
  if (interArea <= 0) return 0;
  const areaA = a.w * a.h;
  const areaB = b.w * b.h;
  const union = areaA + areaB - interArea;
  return union > 0 ? interArea / union : 0;
}

/**
 * Normalizes raw occlusion masks from any coordinate convention:
 *  - Gemini native `box_2d: [ymin, xmin, ymax, xmax]` (0-1000 or 0-1)
 *  - Normalized 0..1 floats (`x, y, w, h`)
 *  - 0..1000 integer boxes (`x, y, w, h`)
 *  - Standard 0..100 percentages (`x, y, w, h` or `left, top, width, height`)
 * Also validates optional `angle` (-45..45 deg) and removes near-duplicate boxes.
 */
export function normalizeOcclusionMasks(
  rawInput: unknown,
  idPrefix = 'mask',
  options?: NormalizeOcclusionOptions
): SlideOcclusionMask[] {
  if (!Array.isArray(rawInput) || rawInput.length === 0) return [];
  const padPct = typeof options?.padBox2dPct === 'number' ? Math.max(0, options.padBox2dPct) : 0.65;

  const parsed: SlideOcclusionMask[] = [];

  for (let idx = 0; idx < rawInput.length; idx += 1) {
    const item = rawInput[idx];
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;

    let x: number;
    let y: number;
    let w: number;
    let h: number;

    const rawBox2d = Array.isArray(obj.box_2d)
      ? obj.box_2d
      : Array.isArray(obj.box2d)
        ? obj.box2d
        : Array.isArray(obj.bbox)
          ? obj.bbox
          : null;

    if (rawBox2d && rawBox2d.length === 4) {
      const nums = rawBox2d.map((n) => Number(n));
      if (!nums.every((n) => Number.isFinite(n))) continue;
      let [ymin, xmin, ymax, xmax] = nums;
      const maxVal = Math.max(ymin, xmin, ymax, xmax);

      // Auto-detect scale: 0..1 floats vs 0..1000 Gemini native vs 0..100 percentages
      if (maxVal <= 1.001) {
        ymin *= 100;
        xmin *= 100;
        ymax *= 100;
        xmax *= 100;
      } else if (maxVal > 100.5) {
        ymin /= 10;
        xmin /= 10;
        ymax /= 10;
        xmax /= 10;
      }

      if (ymax < ymin) [ymin, ymax] = [ymax, ymin];
      if (xmax < xmin) [xmin, xmax] = [xmax, xmin];

      const padX = padPct;
      const padY = padPct * 0.65;
      x = clamp(xmin - padX, 0, 99);
      y = clamp(ymin - padY, 0, 99);
      const right = clamp(xmax + padX, x + 1.2, 100);
      const bottom = clamp(ymax + padY, y + 1.2, 100);
      w = right - x;
      h = bottom - y;
    } else {
      const rx = Number(obj.x ?? obj.left ?? NaN);
      const ry = Number(obj.y ?? obj.top ?? NaN);
      const rw = Number(obj.w ?? obj.width ?? NaN);
      const rh = Number(obj.h ?? obj.height ?? NaN);
      if (![rx, ry, rw, rh].every((n) => Number.isFinite(n))) continue;

      let sx = rx;
      let sy = ry;
      let sw = rw;
      let sh = rh;

      const maxVal = Math.max(sx, sy, sw, sh, sx + sw, sy + sh);
      if (maxVal <= 1.01 && sw > 0 && sh > 0) {
        // 0..1 normalized floats
        sx *= 100;
        sy *= 100;
        sw *= 100;
        sh *= 100;
      } else if (maxVal > 100.5 && maxVal <= 1050) {
        // 0..1000 scale
        sx /= 10;
        sy /= 10;
        sw /= 10;
        sh /= 10;
      }

      x = clamp(sx, 0, 99);
      y = clamp(sy, 0, 99);
      w = clamp(sw, 1, 100 - x);
      h = clamp(sh, 1, 100 - y);
    }

    if (!Number.isFinite(x) || !Number.isFinite(y) || !Number.isFinite(w) || !Number.isFinite(h)) {
      continue;
    }
    if (w < 0.8 || h < 0.8) continue;

    const rawAngle = Number(obj.angle ?? obj.rotation ?? 0);
    const angle =
      Number.isFinite(rawAngle) && Math.abs(rawAngle) >= 0.5
        ? Math.round(clamp(rawAngle, -45, 45) * 10) / 10
        : undefined;

    const labelRaw = obj.label ?? obj.text ?? obj.term ?? obj.name;
    const labelArRaw = obj.labelAr ?? obj.textAr ?? obj.arabic;
    const label = typeof labelRaw === 'string' && labelRaw.trim() ? labelRaw.trim() : undefined;
    const labelAr =
      typeof labelArRaw === 'string' && labelArRaw.trim() ? labelArRaw.trim() : undefined;

    const isTarget = obj.isTarget === true || obj.target === true || obj.highlighted === true;

    const mask: SlideOcclusionMask = {
      id: typeof obj.id === 'string' && obj.id.trim() ? obj.id.trim() : `${idPrefix}-${idx}`,
      x: round2(x),
      y: round2(y),
      w: round2(w),
      h: round2(h),
      ...(angle !== undefined ? { angle } : {}),
      ...(label ? { label } : {}),
      ...(labelAr ? { labelAr } : {}),
      ...(isTarget ? { isTarget: true } : {})
    };

    // Deduplicate overlapping identical detections (IoU >= 0.78)
    const dupIdx = parsed.findIndex((existing) => computeIoU(existing, mask) >= 0.78);
    if (dupIdx !== -1) {
      if (!parsed[dupIdx].label && mask.label) parsed[dupIdx].label = mask.label;
      if (!parsed[dupIdx].labelAr && mask.labelAr) parsed[dupIdx].labelAr = mask.labelAr;
      if (mask.isTarget) parsed[dupIdx].isTarget = true;
      continue;
    }

    parsed.push(mask);
  }

  if (options?.sortReadingOrder) {
    parsed.sort((a, b) => {
      if (Math.abs(a.y - b.y) > 4) return a.y - b.y;
      return a.x - b.x;
    });
  }

  return parsed;
}

/**
 * Normalizes medical answers in both English and Arabic:
 *  - Lowercase + strip English/Arabic punctuation
 *  - Strip Arabic diacritics (tashkeel) and tatweel
 *  - Unify Arabic Alef (أ/إ/آ/ٱ -> ا), Taa Marbuta (ة -> ه), Alef Maksura (ى -> ي), Hamza forms
 */
export function normalizeMedicalAnswerText(raw: string): string {
  return String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[\u064B-\u065F\u0670\u0640]/g, '')
    .replace(/[أإآٱ]/g, 'ا')
    .replace(/ة/g, 'ه')
    .replace(/ى/g, 'ي')
    .replace(/[.,;:!?'"()\[\]{}\-_/\\،؛؟]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function levenshteinDistance(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 2) return Math.abs(m - n);

  const prev = new Array<number>(n + 1);
  const curr = new Array<number>(n + 1);
  for (let j = 0; j <= n; j += 1) prev[j] = j;

  for (let i = 1; i <= m; i += 1) {
    curr[0] = i;
    for (let j = 1; j <= n; j += 1) {
      const cost = a.charCodeAt(i - 1) === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    for (let j = 0; j <= n; j += 1) prev[j] = curr[j];
  }
  return prev[n];
}

/**
 * Smart medical answer matching:
 *  - Exact match after bilingual normalization
 *  - Substring match when acceptable answer has >= 3 chars (e.g. user wrote extra clinical detail)
 *  - 1-character typo tolerance for medical terms >= 6 chars (strict for short abbreviations like GCA vs GPA)
 */
export function isFuzzyMedicalMatch(userRaw: string, acceptableRaw: string): boolean {
  const cleanUser = normalizeMedicalAnswerText(userRaw);
  const cleanAcc = normalizeMedicalAnswerText(acceptableRaw);
  if (!cleanUser || !cleanAcc) return false;
  if (cleanUser === cleanAcc) return true;
  if (cleanAcc.length >= 3 && cleanUser.includes(cleanAcc)) return true;
  if (cleanAcc.length >= 6 && Math.abs(cleanUser.length - cleanAcc.length) <= 1) {
    if (levenshteinDistance(cleanUser, cleanAcc) <= 1) return true;
  }
  return false;
}

export interface ResolvedSlideQuestionMeta {
  kind: 'identify' | 'conceptual';
  targetMaskIds: string[];
  targetNumbers: number[];
}

/**
 * Resolves whether an image-based question is a direct identification spotter ('identify')
 * or a conceptual/applied question ('conceptual'), and identifies which mask IDs are
 * targeted by the question — supporting both explicit metadata and backward-compatible
 * extraction from existing imported question text (e.g., "Mask 1", "#2", "المربع 1").
 */
export function resolveSlideQuestionMeta(question: {
  type?: string;
  questionEn?: string;
  questionAr?: string;
  occlusionMasks?: SlideOcclusionMask[];
  targetMaskIds?: string[];
  slideQuestionKind?: 'identify' | 'conceptual';
}): ResolvedSlideQuestionMeta {
  // Conceptual questions must NEVER highlight specific target masks or show "المطلوب"
  if (question.slideQuestionKind === 'conceptual') {
    return {
      kind: 'conceptual',
      targetMaskIds: [],
      targetNumbers: []
    };
  }
  const masks = Array.isArray(question.occlusionMasks) ? question.occlusionMasks : [];
  const maskIdSet = new Set(masks.map((m) => m.id));
  const resolvedIds: string[] = [];
  const addId = (id: string) => {
    if (maskIdSet.has(id) && !resolvedIds.includes(id)) {
      resolvedIds.push(id);
    }
  };

  // 1. Explicit targetMaskIds on question (supports mask.id OR 1-based numeric strings like "1", "#2")
  if (Array.isArray(question.targetMaskIds) && question.targetMaskIds.length > 0) {
    for (const rawRef of question.targetMaskIds) {
      const ref = String(rawRef || '').trim();
      if (!ref) continue;
      if (maskIdSet.has(ref)) {
        addId(ref);
      } else {
        const numMatch = ref.match(/(\d+)/);
        if (numMatch) {
          const idx = parseInt(numMatch[1], 10) - 1;
          if (idx >= 0 && idx < masks.length) {
            addId(masks[idx].id);
          }
        }
      }
    }
  }

  // 2. Explicit isTarget flag on individual masks
  if (resolvedIds.length === 0) {
    for (const m of masks) {
      if (m.isTarget) addId(m.id);
    }
  }

  // 3. Extract explicit mask numbers from question text (e.g. "#3 and #4", "Mask 1") and ALWAYS merge
  // when explicit targetMaskIds wasn't set, so multi-target questions (#3 & #4) highlight ALL requested masks!
  const combinedText = `${question.questionEn || ''} ${question.questionAr || ''}`;
  const hasExplicitTargetArray = Array.isArray(question.targetMaskIds) && question.targetMaskIds.length > 0;
  if (!hasExplicitTargetArray && masks.length > 0 && combinedText.trim()) {
    const textIds: string[] = [];
    const patterns = [
      /\b(?:masks?|labels?|arrows?|pins?|markers?)\s*#?\s*(\d{1,2})\b/gi,
      /(?:^|[\s(])#(\d{1,2})(?=[\s),.:;؟،]|$)/g,
      /(?:المربع|القناع|السهم|الرقم|رقم)\s*#?\s*(\d{1,2})/g
    ];
    for (const re of patterns) {
      let match: RegExpExecArray | null;
      while ((match = re.exec(combinedText)) !== null) {
        const idx = parseInt(match[1], 10) - 1;
        if (idx >= 0 && idx < masks.length) {
          const id = masks[idx].id;
          if (!textIds.includes(id)) textIds.push(id);
        }
      }
    }
    if (textIds.length > 0) {
      for (const id of textIds) addId(id);
    }
  }

  const targetNumbers = resolvedIds
    .map((id) => masks.findIndex((m) => m.id === id) + 1)
    .filter((n) => n > 0)
    .sort((a, b) => a - b);

  // Determine slide question kind
  let kind: 'identify' | 'conceptual';
  if (question.slideQuestionKind === 'identify' || question.slideQuestionKind === 'conceptual') {
    kind = question.slideQuestionKind;
  } else if (resolvedIds.length > 0) {
    kind = 'identify';
  } else if (
    /\b(?:blind\s+exam\s+mode|marked\s+as|masked\s+(?:label|structure|arrow)|identify\s+the\s+(?:two\s+)?(?:target\s+)?(?:anatomical\s+)?(?:structure|label|arrow|marked|masked|pointed|highlighted)|what\s+(?:structure|anatomical\s+structure)\s+is\s+(?:marked|labeled|indicated|masked|pointed))\b/i.test(
      combinedText
    ) ||
    /(?:حدد\s+التركيب|ما\s+المغطى|المربع\s+رقم|السهم\s+رقم)/.test(combinedText)
  ) {
    kind = 'identify';
  } else {
    kind = 'conceptual';
  }

  return {
    kind,
    targetMaskIds: kind === 'conceptual' ? [] : resolvedIds,
    targetNumbers: kind === 'conceptual' ? [] : targetNumbers
  };
}
