import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ScanBarcode,
  Camera,
  CameraOff,
  Search,
  AlertCircle,
  ClipboardPaste,
  Pill,
  Upload,
  Image as ImageIcon,
  CheckCircle2
} from 'lucide-react';
import type { DrugBarcodeLookupResult, DrugRecord } from '../types/drug';
import { lookupDrugByBarcode } from '../services/drugStorageService';
import { readClipboardTextSafe } from '../utils/clipboardHelper';
import { MobileSafeInput } from './MobileSafeInput';

interface BarcodeDetectorLike {
  detect: (source: ImageBitmapSource) => Promise<Array<{ rawValue?: string; format?: string }>>;
}

interface BarcodeDetectorConstructorLike {
  new (options?: { formats?: string[] }): BarcodeDetectorLike;
  getSupportedFormats?: () => Promise<string[]>;
}

interface DrugBarcodeScannerModalProps {
  isOpen: boolean;
  onClose: () => void;
  drugs: DrugRecord[];
  onSelectDrug: (drug: DrugRecord) => void;
  onSwitchToManualSearch: (initialQuery?: string) => void;
  onOpenDrugImport?: () => void;
  showToast: (message: string, type?: string) => void;
}

const SCAN_FORMATS = [
  'ean_13',
  'ean_8',
  'upc_a',
  'upc_e',
  'code_128',
  'code_39',
  'itf',
  'data_matrix',
  'qr_code'
];

async function createSupportedBarcodeDetector(Detector: BarcodeDetectorConstructorLike): Promise<BarcodeDetectorLike> {
  const supported = Detector.getSupportedFormats ? await Detector.getSupportedFormats() : SCAN_FORMATS;
  const formats = SCAN_FORMATS.filter((format) => supported.includes(format));
  if (!formats.length) throw new Error('No supported barcode formats found in this browser.');
  return new Detector({ formats });
}

