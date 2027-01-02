import React, { useState, useEffect, useCallback } from 'react';
import {
  HardDrive,
  RefreshCw,
  Sparkles,
  Download,
  CheckCircle2,
  Trash2,
  ShieldCheck,
  Pause,
  Play,
  ExternalLink
} from 'lucide-react';
import { APP_VERSION } from '../services/dataPlatformService';
import { countStoreItems, IDB_STORES } from '../services/indexedDbService';
import {
  AppReleaseUpdateState,
  GITHUB_RELEASES_LATEST_PAGE,
  cancelInAppApkUpdate,
  checkForAppUpdate,
  formatBytesReadable,
  getAppUpdateState,
  pauseInAppApkUpdate,
  retryInstallDownloadedApk,
  startInAppApkUpdate,
  subscribeAppUpdateState
} from '../services/appReleaseUpdaterService';

interface StorageHealthMetrics {
  totalBytes: number;
  dictionaryBytes: number;
  topicsBytes: number;
  quizAndMapsBytes: number;
  cacheAndBackupsBytes: number;
  idbTopicsCount: number;
  idbTermsCount: number;
}

// Realistic Android WebView localStorage ceiling (~10 MB UTF-8)
const LOCAL_STORAGE_BUDGET_BYTES = 10 * 1024 * 1024;

function measureUtf8Bytes(text: string): number {
  try {
    return new Blob([text]).size;
  } catch {
    return text.length;
  }
}

function measureLocalStorageBytes(): {
  totalBytes: number;
  dictionaryBytes: number;
  topicsBytes: number;
  quizAndMapsBytes: number;
  cacheAndBackupsBytes: number;
} {
  let totalBytes = 0;
  let dictionaryBytes = 0;
  let topicsBytes = 0;
  let quizAndMapsBytes = 0;
  let cacheAndBackupsBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const v = window.localStorage.getItem(k) || '';
      const entryBytes = measureUtf8Bytes(k) + measureUtf8Bytes(v);
      totalBytes += entryBytes;
      const lower = k.toLowerCase();
      if (lower.includes('topics')) {
        topicsBytes += entryBytes;
      } else if (
        lower.includes('terms') ||
        lower.includes('sentences') ||
        lower.includes('affix') ||
        lower.includes('abbrev') ||
        lower.includes('drug')
      ) {
        dictionaryBytes += entryBytes;
      } else if (
        lower.includes('quiz') ||
        lower.includes('mind_map') ||
        lower.includes('mindmap') ||
        lower.includes('drawing') ||
        lower.includes('media')
      ) {
        quizAndMapsBytes += entryBytes;
      } else if (
        lower.includes('cache') ||
        lower.includes('mirror') ||
        lower.includes('backup') ||
        lower.includes('explanation')
      ) {
        cacheAndBackupsBytes += entryBytes;
      }
    }
  } catch {
    // ignore
  }
  return {
    totalBytes,
    dictionaryBytes,
    topicsBytes,
    quizAndMapsBytes,
    cacheAndBackupsBytes
  };
}

