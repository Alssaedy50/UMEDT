import { createContext, useContext, useEffect, useRef } from 'react';

export const TabVisibilityContext = createContext<boolean>(true);

export const BACK_PRIORITY = {
  TAB: 10,
  SUBPAGE: 70,
  MODAL: 80,
  POPUP: 90,
  LIGHTBOX: 100
} as const;

type BackHandlerFn = () => boolean | void;

interface BackHandlerEntry {
  id: number;
  priority: number;
  order: number;
  handler: BackHandlerFn;
}

const activeHandlers = new Map<number, BackHandlerEntry>();
let nextHandlerId = 1;
let nextRegistrationOrder = 1;

function handleAndroidBackPress(): boolean {
  if (activeHandlers.size === 0) {
    return false;
  }

  const ordered = Array.from(activeHandlers.values()).sort((a, b) => {
    if (b.priority !== a.priority) return b.priority - a.priority;
    return b.order - a.order;
  });

  for (const entry of ordered) {
    try {
      const result = entry.handler();
      if (result !== false) {
        return true;
      }
    } catch {
      // Continue down the stack if a handler throws unexpectedly.
    }
  }

  return false;
}

function ensureGlobalBackHook(): void {
  if (typeof window === 'undefined') return;
  const win = window as Window & {
    __umedtHandleAndroidBack?: () => boolean;
  };
  if (win.__umedtHandleAndroidBack !== handleAndroidBackPress) {
    win.__umedtHandleAndroidBack = handleAndroidBackPress;
  }
}

if (typeof window !== 'undefined') {
  ensureGlobalBackHook();
}

/**
 * Registers an Android hardware/gesture back button handler while `enabled` is true.
 * Higher `priority` values run first; ties run in LIFO (most recently mounted/enabled) order.
 * Return `false` from `onBack` to pass handling down to the next handler in the stack.
 */
export function useAndroidBackHandler(
  enabled: boolean,
  onBack: BackHandlerFn,
  priority: number = BACK_PRIORITY.MODAL
): void {
  const isTabVisible = useContext(TabVisibilityContext);
  const effectiveEnabled = enabled && isTabVisible;
  const onBackRef = useRef<BackHandlerFn>(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!effectiveEnabled) return;
    ensureGlobalBackHook();
    const id = nextHandlerId++;
    const order = nextRegistrationOrder++;
    activeHandlers.set(id, {
      id,
      priority,
      order,
      handler: () => onBackRef.current()
    });
    return () => {
      activeHandlers.delete(id);
    };
  }, [effectiveEnabled, priority]);
}

export { handleAndroidBackPress };
