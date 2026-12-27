import React, { useEffect, useState } from 'react';
import { Download, Sparkles, X, ShieldCheck, RefreshCw, Pause, Play } from 'lucide-react';
import {
  AppReleaseUpdateState,
  cancelInAppApkUpdate,
  checkForAppUpdate,
  dismissUpdateBannerForCurrentRelease,
  formatBytesReadable,
  getAppUpdateState,
  pauseInAppApkUpdate,
  retryInstallDownloadedApk,
  startInAppApkUpdate,
  subscribeAppUpdateState
} from '../services/appReleaseUpdaterService';

interface AppUpdateBannerProps {
  simulatedOffline?: boolean;
}

export const AppUpdateBanner: React.FC<AppUpdateBannerProps> = ({ simulatedOffline = false }) => {
  const [updateState, setUpdateState] = useState<AppReleaseUpdateState>(() => getAppUpdateState());

  useEffect(() => {
    const unsubscribe = subscribeAppUpdateState(setUpdateState);
    return unsubscribe;
  }, []);

  useEffect(() => {
    if (simulatedOffline) return;
    if (typeof navigator !== 'undefined' && navigator.onLine === false) return;
    const timer = window.setTimeout(() => {
      void checkForAppUpdate({ force: false, silent: true });
    }, 2400);
    return () => window.clearTimeout(timer);
  }, [simulatedOffline]);

  const isActiveUpdateFlow =
    updateState.status === 'update_available' ||
    updateState.status === 'downloading' ||
    updateState.status === 'paused' ||
    updateState.status === 'downloaded' ||
    updateState.status === 'installing' ||
    updateState.status === 'permission_required' ||
    (updateState.status === 'error' && Boolean(updateState.latestTag));

  if (!isActiveUpdateFlow) return null;

  const isDismissed =
    updateState.status === 'update_available' &&
    Boolean(updateState.latestTag) &&
    updateState.dismissedBannerTag === updateState.latestTag;

  if (isDismissed) return null;

  const versionLabel = updateState.latestVersion
    ? `v${updateState.latestVersion}`
    : updateState.latestTag || '';

  const showProgressBar =
    updateState.status === 'downloading' ||
    (updateState.status === 'paused' && updateState.downloadedBytes > 0);

  return (
    <div
      dir="rtl"
      className="sticky top-12 z-20 w-full px-3 sm:px-6 lg:px-8 pt-2 pb-1 bg-slate-50/90 dark:bg-slate-950/90 backdrop-blur-md"
    >
      <div className="max-w-7xl mx-auto rounded-2xl border border-emerald-500/35 bg-gradient-to-l from-emerald-500/15 via-teal-500/10 to-slate-900/5 dark:from-emerald-500/20 dark:via-teal-500/10 dark:to-slate-900/95 px-3.5 py-2.5 shadow-lg shadow-emerald-950/10">
        <div className="flex items-center justify-between gap-2.5">
          <div className="flex items-center gap-2 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/20 border border-emerald-500/35 flex items-center justify-center shrink-0">
              {updateState.status === 'permission_required' ? (
                <ShieldCheck className="w-4 h-4 text-amber-500 dark:text-amber-400" />
              ) : (
                <Sparkles className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
              )}
            </div>

            <div className="min-w-0">
              <div className="flex items-center gap-1.5 flex-wrap">
                <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                  {updateState.status === 'downloading'
                    ? 'جاري تحميل التحديث...'
                    : updateState.status === 'paused'
                      ? 'التحميل متوقف مؤقتاً'
                      : updateState.status === 'permission_required'
                        ? 'يلزم إذن التثبيت'
                        : updateState.status === 'installing' || updateState.status === 'downloaded'
                          ? 'التحديث جاهز للتثبيت'
                          : 'تحديث جديد متاح'}
                </span>
                {versionLabel && (
                  <span
                    dir="ltr"
                    className="px-1.5 py-0.5 rounded-md bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[10px] font-mono font-extrabold"
                  >
                    {versionLabel}
                  </span>
                )}
                {updateState.apkSizeBytes && updateState.status === 'update_available' && (
                  <span
                    dir="ltr"
                    className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400"
                  >
                    {formatBytesReadable(updateState.apkSizeBytes)}
                  </span>
                )}
              </div>

              {showProgressBar ? (
                <div className="flex items-center gap-2 mt-0.5 text-[10px] font-mono text-slate-600 dark:text-slate-300 flex-wrap">
                  <span
                    dir="ltr"
                    className={`font-bold ${
                      updateState.status === 'paused'
                        ? 'text-amber-600 dark:text-amber-400'
                        : 'text-emerald-600 dark:text-emerald-400'
                    }`}
                  >
                    {updateState.downloadPercent}%
                  </span>
                  {updateState.downloadedBytes > 0 && (
                    <span dir="ltr">
                      {formatBytesReadable(updateState.downloadedBytes)}
                      {updateState.totalBytes > 0
                        ? ` / ${formatBytesReadable(updateState.totalBytes)}`
                        : ''}
                    </span>
                  )}
                  {updateState.message && (
                    <span className="font-sans font-bold text-slate-500 dark:text-slate-400 truncate">
                      {updateState.message}
                    </span>
                  )}
                </div>
              ) : updateState.errorText ? (
                <div className="text-[11px] font-bold text-rose-600 dark:text-rose-400 truncate mt-0.5">
                  {updateState.errorText}
                </div>
              ) : updateState.message ? (
                <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 truncate mt-0.5">
                  {updateState.message}
                </div>
              ) : null}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {updateState.status === 'downloading' ? (
              <button
                type="button"
                onClick={pauseInAppApkUpdate}
                className="h-8 px-2.5 rounded-xl bg-amber-500/15 hover:bg-amber-500/25 border border-amber-500/35 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
              >
                <Pause className="w-3.5 h-3.5" />
                <span>إيقاف مؤقت</span>
              </button>
            ) : updateState.status === 'paused' ? (
              <>
                <button
                  type="button"
                  onClick={() => startInAppApkUpdate()}
                  className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
                >
                  <Play className="w-3.5 h-3.5" />
                  <span>استكمال</span>
                </button>
                <button
                  type="button"
                  onClick={cancelInAppApkUpdate}
                  className="h-8 px-2 rounded-xl bg-rose-500/15 hover:bg-rose-500/25 border border-rose-500/30 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold transition-colors"
                >
                  إلغاء
                </button>
              </>
            ) : updateState.status === 'permission_required' ||
              updateState.status === 'installing' ||
              updateState.status === 'downloaded' ? (
              <button
                type="button"
                onClick={() => retryInstallDownloadedApk()}
                className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تثبيت الآن</span>
              </button>
            ) : updateState.status === 'error' ? (
              <button
                type="button"
                onClick={() => startInAppApkUpdate()}
                className="h-8 px-3 rounded-xl bg-amber-600 hover:bg-amber-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors"
              >
                <RefreshCw className="w-3.5 h-3.5" />
                <span>إعادة المحاولة</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => startInAppApkUpdate()}
                className="h-8 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 shadow-sm transition-colors"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تحميل وتثبيت</span>
              </button>
            )}

            {updateState.status !== 'downloading' && updateState.status !== 'paused' && (
              <button
                type="button"
                aria-label="إغلاق إشعار التحديث"
                onClick={dismissUpdateBannerForCurrentRelease}
                className="w-8 h-8 rounded-xl text-slate-500 hover:text-slate-800 dark:text-slate-400 dark:hover:text-white hover:bg-slate-200/60 dark:hover:bg-slate-800/70 inline-flex items-center justify-center transition-colors"
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        </div>

        {showProgressBar && (
          <div className="mt-2 w-full h-1.5 rounded-full bg-slate-200/80 dark:bg-slate-800 overflow-hidden">
            <div
              className={`h-full rounded-full transition-all duration-200 ${
                updateState.status === 'paused' ? 'bg-amber-500' : 'bg-emerald-500'
              }`}
              style={{ width: `${Math.max(4, updateState.downloadPercent)}%` }}
            />
          </div>
        )}
      </div>
    </div>
  );
};
