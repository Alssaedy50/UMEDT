import { APP_VERSION } from './dataPlatformService';
import { safeGetItem, safeSetItem } from '../utils/safeStorage';

export type AppUpdateStatus =
  | 'idle'
  | 'checking'
  | 'up_to_date'
  | 'update_available'
  | 'downloading'
  | 'paused'
  | 'downloaded'
  | 'installing'
  | 'permission_required'
  | 'error';

export interface AppReleaseUpdateState {
  status: AppUpdateStatus;
  currentVersion: string;
  latestTag?: string;
  latestVersion?: string;
  releaseUrl?: string;
  apkUrl?: string;
  apkFileName?: string;
  apkSizeBytes?: number;
  releaseNotes?: string;
  downloadPercent: number;
  downloadedBytes: number;
  totalBytes: number;
  message?: string;
  errorText?: string;
  dismissedBannerTag?: string;
  lastCheckedAt?: number;
}

interface NativeUpdaterBridge {
  downloadAndInstallApk?: (url: string, versionTag: string, fileName: string) => string;
  installPendingApk?: () => string;
  pauseApkDownload?: () => string;
  cancelApkDownload?: () => string;
  getApkDownloadStatus?: (versionTag: string, fileName: string) => string;
  checkLatestGithubRelease?: (ownerRepo?: string) => string;
}

const GITHUB_REPO_SLUG = 'Alssaedy50/UMEDT';
const GITHUB_LATEST_RELEASE_API = `https://api.github.com/repos/${GITHUB_REPO_SLUG}/releases/latest`;
export const GITHUB_RELEASES_LATEST_PAGE = `https://github.com/${GITHUB_REPO_SLUG}/releases/latest`;
const DISMISSED_TAG_KEY = 'umedt_dismissed_update_banner_tag_v1';
const LAST_CHECK_CACHE_KEY = 'umedt_last_release_check_v1';
const AUTO_CHECK_COOLDOWN_MS = 3 * 60 * 1000; // 3 minutes

type Listener = (state: AppReleaseUpdateState) => void;
const listeners = new Set<Listener>();

let nativeEventListenerBound = false;
let inflightCheckPromise: Promise<AppReleaseUpdateState> | null = null;

function readDismissedTag(): string | undefined {
  const raw = safeGetItem(DISMISSED_TAG_KEY);
  return raw && raw.trim() ? raw.trim() : undefined;
}

let state: AppReleaseUpdateState = {
  status: 'idle',
  currentVersion: APP_VERSION,
  downloadPercent: 0,
  downloadedBytes: 0,
  totalBytes: 0,
  dismissedBannerTag: readDismissedTag()
};

function notify(): void {
  const snapshot = { ...state };
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore subscriber errors
    }
  });
}

function patchState(partial: Partial<AppReleaseUpdateState>): AppReleaseUpdateState {
  state = { ...state, ...partial };
  notify();
  return { ...state };
}

function getNativeUpdaterBridge(): NativeUpdaterBridge | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as {
    UMEDAndroidBridge?: NativeUpdaterBridge;
    UMEDNativeDownloader?: NativeUpdaterBridge;
  };
  const bridge = w.UMEDAndroidBridge || w.UMEDNativeDownloader;
  if (bridge && typeof bridge.downloadAndInstallApk === 'function') {
    return bridge;
  }
  return null;
}

export function isNativeInAppApkUpdaterAvailable(): boolean {
  return getNativeUpdaterBridge() !== null;
}

