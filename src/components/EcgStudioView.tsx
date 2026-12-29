import React, { useMemo, useState } from 'react';
import {
  Activity,
  ArrowRight,
  CheckCircle2,
  Compass,
  FlaskConical,
  Gauge,
  Layers,
  ListChecks,
  MoreVertical,
  RefreshCw,
  RotateCcw,
  Sparkles,
  Upload,
  Download,
  Wand2,
  XCircle
} from 'lucide-react';
import {
  ECG_CONDITIONS,
  EcgConditionId,
  EcgLeadLayout,
  EcgQuestionMode,
  generateDynamicEcgQuestion,
  generateEcgStrip
} from '../services/ecgGeneratorService';
import { EcgInteractiveViewer } from './EcgInteractiveViewer';
import { StructuredExplanationView } from './StructuredExplanationView';

interface EcgStudioViewProps {
  onBack?: () => void;
  onOpenLibraryImport?: () => void;
  showToast: (message: string, tone?: 'success' | 'info') => void;
}

type StudioTab = 'drill' | 'explorer';

const DRILL_MODES: ReadonlyArray<{
  id: EcgQuestionMode;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'rhythm_id', labelAr: 'تشخيص الإيقاع', icon: Activity },
  { id: 'rate_calc', labelAr: 'حساب النبض', icon: Gauge },
  { id: 'axis_leads', labelAr: 'المحور والأقطاب', icon: Compass },
  { id: 'guided_steps', labelAr: 'قراءة منهجية', icon: ListChecks }
];

export const EcgStudioView: React.FC<EcgStudioViewProps> = ({
  onBack,
  onOpenLibraryImport,
  showToast
}) => {
  const [studioTab, setStudioTab] = useState<StudioTab>('drill');
  const [drillMode, setDrillMode] = useState<EcgQuestionMode>('rhythm_id');
  const [menuOpen, setMenuOpen] = useState(false);

  // Dynamic drill state
  const [question, setQuestion] = useState(() => generateDynamicEcgQuestion('rhythm_id'));
  const [selectedOptionId, setSelectedOptionId] = useState<string | null>(null);
  const [stats, setStats] = useState({ answered: 0, correct: 0, streak: 0 });

  // Live Explorer state
  const [explorerCondId, setExplorerCondId] = useState<EcgConditionId>('nsr');
  const [explorerLayout, setExplorerLayout] = useState<EcgLeadLayout>('rhythm_ii');
  const [explorerSeed, setExplorerSeed] = useState<number>(() => Math.floor(Math.random() * 999999));

  const explorerStrip = useMemo(
    () =>
      generateEcgStrip(explorerCondId, {
        layout: explorerLayout,
        seed: explorerSeed
      }),
    [explorerCondId, explorerLayout, explorerSeed]
  );

  const startNextQuestion = (nextMode: EcgQuestionMode = drillMode) => {
    setDrillMode(nextMode);
    setSelectedOptionId(null);
    setQuestion(generateDynamicEcgQuestion(nextMode));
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

        {/* Icon-First Mode Switcher + Popup Menu Trigger */}
        <div className="flex items-center gap-1.5 relative">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
            <button
              type="button"
              onClick={() => setStudioTab('drill')}
              title="تدريب تفاعلي ديناميكي"
              aria-label="تدريب تفاعلي"
              className={`h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-bold transition-all ${
                studioTab === 'drill'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Sparkles className="w-3.5 h-3.5 shrink-0" />
              {studioTab === 'drill' && <span>تدريب</span>}
            </button>
            <button
              type="button"
              onClick={() => setStudioTab('explorer')}
              title="مختبر الموجات الحر"
              aria-label="مختبر الموجات"
              className={`h-8 px-2.5 rounded-lg flex items-center gap-1.5 text-xs font-bold transition-all ${
                studioTab === 'explorer'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <FlaskConical className="w-3.5 h-3.5 shrink-0" />
              {studioTab === 'explorer' && <span>مختبر</span>}
            </button>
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
              <div
                className="fixed inset-0 z-30"
                onClick={() => setMenuOpen(false)}
              />
              <div className="absolute left-0 top-11 z-40 w-56 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-1.5 space-y-0.5">
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (studioTab === 'drill') startNextQuestion(drillMode);
                    else setExplorerSeed(Math.floor(Math.random() * 999999));
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <RefreshCw className="w-4 h-4 text-rose-500 shrink-0" />
                  <span>توليد شريط جديد بقيم متغيرة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setExplorerLayout((l) => (l === 'rhythm_ii' ? 'multi_3lead' : 'rhythm_ii'));
                    setStudioTab('explorer');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Layers className="w-4 h-4 text-sky-500 shrink-0" />
                  <span>
                    {explorerLayout === 'rhythm_ii' ? 'تبديل إلى 3 أقطاب (I / II / aVF)' : 'تبديل إلى شريط Lead II'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    setStats({ answered: 0, correct: 0, streak: 0 });
                    showToast('تم تصفير إحصاءات الجلسة', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-800 dark:text-slate-100 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <RotateCcw className="w-4 h-4 text-amber-500 shrink-0" />
                  <span>تصفير عداد الجلسة</span>
                </button>
                <div className="my-1 border-t border-slate-200/70 dark:border-slate-800" />
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    showToast('مولّد برومبتات ECG سيُفعّل في المرحلة الثالثة مع بنك الحالات المخصصة', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Wand2 className="w-4 h-4 text-violet-500 shrink-0" />
                  <span>بناء برومبت توليد ECG</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    if (onOpenLibraryImport) onOpenLibraryImport();
                    else showToast('الاستيراد والتصدير المخصص لـ ECG قادم في المرحلة الثالثة', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Upload className="w-4 h-4 text-emerald-500 shrink-0" />
                  <span>استيراد حزم من المكتبة</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setMenuOpen(false);
                    showToast('تصدير HTML المستقل لتدريبات ECG قادم في المرحلة الثالثة', 'info');
                  }}
                  className="w-full px-3 py-2.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center gap-2.5"
                >
                  <Download className="w-4 h-4 text-teal-500 shrink-0" />
                  <span>تصدير تدريب ECG مستقل</span>
                </button>
              </div>
            </>
          )}
        </div>
      </header>

      {/* DRILL TAB */}
      {studioTab === 'drill' && (
        <div className="space-y-3">
          {/* Compact Icon-First Drill Mode Bar (Active-Only Label) */}
          <div className="flex items-center justify-between gap-1.5">
            <div className="flex items-center gap-1.5 overflow-x-auto no-scrollbar">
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
                    className={`h-9 px-3 rounded-xl flex items-center gap-1.5 text-xs font-extrabold shrink-0 transition-all border ${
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

          {/* Interactive ECG Paper & Waveform */}
          <EcgInteractiveViewer
            key={question.id}
            strip={question.strip}
            showCalipersDefault={drillMode === 'rate_calc'}
            hideAutoCalcInExam={drillMode === 'rate_calc' && !isAnswered}
            showVisualClue={isAnswered}
          />

          {/* Question Prompt */}
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-2.5">
            <p className="text-sm font-extrabold text-slate-900 dark:text-white leading-relaxed whitespace-pre-line">
              {question.promptAr}
            </p>

            {/* Options */}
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

          {/* Post-Answer Structured Explanation + Bottom-Only High-Yield */}
          {isAnswered && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-200/80 dark:border-emerald-900/50 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2">
                <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                  {question.correctAnswerLabel}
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

      {/* LIVE EXPLORER TAB */}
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
              title="تبديل شريط واحد أو 3 أقطاب"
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

          {/* Compact Telemetry & Findings Card */}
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
    </div>
  );
};
