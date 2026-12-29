import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  Activity,
  ArrowRight,
  BookmarkCheck,
  Camera,
  CheckCircle2,
  Clock,
  Compass,
  Copy,
  Cpu,
  Download,
  FileCode2,
  FlaskConical,
  FolderHeart,
  Gauge,
  Image as ImageIcon,
  Layers,
  ListChecks,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Save,
  Sparkles,
  Trash2,
  Upload,
  Wand2,
  X,
  XCircle,
  Zap
} from 'lucide-react';
import {
  ECG_CONDITIONS,
  EcgConditionId,
  EcgLeadLayout,
  EcgQuestionMode,
  generateDynamicEcgQuestion,
  generateEcgStrip
} from '../services/ecgGeneratorService';
import {
  analyzeEcgImageOffline,
  buildInteractiveStripFromAnalysis,
  EcgImageAnalysisResult
} from '../services/ecgImageAnalyzerService';
import {
  buildEcgAiPrompt,
  deleteEcgCase,
  ECG_CASES_UPDATED_EVENT,
  loadSavedEcgCases,
  parseImportedEcgJson,
  SavedEcgCase,
  upsertEcgCase
} from '../services/ecgStorageService';
import { buildStandaloneEcgHtml } from '../services/ecgStandaloneExportService';
import { prepareAndDownloadFile } from '../utils/downloadHelper';
import { EcgInteractiveViewer } from './EcgInteractiveViewer';
import { StructuredExplanationView } from './StructuredExplanationView';