export const DrugBarcodeScannerModal: React.FC<DrugBarcodeScannerModalProps> = ({
  isOpen,
  onClose,
  drugs,
  onSelectDrug,
  onSwitchToManualSearch,
  onOpenDrugImport,
  showToast
}) => {
  const [manualCode, setManualCode] = useState('');
  const [lookupResult, setLookupResult] = useState<DrugBarcodeLookupResult | null>(null);
  const [isCameraActive, setIsCameraActive] = useState(false);
  const [cameraError, setCameraError] = useState<string | null>(null);
  const [detectorSupported, setDetectorSupported] = useState(false);

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const rafRef = useRef<number | null>(null);
  const scanningLockRef = useRef(false);
  const imageInputRef = useRef<HTMLInputElement | null>(null);

  const stopCamera = () => {
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (streamRef.current) {
      for (const track of streamRef.current.getTracks()) {
        try {
          track.stop();
        } catch {
          // ignore
        }
      }
      streamRef.current = null;
    }
    if (videoRef.current) {
      videoRef.current.srcObject = null;
    }
    setIsCameraActive(false);
  };

  useEffect(() => {
    if (!isOpen) {
      stopCamera();
      return;
    }
    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike };
    setDetectorSupported(typeof win.BarcodeDetector === 'function');
    setCameraError(null);
    return () => {
      stopCamera();
    };
  }, [isOpen]);

  const runBarcodeLookup = (rawCode: string) => {
    const cleaned = rawCode.trim();
    if (!cleaned) return;
    setManualCode(cleaned);
    const result = lookupDrugByBarcode(drugs, cleaned);
    setLookupResult(result);

    if (result.matched && result.matches.length === 1 && result.drug) {
      stopCamera();
      showToast(`Drug found: ${result.drug.genericName}`);
      onSelectDrug(result.drug);
      onClose();
    } else if (result.matched && result.matches.length > 1) {
      stopCamera();
      showToast(`Found ${result.matches.length} products matching this barcode`);
    }
  };

  const startCameraScan = async () => {
    setCameraError(null);
    setLookupResult(null);

    if (!navigator.mediaDevices || !navigator.mediaDevices.getUserMedia) {
      setCameraError('Camera is not available in this browser. Enter the barcode manually below.');
      return;
    }

    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike };
    if (typeof win.BarcodeDetector !== 'function') {
      setCameraError(
        'This browser does not support live camera barcode detection (BarcodeDetector). Enter the barcode manually below.'
      );
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({
        video: {
          facingMode: { ideal: 'environment' },
          width: { ideal: 1280 },
          height: { ideal: 720 }
        },
        audio: false
      });

      streamRef.current = stream;
      setIsCameraActive(true);

      // Wait a tick for video element mount
      window.setTimeout(async () => {
        const video = videoRef.current;
        if (!video || !streamRef.current) return;
        video.srcObject = streamRef.current;
        try {
          await video.play();
        } catch {
          // ignore autoplay error
        }

        let detector: BarcodeDetectorLike;
        try {
          detector = await createSupportedBarcodeDetector(win.BarcodeDetector!);
        } catch (detectorError) {
          stopCamera();
          setCameraError(detectorError instanceof Error ? detectorError.message : 'No supported barcode formats found in this browser.');
          return;
        }
        let lastScanTs = 0;

        const scanFrame = async (ts: number) => {
          if (!streamRef.current || !videoRef.current) return;
          if (ts - lastScanTs >= 240 && !scanningLockRef.current && video.readyState >= 2) {
            lastScanTs = ts;
            scanningLockRef.current = true;
            try {
              const detected = await detector.detect(video);
              const firstCode = detected.find((d) => d.rawValue && d.rawValue.trim().length >= 4);
              if (firstCode?.rawValue) {
                scanningLockRef.current = false;
                stopCamera();
                runBarcodeLookup(firstCode.rawValue);
                return;
              }
            } catch {
              // ignore transient frame errors
            }
            scanningLockRef.current = false;
          }
          rafRef.current = window.requestAnimationFrame(scanFrame);
        };

        rafRef.current = window.requestAnimationFrame(scanFrame);
      }, 60);
    } catch (err) {
      stopCamera();
      const msg = err instanceof Error ? err.message : '';
      if (/denied|permission|notallowed/i.test(msg)) {
        setCameraError('Camera permission denied. Allow camera access or enter the barcode manually.');
      } else {
        setCameraError('Could not start rear camera. You can enter the barcode manually below.');
      }
    }
  };

  const handleScanFromImageFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const win = window as unknown as { BarcodeDetector?: BarcodeDetectorConstructorLike };
    if (typeof win.BarcodeDetector !== 'function') {
      setCameraError('Scanning barcodes from images is not supported in this browser. Enter the number manually.');
      return;
    }

    try {
      const bitmap = await createImageBitmap(file);
      let detected: Array<{ rawValue?: string; format?: string }> = [];
      try {
        const detector = await createSupportedBarcodeDetector(win.BarcodeDetector);
        detected = await detector.detect(bitmap);
      } finally {
        bitmap.close();
      }
      const firstCode = detected.find((d) => d.rawValue && d.rawValue.trim().length >= 4);
      if (firstCode?.rawValue) {
        runBarcodeLookup(firstCode.rawValue);
      } else {
        setCameraError('No clear barcode was found in the selected image.');
      }
    } catch {
      setCameraError('Could not analyze the selected image. Ensure the barcode is clear or enter the code manually.');
    }
  };

  const handlePasteBarcode = async () => {
    try {
      const { text, supported } = await readClipboardTextSafe();
      const cleaned = text.trim();
      if (cleaned) {
        runBarcodeLookup(cleaned);
        return;
      }
      showToast(supported ? 'Clipboard is empty.' : 'Clipboard is unavailable in this browser.', 'info');
    } catch {
      showToast('Failed to read from clipboard.', 'info');
    }
  };

  if (!isOpen) return null;

  return (
    <div
      onClick={() => {
        stopCamera();
        onClose();
      }}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drug-barcode-scanner-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-lg max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <ScanBarcode className="w-5 h-5" />
            </div>
            <div className="min-w-0">
                <h3
                id="drug-barcode-scanner-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate"
              >
                Drug Barcode Scanner & Lookup (Offline)
              </h3>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Matches barcodes directly against your local drug database without guessing
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={() => {
              stopCamera();
              onClose();
            }}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Camera Scanner Area */}
        <div className="space-y-2.5">
          {isCameraActive ? (
            <div className="relative rounded-2xl overflow-hidden bg-slate-950 border border-emerald-500/40 aspect-[4/3]">
              <video
                ref={videoRef}
                playsInline
                muted
                className="w-full h-full object-cover"
              />
              {/* Viewfinder guide */}
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <div className="w-4/5 h-28 rounded-2xl border-2 border-emerald-400 shadow-[0_0_0_9999px_rgba(2,6,23,0.45)] relative">
                  <div className="absolute inset-x-3 top-1/2 h-0.5 bg-emerald-400/90 animate-pulse" />
                </div>
              </div>
              <button
                type="button"
                onClick={stopCamera}
                className="absolute bottom-3 left-1/2 -translate-x-1/2 min-h-[38px] px-4 py-1.5 rounded-xl bg-rose-600 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-lg"
              >
                <CameraOff className="w-4 h-4" />
                <span>Stop Camera</span>
              </button>
            </div>
          ) : (
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
              <button
                type="button"
                onClick={startCameraScan}
                className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 transition-colors shadow-xs"
              >
                <Camera className="w-4 h-4 shrink-0" />
                <span>Scan Barcode with Camera</span>
              </button>

              <button
                type="button"
                onClick={() => imageInputRef.current?.click()}
                disabled={!detectorSupported}
                className="min-h-[46px] px-4 py-2.5 rounded-2xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 disabled:opacity-50 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
              >
                <ImageIcon className="w-4 h-4 shrink-0 text-emerald-600 dark:text-emerald-400" />
                <span>Scan from Barcode Image</span>
              </button>
              <input
                ref={imageInputRef}
                type="file"
                accept="image/*"
                onChange={handleScanFromImageFile}
                className="hidden"
              />
            </div>
          )}

          {cameraError && (
            <div className="p-3 rounded-2xl bg-amber-500/10 border border-amber-500/30 text-amber-800 dark:text-amber-300 text-xs font-bold flex items-start gap-2">
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5" />
              <span>{cameraError}</span>
            </div>
          )}
        </div>

        {/* Manual Barcode Entry */}
        <form
          onSubmit={(e) => {
            e.preventDefault();
            runBarcodeLookup(manualCode);
          }}
          className="space-y-2 pt-1 border-t border-slate-100 dark:border-slate-800"
        >
          <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
            Enter Barcode Manually (EAN-13 / UPC / GTIN-14 / GS1 DataMatrix)
          </label>
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <MobileSafeInput
                type="text"
                dir="ltr"
                value={manualCode}
                onValueChange={(val) => {
                  setManualCode(val);
                  if (lookupResult) setLookupResult(null);
                }}
                placeholder="e.g. 6281001001012"
                className="w-full min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-emerald-500 text-sm font-mono font-bold text-slate-900 dark:text-white outline-none"
              />
            </div>
            <button
              type="button"
              onClick={handlePasteBarcode}
              title="Paste"
              className="min-h-[44px] px-3 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0"
            >
              <ClipboardPaste className="w-4 h-4" />
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <Search className="w-4 h-4" />
              <span>Search</span>
            </button>
          </div>
        </form>

        {/* Lookup Result Feedback */}
        {lookupResult && !lookupResult.matched && (
          <div className="p-4 rounded-2xl bg-rose-500/10 border border-rose-500/30 space-y-3">
            <div className="flex items-start gap-2.5">
              <AlertCircle className="w-5 h-5 text-rose-600 dark:text-rose-400 shrink-0 mt-0.5" />
              <div className="space-y-1 min-w-0">
                <div className="text-xs sm:text-sm font-extrabold text-rose-800 dark:text-rose-300">
                  No matching barcode found in local drug database
                </div>
                <p className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                  Entered barcode:{' '}
                  <span dir="ltr" className="font-mono px-1.5 py-0.5 rounded bg-white dark:bg-slate-900 text-slate-900 dark:text-white">
                    {lookupResult.normalizedBarcode || lookupResult.rawBarcode}
                  </span>
                  <br />
                  Barcodes do not embed full pharmacological info, and the app never guesses drug identity. Try searching manually by generic or brand name.
                </p>
              </div>
            </div>
            <div className="flex flex-wrap items-center gap-2 pt-1">
              <button
                type="button"
                onClick={() => {
                  stopCamera();
                  onClose();
                  onSwitchToManualSearch('');
                }}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
              >
                <Search className="w-3.5 h-3.5" />
                <span>Manual Drug Search</span>
              </button>
              {onOpenDrugImport && (
                <button
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onClose();
                    onOpenDrugImport();
                  }}
                  className="min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-600" />
                  <span>Import Drug Package</span>
                </button>
              )}
            </div>
          </div>
        )}

        {/* Multiple Matches Selector (if multiple formulations share a barcode) */}
        {lookupResult && lookupResult.matched && lookupResult.matches.length > 1 && (
          <div className="space-y-2">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
              <CheckCircle2 className="w-4 h-4" />
              <span>Found {lookupResult.matches.length} products linked to this barcode:</span>
            </div>
            <div className="space-y-2">
              {lookupResult.matches.map((item) => (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => {
                    stopCamera();
                    onSelectDrug(item);
                    onClose();
                  }}
                  className="w-full p-3 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500 bg-slate-50 dark:bg-slate-950 text-left flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0">
                    <div dir="ltr" className="text-sm font-extrabold text-slate-900 dark:text-white text-left truncate">
                      {item.genericName}
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
                      {[...item.strengths.slice(0, 2), ...item.dosageForms.slice(0, 1), ...item.manufacturers.slice(0, 1)]
                        .filter(Boolean)
                        .join(' · ')}
                    </div>
                  </div>
                  <Pill className="w-4 h-4 text-emerald-600 shrink-0" />
                </button>
              ))}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
