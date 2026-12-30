import { useEffect, useState } from 'react';

const STORAGE_KEY = 'umedt_practical_arabic_enabled';
const CHANGE_EVENT = 'umedt:practical-arabic-lang-change';

/**
 * Global Practical / ECG Lab Arabic explanation preference.
 * Default is strictly FALSE (English Only) to match medical CVS/OSCE exams.
 * When enabled from Settings or the main Practical ECG Lab header, Arabic hints
 * appear across all ECG Lab sections (Guided Coach, Exam, Scanner, Top 100 Atlas).
 */
export function getPracticalArabicEnabled(): boolean {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return false;
    const raw = window.localStorage.getItem(STORAGE_KEY);
    return raw === '1' || raw === 'true';
  } catch {
    return false;
  }
}

export function setPracticalArabicEnabled(enabled: boolean): void {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(STORAGE_KEY, enabled ? '1' : '0');
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent<boolean>(CHANGE_EVENT, { detail: enabled }));
    }
  } catch {
    // Ignore storage quota / private mode errors
  }
}

export function usePracticalArabicEnabled(): [boolean, (next: boolean) => void] {
  const [enabled, setEnabledState] = useState<boolean>(() => getPracticalArabicEnabled());

  useEffect(() => {
    const onCustom = (ev: Event) => {
      const detail = (ev as CustomEvent<boolean>).detail;
      setEnabledState(Boolean(detail));
    };
    const onStorage = (ev: StorageEvent) => {
      if (ev.key === STORAGE_KEY) {
        setEnabledState(ev.newValue === '1' || ev.newValue === 'true');
      }
    };
    window.addEventListener(CHANGE_EVENT, onCustom);
    window.addEventListener('storage', onStorage);
    return () => {
      window.removeEventListener(CHANGE_EVENT, onCustom);
      window.removeEventListener('storage', onStorage);
    };
  }, []);

  const update = (next: boolean) => {
    setEnabledState(next);
    setPracticalArabicEnabled(next);
  };

  return [enabled, update];
}
