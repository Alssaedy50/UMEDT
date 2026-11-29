/**
 * Lightweight, fault-tolerant localStorage draft persistence utility.
 * Preserves user-entered form text across accidental navigation, tab switches,
 * and mobile WebView restarts until explicitly cleared after a successful save.
 */

const DRAFT_PREFIX = 'umedt_draft_v1_';

export function loadDraft<T>(key: string, fallback: T): T {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return fallback;
    const raw = window.localStorage.getItem(DRAFT_PREFIX + key);
    if (!raw) return fallback;
    const parsed = JSON.parse(raw);
    if (parsed === null || parsed === undefined) return fallback;
    if (typeof fallback === 'object' && fallback !== null && !Array.isArray(fallback)) {
      if (typeof parsed !== 'object' || Array.isArray(parsed)) return fallback;
      return { ...fallback, ...parsed } as T;
    }
    return parsed as T;
  } catch {
    return fallback;
  }
}

export function saveDraft<T>(key: string, value: T): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(DRAFT_PREFIX + key, JSON.stringify(value));
  } catch {
    // Ignore quota or storage restriction errors
  }
}

export function clearDraft(key: string): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.removeItem(DRAFT_PREFIX + key);
  } catch {
    // Ignore storage restriction errors
  }
}
