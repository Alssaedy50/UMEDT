import React, { useRef, useState } from 'react';
import {
  X,
  Upload,
  Pill,
  FileJson,
  FileSpreadsheet,
  FileArchive,
  CheckCircle2,
  AlertCircle,
  AlertTriangle,
  Sparkles,
  ArrowUpRight
} from 'lucide-react';
import type { DrugImportReport } from '../types/drug';
import { executeAtomicDrugImport } from '../services/importManagerService';
import { detectDrugImportFormat } from '../services/drugImportService';

interface DrugImportWorkflowModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenDrugPromptGenerator: () => void;
  onNavigateToDrugsDictionary?: () => void;
  showToast: (message: string, type?: string) => void;
}

export const DrugImportWorkflowModal: React.FC<DrugImportWorkflowModalProps> = ({
  isOpen,
  onClose,
  onOpenDrugPromptGenerator,
  onNavigateToDrugsDictionary,
  showToast
}) => {
  const [updatePolicy, setUpdatePolicy] = useState<
    'newer_version' | 'overwrite_existing' | 'skip_duplicates'
  >('newer_version');
  const [isImporting, setIsImporting] = useState(false);
  const [report, setReport] = useState<DrugImportReport | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  if (!isOpen) return null;

  const handleFileSelected = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const detected = detectDrugImportFormat(file.name);
    if (!detected) {
      setReport({
        success: false,
        contentType: 'drugs',
        format: 'unsupported',
        sourceName: file.name,
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        rejectedCount: 0,
        mediaStoredCount: 0,
        importedDrugIds: [],
        updatedDrugIds: [],
        errors: [
          {
            severity: 'error',
            code: 'UNSUPPORTED_DRUG_FORMAT',
            message:
              'Unsupported file format for drug data. Only JSON (.json), XLSX (.xlsx), and ZIP (.zip) are accepted.'
          }
        ],
        warnings: [],
        summaryMessage: 'Unsupported format: only .json, .xlsx, and .zip are accepted'
      });
      return;
    }

    setIsImporting(true);
    setReport(null);
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const result = await executeAtomicDrugImport({
        fileName: file.name,
        bytes,
        updatePolicy
      });
      setReport(result);
      if (result.success) {
        showToast(`Drug data imported: ${result.summaryMessage}`);
      }
    } catch (err) {
      setReport({
        success: false,
        contentType: 'drugs',
        format: detected,
        sourceName: file.name,
        totalProcessed: 0,
        addedCount: 0,
        updatedCount: 0,
        skippedCount: 0,
        rejectedCount: 0,
        mediaStoredCount: 0,
        importedDrugIds: [],
        updatedDrugIds: [],
        errors: [
          {
            severity: 'error',
            code: 'UNEXPECTED_IMPORT_ERROR',
            message: err instanceof Error ? err.message : 'An unexpected error occurred while importing drug data.'
          }
        ],
        warnings: [],
        summaryMessage: 'Drug file import failed.'
      });
    } finally {
      setIsImporting(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drug-import-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Pill className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <div className="flex items-center gap-2 flex-wrap">
                <h3
                  id="drug-import-modal-title"
                  className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white"
                >
                  Import Drug Data
                </h3>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold">
                  Content Type: Drugs
                </span>
              </div>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                Stored in your dedicated local drug database, separate from medical terms
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Supported Formats Strictly Shown */}
        <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-400">
              <FileJson className="w-4 h-4" />
              <span>JSON (.json)</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Primary structured format for full drug records, clinical tables, and barcodes.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-sky-700 dark:text-sky-400">
              <FileSpreadsheet className="w-4 h-4" />
              <span>XLSX (.xlsx)</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Excel spreadsheets for bulk importing structured drug lists.
            </p>
          </div>
          <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1">
            <div className="flex items-center gap-1.5 text-xs font-extrabold text-purple-700 dark:text-purple-400">
              <FileArchive className="w-4 h-4" />
              <span>ZIP (.zip)</span>
            </div>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
              Complete drug bundle: <span dir="ltr" className="font-mono">manifest.json</span> +{' '}
              <span dir="ltr" className="font-mono">data/</span> +{' '}
              <span dir="ltr" className="font-mono">media/</span>.
            </p>
          </div>
        </div>

        {/* Duplicate / Version Update Policy */}
        <div className="space-y-1.5">
          <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
            Duplicate Handling & Version Update Policy
          </label>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            {(
              [
                ['newer_version', 'Update Newer Versions Only (Recommended)'],
                ['skip_duplicates', 'Skip Existing Drugs'],
                ['overwrite_existing', 'Overwrite Matching Records']
              ] as const
            ).map(([val, label]) => (
              <button
                key={val}
                type="button"
                onClick={() => setUpdatePolicy(val)}
                className={`min-h-[40px] px-3 py-2 rounded-xl border text-[11px] font-extrabold text-center transition-colors ${
                  updatePolicy === val
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* File Picker Drop Zone */}
        <input
          ref={fileInputRef}
          type="file"
          accept=".json,.xlsx,.zip"
          onChange={handleFileSelected}
          className="hidden"
        />

        <button
          type="button"
          disabled={isImporting}
          onClick={() => fileInputRef.current?.click()}
          className="w-full p-6 rounded-2xl border-2 border-dashed border-emerald-500/45 hover:border-emerald-500 bg-emerald-500/5 hover:bg-emerald-500/10 text-center flex flex-col items-center justify-center gap-2.5 transition-all"
        >
          <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
            <Upload className="w-6 h-6" />
          </div>
          <div className="space-y-1">
            <div className="text-sm font-extrabold text-slate-900 dark:text-white">
              {isImporting ? 'Validating schema and importing drug data...' : 'Select Drug Data File'}
            </div>
            <div dir="ltr" className="text-xs font-mono font-bold text-slate-500 dark:text-slate-400">
              .json · .xlsx · .zip
            </div>
          </div>
        </button>

        {/* Detailed Import Report */}
        {report && (
          <div className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 p-4 space-y-3">
            <div className="flex items-start justify-between gap-2">
              <div className="flex items-center gap-2">
                {report.success ? (
                  <CheckCircle2 className="w-5 h-5 text-emerald-600 shrink-0" />
                ) : (
                  <AlertCircle className="w-5 h-5 text-amber-600 shrink-0" />
                )}
                <div>
                  <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    {report.success
                      ? 'Drug Import Complete'
                      : report.addedCount + report.updatedCount > 0 && report.rejectedCount > 0
                        ? 'Partially Imported — Some Records Rejected'
                        : 'Drug Import Failed'}
                  </div>
                  <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    {report.sourceName} · {report.summaryMessage}
                  </div>
                </div>
              </div>
              {(report.success || report.addedCount + report.updatedCount > 0) && onNavigateToDrugsDictionary && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onNavigateToDrugsDictionary();
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1 shrink-0"
                >
                  <span>Open Drugs</span>
                  <ArrowUpRight className="w-3.5 h-3.5" />
                </button>
              )}
            </div>

            {/* Metrics Grid */}
            <div className="grid grid-cols-2 sm:grid-cols-5 gap-2 text-center">
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <div className="text-base font-black text-emerald-600 font-mono">
                  {report.addedCount}
                </div>
                <div className="text-[10px] font-bold text-slate-500">Added</div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <div className="text-base font-black text-sky-600 font-mono">
                  {report.updatedCount}
                </div>
                <div className="text-[10px] font-bold text-slate-500">Updated</div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <div className="text-base font-black text-amber-600 font-mono">
                  {report.skippedCount}
                </div>
                <div className="text-[10px] font-bold text-slate-500">Skipped</div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
                <div className="text-base font-black text-rose-600 font-mono">
                  {report.rejectedCount}
                </div>
                <div className="text-[10px] font-bold text-slate-500">Rejected</div>
              </div>
              <div className="p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 col-span-2 sm:col-span-1">
                <div className="text-base font-black text-purple-600 font-mono">
                  {report.mediaStoredCount}
                </div>
                <div className="text-[10px] font-bold text-slate-500">Offline Media</div>
              </div>
            </div>

            {/* Errors */}
            {report.errors.length > 0 && (
              <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/25 space-y-1 max-h-40 overflow-y-auto">
                <div className="text-[11px] font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1">
                  <AlertCircle className="w-3.5 h-3.5" />
                  <span>Errors & Rejected Records ({report.errors.length})</span>
                </div>
                {report.errors.map((err, i) => (
                  <div key={i} className="text-[11px] text-rose-800 dark:text-rose-200 leading-relaxed">
                    • {err.message}
                  </div>
                ))}
              </div>
            )}

            {/* Warnings */}
            {report.warnings.length > 0 && (
              <div className="p-3 rounded-xl bg-amber-500/10 border border-amber-500/25 space-y-1 max-h-36 overflow-y-auto">
                <div className="text-[11px] font-extrabold text-amber-800 dark:text-amber-300 flex items-center gap-1">
                  <AlertTriangle className="w-3.5 h-3.5" />
                  <span>Warnings & Notes ({report.warnings.length})</span>
                </div>
                {report.warnings.slice(0, 20).map((w, i) => (
                  <div key={i} className="text-[11px] text-amber-900 dark:text-amber-200 leading-relaxed">
                    • {w.message}
                  </div>
                ))}
              </div>
            )}
          </div>
        )}

        {/* Footer Helper Link to Prompt Generator */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDrugPromptGenerator();
            }}
            className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Sparkles className="w-4 h-4" />
            <span>Need a ready file? Generate Drug Prompt</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold"
          >
            Close
          </button>
        </div>
      </div>
    </div>
  );
};
