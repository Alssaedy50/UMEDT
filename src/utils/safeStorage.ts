/**
 * Unified quota-safe localStorage gateway for UMEDT.
 * Prevents unhandled QuotaExceededError / SecurityError exceptions on Android WebView
 * by evicting non-critical caches and retrying once on storage pressure.
 */

const EVICTABLE_CACHE_KEYS = [
  'umed_unified_cloud_mirror_v1',
  'dictengine_term_explanations_cache_v1',
  'dictengine_recent_search_cache_v1'
] as const;

function reclaimNonCriticalStorage(): void {
  if (typeof window === 'undefined' || !window.localStorage) return;
  for (const key of EVICTABLE_CACHE_KEYS) {
    try {
      window.localStorage.removeItem(key);
    } catch {
      // ignore individual key removal failures
    }
  }
  try {
    const rawHistory = window.localStorage.getItem('dictengine_umd_backup_history_v1');
    if (rawHistory) {
      const parsed = JSON.parse(rawHistory);
      if (Array.isArray(parsed) && parsed.length > 1) {
        window.localStorage.setItem(
          'dictengine_umd_backup_history_v1',
          JSON.stringify(parsed.slice(0, 1))
        );
      }
    }
  } catch {
    // ignore backup trimming errors
  }
}

export function safeGetItem(key: string): string | null {
  if (typeof window === 'undefined' || !window.localStorage) return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

export function safeSetItem(key: string, value: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.setItem(key, value);
    return true;
  } catch {
    reclaimNonCriticalStorage();
    try {
      window.localStorage.setItem(key, value);
      return true;
    } catch {
      return false;
    }
  }
}

export function safeRemoveItem(key: string): boolean {
  if (typeof window === 'undefined' || !window.localStorage) return false;
  try {
    window.localStorage.removeItem(key);
    return true;
  } catch {
    return false;
  }
}

export function safeGetJson<T>(key: string, fallback: T): T {
  const raw = safeGetItem(key);
  if (!raw) return fallback;
  try {
    return JSON.parse(raw) as T;
  } catch {
    return fallback;
  }
}

export function safeSetJson<T>(key: string, value: T): boolean {
  try {
    return safeSetItem(key, JSON.stringify(value));
  } catch {
    return false;
  }
}