interface EcgStudioViewProps {
  onBack?: () => void;
  onOpenLibraryImport?: () => void;
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

type StudioTab = 'drill' | 'scanner' | 'explorer' | 'bank';

const DRILL_MODES: ReadonlyArray<{
  id: EcgQuestionMode;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rhythm_id', labelAr: 'الإيقاع', icon: Activity },
  { id: 'rate_calc', labelAr: 'النبض', icon: Gauge },
  { id: 'axis_leads', labelAr: 'المحور', icon: Compass },
  { id: 'guided_steps', labelAr: '7 خطوات', icon: ListChecks },
  { id: 'rapid_osce', labelAr: 'طوارئ OSCE', icon: Zap }
];

export const EcgStudioView: React.FC<EcgStudioViewProps> = ({
  onBack,
  showToast
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('drill');
  const [drillMode, setDrillMode] = useState<EcgQuestionMode>('rhythm_id');
  const [menuOpen, setMenuOpen] = useState(false);

  // Modals (Prompt Generator & JSON Importer)
  const [showPromptModal, setShowPromptModal] = useState(false);
  const [promptTopic, setPromptTopic] = useState('Arrhythmias, AV Blocks & Acute STEMI');
  const [promptCount, setPromptCount] = useState<number>(8);
  const [promptDifficulty, setPromptDifficulty] = useState<'foundational' | 'clinical' | 'osce_hard'>('clinical');
  const [showImportModal, setShowImportModal] = useState(false);
  const [importText, setImportText] = useState('');

  // Dynamic Drill state + Rapid OSCE countdown timer
  const [question, setQuestion] = useState(() => generateDynamicEcgQuestion('rhythm_id'));
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [timeLeftSec, setTimeLeftSec] = useState<number | null>(null);
  const [stats, setStats] = useState({ answered: 0, correct: 0, streak: 0 });

  // Live Explorer state (all 24 conditions)
  const [explorerCondId, setExplorerCondId] = useState<EcgConditionId>('nsr');
  const [explorerLayout, setExplorerLayout] = useState<EcgLeadLayout>('rhythm_ii');
  const [explorerSeed, setExplorerSeed] = useState<number>(() => Math.floor(Math.random() * 999999));

  // Offline Image-to-Interactive-ECG Digitizer state
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [uploadedDataUrl, setUploadedDataUrl] = useState<string | null>(null);
  const [scanDurationSec, setScanDurationSec] = useState<number>(6);
  const [scanSpeedMmSec, setScanSpeedMmSec] = useState<number>(25);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [analysis, setAnalysis] = useState<EcgImageAnalysisResult | null>(null);
  const [scannerDisplayMode, setScannerDisplayMode] = useState<'digitized' | 'photo'>('digitized');
  const [saveTitleAr, setSaveTitleAr] = useState('');

  // Local ECG Case Bank state
  const [savedCases, setSavedCases] = useState<SavedEcgCase[]>(() => loadSavedEcgCases());
  const [activeBankCase, setActiveBankCase] = useState<SavedEcgCase | null>(null);

  useEffect(() => {
    const refresh = () => setSavedCases(loadSavedEcgCases());
    window.addEventListener(ECG_CASES_UPDATED_EVENT, refresh);
    return () => window.removeEventListener(ECG_CASES_UPDATED_EVENT, refresh);
  }, []);

  // Countdown timer for Rapid OSCE mode
  useEffect(() => {
    if (studioTab !== 'drill' || !question.timeLimitSec || selectedOptionId !== null) {
      return;
    }
    setTimeLeftSec(question.timeLimitSec);
    const timer = window.setInterval(() => {
      setTimeLeftSec((prev) => {
        if (prev === null) return null;
        if (prev <= 1) {
          window.clearInterval(timer);
          setSelectedOptionId('__timeout__');
          setStats((s) => ({ answered: s.answered + 1, correct: s.correct, streak: 0 }));
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => window.clearInterval(timer);
  }, [question.id, question.timeLimitSec, studioTab, selectedOptionId]);

  const explorerStrip = useMemo(
    () =>
      generateEcgStrip(explorerCondId, {
        layout: explorerLayout,
        seed: explorerSeed
      }),
    [explorerCondId, explorerLayout, explorerSeed]
  );

  const digitizedStrip = useMemo(() => {
    if (!analysis || !analysis.ok) return null;
    return buildInteractiveStripFromAnalysis(analysis);
  }, [analysis]);

  const activeBankStrip = useMemo(() => {
    if (!activeBankCase) return null;
    if (activeBankCase.conditionId) {
      return generateEcgStrip(activeBankCase.conditionId, {
        layout: 'rhythm_ii',
        overrideHr: activeBankCase.overrideHr || activeBankCase.heartRateBpm,
        seed: 2026
      });
    }
    if (activeBankCase.digitizedSamplesMmY && activeBankCase.digitizedSamplesMmY.length > 5) {
      return buildInteractiveStripFromAnalysis({
        ok: true,
        engine: 'kotlin_native',
        widthMm: activeBankCase.digitizedWidthMm || 150,
        durationSec: 6,
        paperSpeedMmPerSec: 25,
        bandTopRatio: 0.25,
        bandBottomRatio: 0.75,
        heartRateBpm: activeBankCase.heartRateBpm || 75,
        isRegular: true,
        rrCvPercent: 5,
        qrsMs: activeBankCase.qrsMs || 90,
        stDeviationMm: activeBankCase.stDeviationMm || 0,
        rPeaksCount: activeBankCase.rPeaksMm?.length || 0,
        rPeaksMm: activeBankCase.rPeaksMm || [],
        samplesMmY: activeBankCase.digitizedSamplesMmY,
        findingsAr: [],
        findingsEn: [],
        suspectedPatterns: [],
        confidencePercent: 85
      });
    }
    return null;
  }, [activeBankCase]);

  const startNextQuestion = (nextMode: EcgQuestionMode = drillMode) => {
    setDrillMode(nextMode);
    setSelectedOptionId(null);
    const nextQ = generateDynamicEcgQuestion(nextMode);
    setQuestion(nextQ);
    setTimeLeftSec(nextQ.timeLimitSec ?? null);
  };

  const handleSelectOption = (optionId: string, isCorrect: boolean) => {
    if (selectedOptionId) return;
    setSelectedOptionId(optionId);
    setStats((prev) => ({
      answered: prev.answered + 1,
      correct: prev.correct + (isCorrect ? 1 : 0),
      streak: isCorrect ? prev.streak + 1 : 0
    }));
  };

  const runOfflineImageAnalysis = async (
    dataUrl: string,
    speed: number = scanSpeedMmSec,
    duration: number = scanDurationSec
  ) => {
    setIsAnalyzing(true);
    try {
      const res = await analyzeEcgImageOffline(dataUrl, {
        paperSpeedMmPerSec: speed,
        stripDurationSec: duration
      });
      setAnalysis(res);
      if (res.ok) {
        const primaryCond = ECG_CONDITIONS.find((c) => c.id === res.suspectedPatterns?.[0]);
        setSaveTitleAr(primaryCond ? `${primaryCond.nameAr} (مقروءة من صورة)` : 'حالة تخطيط قلب مقروءة من صورة');
        setScannerDisplayMode('digitized');
        showToast(
          res.engine === 'kotlin_native'
            ? 'تم التحليل بمحرك كوتلن الأصلي بدون إنترنت'
            : 'تم التحليل الرقمي محلياً بدون إنترنت',
          'success'
        );
      } else {
        showToast(res.error || 'تعذر قراءة التخطيط من الصورة', 'info');
      }
    } finally {
      setIsAnalyzing(false);
    }
  };

  const handleImageUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : null;
      if (dataUrl) {
        setUploadedDataUrl(dataUrl);
        void runOfflineImageAnalysis(dataUrl, scanSpeedMmSec, scanDurationSec);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleSaveAnalyzedCase = () => {
    if (!analysis || !analysis.ok) return;
    const primaryCond = ECG_CONDITIONS.find((c) => c.id === analysis.suspectedPatterns?.[0]);
    const item: SavedEcgCase = {
      id: `ecg-photo-${Date.now()}`,
      titleEn: primaryCond ? `${primaryCond.nameEn} (Digitized)` : 'Digitized ECG Strip',
      titleAr: saveTitleAr.trim() || 'حالة ECG مقروءة من صورة',
      source: 'digitized_photo',
      imageDataUrl: uploadedDataUrl || undefined,
      digitizedSamplesMmY: analysis.samplesMmY,
      digitizedWidthMm: analysis.widthMm,
      rPeaksMm: analysis.rPeaksMm,
      heartRateBpm: analysis.heartRateBpm,
      qrsMs: analysis.qrsMs,
      stDeviationMm: analysis.stDeviationMm,
      explanationEn: `Description: Offline digitized analysis — HR ~${analysis.heartRateBpm} bpm, QRS ~${analysis.qrsMs} ms, ST ${analysis.stDeviationMm >= 0 ? '+' : ''}${analysis.stDeviationMm} mm. ${analysis.findingsEn.join(' ')}`,
      explanationAr: analysis.findingsAr.join(' • '),
      highYieldAr:
        primaryCond?.highYieldAr ||
        'تحليل تعليمي محلي بدون إنترنت — يُنصح دائماً بمراجعة التخطيط الكامل 12-Lead سريرياً.',
      createdAt: new Date().toISOString()
    };
    setSavedCases(upsertEcgCase(item));
    showToast('تم حفظ الحالة التفاعلية في بنك ECG المحلي', 'success');
  };

  const handleExportBankJson = async () => {
    const payload = JSON.stringify({ version: 1, exportedAt: new Date().toISOString(), cases: savedCases }, null, 2);
    const res = await prepareAndDownloadFile({
      filename: `UMEDT-ECG-Bank-${new Date().toISOString().slice(0, 10)}.json`,
      content: payload,
      mime: 'application/json'
    });
    showToast(res.messageAr || 'تم تصدير بنك حالات ECG بصيغة JSON', 'success');
  };

  const handleExportStandaloneHtml = async () => {
    const html = buildStandaloneEcgHtml(savedCases, 'UMEDT Dynamic ECG Practice');
    const res = await prepareAndDownloadFile({
      filename: `UMEDT-ECG-Offline-Practice-${new Date().toISOString().slice(0, 10)}.html`,
      content: html,
      mime: 'text/html;charset=utf-8'
    });
    showToast(res.messageAr || 'تم تصدير ملف HTML التفاعلي المستقل بنجاح', 'success');
  };

  const handleImportJsonSubmit = () => {
    const { cases, errors } = parseImportedEcgJson(importText);
    if (cases.length === 0) {
      showToast(errors[0] || 'لم يتم العثور على حالات صالحة للاستيراد', 'info');
      return;
    }
    let next = loadSavedEcgCases();
    for (const c of cases) {
      next = upsertEcgCase(c);
    }
    setSavedCases(next);
    setImportText('');
    setShowImportModal(false);
    setStudioTab('bank');
    showToast(`تم استيراد ${cases.length} حالة ECG بنجاح`, 'success');
  };

  const isAnswered = selectedOptionId !== null;
  const accuracy = stats.answered > 0 ? Math.round((stats.correct / stats.answered) * 100) : 0;

  return (
    <div className="min-h-[calc(100dvh-2rem)] pb-10 space-y-3">
      {/* Compact Icon-First Header */}
      <header className="sticky top-0 z-20 -mx-3 sm:-mx-4 px-3 sm:px-4 py-2 bg-white/95 dark:bg-slate-950/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
        <div className="flex items-center gap-2 min-w-0">
          {onBack && (
            <button
              type="button"
              onClick={onBack}
              aria-label="العودة للقسم العملي"
              className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center shrink-0 hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
            >
              <ArrowRight className="w-4 h-4" />
            </button>
          )}
          <div className="w-8 h-8 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
            <Activity className="w-4 h-4" />
          </div>
          <div className="min-w-0">
            <h1 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
              استوديو ECG
            </h1>
            {studioTab === 'drill' && stats.answered > 0 && (
              <p className="text-[10px] font-bold text-emerald-600 dark:text-emerald-400">
                {stats.correct}/{stats.answered} ({accuracy}%) • سلسلة {stats.streak}
              </p>
            )}
          </div>
        </div>

        {/* Icon-First 4-Tab Switcher (Active-Only Label) + Popup Menu */}
        <div className="flex items-center gap-1 relative">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
            {(
              [
                { id: 'drill', label: 'تدريب', icon: Sparkles },
                { id: 'scanner', label: 'صورة', icon: Camera },
                { id: 'explorer', label: 'مختبر', icon: FlaskConical },
                { id: 'bank', label: 'البنك', icon: FolderHeart }
              ] as const
            ).map((t) => {
              const Icon = t.icon;
              const active = studioTab === t.id;
              return (
                <button
                  key={t.id}
                  type="button"
                  onClick={() => setStudioTab(t.id)}
                  title={t.label}
                  aria-label={t.label}
                  className={`h-8 px-2 rounded-lg flex items-center gap-1 text-[11px] font-extrabold transition-all ${
                    active
                      ? 'bg-rose-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  {active && <span>{t.label}</span>}
                </button>
              );
            })}
          </div>

          <button
            type="button"
            onClick={() => setMenuOpen((v) => !v)}
            aria-label="خيارات استوديو ECG"
            className="w-9 h-9 rounded-xl bg-slate-100 dark:bg-slate-800/90 text-slate-700 dark:text-slate-200 flex items-center justify-center hover:bg-slate-200 dark:hover:bg-slate-700 transition-colors"
          >
            <MoreVertical className="w-4 h-4" />
          </button>

          {menuOpen && (
            <>
              <div className="fixed inset-0 z-30" onClick={() => setMenuOpen(false)} />
              <div className="absolute left-0 top-11 z-40 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setShowPromptModal(true);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Wand2 className="w-4 h-4 text-violet-500 shrink-0" />
                  <span>بناء برومبت توليد ECG</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setShowImportModal(true);
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>استيراد حزمة ECG (JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleExportBankJson();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Download className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>تصدير بنك الحالات (JSON)</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    void handleExportStandaloneHtml();
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <FileCode2 className="w-4 h-4 text-teal-500 shrink-0" />
                  <span>تصدير تدريب HTML مستقل</span>
                </button>
                <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setStats({ answered: 0, correct: 0, streak: 0 });
                    showToast('تم تصفير عداد الجلسة', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <RotateCcw className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>تصفير إحصاءات الجلسة</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* =================================================================== */}
      {/* TAB 1: DYNAMIC 5-MODE DRILL                                         */}
      {/* =================================================================== */}
      {studioTab === 'drill' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1 overflow-x-auto no-scrollbar">
              {DRILL_MODES.map((m) => {
                const Icon = m.icon;
                const active = drillMode === m.id;
                return (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => startNextQuestion(m.id)}
                    title={m.labelAr}
                    aria-label={m.labelAr}
                    className={`h-9 px-2.5 rounded-xl flex items-center gap-1.5 text-xs font-extrabold shrink-0 transition-all border ${
                      active
                        ? 'bg-rose-600 text-white border-rose-600 shadow-xs'
                        : 'bg-white dark:bg-slate-900 text-slate-600 dark:text-slate-300 border-slate-200 dark:border-slate-800'
                    }`}
                  >
                    <Icon className="w-4 h-4 shrink-0" />
                    {active && <span>{m.labelAr}</span>}
                  </button>
                );
              })}
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              {timeLeftSec !== null && !isAnswered && (
                <span
                  className={`h-9 px-2.5 rounded-xl font-mono text-xs font-black flex items-center gap-1 border ${
                    timeLeftSec <= 7
                      ? 'bg-rose-600 text-white border-rose-600 animate-pulse'
                      : 'bg-amber-500/15 text-amber-700 dark:text-amber-300 border-amber-400/50'
                  }`}
                >
                  <Clock className="w-3.5 h-3.5" />
                  {timeLeftSec}s
                </span>
              )}
              <button
                type="button"
                onClick={() => startNextQuestion(drillMode)}
                title="سؤال جديد ديناميكي"
                aria-label="سؤال جديد"
                className="w-9 h-9 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white flex items-center justify-center shrink-0 shadow-xs transition-colors"
              >
                <RefreshCw className="w-4 h-4" />
              </button>
            </div>
          </div>

          <EcgInteractiveViewer
            key={question.id}
            strip={question.strip}
            showCalipersDefault={drillMode === 'rate_calc'}
            hideAutoCalcInExam={drillMode === 'rate_calc' && !isAnswered}
            showVisualClue={isAnswered}
          />

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-relaxed whitespace-pre-line">
              {question.promptAr}
            </p>

            <div className="grid grid-cols-1 gap-2">
              {question.options.map((opt) => {
                const picked = selectedOptionId === opt.id;
                let styleClass =
                  'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-rose-400';
                if (isAnswered) {
                  if (opt.isCorrect) {
                    styleClass =
                      'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                  } else if (picked) {
                    styleClass =
                      'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-200';
                  } else {
                    styleClass =
                      'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                  }
                }

                return (
                  <button
                    key={opt.id}
                    type="button"
                    disabled={isAnswered}
                    onClick={() => handleSelectOption(opt.id, opt.isCorrect)}
                    className={`w-full text-right px-3.5 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${styleClass}`}
                  >
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold truncate" dir="ltr">
                        {opt.labelEn}
                      </div>
                      <div className="text-[11px] opacity-80 truncate">{opt.labelAr}</div>
                    </div>
                    {isAnswered && opt.isCorrect && (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                    )}
                    {isAnswered && picked && !opt.isCorrect && (
                      <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                    )}
                  </button>
                );
              })}
            </div>
          </div>

          {isAnswered && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  {selectedOptionId === '__timeout__'
                    ? `انتهى الوقت — الصحيح: ${question.correctAnswerLabel}`
                    : question.correctAnswerLabel}
                </span>
                <button
                  type="button"
                  onClick={() => startNextQuestion(drillMode)}
                  className="px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>التالي</span>
                </button>
              </div>
              <StructuredExplanationView
                text={`${question.explanationText}\n${question.highYieldNote}`}
                primaryAnswer={question.correctAnswerLabel}
              />
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 2: 100% OFFLINE IMAGE-TO-INTERACTIVE-ECG DIGITIZER (KOTLIN)     */}
      {/* =================================================================== */}
      {studioTab === 'scanner' && (
        <div className="space-y-3">
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*"
            onChange={handleImageUpload}
            className="hidden"
          />

          {/* Compact Calibration & Upload Strip */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 space-y-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-2 min-w-0">
                <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                  <Cpu className="w-4 h-4" />
                </div>
                <div className="min-w-0">
                  <h2 className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                    قارئ ومحلل صور ECG بدون إنترنت
                  </h2>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                    يحوّل صورة الشريط إلى تخطيط رقمي تفاعلي ويقيس النبض وQRS وST محلياً
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="h-9 px-3 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0 shadow-xs"
              >
                <Camera className="w-4 h-4" />
                <span>رفع صورة</span>
              </button>
            </div>

            {/* Paper Speed & Strip Duration Calibration Pills (No number inputs) */}
            <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center gap-1">
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">المدة:</span>
                {[3, 6, 10].map((sec) => (
                  <button
                    key={sec}
                    type="button"
                    onClick={() => {
                      setScanDurationSec(sec);
                      if (uploadedDataUrl) void runOfflineImageAnalysis(uploadedDataUrl, scanSpeedMmSec, sec);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-extrabold ${
                      scanDurationSec === sec
                        ? 'bg-slate-900 text-white dark:bg-emerald-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sec}s
                  </button>
                ))}
              </div>

              <div className="flex items-center gap-1">
                <span className="text-[10px] font-bold text-slate-500 dark:text-slate-400">السرعة:</span>
                {[25, 50].map((sp) => (
                  <button
                    key={sp}
                    type="button"
                    onClick={() => {
                      setScanSpeedMmSec(sp);
                      if (uploadedDataUrl) void runOfflineImageAnalysis(uploadedDataUrl, sp, scanDurationSec);
                    }}
                    className={`px-2 py-1 rounded-lg text-[10px] font-mono font-extrabold ${
                      scanSpeedMmSec === sp
                        ? 'bg-slate-900 text-white dark:bg-emerald-600'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {sp}mm/s
                  </button>
                ))}
              </div>
            </div>
          </div>

          {isAnalyzing && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-6 flex flex-col items-center justify-center gap-2">
              <div className="w-7 h-7 rounded-full border-2 border-rose-600 border-t-transparent animate-spin" />
              <p className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                جارٍ عزل الشبكة واستخراج الموجة وتحليل قمم R محلياً...
              </p>
            </div>
          )}

          {!uploadedDataUrl && !isAnalyzing && (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="w-full rounded-2xl border-2 border-dashed border-rose-300/80 dark:border-rose-900/60 bg-rose-50/40 dark:bg-rose-950/15 p-8 flex flex-col items-center justify-center gap-2.5 text-center"
            >
              <div className="w-12 h-12 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                <ImageIcon className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <p className="text-sm font-extrabold text-slate-900 dark:text-white">
                  اختر صورة تخطيط قلب لتحويلها إلى شريط تفاعلي
                </p>
                <p className="text-[11px] text-slate-500 dark:text-slate-400">
                  يعمل 100% بدون إنترنت • يعزل الشبكة الوردية ويقيس النبض وQRS وST تلقائياً
                </p>
              </div>
            </button>
          )}

          {uploadedDataUrl && analysis && analysis.ok && digitizedStrip && !isAnalyzing && (
            <div className="space-y-3">
              {/* Toggle between Digitized Interactive Vector vs Original Photo Overlay */}
              <div className="flex items-center justify-between gap-2">
                <div className="inline-flex p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700">
                  <button
                    type="button"
                    onClick={() => setScannerDisplayMode('digitized')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold ${
                      scannerDisplayMode === 'digitized'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    تفاعلي رقمي + فرجار
                  </button>
                  <button
                    type="button"
                    onClick={() => setScannerDisplayMode('photo')}
                    className={`px-3 py-1.5 rounded-lg text-[11px] font-extrabold ${
                      scannerDisplayMode === 'photo'
                        ? 'bg-rose-600 text-white'
                        : 'text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    الصورة الأصلية
                  </button>
                </div>

                <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-extrabold">
                  {analysis.engine === 'kotlin_native' ? 'Kotlin Native • Offline' : 'Offline Engine'} •{' '}
                  {analysis.confidencePercent}%
                </span>
              </div>

              {scannerDisplayMode === 'digitized' ? (
                <EcgInteractiveViewer
                  strip={digitizedStrip}
                  showCalipersDefault={true}
                  showVisualClue={true}
                />
              ) : (
                <div className="relative rounded-2xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-black">
                  <img src={uploadedDataUrl} alt="Uploaded ECG" className="w-full h-auto block" />
                  {/* Highlight detected active strip band */}
                  <div
                    className="pointer-events-none absolute inset-x-0 border-y-2 border-emerald-400/80 bg-emerald-400/10"
                    style={{
                      top: `${analysis.bandTopRatio * 100}%`,
                      height: `${(analysis.bandBottomRatio - analysis.bandTopRatio) * 100}%`
                    }}
                  />
                </div>
              )}

              {/* Scientific Telemetry Badges */}
              <div className="grid grid-cols-4 gap-1.5" dir="ltr">
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 text-center">
                  <div className="text-[10px] text-slate-400 font-bold">HR</div>
                  <div className="text-xs font-mono font-black text-rose-600 dark:text-rose-400">
                    {analysis.heartRateBpm || '--'} bpm
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 text-center">
                  <div className="text-[10px] text-slate-400 font-bold">Rhythm</div>
                  <div className="text-xs font-black text-slate-900 dark:text-white">
                    {analysis.isRegular ? 'Regular' : 'Irreg.'}
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 text-center">
                  <div className="text-[10px] text-slate-400 font-bold">QRS</div>
                  <div className="text-xs font-mono font-black text-sky-600 dark:text-sky-400">
                    {analysis.qrsMs} ms
                  </div>
                </div>
                <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-2 text-center">
                  <div className="text-[10px] text-slate-400 font-bold">ST Dev</div>
                  <div className="text-xs font-mono font-black text-amber-600 dark:text-amber-400">
                    {analysis.stDeviationMm >= 0 ? `+${analysis.stDeviationMm}` : analysis.stDeviationMm}mm
                  </div>
                </div>
              </div>

              {/* Scientific Offline Findings */}
              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 space-y-2.5">
                <StructuredExplanationView
                  text={`Description: ${analysis.findingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ')}\nالملخص العربي: ${analysis.findingsAr.join(' • ')}\n★ HIGH-YIELD: تحليل رقمي تعليمي محلي بدون إنترنت لمساعدة الطالب على القياس والتدريب، ولا يُغني عن التقييم السريري للطبيب.`}
                />

                {/* One-Tap Save to Local Case Bank */}
                <div className="pt-2 border-t border-slate-100 dark:border-slate-800 flex items-center gap-2">
                  <input
                    type="text"
                    value={saveTitleAr}
                    onChange={(e) => setSaveTitleAr(e.target.value)}
                    placeholder="اسم الحالة لحفظها في البنك..."
                    className="flex-1 min-w-0 h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold text-slate-900 dark:text-white"
                  />
                  <button
                    type="button"
                    onClick={handleSaveAnalyzedCase}
                    className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                  >
                    <Save className="w-3.5 h-3.5" />
                    <span>حفظ</span>
                  </button>
                </div>
              </div>
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 3: 24-PATHOLOGY LIVE EXPLORER                                   */}
      {/* =================================================================== */}
      {studioTab === 'explorer' && (
        <div className="space-y-3">
          <div className="flex items-center justify-between gap-2">
            <select
              value={explorerCondId}
              onChange={(e) => {
                setExplorerCondId(e.target.value as EcgConditionId);
                setExplorerSeed(Math.floor(Math.random() * 999999));
              }}
              aria-label="اختيار حالة تخطيط القلب"
              className="flex-1 min-w-0 h-10 px-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-extrabold text-slate-900 dark:text-white"
            >
              {ECG_CONDITIONS.map((c) => (
                <option key={c.id} value={c.id}>
                  {c.nameEn} — {c.nameAr}
                </option>
              ))}
            </select>

            <button
              type="button"
              onClick={() =>
                setExplorerLayout((l) => (l === 'rhythm_ii' ? 'multi_3lead' : 'rhythm_ii'))
              }
              title="تبديل شريط واحد أو 3 أقطاب (I / II / aVF)"
              aria-label="تبديل عدد الأقطاب"
              className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 ${
                explorerLayout === 'multi_3lead'
                  ? 'bg-sky-600 text-white border-sky-600'
                  : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-800'
              }`}
            >
              <Layers className="w-4 h-4" />
              <span>{explorerLayout === 'multi_3lead' ? '3L' : 'II'}</span>
            </button>

            <button
              type="button"
              onClick={() => setExplorerSeed(Math.floor(Math.random() * 999999))}
              title="توليد قراءة جديدة"
              aria-label="توليد قراءة جديدة"
              className="w-10 h-10 rounded-xl bg-rose-600 hover:bg-rose-500 text-white flex items-center justify-center shrink-0"
            >
              <RefreshCw className="w-4 h-4" />
            </button>
          </div>

          <EcgInteractiveViewer
            key={`${explorerCondId}-${explorerLayout}-${explorerSeed}`}
            strip={explorerStrip}
            showCalipersDefault={true}
            showVisualClue={true}
          />

          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <div className="flex flex-wrap items-center gap-1.5" dir="ltr">
              <span className="px-2 py-0.5 rounded-lg bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[11px] font-mono font-bold">
                HR ~{explorerStrip.heartRateBpm} bpm
              </span>
              {explorerStrip.prMs > 0 && (
                <span className="px-2 py-0.5 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[11px] font-mono font-bold">
                  PR {explorerStrip.prMs} ms
                </span>
              )}
              <span className="px-2 py-0.5 rounded-lg bg-emerald-500/12 text-emerald-700 dark:text-emerald-300 text-[11px] font-mono font-bold">
                QRS {explorerStrip.qrsMs} ms
              </span>
              <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300 text-[11px] font-bold">
                {explorerStrip.condition.axisLabelEn}
              </span>
            </div>

            <StructuredExplanationView
              text={`Description: ${explorerStrip.condition.keyFindingsEn.map((f, i) => `${i + 1}. ${f}`).join(' ')}\nالملخص العربي: ${explorerStrip.condition.keyFindingsAr.join(' • ')}\n★ HIGH-YIELD: ${explorerStrip.condition.highYieldAr}`}
              primaryAnswer={explorerStrip.condition.nameEn}
            />
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* TAB 4: OFFLINE ECG CASE BANK (PHYSIOLOGY LAB + SAVED + IMPORTED)    */}
      {/* =================================================================== */}
      {studioTab === 'bank' && (
        <div className="space-y-3">
          {activeBankCase ? (
            <div className="space-y-3">
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setActiveBankCase(null)}
                  className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5"
                >
                  <ArrowRight className="w-3.5 h-3.5" />
                  <span>كل الحالات</span>
                </button>
                <span className="text-xs font-extrabold text-rose-600 dark:text-rose-400 truncate">
                  {activeBankCase.titleAr}
                </span>
              </div>

              {activeBankStrip ? (
                <EcgInteractiveViewer
                  strip={activeBankStrip}
                  showCalipersDefault={true}
                  showVisualClue={true}
                />
              ) : activeBankCase.imageDataUrl ? (
                <img
                  src={activeBankCase.imageDataUrl}
                  alt={activeBankCase.titleEn}
                  className="w-full rounded-2xl border border-slate-200 dark:border-slate-800"
                />
              ) : null}

              <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5">
                <StructuredExplanationView
                  text={`${activeBankCase.explanationEn}\nالملخص العربي: ${activeBankCase.explanationAr}\n★ HIGH-YIELD: ${activeBankCase.highYieldAr}`}
                  primaryAnswer={activeBankCase.titleEn}
                />
              </div>
            </div>
          ) : (
            <div className="space-y-2">
              {savedCases.map((c) => (
                <div
                  key={c.id}
                  className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 p-3 flex items-center justify-between gap-2"
                >
                  <button
                    type="button"
                    onClick={() => setActiveBankCase(c)}
                    className="flex-1 min-w-0 text-right flex items-center gap-2.5"
                  >
                    <div className="w-9 h-9 rounded-xl bg-rose-500/12 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                      {c.source === 'digitized_photo' ? (
                        <Camera className="w-4 h-4" />
                      ) : (
                        <BookmarkCheck className="w-4 h-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                        {c.titleAr}
                      </div>
                      <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate" dir="ltr">
                        {c.titleEn} {c.heartRateBpm ? `• ~${c.heartRateBpm} bpm` : ''}
                      </div>
                    </div>
                  </button>

                  {c.source !== 'physiology_lab' && (
                    <button
                      type="button"
                      onClick={() => {
                        setSavedCases(deleteEcgCase(c.id));
                        showToast('تم حذف الحالة من البنك', 'info');
                      }}
                      aria-label="حذف الحالة"
                      className="w-8 h-8 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-50 dark:hover:bg-rose-950/30 flex items-center justify-center shrink-0"
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          )}
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 1: ECG AI PROMPT GENERATOR                                    */}
      {/* =================================================================== */}
      {showPromptModal && (
        <div
          onClick={() => setShowPromptModal(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Wand2 className="w-4 h-4 text-violet-500" />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  مولّد برومبتات تخطيط القلب (ECG)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowPromptModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <input
              type="text"
              value={promptTopic}
              onChange={(e) => setPromptTopic(e.target.value)}
              placeholder="موضوع المحاضرة أو الحالات..."
              className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-bold"
            />

            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1">
                {[5, 8, 12, 20].map((n) => (
                  <button
                    key={n}
                    type="button"
                    onClick={() => setPromptCount(n)}
                    className={`px-2.5 py-1 rounded-lg text-xs font-mono font-bold ${
                      promptCount === n
                        ? 'bg-violet-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
              <div className="flex items-center gap-1">
                {(
                  [
                    { id: 'foundational', label: 'أساسي' },
                    { id: 'clinical', label: 'سريري' },
                    { id: 'osce_hard', label: 'OSCE' }
                  ] as const
                ).map((d) => (
                  <button
                    key={d.id}
                    type="button"
                    onClick={() => setPromptDifficulty(d.id)}
                    className={`px-2 py-1 rounded-lg text-[11px] font-bold ${
                      promptDifficulty === d.id
                        ? 'bg-rose-600 text-white'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    {d.label}
                  </button>
                ))}
              </div>
            </div>

            <button
              type="button"
              onClick={async () => {
                const text = buildEcgAiPrompt({
                  topic: promptTopic,
                  count: promptCount,
                  difficulty: promptDifficulty
                });
                try {
                  await navigator.clipboard.writeText(text);
                  showToast('تم نسخ برومبت ECG الاحترافي للحافظة', 'success');
                } catch {
                  showToast('تعذر النسخ التلقائي للحافظة', 'info');
                }
                setShowPromptModal(false);
              }}
              className="w-full h-10 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ برومبت التوليد</span>
            </button>
          </div>
        </div>
      )}

      {/* =================================================================== */}
      {/* MODAL 2: ECG JSON IMPORTER                                          */}
      {/* =================================================================== */}
      {showImportModal && (
        <div
          onClick={() => setShowImportModal(false)}
          className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
          >
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-2">
                <Upload className="w-4 h-4 text-emerald-500" />
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  استيراد حزمة حالات ECG (JSON)
                </h2>
              </div>
              <button
                type="button"
                onClick={() => setShowImportModal(false)}
                className="w-8 h-8 rounded-lg bg-slate-100 dark:bg-slate-800 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <textarea
              rows={7}
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              dir="ltr"
              placeholder='{"cases": [{"titleEn": "Atrial Flutter", "titleAr": "الرفرفة الأذينية", "conditionId": "aflutter", ...}]}'
              className="w-full p-3 rounded-xl bg-slate-50 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-xs font-mono"
            />

            <button
              type="button"
              onClick={handleImportJsonSubmit}
              className="w-full h-10 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2"
            >
              <Upload className="w-4 h-4" />
              <span>استيراد ودمج في بنك ECG</span>
            </button>
          </div>
        </div>
      )}
    </div>
  );
};
