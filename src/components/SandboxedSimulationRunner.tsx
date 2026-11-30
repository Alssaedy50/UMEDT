import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  SimulationAssetEntry,
  SimulationBridgeMessage,
  SimulationManifest,
  SimulationQualityTier
} from '../types/simulation';

interface SandboxedSimulationRunnerProps {
  manifest: SimulationManifest;
  assets: SimulationAssetEntry[];
  isPlaying: boolean;
  qualityTier: SimulationQualityTier;
  paramValues: Record<string, number>;
  resetVersion: number;
  onSelectStructure: (structureId: string) => void;
  onTelemetry?: (phase: string | undefined, metrics: Record<string, number | string>) => void;
  onError?: (message: string) => void;
}

const STRICT_OFFLINE_CSP =
  "default-src 'none'; script-src 'unsafe-inline' blob:; style-src 'unsafe-inline' blob:; img-src blob: data:; media-src blob: data:; font-src blob: data:; connect-src blob: data:; worker-src blob:;";

function escapeAttr(val: string): string {
  return val.replace(/&/g, '&amp;').replace(/"/g, '&quot;');
}

/**
 * Executes external AI-generated HTML/JS/CSS/GLB/Audio simulation packages stored in IndexedDB
 * inside an isolated `<iframe sandbox="allow-scripts">` (NO `allow-same-origin`!) with strict
 * offline CSP and validated postMessage bridge.
 */
export const SandboxedSimulationRunner: React.FC<SandboxedSimulationRunnerProps> = ({
  manifest,
  assets,
  isPlaying,
  qualityTier,
  paramValues,
  resetVersion,
  onSelectStructure,
  onTelemetry,
  onError
}) => {
  const iframeRef = useRef<HTMLIFrameElement | null>(null);
  const [bundleUrl, setBundleUrl] = useState<string | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);

  const assetIndex = useMemo(() => {
    const map = new Map<string, SimulationAssetEntry>();
    for (const a of assets) {
      map.set(a.path, a);
    }
    return map;
  }, [assets]);

  useEffect(() => {
    const createdUrls: string[] = [];
    setLoadError(null);

    const entryPath = manifest.entryHtml || 'index.html';
    const entryAsset = assetIndex.get(entryPath);
    if (!entryAsset) {
      setBundleUrl(null);
      setLoadError(`ملف التشغيل الرئيسي (${entryPath}) غير موجود داخل الحزمة المحلية.`);
      return;
    }

    // Create local in-memory Blob URLs for every asset inside the offline ZIP bundle
    const blobUrlMap: Record<string, string> = {};
    for (const asset of assets) {
      if (asset.path === entryPath) continue;
      const copy = new Uint8Array(asset.data);
      const url = URL.createObjectURL(new Blob([copy], { type: asset.mimeType }));
      blobUrlMap[asset.path] = url;
      createdUrls.push(url);
    }

    let htmlText = new TextDecoder().decode(entryAsset.data);

    // Rewrite relative src="..." / href="..." references to local offline Blob URLs
    htmlText = htmlText.replace(
      /(src|href)\s*=\s*(["'])([^"']+)\2/gi,
      (fullMatch, attr, quote, rawRef) => {
        const cleanRef = String(rawRef || '')
          .trim()
          .replace(/^\.\//, '')
          .replace(/^\/+/, '');
        if (blobUrlMap[cleanRef]) {
          return `${attr}=${quote}${escapeAttr(blobUrlMap[cleanRef])}${quote}`;
        }
        return fullMatch;
      }
    );

    // Inject strict offline CSP + offline virtual asset lookup map (no external network access)
    const cspMetaTag = `<meta http-equiv="Content-Security-Policy" content="${STRICT_OFFLINE_CSP}" />`;
    const assetBridgeScript = `<script>
(function(){
  var __assets = ${JSON.stringify(blobUrlMap)};
  window.UMEDT_ASSETS = Object.freeze(__assets);
  window.UMEDT_RESOLVE_ASSET = function(path){
    var clean = String(path || '').replace(/^\\.\\//, '').replace(/^\\/+/, '');
    return __assets[clean] || null;
  };
})();
</script>`;

    if (/<head[^>]*>/i.test(htmlText)) {
      htmlText = htmlText.replace(/<head([^>]*)>/i, `<head$1>${cspMetaTag}${assetBridgeScript}`);
    } else {
      htmlText = `<!DOCTYPE html><html><head>${cspMetaTag}${assetBridgeScript}</head><body>${htmlText}</body></html>`;
    }

    const htmlBlob = new Blob([htmlText], { type: 'text/html; charset=utf-8' });
    const entryBlobUrl = URL.createObjectURL(htmlBlob);
    createdUrls.push(entryBlobUrl);
    setBundleUrl(entryBlobUrl);

    return () => {
      for (const u of createdUrls) {
        URL.revokeObjectURL(u);
      }
    };
  }, [manifest.id, manifest.entryHtml, assets, assetIndex]);

  // Strict validated postMessage listener: only accepts messages from our sandboxed iframe
  useEffect(() => {
    const handleMessage = (event: MessageEvent) => {
      const iframeWindow = iframeRef.current?.contentWindow;
      if (!iframeWindow || event.source !== iframeWindow) return;
      const data = event.data as SimulationBridgeMessage | null;
      if (!data || typeof data !== 'object' || typeof data.type !== 'string') return;

      if (data.type === 'umedt:sim:selectStructure' && typeof data.structureId === 'string') {
        onSelectStructure(data.structureId.slice(0, 100));
      } else if (data.type === 'umedt:sim:telemetry' && data.metrics && typeof data.metrics === 'object') {
        const safeMetrics: Record<string, number | string> = {};
        for (const [k, v] of Object.entries(data.metrics).slice(0, 20)) {
          if (typeof v === 'number' || typeof v === 'string') {
            safeMetrics[String(k).slice(0, 40)] = v;
          }
        }
        onTelemetry?.(typeof data.phase === 'string' ? data.phase.slice(0, 80) : undefined, safeMetrics);
      } else if (data.type === 'umedt:sim:error' && typeof data.message === 'string') {
        onError?.(data.message.slice(0, 240));
      }
    };

    window.addEventListener('message', handleMessage);
    return () => window.removeEventListener('message', handleMessage);
  }, [onSelectStructure, onTelemetry, onError]);

  // Relay sanitized host controls to sandboxed simulation
  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'umedt:host:control', action: isPlaying ? 'play' : 'pause' },
      '*'
    );
  }, [isPlaying]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'umedt:host:control', action: 'setQuality', value: qualityTier },
      '*'
    );
  }, [qualityTier]);

  useEffect(() => {
    iframeRef.current?.contentWindow?.postMessage(
      { type: 'umedt:host:control', action: 'setParam', value: paramValues },
      '*'
    );
  }, [paramValues]);

  useEffect(() => {
    if (resetVersion > 0) {
      iframeRef.current?.contentWindow?.postMessage(
        { type: 'umedt:host:control', action: 'reset' },
        '*'
      );
    }
  }, [resetVersion]);

  if (loadError) {
    return (
      <div className="w-full h-full flex items-center justify-center p-6 bg-[#071318] text-slate-200 text-center">
        <div className="max-w-md rounded-2xl border border-rose-500/40 bg-rose-950/40 p-4 text-xs font-bold">
          {loadError}
        </div>
      </div>
    );
  }

  if (!bundleUrl) {
    return (
      <div className="w-full h-full flex items-center justify-center bg-[#071318] text-slate-300 text-xs font-bold">
        جاري تهيئة بيئة التشغيل المحلية المعزولة...
      </div>
    );
  }

  return (
    <iframe
      ref={iframeRef}
      title={manifest.title}
      src={bundleUrl}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      className="w-full h-full border-0 bg-[#071318]"
    />
  );
};
