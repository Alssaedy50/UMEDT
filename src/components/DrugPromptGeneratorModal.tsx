import React, { useMemo, useState } from 'react';
import {
  X,
  Copy,
  Check,
  Sparkles,
  FileJson,
  FileSpreadsheet,
  FileArchive,
  Download,
  Upload
} from 'lucide-react';
import type { SupportedDrugImportFormat } from '../types/drug';
import {
  buildDrugDataPrompt,
  CURATED_THERAPEUTIC_CLASSES,
  DrugPromptDetailLevel,
  DrugPromptLanguageMode
} from '../services/drugPromptService';
import { writeClipboardTextSafe } from '../utils/clipboardHelper';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { MobileSafeInput, MobileSafeNumericInput, MobileSafeTextarea } from './MobileSafeInput';

interface DrugPromptGeneratorModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenDrugImport: () => void;
  showToast: (message: string, type?: string) => void;
}

export const DrugPromptGeneratorModal: React.FC<DrugPromptGeneratorModalProps> = ({
  isOpen,
  onClose,
  onOpenDrugImport,
  showToast
}) => {
  const [therapeuticClass, setTherapeuticClass] = useState('Antibiotics & Antimicrobials');
  const [drugCountText, setDrugCountText] = useState('10');
  const [detailLevel, setDetailLevel] = useState<DrugPromptDetailLevel>('standard');
  const [outputFormat, setOutputFormat] = useState<SupportedDrugImportFormat>('json');
  const [languageMode, setLanguageMode] = useState<DrugPromptLanguageMode>('english');
  const [includeBarcodes, setIncludeBarcodes] = useState(true);
  const [includeClinicalTables, setIncludeClinicalTables] = useState(true);
  const [extraNotes, setExtraNotes] = useState('');
  const [copied, setCopied] = useState(false);

  const generatedPrompt = useMemo(() => {
    const parsedCount = Math.max(1, Math.min(200, parseInt(drugCountText || '10', 10) || 10));
    return buildDrugDataPrompt({
      therapeuticClass,
      drugCount: parsedCount,
      detailLevel,
      outputFormat,
      languageMode,
      includeBarcodes,
      includeClinicalTables,
      extraNotes
    });
  }, [
    therapeuticClass,
    drugCountText,
    detailLevel,
    outputFormat,
    languageMode,
    includeBarcodes,
    includeClinicalTables,
    extraNotes
  ]);

  if (!isOpen) return null;

  const handleCopyPrompt = async () => {
    const ok = await writeClipboardTextSafe(generatedPrompt);
    if (ok) {
      setCopied(true);
      showToast('تم نسخ برومبت بيانات الأدوية — الصقه في ChatGPT أو Gemini.');
      window.setTimeout(() => setCopied(false), 2000);
    } else {
      showToast('تعذر النسخ التلقائي. يمكنك تحديد النص ونسخه يدوياً.', 'info');
    }
  };

  const handleDownloadPrompt = async () => {
    const slug = therapeuticClass
      .toLowerCase()
      .replace(/[^a-z0-9]+/g, '-')
      .replace(/^-+|-+$/g, '')
      .slice(0, 28);
    const result = await prepareAndDownloadFile({
      filename: `umedt-drug-prompt-${outputFormat}-${slug || 'drugs'}.txt`,
      content: generatedPrompt,
      mime: 'text/plain;charset=utf-8'
    });
    showToast(result.initiated ? 'تم تنزيل ملف البرومبت بنجاح.' : (result.error || 'تعذر تنزيل ملف البرومبت.'), result.initiated ? 'success' : 'error');
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-labelledby="drug-prompt-modal-title"
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl max-h-[92dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xl space-y-4"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
              <Sparkles className="w-5 h-5" />
            </div>
            <div className="min-w-0">
              <h3
                id="drug-prompt-modal-title"
                className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white"
              >
                توليد برومبت بيانات الأدوية (لأدوات الذكاء الاصطناعي الخارجية)
              </h3>
              <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                يُنشئ برومبت جاهزاً للنسخ فقط (دون استدعاء أي نموذج ذكاء اصطناعي داخل التطبيق) متوافقاً مع مخطط UMEDT
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Configuration Controls */}
        <div className="space-y-3.5">
          {/* Therapeutic Class */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
              1. الفئة الدوائية أو التصنيف العلاجي (Therapeutic Class)
            </label>
            <MobileSafeInput
              type="text"
              dir="auto"
              value={therapeuticClass}
              onValueChange={setTherapeuticClass}
              placeholder="مثال: Beta-blockers أو Antibiotics أو Antidiabetics"
              className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 focus:border-emerald-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
            />
            <div className="flex items-center gap-1.5 flex-wrap pt-0.5">
              {CURATED_THERAPEUTIC_CLASSES.map((cls) => (
                <button
                  key={cls.valueEn}
                  type="button"
                  onClick={() => setTherapeuticClass(cls.valueEn)}
                  className={`px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors ${
                    therapeuticClass === cls.valueEn
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 hover:border-emerald-500/40'
                  }`}
                >
                  {cls.labelAr}
                </button>
              ))}
            </div>
          </div>

          {/* Count & Detail Level */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                2. عدد الأدوية المطلوبة (1 – 200)
              </label>
              <div className="flex items-center gap-2">
                <MobileSafeNumericInput
                  value={drugCountText}
                  onRawChange={setDrugCountText}
                  min={1}
                  max={200}
                  fallbackOnBlur={10}
                  placeholder="10"
                  className="w-24 min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-700 text-xs font-mono font-bold text-center text-slate-900 dark:text-white"
                />
                {['5', '10', '20', '50'].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setDrugCountText(n)}
                    className={`min-h-[38px] px-3 rounded-xl text-xs font-mono font-extrabold border ${
                      drugCountText === n
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
                3. مستوى التفصيل الطبي
              </label>
              <div className="grid grid-cols-3 gap-1.5">
                {(
                  [
                    ['concise', 'مختصر'],
                    ['standard', 'قياسي (طالب/طبيب)'],
                    ['comprehensive', 'موسّع شامل']
                  ] as const
                ).map(([lvl, label]) => (
                  <button
                    key={lvl}
                    type="button"
                    onClick={() => setDetailLevel(lvl)}
                    className={`min-h-[42px] px-2 py-1.5 rounded-xl border text-[11px] font-extrabold transition-colors ${
                      detailLevel === lvl
                        ? 'bg-emerald-600 text-white border-emerald-600'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                    }`}
                  >
                    {label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Target File Format (Strictly JSON / XLSX / ZIP) */}
          <div className="space-y-1.5">
            <label className="block text-xs font-extrabold text-slate-700 dark:text-slate-200">
              4. صيغة الملف المطلوب من الذكاء الاصطناعي الخارجي
            </label>
            <div className="grid grid-cols-3 gap-2">
              <button
                type="button"
                onClick={() => setOutputFormat('json')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                  outputFormat === 'json'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileJson className="w-4 h-4 shrink-0" />
                <span>JSON</span>
              </button>
              <button
                type="button"
                onClick={() => setOutputFormat('xlsx')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                  outputFormat === 'xlsx'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileSpreadsheet className="w-4 h-4 shrink-0" />
                <span>XLSX</span>
              </button>
              <button
                type="button"
                onClick={() => setOutputFormat('zip')}
                className={`min-h-[44px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 ${
                  outputFormat === 'zip'
                    ? 'bg-emerald-600 text-white border-emerald-600'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileArchive className="w-4 h-4 shrink-0" />
                <span>ZIP + وسائط</span>
              </button>
            </div>
          </div>

          {/* Language & Optional Toggles */}
          <div className="flex items-center gap-3 flex-wrap pt-0.5">
            <div className="flex items-center gap-1.5 flex-wrap">
              <button
                type="button"
                onClick={() => setLanguageMode('english')}
                className={`min-h-[34px] px-3 rounded-xl border text-[11px] font-extrabold ${
                  languageMode === 'english'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                الإنجليزية الطبية (الأساسي)
              </button>
              <button
                type="button"
                onClick={() => setLanguageMode('bilingual')}
                className={`min-h-[34px] px-3 rounded-xl border text-[11px] font-extrabold ${
                  languageMode === 'bilingual'
                    ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                إنجليزي + شرح عربي ضروري فقط
              </button>
            </div>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeBarcodes}
                onChange={(e) => setIncludeBarcodes(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600"
              />
              <span>تضمين حقول الباركود</span>
            </label>

            <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-200 cursor-pointer">
              <input
                type="checkbox"
                checked={includeClinicalTables}
                onChange={(e) => setIncludeClinicalTables(e.target.checked)}
                className="w-4 h-4 rounded text-emerald-600"
              />
              <span>جداول وشروحات سريرية</span>
            </label>
          </div>

          {/* Optional Extra Instructions */}
          <MobileSafeTextarea
            rows={2}
            dir="auto"
            value={extraNotes}
            onValueChange={setExtraNotes}
            placeholder="تعليمات إضافية اختيارية (مثال: التركيز على الأدوية المتداولة في المستشفيات أو ذكر التعديل الكلوي بالتفصيل)..."
            className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-slate-900 dark:text-white"
          />
        </div>

        {/* Ready-to-copy Prompt Preview */}
        <div className="space-y-2">
          <div className="flex items-center justify-between gap-2">
            <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
              البرومبت الجاهز للنسخ ({generatedPrompt.length.toLocaleString()} حرف)
            </span>
            <div className="flex items-center gap-1.5">
              <button
                type="button"
                onClick={handleDownloadPrompt}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1"
              >
                <Download className="w-3.5 h-3.5" />
                <span>تنزيل .txt</span>
              </button>
              <button
                type="button"
                onClick={handleCopyPrompt}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs"
              >
                {copied ? <Check className="w-4 h-4" /> : <Copy className="w-4 h-4" />}
                <span>{copied ? 'تم النسخ' : 'نسخ البرومبت'}</span>
              </button>
            </div>
          </div>

          <pre
            dir="ltr"
            className="w-full max-h-60 overflow-auto p-3.5 rounded-2xl bg-slate-950 text-emerald-100 text-[11px] font-mono leading-relaxed text-left whitespace-pre-wrap border border-slate-800 select-text"
          >
            {generatedPrompt}
          </pre>
        </div>

        {/* Footer Actions */}
        <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 flex-wrap">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenDrugImport();
            }}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
          >
            <Upload className="w-4 h-4" />
            <span>استيراد ملف الأدوية الناتج</span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold"
          >
            إغلاق
          </button>
        </div>
      </div>
    </div>
  );
};
