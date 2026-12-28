import { SlideOcclusionMask } from '../types/lexicon';

function clamp(v: number, min: number, max: number): number {
  return Math.max(min, Math.min(max, v));
}

function round2(v: number): number {
  return Math.round(v * 100) / 100;
}

export interface TightenMasksOptions {
  /** Automatically drop false-positive masks placed on empty tissue with zero printed text ink. */
  dropEmptyMasks?: boolean;
}

export interface TightenMasksResult {
  masks: SlideOcclusionMask[];
  refinedCount: number;
  rotatedCount: number;
  removedEmptyCount: number;
}

/**
 * Pure pixel-level ROI tightener for a single occlusion mask.
 * Analyzes RGBA pixels inside the coarse box to snap tightly onto printed text ink
 * (trimming empty tissue margins and auto-fitting tilted diagonal strips via PCA),
 * while preserving 100% of letter strokes and never mutating the original image.
 */
export function tightenSingleMaskFromRgba(
  mask: SlideOcclusionMask,
  rgba: Uint8ClampedArray,
  imgW: number,
  imgH: number
): { mask: SlideOcclusionMask; changed: boolean; rotated: boolean; emptyNoText: boolean } {
  if (imgW < 20 || imgH < 20) return { mask, changed: false, rotated: false, emptyNoText: false };
  // Skip masks that are already tiny or already manually rotated
  if (mask.w < 2.6 || mask.h < 2.0) return { mask, changed: false, rotated: false, emptyNoText: false };
  if (typeof mask.angle === 'number' && Math.abs(mask.angle) >= 6) {
    return { mask, changed: false, rotated: false, emptyNoText: false };
  }

  const rx0 = clamp(Math.floor((mask.x / 100) * imgW), 0, imgW - 2);
  const ry0 = clamp(Math.floor((mask.y / 100) * imgH), 0, imgH - 2);
  const rx1 = clamp(Math.ceil(((mask.x + mask.w) / 100) * imgW), rx0 + 2, imgW);
  const ry1 = clamp(Math.ceil(((mask.y + mask.h) / 100) * imgH), ry0 + 2, imgH);
  const rw = rx1 - rx0;
  const rh = ry1 - ry0;
  if (rw < 8 || rh < 8) return { mask, changed: false, rotated: false, emptyNoText: false };

  // 1. Sample border pixels to estimate local background luminance (light histology vs dark radiology)
  const borderLums: number[] = [];
  for (let x = rx0; x < rx1; x += 1) {
    for (const y of [ry0, ry1 - 1]) {
      const idx = (y * imgW + x) * 4;
      borderLums.push(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
    }
  }
  for (let y = ry0 + 1; y < ry1 - 1; y += 1) {
    for (const x of [rx0, rx1 - 1]) {
      const idx = (y * imgW + x) * 4;
      borderLums.push(0.299 * rgba[idx] + 0.587 * rgba[idx + 1] + 0.114 * rgba[idx + 2]);
    }
  }
  borderLums.sort((a, b) => a - b);
  const bgLum = borderLums.length > 0 ? borderLums[Math.floor(borderLums.length * 0.55)] : 180;
  const isLightBg = bgLum >= 108;

  // 2. Build raw binary ink map inside ROI
  const rawInk = new Uint8Array(rw * rh);
  let rawCount = 0;
  const darkThresh = Math.min(bgLum - 40, 122);
  const brightThresh = Math.max(bgLum + 55, 175);

  for (let ly = 0; ly < rh; ly += 1) {
    const py = ry0 + ly;
    const rowOff = py * imgW;
    const localRow = ly * rw;
    for (let lx = 0; lx < rw; lx += 1) {
      const idx = (rowOff + rx0 + lx) * 4;
      const r = rgba[idx];
      const g = rgba[idx + 1];
      const b = rgba[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      const sat = Math.max(r, g, b) - Math.min(r, g, b);

      let isInk = false;
      if (isLightBg) {
        // Dark crisp printed text ink (neutral black/dark-gray or high-contrast dark blue/red)
        isInk = lum < darkThresh && (sat < 85 || lum < 75);
      } else {
        // Bright white/yellow text on dark CT/MRI/fluorescence slides
        isInk = lum > brightThresh;
      }

      if (isInk) {
        rawInk[localRow + lx] = 1;
        rawCount += 1;
      }
    }
  }

  const totalPixels = rw * rh;
  const rawRatio = rawCount / totalPixels;
  // Empty-tissue false-positive detection: literally no high-contrast text ink inside the box
  if (rawCount < 8 || rawRatio < 0.005) {
    return { mask, changed: false, rotated: false, emptyNoText: true };
  }
  // Safety guard: if ROI is almost solid dark/bright fill, leave untouched
  if (rawRatio > 0.88) {
    return { mask, changed: false, rotated: false, emptyNoText: false };
  }

  // 3. Denoise isolated 1px tissue specks: keep ink pixels with >= 2 neighbors in 3x3 window
  const ink = new Uint8Array(rw * rh);
  const inkXs: number[] = [];
  const inkYs: number[] = [];
  for (let ly = 0; ly < rh; ly += 1) {
    for (let lx = 0; lx < rw; lx += 1) {
      if (!rawInk[ly * rw + lx]) continue;
      let neighbors = 0;
      for (let dy = -1; dy <= 1; dy += 1) {
        const ny = ly + dy;
        if (ny < 0 || ny >= rh) continue;
        for (let dx = -1; dx <= 1; dx += 1) {
          if (dx === 0 && dy === 0) continue;
          const nx = lx + dx;
          if (nx < 0 || nx >= rw) continue;
          if (rawInk[ny * rw + nx]) neighbors += 1;
        }
      }
      if (neighbors >= 2) {
        ink[ly * rw + lx] = 1;
        inkXs.push(lx);
        inkYs.push(ly);
      }
    }
  }

  const cleanCount = inkXs.length;
  if (cleanCount < 8 || cleanCount / totalPixels < 0.004) {
    return { mask, changed: false, rotated: false, emptyNoText: true };
  }
  if (cleanCount < 14 || cleanCount / totalPixels < 0.007) {
    return { mask, changed: false, rotated: false, emptyNoText: false };
  }

  // 4. Check for diagonal / tilted text via PCA on ink pixel coordinates (e.g. "Thick intimal wall")
  let meanX = 0;
  let meanY = 0;
  for (let i = 0; i < cleanCount; i += 1) {
    meanX += inkXs[i];
    meanY += inkYs[i];
  }
  meanX /= cleanCount;
  meanY /= cleanCount;

  let cxx = 0;
  let cyy = 0;
  let cxy = 0;
  for (let i = 0; i < cleanCount; i += 1) {
    const dx = inkXs[i] - meanX;
    const dy = inkYs[i] - meanY;
    cxx += dx * dx;
    cyy += dy * dy;
    cxy += dx * dy;
  }
  cxx /= cleanCount;
  cyy /= cleanCount;
  cxy /= cleanCount;

  const trace = cxx + cyy;
  const det = Math.max(0, (cxx - cyy) * (cxx - cyy) + 4 * cxy * cxy);
  const root = Math.sqrt(det);
  const lambda1 = (trace + root) / 2;
  const lambda2 = Math.max(0.0001, (trace - root) / 2);
  const elongation = Math.sqrt(lambda1 / lambda2);
  const thetaRad = 0.5 * Math.atan2(2 * cxy, cxx - cyy);
  let thetaDeg = (thetaRad * 180) / Math.PI;
  // Normalize angle to [-45, +45] range
  if (thetaDeg > 45) thetaDeg -= 90;
  if (thetaDeg < -45) thetaDeg += 90;

  const boxAspect = rh / rw;
  if (
    boxAspect >= 0.42 &&
    elongation >= 1.55 &&
    Math.abs(thetaDeg) >= 9 &&
    Math.abs(thetaDeg) <= 45
  ) {
    const rad = (thetaDeg * Math.PI) / 180;
    const cosA = Math.cos(rad);
    const sinA = Math.sin(rad);
    const us: number[] = new Array(cleanCount);
    const vs: number[] = new Array(cleanCount);

    for (let i = 0; i < cleanCount; i += 1) {
      const dx = inkXs[i] - meanX;
      const dy = inkYs[i] - meanY;
      us[i] = dx * cosA + dy * sinA;
      vs[i] = -dx * sinA + dy * cosA;
    }

    us.sort((a, b) => a - b);
    vs.sort((a, b) => a - b);
    // Use 1.5% / 98.5% quantiles to reject stray arrow shafts touching corners, then add crisp ink padding
    const uMin = us[Math.floor(cleanCount * 0.015)];
    const uMax = us[Math.min(cleanCount - 1, Math.ceil(cleanCount * 0.985))];
    const vMin = vs[Math.floor(cleanCount * 0.015)];
    const vMax = vs[Math.min(cleanCount - 1, Math.ceil(cleanCount * 0.985))];

    const padPxX = Math.max(4, imgW * 0.0045);
    const padPxY = Math.max(3, imgH * 0.004);
    const tightWpx = uMax - uMin + padPxX * 2;
    const tightHpx = vMax - vMin + padPxY * 2;
    const oldArea = rw * rh;
    const newArea = tightWpx * tightHpx;

    // Verify that >= 85% of detected text ink falls inside the rotated strip (prevents arrow pull-off)
    const halfU = tightWpx / 2;
    const halfV = tightHpx / 2;
    const uCenter = (uMin + uMax) / 2;
    const vCenter = (vMin + vMax) / 2;
    let coveredInk = 0;
    for (let i = 0; i < cleanCount; i += 1) {
      if (Math.abs(us[i] - uCenter) <= halfU && Math.abs(vs[i] - vCenter) <= halfV) {
        coveredInk += 1;
      }
    }
    const coverageRatio = coveredInk / Math.max(1, cleanCount);

    if (coverageRatio >= 0.85 && newArea < oldArea * 0.82 && tightWpx >= imgW * 0.025 && tightHpx >= imgH * 0.018) {
      const uMid = (uMin + uMax) / 2;
      const vMid = (vMin + vMax) / 2;
      const cxPx = rx0 + meanX + uMid * cosA - vMid * sinA;
      const cyPx = ry0 + meanY + uMid * sinA + vMid * cosA;

      const newW = clamp((tightWpx / imgW) * 100, 2.5, 96);
      const newH = clamp((tightHpx / imgH) * 100, 1.8, 45);
      const newX = clamp((cxPx / imgW) * 100 - newW / 2, 0, 100 - newW);
      const newY = clamp((cyPx / imgH) * 100 - newH / 2, 0, 100 - newH);
      const roundedAngle = Math.round(thetaDeg * 10) / 10;

      return {
        mask: {
          ...mask,
          x: round2(newX),
          y: round2(newY),
          w: round2(newW),
          h: round2(newH),
          angle: roundedAngle
        },
        changed: true,
        rotated: true,
        emptyNoText: false
      };
    }
  }

  // 5. Horizontal tight-fit trimming using row/col ink projections
  const rowCounts = new Int32Array(rh);
  const colCounts = new Int32Array(rw);
  for (let i = 0; i < cleanCount; i += 1) {
    colCounts[inkXs[i]] += 1;
    rowCounts[inkYs[i]] += 1;
  }

  const minRowInk = Math.max(2, Math.floor(rw * 0.012));
  const minColInk = Math.max(2, Math.floor(rh * 0.02));

  let top = 0;
  while (top < rh - 1 && rowCounts[top] < minRowInk) top += 1;
  let bottom = rh - 1;
  while (bottom > top && rowCounts[bottom] < minRowInk) bottom -= 1;
  let left = 0;
  while (left < rw - 1 && colCounts[left] < minColInk) left += 1;
  let right = rw - 1;
  while (right > left && colCounts[right] < minColInk) right -= 1;

  if (right - left < 4 || bottom - top < 4) {
    return { mask, changed: false, rotated: false, emptyNoText: false };
  }

  const padX = Math.max(3, imgW * 0.0035);
  const padY = Math.max(2, imgH * 0.0028);

  const nextLeftPx = Math.max(rx0, rx0 + left - padX);
  const nextTopPx = Math.max(ry0, ry0 + top - padY);
  const nextRightPx = Math.min(rx1, rx0 + right + 1 + padX);
  const nextBottomPx = Math.min(ry1, ry0 + bottom + 1 + padY);

  const nextX = clamp((nextLeftPx / imgW) * 100, 0, 98);
  const nextY = clamp((nextTopPx / imgH) * 100, 0, 98);
  const nextW = clamp(((nextRightPx - nextLeftPx) / imgW) * 100, 2.2, 100 - nextX);
  const nextH = clamp(((nextBottomPx - nextTopPx) / imgH) * 100, 1.8, 100 - nextY);

  const areaReduction = 1 - (nextW * nextH) / Math.max(0.01, mask.w * mask.h);
  // Only update if we meaningfully tightened the box (>= 6% area saved)
  if (areaReduction < 0.06) {
    return { mask, changed: false, rotated: false, emptyNoText: false };
  }

  return {
    mask: {
      ...mask,
      x: round2(nextX),
      y: round2(nextY),
      w: round2(nextW),
      h: round2(nextH)
    },
    changed: true,
    rotated: false,
    emptyNoText: false
  };
}

/**
 * Decodes `imageSrc` onto a temporary read-only offscreen canvas and tightens every occlusion mask
 * tightly around the actual printed text characters (supporting both horizontal labels and tilted
 * diagonal labels). Completely offline and never modifies the original slide image.
 */
export async function refineOcclusionMasksToTextInkAsync(
  imageSrc: string,
  masks: SlideOcclusionMask[],
  options?: TightenMasksOptions
): Promise<TightenMasksResult> {
  if (!imageSrc || !masks.length || typeof document === 'undefined' || typeof Image === 'undefined') {
    return { masks, refinedCount: 0, rotatedCount: 0, removedEmptyCount: 0 };
  }
  const dropEmpty = options?.dropEmptyMasks !== false;

  try {
    const img = await new Promise<HTMLImageElement>((resolve, reject) => {
      const el = new Image();
      el.crossOrigin = 'anonymous';
      el.onload = () => resolve(el);
      el.onerror = () => reject(new Error('Image decode failed'));
      el.src = imageSrc;
    });

    const natW = img.naturalWidth || img.width;
    const natH = img.naturalHeight || img.height;
    if (natW < 20 || natH < 20) return { masks, refinedCount: 0, rotatedCount: 0, removedEmptyCount: 0 };

    const maxDim = 1200;
    const scale = Math.min(1, maxDim / Math.max(natW, natH));
    const cw = Math.max(20, Math.round(natW * scale));
    const ch = Math.max(20, Math.round(natH * scale));

    const canvas = document.createElement('canvas');
    canvas.width = cw;
    canvas.height = ch;
    const ctx = canvas.getContext('2d', { willReadFrequently: true });
    if (!ctx) return { masks, refinedCount: 0, rotatedCount: 0, removedEmptyCount: 0 };

    ctx.drawImage(img, 0, 0, cw, ch);
    const imgData = ctx.getImageData(0, 0, cw, ch);

    let refinedCount = 0;
    let rotatedCount = 0;
    let removedEmptyCount = 0;
    const nextMasks: SlideOcclusionMask[] = [];
    for (const m of masks) {
      const res = tightenSingleMaskFromRgba(m, imgData.data, cw, ch);
      if (dropEmpty && res.emptyNoText) {
        removedEmptyCount += 1;
        continue;
      }
      if (res.changed) refinedCount += 1;
      if (res.rotated) rotatedCount += 1;
      nextMasks.push(res.mask);
    }

    return { masks: nextMasks, refinedCount, rotatedCount, removedEmptyCount };
  } catch {
    return { masks, refinedCount: 0, rotatedCount: 0, removedEmptyCount: 0 };
  }
}
