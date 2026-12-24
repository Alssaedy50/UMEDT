import React, { useState, useEffect, useCallback } from 'react';
import { HardDrive, RefreshCw, Sparkles, ExternalLink, CheckCircle2, Trash2 } from 'lucide-react';
import { APP_VERSION } from '../services/dataPlatformService';
import { countStoreItems, IDB_STORES } from '../services/indexedDbService';

interface StorageHealthMetrics {
  totalBytes: number;
  topicsBytes: number;
  cloudMirrorBytes: number;
  backupsBytes: number;
  idbTopicsCount: number;
  idbTermsCount: number;
}

interface ReleaseCheckState {
  status: 'idle' | 'checking' | 'up_to_date' | 'update_available' | 'error';
  latestTag?: string;
  releaseUrl?: string;
  apkUrl?: string;
  errorText?: string;
}

const LOCAL_STORAGE_BUDGET_BYTES = 5 * 1024 * 1024; // ~5 MB Android WebView localStorage budget

function formatSizeKbMb(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function compareSemver(a: string, b: string): number {
  const cleanA = a.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  const cleanB = b.replace(/^v/i, '').split('-')[0].split('.').map((n) => parseInt(n, 10) || 0);
  for (let i = 0; i < 3; i += 1) {
    const diff = (cleanA[i] || 0) - (cleanB[i] || 0);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  return 0;
}

function measureLocalStorageBytes(): {
  totalBytes: number;
  topicsBytes: number;
  cloudMirrorBytes: number;
  backupsBytes: number;
} {
  let totalBytes = 0;
  let topicsBytes = 0;
  let cloudMirrorBytes = 0;
  let backupsBytes = 0;
  try {
    for (let i = 0; i < window.localStorage.length; i += 1) {
      const k = window.localStorage.key(i);
      if (!k) continue;
      const v = window.localStorage.getItem(k) || '';
      const entryBytes = (k.length + v.length) * 2;
      totalBytes += entryBytes;
      if (k === 'dictengine_umd_topics_v2') topicsBytes = entryBytes;
      else if (k === 'umed_unified_cloud_mirror_v1') cloudMirrorBytes = entryBytes;
      else if (k === 'dictengine_umd_backup_history_v1') backupsBytes = entryBytes;
    }
  } catch {
    // ignore
  }
  return { totalBytes, topicsBytes, cloudMirrorBytes, backupsBytes };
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
  const [releaseState, setReleaseState] = useState<ReleaseCheckState>({ status: 'idle' });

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
      : usagePercent >= 60
      ? 'bg-amber-500'
      : 'bg-emerald-500';

  const handleCleanSafeCache = () => {
    let freedBytes = 0;
    try {
      const mirror = window.localStorage.getItem('umed_unified_cloud_mirror_v1');
      if (mirror) {
        freedBytes += mirror.length * 2;
        window.localStorage.removeItem('umed_unified_cloud_mirror_v1');
      }
      const rawHistory = window.localStorage.getItem('dictengine_umd_backup_history_v1');
      if (rawHistory) {
        const parsed = JSON.parse(rawHistory);
        if (Array.isArray(parsed) && parsed.length > 1) {
          const kept = JSON.stringify(parsed.slice(0, 1));
          freedBytes += Math.max(0, (rawHistory.length - kept.length) * 2);
          window.localStorage.setItem('dictengine_umd_backup_history_v1', kept);
        }
      }
    } catch {
      // ignore
    }
    void refreshMetrics();
    const msg =
      freedBytes > 0
        ? `تم تنظيف الكاش الآمن وتحرير ${formatSizeKbMb(freedBytes)}`
        : 'التخزين نظيف بالفعل ولا يوجد كاش زائد';
    setCleanFeedback(msg);
    showToast?.(msg, 'success');
  };

  const handleCheckLatestRelease = async () => {
    setReleaseState({ status: 'checking' });
    try {
      const resp = await fetch('https://api.github.com/repos/Alssaedy50/UMEDT/releases/latest', {
        headers: { Accept: 'application/vnd.github+json' }
      });
      if (!resp.ok) {
        throw new Error(`HTTP ${resp.status}`);
      }
      const data = (await resp.json()) as {
        tag_name?: string;
        html_url?: string;
        assets?: Array<{ name?: string; browser_download_url?: string }>;
      };
      const tag = String(data.tag_name || '').trim();
      if (!tag) {
        throw new Error('No release tag');
      }
      const apkAsset = (data.assets || []).find((a) =>
        String(a.name || '').endsWith('-release.apk')
      );
      if (compareSemver(tag, APP_VERSION) > 0) {
        setReleaseState({
          status: 'update_available',
          latestTag: tag,
          releaseUrl: data.html_url,
          apkUrl: apkAsset?.browser_download_url || data.html_url
        });
      } else {
        setReleaseState({
          status: 'up_to_date',
          latestTag: tag,
          releaseUrl: data.html_url
        });
      }
    } catch {
      setReleaseState({
        status: 'error',
        errorText: 'تعذر الاتصال بـ GitHub حالياً'
      });
    }
  };

  return (
    <div
      dir="auto"
      className="rounded-3xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 p-4 space-y-3.5"
    >
      {/* Storage Health Header */}
      <div className="flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 text-sm font-extrabold text-slate-900 dark:text-white">
          <HardDrive className="w-4 h-4 text-emerald-500 shrink-0" />
          <span>صحة التخزين المحلي</span>
        </div>
        <span className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
          {formatSizeKbMb(metrics.totalBytes)} / 5 MB ({usagePercent}%)
        </span>
      </div>

      {/* Progress Bar */}
      <div className="w-full h-2 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
        <div
          className={`h-full rounded-full transition-all duration-300 ${barColor}`}
          style={{ width: `${Math.max(4, usagePercent)}%` }}
        />
      </div>

      {/* Compact Metrics Grid */}
      <div className="grid grid-cols-2 gap-2 text-[11px]">
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400 font-bold">المواضيع</span>
          <span className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
            {formatSizeKbMb(metrics.topicsBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400 font-bold">كاش سحابي</span>
          <span className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
            {formatSizeKbMb(metrics.cloudMirrorBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400 font-bold">النسخ الاحتياطية</span>
          <span className="font-mono font-extrabold text-slate-800 dark:text-slate-200">
            {formatSizeKbMb(metrics.backupsBytes)}
          </span>
        </div>
        <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800/70 flex items-center justify-between">
          <span className="text-slate-500 dark:text-slate-400 font-bold">نسخة IndexedDB</span>
          <span className="font-mono font-extrabold text-emerald-600 dark:text-emerald-400">
            {metrics.idbTopicsCount} موضوع
          </span>
        </div>
      </div>

      {/* Safe Cache Clean Button */}
      <button
        type="button"
        onClick={handleCleanSafeCache}
        className="w-full h-9 px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center justify-center gap-1.5 transition-colors"
      >
        <Trash2 className="w-3.5 h-3.5 text-emerald-500" />
        <span>تنظيف الكاش الآمن (بدون حذف المواضيع أو المصطلحات)</span>
      </button>
      {cleanFeedback && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/20 px-3 py-2 text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
          {cleanFeedback}
        </div>
      )}

      {/* GitHub Release Check Row */}
      <div className="pt-3 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="min-w-0">
          <div className="text-xs font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
            <Sparkles className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span>الإصدار الحالي: v{APP_VERSION}</span>
          </div>
          {releaseState.status === 'up_to_date' && (
            <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center gap-1 mt-0.5">
              <CheckCircle2 className="w-3 h-3 shrink-0" />
              <span>أنت على أحدث إصدار متاح</span>
            </div>
          )}
          {releaseState.status === 'error' && (
            <div className="text-[11px] font-bold text-amber-600 dark:text-amber-400 mt-0.5">
              {releaseState.errorText}
            </div>
          )}
        </div>

        {releaseState.status === 'update_available' && releaseState.apkUrl ? (
          <a
            href={releaseState.apkUrl}
            target="_blank"
            rel="noopener noreferrer"
            className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <span>إصدار {releaseState.latestTag}</span>
            <ExternalLink className="w-3.5 h-3.5" />
          </a>
        ) : (
          <button
            type="button"
            disabled={releaseState.status === 'checking'}
            onClick={() => void handleCheckLatestRelease()}
            className="h-9 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors disabled:opacity-50"
          >
            <RefreshCw
              className={`w-3.5 h-3.5 ${releaseState.status === 'checking' ? 'animate-spin' : ''}`}
            />
            <span>{releaseState.status === 'checking' ? 'جاري الفحص...' : 'فحص الإصدار'}</span>
          </button>
        )}
      </div>
    </div>
  );
};