export function compareSemver(a: string, b: string): number {
  const cleanA = a
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  const cleanB = b
    .replace(/^v/i, '')
    .split('-')[0]
    .split('.')
    .map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (cleanA[i] || 0) - (cleanB[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

export function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  if (bytes < 1024) return `${Math.round(bytes)} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function isVersionStrictlyNewerThanCurrent(versionTag: string | undefined): boolean {
  if (!versionTag) return true;
  const trimmed = versionTag.trim();
  if (!/^v?\d+\.\d+\.\d+/.test(trimmed)) return true;
  return compareSemver(trimmed, APP_VERSION) > 0;
}

function hydratePartialDiskStatus(
  tag: string,
  apkFileName: string | undefined,
  apkSizeBytes: number | undefined
): Partial<AppReleaseUpdateState> {
  const bridge = getNativeUpdaterBridge();
  if (!bridge || typeof bridge.getApkDownloadStatus !== 'function') {
    return {};
  }
  try {
    const raw = bridge.getApkDownloadStatus(
      tag,
      apkFileName || `UMEDT-${tag}-release.apk`
    );
    const parsed = JSON.parse(raw || '{}') as {
      ok?: boolean;
      state?: string;
      percent?: number;
      downloadedBytes?: number;
      totalBytes?: number;
      version?: string;
      fileName?: string;
      message?: string;
    };
    if (!parsed.ok) return {};
    if (!isVersionStrictlyNewerThanCurrent(parsed.version || tag)) return {};

    const downloadedBytes = Number(parsed.downloadedBytes) || 0;
    const totalBytes =
      Number(parsed.totalBytes) > 0 ? Number(parsed.totalBytes) : apkSizeBytes || 0;
    const percent =
      typeof parsed.percent === 'number' && Number.isFinite(parsed.percent)
        ? Math.max(0, Math.min(100, Math.round(parsed.percent)))
        : totalBytes > 0
          ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
          : 0;

    if (parsed.state === 'downloading') {
      return {
        status: 'downloading',
        downloadPercent: percent,
        downloadedBytes,
        totalBytes,
        message:
          typeof parsed.message === 'string' && parsed.message.trim()
            ? parsed.message.trim()
            : 'يستمر التحميل في الخلفية حتى عند الخروج من التطبيق.',
        errorText: undefined
      };
    }
    if (parsed.state === 'downloaded') {
      return {
        status: 'downloaded',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message: parsed.message || 'تم تحميل التحديث مسبقاً — جاهز للتثبيت.',
        errorText: undefined
      };
    }
    if (parsed.state === 'installing') {
      return {
        status: 'installing',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message: parsed.message || 'تم فتح مثبّت الأندرويد لإكمال التحديث.',
        errorText: undefined
      };
    }
    if (parsed.state === 'permission_required') {
      return {
        status: 'permission_required',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message:
          parsed.message ||
          'فعّل السماح بتثبيت التطبيقات من هذا المصدر ثم ارجع واضغط تثبيت الآن.',
        errorText: undefined
      };
    }
    if (parsed.state === 'paused' && downloadedBytes > 0) {
      return {
        status: 'paused',
        downloadPercent: percent,
        downloadedBytes,
        totalBytes,
        message:
          parsed.message || `تم حفظ ${percent}% من التحميل — اضغط استكمال للمتابعة.`,
        errorText: undefined
      };
    }
  } catch {
    // ignore
  }
  return {};
}

export function syncAppUpdateStatusFromNative(): AppReleaseUpdateState {
  const bridge = getNativeUpdaterBridge();
  if (!bridge || typeof bridge.getApkDownloadStatus !== 'function') {
    return { ...state };
  }
  try {
    const raw = bridge.getApkDownloadStatus(
      state.latestTag || '',
      state.apkFileName || ''
    );
    const parsed = JSON.parse(raw || '{}') as {
      ok?: boolean;
      state?: string;
      percent?: number;
      downloadedBytes?: number;
      totalBytes?: number;
      version?: string;
      fileName?: string;
      message?: string;
    };
    if (!parsed.ok) return { ...state };

    const nativeVersion =
      typeof parsed.version === 'string' && parsed.version.trim()
        ? parsed.version.trim()
        : undefined;
    const isLatestTagNewer = nativeVersion
      ? isVersionStrictlyNewerThanCurrent(nativeVersion)
      : true;
    if (!isLatestTagNewer) {
      return { ...state };
    }

    const downloadedBytes = Number(parsed.downloadedBytes) || 0;
    const totalBytes =
      Number(parsed.totalBytes) > 0 ? Number(parsed.totalBytes) : state.apkSizeBytes || 0;
    const percent =
      typeof parsed.percent === 'number' && Number.isFinite(parsed.percent)
        ? Math.max(0, Math.min(100, Math.round(parsed.percent)))
        : totalBytes > 0
          ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
          : state.downloadPercent;

    const tagPatch: Partial<AppReleaseUpdateState> =
      nativeVersion && nativeVersion !== 'latest' && !state.latestTag
        ? {
            latestTag: nativeVersion,
            latestVersion: nativeVersion.replace(/^v/i, '').split('-')[0],
            apkFileName:
              typeof parsed.fileName === 'string' && parsed.fileName.trim()
                ? parsed.fileName.trim()
                : state.apkFileName
          }
        : {};

    if (parsed.state === 'downloading') {
      return patchState({
        ...tagPatch,
        status: 'downloading',
        downloadPercent: percent,
        downloadedBytes,
        totalBytes,
        message:
          parsed.message || 'يستمر التحميل في الخلفية حتى عند الخروج من التطبيق.',
        errorText: undefined
      });
    }
    if (parsed.state === 'downloaded') {
      return patchState({
        ...tagPatch,
        status: 'downloaded',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message: parsed.message || 'تم تحميل التحديث — جاهز للتثبيت.',
        errorText: undefined
      });
    }
    if (parsed.state === 'installing') {
      return patchState({
        ...tagPatch,
        status: 'installing',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message: parsed.message || 'تم فتح مثبّت الأندرويد لإكمال التحديث.',
        errorText: undefined
      });
    }
    if (parsed.state === 'permission_required') {
      return patchState({
        ...tagPatch,
        status: 'permission_required',
        downloadPercent: 100,
        downloadedBytes: downloadedBytes || totalBytes,
        totalBytes: totalBytes || downloadedBytes,
        message:
          parsed.message ||
          'فعّل السماح بتثبيت التطبيقات من هذا المصدر ثم ارجع واضغط تثبيت الآن.',
        errorText: undefined
      });
    }
    if (parsed.state === 'paused' && downloadedBytes > 0) {
      return patchState({
        ...tagPatch,
        status: 'paused',
        downloadPercent: percent,
        downloadedBytes,
        totalBytes,
        message:
          parsed.message || `تم حفظ ${percent}% من التحميل — اضغط استكمال للمتابعة.`,
        errorText: undefined
      });
    }
    if (parsed.state === 'error' && state.status === 'downloading') {
      return patchState({
        ...tagPatch,
        status: 'error',
        errorText: parsed.message || 'تعذر إكمال تحميل التحديث.',
        message: undefined
      });
    }
  } catch {
    // ignore
  }
  return { ...state };
}

function ensureNativeProgressListener(): void {
  if (nativeEventListenerBound || typeof window === 'undefined') return;
  nativeEventListenerBound = true;

  const handleResumeSync = () => {
    syncAppUpdateStatusFromNative();
  };
  if (typeof document !== 'undefined') {
    document.addEventListener('visibilitychange', () => {
      if (document.visibilityState === 'visible') {
        handleResumeSync();
      }
    });
  }
  window.addEventListener('focus', handleResumeSync);
  window.addEventListener('pageshow', handleResumeSync);

  window.addEventListener('umed-apk-update-progress', (ev: Event) => {
    const detail = (ev as CustomEvent<{
      state?: string;
      percent?: number;
      downloadedBytes?: number;
      totalBytes?: number;
      version?: string;
      fileName?: string;
      message?: string;
    }>).detail;
    if (!detail || typeof detail !== 'object') return;
    if (detail.version && !isVersionStrictlyNewerThanCurrent(detail.version)) return;

    const downloadedBytes = Number(detail.downloadedBytes) || 0;
    const totalBytes =
      Number(detail.totalBytes) > 0 ? Number(detail.totalBytes) : state.apkSizeBytes || 0;
    const percent =
      typeof detail.percent === 'number' && Number.isFinite(detail.percent)
        ? Math.max(0, Math.min(100, Math.round(detail.percent)))
        : totalBytes > 0
          ? Math.min(100, Math.round((downloadedBytes / totalBytes) * 100))
          : state.downloadPercent;

    const versionPatch: Partial<AppReleaseUpdateState> =
      detail.version && detail.version !== 'latest' && !state.latestTag
        ? {
            latestTag: detail.version,
            latestVersion: detail.version.replace(/^v/i, '').split('-')[0],
            apkFileName: detail.fileName || state.apkFileName
          }
        : {};

    switch (detail.state) {
      case 'downloading':
        patchState({
          ...versionPatch,
          status: 'downloading',
          downloadPercent: percent,
          downloadedBytes,
          totalBytes,
          message: detail.message,
          errorText: undefined
        });
        break;
      case 'paused':
        patchState({
          ...versionPatch,
          status: 'paused',
          downloadPercent: percent,
          downloadedBytes,
          totalBytes,
          message: detail.message || 'تم إيقاف التحميل مؤقتاً — يمكنك الاستكمال من نفس النقطة.',
          errorText: undefined
        });
        break;
      case 'downloaded':
        patchState({
          ...versionPatch,
          status: 'downloaded',
          downloadPercent: 100,
          downloadedBytes,
          totalBytes: totalBytes || downloadedBytes,
          message: detail.message || 'اكتمل التحميل، جاري فتح المثبّت...',
          errorText: undefined
        });
        break;
      case 'installing':
        patchState({
          ...versionPatch,
          status: 'installing',
          downloadPercent: 100,
          downloadedBytes,
          totalBytes: totalBytes || downloadedBytes,
          message: detail.message || 'تم فتح مثبّت الأندرويد لإكمال التحديث.',
          errorText: undefined
        });
        break;
      case 'permission_required':
        patchState({
          ...versionPatch,
          status: 'permission_required',
          downloadPercent: 100,
          downloadedBytes,
          totalBytes: totalBytes || downloadedBytes,
          message:
            detail.message ||
            'فعّل السماح بتثبيت التطبيقات من هذا المصدر ثم ارجع واضغط تثبيت الآن.',
          errorText: undefined
        });
        break;
      case 'cancelled':
        patchState({
          status: state.latestTag ? 'update_available' : 'idle',
          downloadPercent: 0,
          downloadedBytes: 0,
          message: detail.message || 'تم إلغاء التحميل.',
          errorText: undefined
        });
        break;
      case 'error':
        patchState({
          ...versionPatch,
          status: 'error',
          errorText: detail.message || 'تعذر تحميل التحديث. حاول مرة أخرى.',
          message: undefined
        });
        break;
      default:
        break;
    }
  });

  // Immediately hydrate any ongoing/paused/completed background download from native disk state
  syncAppUpdateStatusFromNative();
}

export function getAppUpdateState(): AppReleaseUpdateState {
  ensureNativeProgressListener();
  return { ...state };
}

export function subscribeAppUpdateState(listener: Listener): () => void {
  ensureNativeProgressListener();
  listeners.add(listener);
  listener({ ...state });
  return () => {
    listeners.delete(listener);
  };
}

export function dismissUpdateBannerForCurrentRelease(): void {
  if (!state.latestTag) return;
  safeSetItem(DISMISSED_TAG_KEY, state.latestTag);
  patchState({ dismissedBannerTag: state.latestTag });
}

export async function checkForAppUpdate(options?: {
  force?: boolean;
  silent?: boolean;
}): Promise<AppReleaseUpdateState> {
  ensureNativeProgressListener();
  const force = Boolean(options?.force);
  const silent = Boolean(options?.silent);

  syncAppUpdateStatusFromNative();
  if (state.status === 'downloading') {
    return { ...state };
  }

  if (inflightCheckPromise) {
    return inflightCheckPromise;
  }

  if (!force) {
    const rawCache = safeGetItem(LAST_CHECK_CACHE_KEY);
    if (rawCache) {
      try {
        const parsed = JSON.parse(rawCache) as {
          checkedAt?: number;
          latestTag?: string;
          releaseUrl?: string;
          apkUrl?: string;
          apkFileName?: string;
          apkSizeBytes?: number;
          releaseNotes?: string;
        };
        if (
          parsed.checkedAt &&
          Date.now() - parsed.checkedAt < AUTO_CHECK_COOLDOWN_MS &&
          parsed.latestTag
        ) {
          const isNewer = compareSemver(parsed.latestTag, APP_VERSION) > 0;
          const diskPatch = isNewer
            ? hydratePartialDiskStatus(parsed.latestTag, parsed.apkFileName, parsed.apkSizeBytes)
            : {};
          return patchState({
            status: isNewer ? 'update_available' : 'up_to_date',
            latestTag: parsed.latestTag,
            latestVersion: parsed.latestTag.replace(/^v/i, '').split('-')[0],
            releaseUrl: parsed.releaseUrl,
            apkUrl: parsed.apkUrl,
            apkFileName: parsed.apkFileName,
            apkSizeBytes: parsed.apkSizeBytes,
            releaseNotes: parsed.releaseNotes,
            lastCheckedAt: parsed.checkedAt,
            errorText: undefined,
            ...diskPatch
          });
        }
      } catch {
        // ignore invalid cache
      }
    }
  }

  if (!silent) {
    patchState({ status: 'checking', errorText: undefined, message: undefined });
  }

  inflightCheckPromise = (async () => {
    let webHttpStatus: number | undefined;
    let webTimedOut = false;

    const finalizeRelease = (payload: {
      tag: string;
      releaseUrl?: string;
      apkUrl?: string;
      apkFileName?: string;
      apkSizeBytes?: number;
      releaseNotes?: string;
    }) => {
      const checkedAt = Date.now();
      const cachePayload = {
        checkedAt,
        latestTag: payload.tag,
        releaseUrl: payload.releaseUrl || GITHUB_RELEASES_LATEST_PAGE,
        apkUrl: payload.apkUrl,
        apkFileName: payload.apkFileName,
        apkSizeBytes: payload.apkSizeBytes,
        releaseNotes: payload.releaseNotes
      };
      safeSetItem(LAST_CHECK_CACHE_KEY, JSON.stringify(cachePayload));

      const isNewer = compareSemver(payload.tag, APP_VERSION) > 0;
      const diskPatch = isNewer
        ? hydratePartialDiskStatus(payload.tag, payload.apkFileName, payload.apkSizeBytes)
        : {};

      return patchState({
        status: isNewer ? 'update_available' : 'up_to_date',
        latestTag: payload.tag,
        latestVersion: payload.tag.replace(/^v/i, '').split('-')[0],
        releaseUrl: cachePayload.releaseUrl,
        apkUrl: cachePayload.apkUrl,
        apkFileName: cachePayload.apkFileName,
        apkSizeBytes: cachePayload.apkSizeBytes,
        releaseNotes: cachePayload.releaseNotes,
        lastCheckedAt: checkedAt,
        errorText: undefined,
        message: undefined,
        ...diskPatch
      });
    };

    try {
      // Attempt 1: Standard GitHub REST API with 12s AbortController timeout
      try {
        const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
        const timer = controller ? setTimeout(() => controller.abort(), 12_000) : null;
        try {
          const resp = await fetch(GITHUB_LATEST_RELEASE_API, {
            headers: { Accept: 'application/vnd.github+json' },
            cache: 'no-store',
            signal: controller?.signal
          });
          if (!resp.ok) {
            webHttpStatus = resp.status;
            throw new Error(`HTTP ${resp.status}`);
          }
          const data = (await resp.json()) as {
            tag_name?: string;
            html_url?: string;
            body?: string;
            assets?: Array<{
              name?: string;
              size?: number;
              browser_download_url?: string;
            }>;
          };
          const tag = String(data.tag_name || '').trim();
          if (!tag) {
            throw new Error('No release tag');
          }
          const assets = Array.isArray(data.assets) ? data.assets : [];
          const apkAsset =
            assets.find((a) => String(a.name || '').endsWith('-release.apk')) ||
            assets.find((a) => String(a.name || '').endsWith('.apk'));

          return finalizeRelease({
            tag,
            releaseUrl: data.html_url,
            apkUrl: apkAsset?.browser_download_url,
            apkFileName: apkAsset?.name,
            apkSizeBytes: typeof apkAsset?.size === 'number' ? apkAsset.size : undefined,
            releaseNotes: typeof data.body === 'string' ? data.body.trim().slice(0, 260) : undefined
          });
        } catch (err) {
          if (err instanceof Error && err.name === 'AbortError') {
            webTimedOut = true;
          }
          throw err;
        } finally {
          if (timer) clearTimeout(timer);
        }
      } catch {
        // Attempt 2: Native Android bridge fallback (uses /releases/latest redirect -> bypasses 60/hr API rate limit & WebView CORS)
        const bridge = getNativeUpdaterBridge();
        if (bridge && typeof bridge.checkLatestGithubRelease === 'function') {
          try {
            const rawNative = bridge.checkLatestGithubRelease(GITHUB_REPO_SLUG);
            const parsedNative = JSON.parse(rawNative || '{}') as {
              ok?: boolean;
              tag_name?: string;
              html_url?: string;
              apk_url?: string;
              apk_file_name?: string;
              apk_size_bytes?: number;
              http_status?: number;
            };
            if (parsedNative.ok && parsedNative.tag_name) {
              return finalizeRelease({
                tag: String(parsedNative.tag_name).trim(),
                releaseUrl: parsedNative.html_url,
                apkUrl: parsedNative.apk_url,
                apkFileName: parsedNative.apk_file_name,
                apkSizeBytes:
                  typeof parsedNative.apk_size_bytes === 'number' && parsedNative.apk_size_bytes > 0
                    ? parsedNative.apk_size_bytes
                    : undefined
              });
            }
            if (!webHttpStatus && typeof parsedNative.http_status === 'number') {
              webHttpStatus = parsedNative.http_status;
            }
          } catch {
            // Fall through to descriptive error state
          }
        }
        throw new Error('All release check paths failed');
      }
    } catch {
      if (silent && state.status === 'idle') {
        return { ...state };
      }
      const errorText =
        webHttpStatus === 403 || webHttpStatus === 429
          ? 'تجاوزت الشبكة حد طلبات GitHub مؤقتاً (HTTP 403) — يمكنك فتح صفحة الإصدارات مباشرة.'
          : webTimedOut
            ? 'انتهت مهلة الاتصال بـ GitHub — تحقق من الشبكة أو افتح صفحة الإصدارات.'
            : 'تعذر الاتصال بـ GitHub للتحقق من التحديثات حالياً — يمكنك فتح صفحة الإصدارات مباشرة.';
      return patchState({
        status: 'error',
        releaseUrl: GITHUB_RELEASES_LATEST_PAGE,
        errorText
      });
    } finally {
      inflightCheckPromise = null;
    }
  })();

  return inflightCheckPromise;
}

export function startInAppApkUpdate(): { ok: boolean; error?: string } {
  ensureNativeProgressListener();
  const apkUrl = state.apkUrl;
  const fallbackUrl = state.releaseUrl;
  if (!apkUrl) {
    if (fallbackUrl && typeof window !== 'undefined') {
      window.open(fallbackUrl, '_blank', 'noopener,noreferrer');
      return { ok: true };
    }
    patchState({
      status: 'error',
      errorText: 'رابط حزمة APK غير متوفر لهذا الإصدار.'
    });
    return { ok: false, error: 'Missing APK URL' };
  }

  const nativeBridge = getNativeUpdaterBridge();
  if (nativeBridge && typeof nativeBridge.downloadAndInstallApk === 'function') {
    const isResuming = state.status === 'paused' && state.downloadedBytes > 0;
    patchState({
      status: 'downloading',
      errorText: undefined,
      message: isResuming
        ? `جاري استكمال التحميل في الخلفية من ${state.downloadPercent}%...`
        : 'يستمر التحميل في الخلفية حتى عند الخروج من التطبيق.'
    });
    try {
      const raw = nativeBridge.downloadAndInstallApk(
        apkUrl,
        state.latestTag || state.latestVersion || 'latest',
        state.apkFileName || `UMEDT-${state.latestTag || 'latest'}-release.apk`
      );
      const parsed = JSON.parse(raw || '{}') as {
        ok?: boolean;
        alreadyRunning?: boolean;
        error?: string;
      };
      if (parsed.alreadyRunning) {
        return { ok: true };
      }
      if (!parsed.ok) {
        patchState({
          status: 'error',
          errorText: parsed.error || 'تعذر بدء تحميل التحديث.'
        });
        return { ok: false, error: parsed.error };
      }
      return { ok: true };
    } catch {
      patchState({
        status: 'error',
        errorText: 'تعذر التواصل مع محرك التحميل في الجهاز.'
      });
      return { ok: false, error: 'Bridge call failed' };
    }
  }

  if (typeof window !== 'undefined') {
    window.open(apkUrl, '_blank', 'noopener,noreferrer');
  }
  return { ok: true };
}

export function pauseInAppApkUpdate(): void {
  const nativeBridge = getNativeUpdaterBridge();
  if (nativeBridge && typeof nativeBridge.pauseApkDownload === 'function') {
    try {
      nativeBridge.pauseApkDownload();
      return;
    } catch {
      // fall through
    }
  }
  patchState({
    status: 'paused',
    message: 'تم إيقاف التحميل مؤقتاً.'
  });
}

export function retryInstallDownloadedApk(): { ok: boolean; error?: string } {
  const nativeBridge = getNativeUpdaterBridge();
  if (nativeBridge && typeof nativeBridge.installPendingApk === 'function') {
    try {
      const raw = nativeBridge.installPendingApk();
      const parsed = JSON.parse(raw || '{}') as { ok?: boolean; error?: string };
      if (!parsed.ok) {
        return startInAppApkUpdate();
      }
      return { ok: true };
    } catch {
      return startInAppApkUpdate();
    }
  }
  return startInAppApkUpdate();
}

export function cancelInAppApkUpdate(): void {
  const nativeBridge = getNativeUpdaterBridge();
  if (nativeBridge && typeof nativeBridge.cancelApkDownload === 'function') {
    try {
      nativeBridge.cancelApkDownload();
    } catch {
      // ignore
    }
  }
  patchState({
    status: state.latestTag ? 'update_available' : 'idle',
    downloadPercent: 0,
    downloadedBytes: 0,
    message: 'تم إلغاء التحميل.'
  });
}
