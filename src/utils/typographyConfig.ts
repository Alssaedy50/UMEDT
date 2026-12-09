import type {
  AppFontColor,
  AppFontFamily,
  AppFontSizeScale
} from '../types/lexicon';

export const APP_FONT_MIN_PERCENT = 75;
export const APP_FONT_MAX_PERCENT = 125;
export const APP_FONT_STEP = 5;
export const APP_FONT_DEFAULT_PERCENT = 100;

export interface AppFontFamilyOption {
  id: AppFontFamily;
  label: string;
  preview: string;
  cssFamily: string;
}

/**
 * Paired Latin primary + Arabic fallback font stacks so the English UI renders crisply
 * while any Arabic medical data, translations, or user notes render cleanly as well.
 */
export const APP_FONT_FAMILIES: AppFontFamilyOption[] = [
  {
    id: 'cairo',
    label: 'Cairo',
    preview: 'Clean Clinical Sans',
    cssFamily: "'Inter', 'Cairo', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'tajawal',
    label: 'Tajawal',
    preview: 'Modern Geometric',
    cssFamily: "'Plus Jakarta Sans', 'Tajawal', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'ibm',
    label: 'IBM Plex',
    preview: 'Academic Precision',
    cssFamily: "'IBM Plex Sans', 'IBM Plex Sans Arabic', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'almarai',
    label: 'Almarai',
    preview: 'Clear Study Read',
    cssFamily: "'DM Sans', 'Almarai', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'readex',
    label: 'Readex Pro',
    preview: 'Fast Reading Flow',
    cssFamily: "'Outfit', 'Readex Pro', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'kufi',
    label: 'Noto Kufi',
    preview: 'Structured Sans',
    cssFamily: "'Space Grotesk', 'Noto Kufi Arabic', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'changa',
    label: 'Changa',
    preview: 'Bold Display Sans',
    cssFamily: "'Poppins', 'Changa', system-ui, -apple-system, sans-serif"
  },
  {
    id: 'amiri',
    label: 'Amiri',
    preview: 'Editorial Serif',
    cssFamily: "'Merriweather', 'Amiri', Georgia, serif"
  },
  {
    id: 'system',
    label: 'System',
    preview: 'Device Native Font',
    cssFamily: "system-ui, -apple-system, 'Segoe UI', Roboto, sans-serif"
  }
];

export interface AppFontSizePreset {
  id: AppFontSizeScale;
  label: string;
  percent: number;
  badge: string;
}

export const APP_FONT_SIZE_PRESETS: AppFontSizePreset[] = [
  { id: 'auto', label: 'Auto', percent: 100, badge: 'System' },
  { id: 'sm', label: 'Small', percent: 85, badge: '85%' },
  { id: 'md', label: 'Medium', percent: 100, badge: '100%' },
  { id: 'lg', label: 'Large', percent: 112, badge: '112%' },
  { id: 'xl', label: 'Max', percent: 125, badge: '125%' }
];

export interface AppFontColorOption {
  id: AppFontColor;
  label: string;
  swatchLight: string;
  swatchDark: string;
}

export const APP_FONT_COLORS: AppFontColorOption[] = [
  {
    id: 'default',
    label: 'Default',
    swatchLight: '#0f172a',
    swatchDark: '#f1f5f9'
  },
  {
    id: 'contrast',
    label: 'High Contrast',
    swatchLight: '#000000',
    swatchDark: '#ffffff'
  },
  {
    id: 'warm',
    label: 'Warm Ink',
    swatchLight: '#3b2412',
    swatchDark: '#f5e4c8'
  },
  {
    id: 'emerald',
    label: 'Emerald Ink',
    swatchLight: '#064e3b',
    swatchDark: '#d1fae5'
  },
  {
    id: 'sky',
    label: 'Ocean Ink',
    swatchLight: '#0c2d48',
    swatchDark: '#dbeafe'
  },
  {
    id: 'amber',
    label: 'Golden Ink',
    swatchLight: '#451a03',
    swatchDark: '#fef0c7'
  }
];

export function clampFontScalePercent(value: number): number {
  if (!Number.isFinite(value)) return APP_FONT_DEFAULT_PERCENT;
  return Math.max(APP_FONT_MIN_PERCENT, Math.min(APP_FONT_MAX_PERCENT, Math.round(value)));
}

export function scaleIdToPercent(scale: AppFontSizeScale | undefined): number {
  const found = APP_FONT_SIZE_PRESETS.find((p) => p.id === scale);
  return found ? found.percent : APP_FONT_DEFAULT_PERCENT;
}

export function percentToScaleId(percent: number): AppFontSizeScale {
  const clamped = clampFontScalePercent(percent);
  if (clamped <= 90) return 'sm';
  if (clamped <= 105) return 'md';
  if (clamped <= 118) return 'lg';
  return 'xl';
}

export function resolveAppFontCss(fontFamily: AppFontFamily): string {
  const opt = APP_FONT_FAMILIES.find((f) => f.id === fontFamily) || APP_FONT_FAMILIES[0];
  return opt.cssFamily;
}
