import React, { useState } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import { createPortal } from 'react-dom';
import {
  Download,
  Smartphone,
  Wifi,
  WifiOff,
  X,
  ShieldCheck,
  Copy,
  Check,
  Archive,
  RefreshCw,
  FileJson
} from 'lucide-react';
import { usePWAInstall, useOnlineStatus } from '../hooks/usePWAInstall';

interface PWAInstallBannerProps {
  simulatedOffline: boolean;
  onToggleSimulatedOffline: () => void;
  onExportZipPackage?: () => void;
  onExportJsonBackup?: () => void;
  hideHeaderButtons?: boolean;
}

export const PWAInstallBanner: React.FC<PWAInstallBannerProps> = ({
  simulatedOffline,
  onToggleSimulatedOffline,
  onExportZipPackage,
  onExportJsonBackup,
  hideHeaderButtons = false
}) => {
  const {
    isInstallable,
    isInstalled,
    isIOS,
    isCapacitorNative,
    swNeedRefresh,
    swOfflineReady,
    install,
    applyServiceWorkerUpdate,
    dismissServiceWorkerUpdate,
    dismissOfflineReadyNotice
  } = usePWAInstall();
  const browserOnline = useOnlineStatus();
  const [showInstallModal, setShowInstallModal] = useState(false);
  useAndroidBackHandler(
    showInstallModal,
    () => {
      setShowInstallModal(false);
      return true;
    },
    BACK_PRIORITY.MODAL
  );
  const [copiedLink, setCopiedLink] = useState(false);

  const effectiveOnline = browserOnline && !simulatedOffline;

  const shareableAppUrl =
    typeof window !== 'undefined'
      ? window.location.origin.replace('//ais-dev-', '//ais-pre-')
      : '';

  const handleOpenInstallPrompt = async () => {
    if (isInstallable) {
      const accepted = await install();
      if (accepted) return;
    }
    setShowInstallModal(true);
  };

  const handleCopyAppUrl = () => {
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(shareableAppUrl);
      } else {
        const area = document.createElement('textarea');
        area.value = shareableAppUrl;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
      setCopiedLink(true);
      setTimeout(() => setCopiedLink(false), 2000);
    } catch {
      // Fallback
    }
  };

  const portalOverlays =
    typeof document !== 'undefined'
      ? createPortal(
          <>
            {/* Safe Service Worker Update Notification Banner (Preserves 100% of User Data) */}
            {swNeedRefresh && (
              <div
                dir="ltr"
                className="fixed top-20 inset-x-4 max-w-md mx-auto z-50 rounded-2xl bg-slate-900 dark:bg-slate-800 text-white p-4 shadow-2xl border-2 border-emerald-500 space-y-2.5"
              >
                <div className="flex items-start justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <RefreshCw className="w-4 h-4 text-emerald-400 shrink-0" />
                    <span className="text-xs font-extrabold">
                      A new app update is available (UMEDT PWA)
                    </span>
                  </div>
                  <button
                    type="button"
                    onClick={dismissServiceWorkerUpdate}
                    className="text-slate-400 hover:text-white p-1"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => void applyServiceWorkerUpdate()}
                    className="flex-1 py-2 px-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-slate-950 text-xs font-extrabold"
                  >
                    Update App Safely Now
                  </button>
                  <button
                    type="button"
                    onClick={dismissServiceWorkerUpdate}
                    className="py-2 px-3 rounded-xl bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs font-bold border border-slate-700"
                  >
                    Later
                  </button>
                </div>
              </div>
            )}

            {/* Service Worker Offline Ready Toast */}
            {swOfflineReady && !swNeedRefresh && (
              <div
                dir="ltr"
                className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] right-4 z-50 max-w-sm rounded-2xl bg-emerald-600 text-white px-4 py-3 shadow-xl border border-emerald-400 flex items-center justify-between gap-3 text-xs font-bold"
              >
                <div className="flex items-center gap-2">
                  <ShieldCheck className="w-4 h-4 shrink-0" />
                  <span>UMEDT app shell cached for offline use</span>
                </div>
                <button
                  type="button"
                  onClick={dismissOfflineReadyNotice}
                  className="px-2 py-1 rounded-lg bg-emerald-700 text-[10px] font-extrabold shrink-0"
                >
                  OK
                </button>
              </div>
            )}

            {/* Honest Offline Mode Banner */}
            {!effectiveOnline && (
              <div
                dir="ltr"
                className="fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] left-4 z-50 max-w-sm rounded-2xl bg-amber-500 text-slate-950 px-3.5 py-2.5 shadow-xl border border-amber-400 flex items-center justify-between gap-3 text-xs font-extrabold"
              >
                <div className="flex items-center gap-2">
                  <span className="h-2.5 w-2.5 rounded-full bg-slate-950 animate-pulse shrink-0" />
                  <div>
                    <div>Offline Mode Active</div>
                    <div className="text-[10px] font-semibold opacity-90">
                      Search, medical translator, and study tools work locally. Online sync requires a connection.
                    </div>
                  </div>
                </div>
                {simulatedOffline && (
                  <button
                    type="button"
                    onClick={onToggleSimulatedOffline}
                    className="px-2.5 py-1 rounded-lg bg-slate-950 text-amber-400 text-[10px] font-bold shrink-0"
                  >
                    Reconnect
                  </button>
                )}
              </div>
            )}

            {/* Full-Screen Centered PWA Installation & Cross-Environment Data Transfer Modal */}
            {showInstallModal && (
              <div
                dir="ltr"
                onClick={() => setShowInstallModal(false)}
                className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
              >
                <div
                  onClick={(e) => e.stopPropagation()}
                  className="w-full max-w-md max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl my-auto text-slate-900 dark:text-slate-100"
                >
                  <div className="flex items-center justify-between gap-2">
                    <div className="flex items-center gap-2.5">
                      <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                        <Smartphone className="w-5 h-5" />
                      </div>
                      <div>
                        <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                          Install UMEDT (PWA / Android) & Transfer Data
                        </h3>
                        <span className="text-[11px] text-emerald-600 dark:text-emerald-400 font-semibold block">
                          Standalone Progressive Web App (PWA) + Android APK
                        </span>
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => setShowInstallModal(false)}
                      className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white shrink-0"
                    >
                      <X className="w-4 h-4" />
                    </button>
                  </div>

                  {/* 1. PWA Installation Instructions on Android Chrome / iOS Safari */}
                  <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5 text-xs">
                    <div className="font-extrabold text-slate-900 dark:text-white">
                      1. Install Progressive Web App (PWA) on Android Chrome / iOS:
                    </div>

                    {isInstallable && (
                      <button
                        type="button"
                        onClick={() => void install()}
                        className="w-full min-h-[42px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center justify-center gap-2"
                      >
                        <Download className="w-4 h-4 shrink-0" />
                        <span>Install UMEDT Directly to Home Screen</span>
                      </button>
                    )}

                    <div className="flex items-center gap-1.5 min-w-0 w-full">
                      <input
                        type="text"
                        readOnly
                        dir="ltr"
                        value={shareableAppUrl}
                        className="flex-1 min-w-0 w-full px-2.5 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-[11px] font-mono text-left text-slate-700 dark:text-slate-300"
                      />
                      <button
                        type="button"
                        onClick={handleCopyAppUrl}
                        className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-[11px] font-extrabold flex items-center gap-1 shrink-0"
                      >
                        {copiedLink ? (
                          <>
                            <Check className="w-3.5 h-3.5" />
                            <span>Copied</span>
                          </>
                        ) : (
                          <>
                            <Copy className="w-3.5 h-3.5" />
                            <span>Copy Link</span>
                          </>
                        )}
                      </button>
                    </div>

                    {isIOS ? (
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <li>Open this link in Safari.</li>
                        <li>
                          Tap <strong>Share</strong>, then select{' '}
                          <strong>Add to Home Screen</strong>.
                        </li>
                      </ol>
                    ) : (
                      <ol className="list-decimal list-inside space-y-1 text-[11px] text-slate-600 dark:text-slate-300">
                        <li>
                          Open the production site or link above in <strong>Android Chrome</strong>.
                        </li>
                        <li>
                          Open the browser menu (⋮) and choose <strong>Install App</strong> or{' '}
                          <strong>Add to Home Screen</strong>.
                        </li>
                      </ol>
                    )}
                  </div>

                  {/* 2. Cross-Environment Data Transfer (ZIP / JSON Only) */}
                  <div className="p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30 space-y-2.5">
                    <div className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                      <Archive className="w-4 h-4 text-emerald-500 shrink-0" />
                      <span>2. Transfer Data (.ZIP / .JSON):</span>
                    </div>

                    <div className="grid grid-cols-2 gap-2">
                      {onExportZipPackage && (
                        <button
                          type="button"
                          onClick={onExportZipPackage}
                          className="min-h-[40px] py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center justify-center gap-1.5"
                        >
                          <Archive className="w-3.5 h-3.5 shrink-0" />
                          <span>Export Package (.ZIP)</span>
                        </button>
                      )}
                      {onExportJsonBackup && (
                        <button
                          type="button"
                          onClick={onExportJsonBackup}
                          className="min-h-[40px] py-2 px-3 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold flex items-center justify-center gap-1.5 text-slate-800 dark:text-slate-100"
                        >
                          <FileJson className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>Export File (.JSON)</span>
                        </button>
                      )}
                    </div>
                  </div>

                  <button
                    type="button"
                    onClick={() => setShowInstallModal(false)}
                    className="w-full py-2.5 rounded-2xl bg-slate-200 hover:bg-slate-300 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold"
                  >
                    Close
                  </button>
                </div>
              </div>
            )}
          </>,
          document.body
        )
      : null;

  if (hideHeaderButtons) {
    return <>{portalOverlays}</>;
  }

  return (
    <>
      <div className="flex items-center gap-1.5">
        {/* Offline / Online Live Mode Pill & Simulator Toggle */}
        <button
          type="button"
          onClick={onToggleSimulatedOffline}
          title={
            effectiveOnline
              ? 'Click to simulate Offline Mode and test local operation'
              : 'Offline Mode active (dictionary and translator work locally) — click to reconnect'
          }
          className={`min-h-[38px] px-2.5 py-1.5 rounded-xl text-[11px] font-bold flex items-center gap-1.5 border transition-colors whitespace-nowrap ${
            effectiveOnline
              ? 'bg-emerald-500/10 hover:bg-emerald-500/20 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
              : 'bg-amber-500/15 hover:bg-amber-500/25 border-amber-500/40 text-amber-800 dark:text-amber-300'
          }`}
        >
          {effectiveOnline ? (
            <>
              <Wifi className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="hidden sm:inline">Online (Offline-Ready)</span>
            </>
          ) : (
            <>
              <WifiOff className="w-3.5 h-3.5 text-amber-500 shrink-0 animate-pulse" />
              <span>Offline Mode</span>
            </>
          )}
        </button>

        {/* In-App PWA Install & Cross-Environment Transfer Button */}
        {!isCapacitorNative && (
          <button
            type="button"
            onClick={handleOpenInstallPrompt}
            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-[11px] font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap shadow-xs"
            title="Install PWA or transfer data via .ZIP / .JSON"
          >
            <Download className="w-3.5 h-3.5 shrink-0" />
            <span className="hidden md:inline">
              {isInstalled ? 'Transfer Data' : 'Install PWA / Transfer'}
            </span>
            <span className="md:hidden">{isInstalled ? 'Transfer' : 'Install'}</span>
          </button>
        )}
      </div>

      {portalOverlays}
    </>
  );
};