export const StorageAndReleaseCard: React.FC<{
  showToast?: (msg: string, tone?: 'success' | 'info') => void;
}> = ({ showToast }) => {
  const [cleanFeedback, setCleanFeedback] = useState<string>('');
  const [metrics, setMetrics] = useState<StorageHealthMetrics>(() => ({
    ...measureLocalStorageBytes(),
    idbTopicsCount: 0,
    idbTermsCount: 0
  }));
  const [releaseState, setReleaseState] = useState<AppReleaseUpdateState>(() => getAppUpdateState());

  useEffect(() => {
    const unsubscribe = subscribeAppUpdateState(setReleaseState);
    return unsubscribe;
  }, []);

  const refreshMetrics = useCallback(async () => {
    const ls = measureLocalStorageBytes();
    let idbTopicsCount = 0;
    let idbTermsCount = 0;
    try {
      [idbTopicsCount, idbTermsCount] = await Promise.all([
        countStoreItems(IDB_STORES.TOPICS),
        countStoreItems(IDB_STORES.TERMS)
      ]);
    } catch {
      // ignore IndexedDB errors
    }
    setMetrics({
      ...ls,
      idbTopicsCount,
      idbTermsCount
    });
  }, []);

  useEffect(() => {
    void refreshMetrics();
  }, [refreshMetrics]);

  const usagePercent = Math.min(
    100,
    Math.round((metrics.totalBytes / LOCAL_STORAGE_BUDGET_BYTES) * 100)
  );
  const barColor =
    usagePercent >= 85
      ? 'bg-rose-500'
      : usagePercent >= 65
        ? 'bg-amber-500'
        : 'bg-emerald-500';

  const handleCleanSafeCache = () => {
    let freedBytes = 0;
    const evictableKeys = [
      'umed_unified_cloud_mirror_v1',
      'dictengine_term_explanations_cache_v1',
      'dictengine_recent_search_cache_v1',
      'umedt_last_release_check_v1'
    ];
    try {
      for (const key of evictableKeys) {
        const val = window.localStorage.getItem(key);
        if (val) {
          freedBytes += measureUtf8Bytes(val);
          window.localStorage.removeItem(key);
        }
      }
      const rawHistory = window.localStorage.getItem('dictengine_umd_backup_history_v1');
      if (rawHistory) {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed) && parsed.length > 1) {
          const kept = JSON.stringify(parsed.slice(0, 1));
          freedBytes += Math.max(0, measureUtf8Bytes(rawHistory) - measureUtf8Bytes(kept));
          window.localStorage.setItem('dictengine_umd_backup_history_v1', kept);
        }
      }
    } catch {
      // ignore
    }
    void refreshMetrics();
    const msg =
      freedBytes > 0
        ? `تم تنظيف الكاش الآمن وتحرير ${formatBytesReadable(freedBytes)}`
        : 'التخزين نظيف بالفعل ولا يوجد كاش زائد';
    setCleanFeedback(msg);
    showToast?.(msg, 'success');
  };

  const handleCheckLatestRelease = async () => {
    await checkForAppUpdate({ force: true, silent: false });
  };

  const latestVersionLabel = releaseState.latestVersion
    ? `v${releaseState.latestVersion}`
    : releaseState.latestTag || '';

  const showProgressBar =
    releaseState.status === 'downloading' ||
    (releaseState.status === 'paused' && releaseState.downloadedBytes > 0);

  return (
    <div
      dir="rtl"
      className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 p-4 space-y-3.5"
    >
      {/* Storage Health Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
          <HardDrive className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>صحة التخزين المحلي</span>
        </div>
        <span
          dir="ltr"
          className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums shrink-0"
        >
          {formatBytesReadable(metrics.totalBytes)} / 10 MB ({usagePercent}%)
        </span>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(4, usagePercent)}%` }}
        />
      </div>

      {/* Compact Metrics Grid (Full Category Breakdown + BiDi-Safe Numbers) */}
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 font-bold truncate">القاموس والمصطلحات</span>
          <span
            dir="ltr"
            className="font-mono font-extrabold text-slate-800 dark:text-slate-200 shrink-0 tabular-nums"
          >
            {formatBytesReadable(metrics.dictionaryBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 font-bold truncate">المواضيع</span>
          <span
            dir="ltr"
            className="font-mono font-extrabold text-slate-800 dark:text-slate-200 shrink-0 tabular-nums"
          >
            {formatBytesReadable(metrics.topicsBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 font-bold truncate">الأسئلة والخرائط</span>
          <span
            dir="ltr"
            className="font-mono font-extrabold text-slate-800 dark:text-slate-200 shrink-0 tabular-nums"
          >
            {formatBytesReadable(metrics.quizAndMapsBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between gap-2">
          <span className="text-slate-500 dark:text-slate-400 font-bold truncate">كاش ونسخ</span>
          <span
            dir="ltr"
            className="font-mono font-extrabold text-slate-800 dark:text-slate-200 shrink-0 tabular-nums"
          >
            {formatBytesReadable(metrics.cacheAndBackupsBytes)}
          </span>
        </div>
      </div>

      {/* IndexedDB Mirror Status Pill */}
      <div className="px-3 py-2 rounded-xl bg-emerald-500/8 dark:bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-between gap-2 text-[11px]">
        <span className="text-slate-600 dark:text-slate-300 font-bold">
          نسخة <span dir="ltr" className="font-mono">IndexedDB</span> الاحتياطية
        </span>
        <span className="font-extrabold text-emerald-600 dark:text-emerald-400 shrink-0">
          {metrics.idbTopicsCount} موضوع
        </span>
      </div>

      {/* Safe Cache Clean Button */}
      <button
        type="button"
        onClick={handleCleanSafeCache}
        className="w-full h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
        <span>تنظيف الكاش الآمن (بدون حذف المواضيع أو المصطلحات)</span>
      </button>
      {cleanFeedback && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
          {cleanFeedback}
        </div>
      )}

      {/* In-App Update & GitHub Release Check Section */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <div className="min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
              <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span>الإصدار الحالي:</span>
              <span dir="ltr" className="font-mono text-emerald-600 dark:text-emerald-400">
                v{APP_VERSION}
              </span>
            </div>

            {releaseState.status === 'up_to_date' && (
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
                <CheckCircle2 className="w-3 h-3 shrink-0" />
                <span>أنت على أحدث إصدار متاح</span>
              </div>
            )}

            {releaseState.status === 'update_available' && latestVersionLabel && (
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1.5 mt-0.5">
                <span>يتوفر تحديث جديد</span>
                <span dir="ltr" className="font-mono font-extrabold">
                  {latestVersionLabel}
                </span>
                {releaseState.apkSizeBytes ? (
                  <span dir="ltr" className="font-mono text-slate-400">
                    ({formatBytesReadable(releaseState.apkSizeBytes)})
                  </span>
                ) : null}
              </div>
            )}

            {releaseState.status === 'paused' && (
              <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
                {releaseState.message || 'التحميل متوقف مؤقتاً — يمكنك الاستكمال من نفس النقطة.'}
              </div>
            )}

            {releaseState.status === 'permission_required' && (
              <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 flex items-center gap-1 mt-0.5">
                <ShieldCheck className="w-3.5 h-3.5 shrink-0" />
                <span>{releaseState.message}</span>
              </div>
            )}

            {(releaseState.status === 'installing' || releaseState.status === 'downloaded') && (
              <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 mt-0.5">
                {releaseState.message || 'التحديث جاهز للتثبيت'}
              </div>
            )}

            {releaseState.status === 'error' && (
              <div className="space-y-1 mt-0.5">
                <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400">
                  {releaseState.errorText}
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const targetUrl = releaseState.releaseUrl || GITHUB_RELEASES_LATEST_PAGE;
                    const bridge = (window as unknown as {
                      UMEDAndroidBridge?: { openExternalUrl?: (u: string, m: string) => string };
                    }).UMEDAndroidBridge;
                    if (bridge && typeof bridge.openExternalUrl === 'function') {
                      try {
                        bridge.openExternalUrl(targetUrl, '');
                        return;
                      } catch {
                        // Fall through to window.open
                      }
                    }
                    window.open(targetUrl, '_blank', 'noopener,noreferrer');
                  }}
                  className="inline-flex items-center gap-1 text-[11px] font-extrabold text-sky-600 dark:text-sky-400 hover:underline"
                >
                  <ExternalLink className="w-3 h-3 shrink-0" />
                  <span>فتح صفحة الإصدارات على GitHub</span>
                </button>
              </div>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {releaseState.status === 'downloading' ? (
              <button
                type="button"
                onClick={pauseInAppApkUpdate}
                className="h-9 px-3 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>إيقاف مؤقت</span>
              </button>
            ) : releaseState.status === 'paused' ? (
              <>
                <button
                  type="button"
                  onClick={() => startInAppApkUpdate()}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1 whitespace-nowrap transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>استكمال</span>
                </button>
                <button
                  type="button"
                  onClick={cancelInAppApkUpdate}
                  className="h-9 px-2.5 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-xs font-extrabold whitespace-nowrap transition-colors"
                >
                  إلغاء
                </button>
              </>
            ) : releaseState.status === 'permission_required' ||
              releaseState.status === 'installing' ||
              releaseState.status === 'downloaded' ? (
              <button
                type="button"
                onClick={() => retryInstallDownloadedApk()}
                className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت الآن</span>
              </button>
            ) : releaseState.status === 'update_available' ? (
              <>
                <button
                  type="button"
                  onClick={() => startInAppApkUpdate()}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تحميل وتثبيت</span>
                </button>
                <button
                  type="button"
                  title="فحص وجود إصدار أحدث"
                  aria-label="فحص وجود إصدار أحدث"
                  onClick={() => void handleCheckLatestRelease()}
                  className="h-9 w-9 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 inline-flex items-center justify-center shrink-0 transition-colors"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                disabled={releaseState.status === 'checking'}
                onClick={() => void handleCheckLatestRelease()}
                className="h-9 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors disabled:opacity-50"
              >
                <RefreshCw
                  className={`w-3.5 h-3.5 ${releaseState.status === 'checking' ? 'animate-spin' : ''}`}
                />
                <span>{releaseState.status === 'checking' ? 'جاري الفحص...' : 'فحص الإصدار'}</span>
              </button>
            )}
          </div>
        </div>

        {/* Live In-App Download / Paused Progress Bar */}
        {showProgressBar && (
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px] font-mono text-slate-600 dark:text-slate-300">
              <span className="font-sans font-bold">
                {releaseState.status === 'paused'
                  ? 'التقدم المحفوظ للاستكمال'
                  : releaseState.message || 'جاري تحميل الحزمة داخل التطبيق...'}
              </span>
              <span
                dir="ltr"
                className={`font-bold shrink-0 ${
                  releaseState.status === 'paused'
                    ? 'text-amber-600 dark:text-amber-400'
                    : 'text-emerald-600 dark:text-emerald-400'
                }`}
              >
                {releaseState.downloadPercent}%
                {releaseState.downloadedBytes > 0
                  ? ` (${formatBytesReadable(releaseState.downloadedBytes)}${
                      releaseState.totalBytes > 0
                        ? ` / ${formatBytesReadable(releaseState.totalBytes)}`
                        : ''
                    })`
                  : ''}
              </span>
            </div>
            <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
              <div
                className={`h-full rounded-full transition-all duration-200 ${
                  releaseState.status === 'paused' ? 'bg-amber-500' : 'bg-emerald-500'
                }`}
                style={{ width: `${Math.max(4, releaseState.downloadPercent)}%` }}
              />
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
