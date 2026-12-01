/**
 * Unified Android Native + Web Clipboard helper.
 *
 * On installed Android APKs (Capacitor WebView), `navigator.clipboard.readText()`
 * is commonly blocked or truncated by WebView security policies. Calling the
 * native `UMEDAndroidBridge.readClipboardText()` (backed by Android's system
 * ClipboardManager on the UI thread) reads arbitrarily long text reliably.
 */

interface UmedClipboardBridge {
  readClipboardText?: () => string;
  writeClipboardText?: (text: string) => boolean;
}

function getNativeClipboardBridge(): UmedClipboardBridge | null {
  if (typeof window === 'undefined') return null;
  const win = window as unknown as {
    UMEDAndroidBridge?: UmedClipboardBridge;
    UMEDNativeDownloader?: UmedClipboardBridge;
  };
  return win.UMEDAndroidBridge || win.UMEDNativeDownloader || null;
}

/**
 * Synchronously reads the system clipboard on Android Capacitor APK via
 * `UMEDAndroidBridge.readClipboardText()`. Returns `null` when not running
 * inside the Android native bridge (e.g. standard desktop/mobile browser).
 */
export function readNativeClipboardTextSync(): string | null {
  const bridge = getNativeClipboardBridge();
  if (bridge && typeof bridge.readClipboardText === 'function') {
    try {
      const nativeText = bridge.readClipboardText();
      if (typeof nativeText === 'string') {
        return nativeText;
      }
    } catch {
      // Ignore bridge error and let caller fall back
    }
  }
  return null;
}

export async function readClipboardTextSafe(): Promise<{
  text: string;
  supported: boolean;
}> {
  const nativeText = readNativeClipboardTextSync();
  if (nativeText !== null) {
    return { text: nativeText, supported: true };
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.readText) {
    try {
      const webText = await navigator.clipboard.readText();
      return { text: typeof webText === 'string' ? webText : '', supported: true };
    } catch {
      return { text: '', supported: false };
    }
  }

  return { text: '', supported: false };
}

export async function writeClipboardTextSafe(rawText: string): Promise<boolean> {
  const text = String(rawText ?? '');
  if (!text) return false;

  const bridge = getNativeClipboardBridge();
  if (bridge && typeof bridge.writeClipboardText === 'function') {
    try {
      if (bridge.writeClipboardText(text)) {
        return true;
      }
    } catch {
      // Fall through to Web Clipboard API
    }
  }

  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      // Fall through to execCommand fallback
    }
  }

  try {
    if (typeof document === 'undefined') return false;
    const ta = document.createElement('textarea');
    ta.value = text;
    ta.setAttribute('readonly', 'true');
    ta.style.position = 'fixed';
    ta.style.top = '-9999px';
    ta.style.opacity = '0';
    document.body.appendChild(ta);
    ta.focus();
    ta.select();
    const ok = document.execCommand('copy');
    document.body.removeChild(ta);
    return ok;
  } catch {
    return false;
  }
}
