import React, { useEffect, useMemo, useState } from 'react';
import {
  Award,
  BookOpenCheck,
  CheckCircle2,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Eye,
  GraduationCap,
  HelpCircle,
  RefreshCw,
  Ruler,
  ShieldCheck,
  Sparkles,
  XCircle
} from 'lucide-react';
import type {
  EcgCoachMode,
  EcgGuidedSession,
  EcgStepOption
} from '../services/ecgGuidedCoachService';

interface EcgGuidedCoachPanelProps {
  session: EcgGuidedSession;
  coachMode: EcgCoachMode;
  onCoachModeChange: (mode: EcgCoachMode) => void;
  sourceFilter: 'all_patterns' | 'bank_cases';
  bankCasesCount: number;
  onSourceFilterChange: (source: 'all_patterns' | 'bank_cases') => void;
  onActiveStepChange?: (stepIndex: number, needsCalipers: boolean, isCompleted: boolean) => void;
  onCompleteSession?: (score: number, total: number) => void;
  onNextCase: () => void;
  onCopyReport?: (reportText: string) => void;
  hideModeSourceHeader?: boolean;
}

export const EcgGuidedCoachPanel: React.FC<EcgGuidedCoachPanelProps> = ({
  session,
  coachMode,
  onCoachModeChange,
  sourceFilter,
  bankCasesCount,
  onSourceFilterChange,
  onActiveStepChange,
  onCompleteSession,
  onNextCase,
  onCopyReport,
  hideModeSourceHeader = false
}) => {
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<number, { optionId: string; isCorrect: boolean }>>({});
  const [showArabicHint, setShowArabicHint] = useState<boolean>(true);
  const [sessionSubmitted, setSessionSubmitted] = useState<boolean>(false);

  // Reset state whenever a new ECG session loads
  useEffect(() => {
    setStepIdx(0);
    setAnswers({});
    setSessionSubmitted(false);
  }, [session.id]);

  const currentStep = session.steps[stepIdx] || session.steps[0];
  const currentAnswer = answers[stepIdx] || null;
  const totalSteps = session.steps.length;
  const answeredCount = Object.keys(answers).length;
  const isAllAnswered = answeredCount >= totalSteps;

  useEffect(() => {
    onActiveStepChange?.(stepIdx, Boolean(currentStep?.needsCalipers), sessionSubmitted);
  }, [stepIdx, currentStep?.needsCalipers, sessionSubmitted, onActiveStepChange]);

  const score = useMemo(
    () => Object.values(answers).filter((a) => a.isCorrect).length,
    [answers]
  );

  const handlePickOption = (opt: EcgStepOption) => {
    // In Guided mode, lock once answered so user reads the feedback
    if (coachMode === 'guided' && currentAnswer) return;
    // In Exam mode, allow changing answer until final submit, or advance cleanly
    if (coachMode === 'exam' && sessionSubmitted) return;

    const nextAnswers = {
      ...answers,
      [stepIdx]: { optionId: opt.id, isCorrect: opt.isCorrect }
    };
    setAnswers(nextAnswers);

    if (coachMode === 'exam') {
      // Auto-advance smoothly in Exam mode until Step 7
      if (stepIdx < totalSteps - 1) {
        setStepIdx(stepIdx + 1);
      }
    } else if (stepIdx === totalSteps - 1) {
      // Guided mode finished Step 7
      const finalScore = Object.values(nextAnswers).filter((a) => a.isCorrect).length;
      setSessionSubmitted(true);
      onCompleteSession?.(finalScore, totalSteps);
    }
  };

  const handleFinishExam = () => {
    if (!isAllAnswered || sessionSubmitted) return;
    setSessionSubmitted(true);
    onCompleteSession?.(score, totalSteps);
  };

  const handleGoNextStep = () => {
    if (stepIdx < totalSteps - 1) {
      setStepIdx(stepIdx + 1);
    } else if (!sessionSubmitted) {
      setSessionSubmitted(true);
      onCompleteSession?.(score, totalSteps);
    }
  };

  const reportFullText = useMemo(() => {
    return [
      `ECG Systematic 7-Step Report — ${session.strip.condition.nameEn}`,
      ...session.structuredReportLines,
      `High-Yield Pearl: ${session.highYieldPearlEn}`
    ].join('\n');
  }, [session]);

  return (
    <div dir="ltr" className="space-y-3">
      {/* Mode & Source Header Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 p-3 space-y-2.5">
        {!hideModeSourceHeader && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 bg-slate-100 dark:bg-slate-800/90 p-1 rounded-xl">
            <button
              type="button"
              onClick={() => onCoachModeChange('guided')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all ${
                coachMode === 'guided'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Guided Coach</span>
            </button>
            <button
              type="button"
              onClick={() => onCoachModeChange('exam')}
              className={`px-2.5 py-1.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all ${
                coachMode === 'exam'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Exam Simulation</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => onSourceFilterChange('all_patterns')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition-colors ${
                sourceFilter === 'all_patterns'
                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-400/50'
                  : 'bg-transparent text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              24 Patterns
            </button>
            <button
              type="button"
              disabled={bankCasesCount === 0}
              onClick={() => onSourceFilterChange('bank_cases')}
              className={`px-2 py-1 rounded-lg text-[10px] font-extrabold border transition-colors disabled:opacity-40 ${
                sourceFilter === 'bank_cases'
                  ? 'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-400/50'
                  : 'bg-transparent text-slate-500 dark:text-slate-400 border-slate-200 dark:border-slate-700'
              }`}
            >
              Lab Bank ({bankCasesCount})
            </button>
          </div>
        </div>
        )}

        {/* 7-Step Progress Pills */}
        <div className="grid grid-cols-7 gap-1">
          {session.steps.map((st, idx) => {
            const ans = answers[idx];
            const isCurrent = idx === stepIdx && !sessionSubmitted;
            const canClick =
              sessionSubmitted || coachMode === 'exam' || idx <= answeredCount;

            let pillClass =
              'bg-slate-100 dark:bg-slate-800 text-slate-400 dark:text-slate-500 border-transparent';
            if (isCurrent) {
              pillClass =
                'bg-rose-600 text-white border-rose-500 shadow-xs scale-[1.03]';
            } else if (ans) {
              if (coachMode === 'guided' || sessionSubmitted) {
                pillClass = ans.isCorrect
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-400/50'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-400/50';
              } else {
                pillClass =
                  'bg-indigo-500/15 text-indigo-700 dark:text-indigo-300 border-indigo-400/50';
              }
            }

            return (
              <button
                key={st.key}
                type="button"
                disabled={!canClick}
                onClick={() => setStepIdx(idx)}
                title={`Step ${st.stepNumber}: ${st.titleEn}`}
                className={`h-8 rounded-xl border text-[11px] font-black flex items-center justify-center transition-all disabled:opacity-45 ${pillClass}`}
              >
                {st.stepNumber}
              </button>
            );
          })}
        </div>
      </div>

      {/* ACTIVE STEP CARD */}
      {!sessionSubmitted && currentStep && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/85 dark:border-slate-800 p-3.5 space-y-3">
          {/* Step Header + Look-At Lead Badge */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <div className="flex items-center gap-1.5">
                <span className="px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[10px] font-black uppercase">
                  Step {currentStep.stepNumber} / {totalSteps}
                </span>
                <span className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                  {currentStep.titleEn}
                </span>
              </div>
              <div
                dir="rtl"
                className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5"
              >
                {currentStep.titleAr}
              </div>
            </div>

            <div className="flex items-center gap-1.5">
              {coachMode === 'guided' && (
                <span className="px-2 py-1 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10px] font-extrabold flex items-center gap-1">
                  <Eye className="w-3 h-3 shrink-0" />
                  <span>{currentStep.lookAtLeads}</span>
                </span>
              )}
              {currentStep.needsCalipers && (
                <span className="px-2 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-extrabold flex items-center gap-1">
                  <Ruler className="w-3 h-3 shrink-0" />
                  <span>Calipers</span>
                </span>
              )}
            </div>
          </div>

          {/* Doctor's Rule Hint Box (Guided Mode ONLY) */}
          {coachMode === 'guided' && (
            <div className="rounded-xl bg-emerald-50/75 dark:bg-emerald-950/30 border border-emerald-200/80 dark:border-emerald-900/50 p-2.5 space-y-1">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[10px] font-black uppercase tracking-wide text-emerald-700 dark:text-emerald-300 flex items-center gap-1">
                  <BookOpenCheck className="w-3.5 h-3.5" />
                  <span>Doctor&apos;s Method Rule</span>
                </span>
                <button
                  type="button"
                  onClick={() => setShowArabicHint((v) => !v)}
                  className="text-[10px] font-bold text-emerald-700 dark:text-emerald-300 hover:underline flex items-center gap-1"
                >
                  <HelpCircle className="w-3 h-3" />
                  <span>{showArabicHint ? 'إخفاء الشرح العربي' : 'شرح عربي'}</span>
                </button>
              </div>
              <p className="text-[11px] font-semibold text-slate-700 dark:text-slate-200 leading-relaxed">
                {currentStep.doctorRuleEn}
              </p>
              {showArabicHint && (
                <p
                  dir="rtl"
                  className="text-[11px] font-semibold text-emerald-900 dark:text-emerald-200/90 leading-relaxed pt-0.5"
                >
                  {currentStep.doctorRuleAr}
                </p>
              )}
            </div>
          )}

          {/* Question Prompt */}
          <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-relaxed">
            {currentStep.questionEn}
          </p>

          {/* Options */}
          <div className="grid grid-cols-1 gap-2">
            {currentStep.options.map((opt) => {
              const isPicked = currentAnswer?.optionId === opt.id;
              const revealNow = coachMode === 'guided' && Boolean(currentAnswer);

              let btnClass =
                'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-rose-400';

              if (revealNow) {
                if (opt.isCorrect) {
                  btnClass =
                    'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-950 dark:text-emerald-200';
                } else if (isPicked) {
                  btnClass =
                    'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-950 dark:text-rose-200';
                } else {
                  btnClass =
                    'bg-slate-50/50 dark:bg-slate-900/50 border-slate-200/50 dark:border-slate-800 text-slate-400 dark:text-slate-500';
                }
              } else if (isPicked) {
                btnClass =
                  'bg-indigo-50 dark:bg-indigo-950/50 border-indigo-500 text-indigo-950 dark:text-indigo-200';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={revealNow}
                  onClick={() => handlePickOption(opt)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-center justify-between gap-2 ${btnClass}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-snug">{opt.label}</div>
                    {revealNow && opt.detail && (
                      <div className="text-[11px] opacity-80 leading-snug mt-0.5">{opt.detail}</div>
                    )}
                  </div>
                  {revealNow && opt.isCorrect && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  )}
                  {revealNow && isPicked && !opt.isCorrect && (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Immediate Medical Feedback in Guided Mode */}
          {coachMode === 'guided' && currentAnswer && (
            <div
              className={`rounded-xl p-3 border space-y-2 ${
                currentAnswer.isCorrect
                  ? 'bg-emerald-50/80 dark:bg-emerald-950/35 border-emerald-300/80 dark:border-emerald-800/70'
                  : 'bg-rose-50/80 dark:bg-rose-950/35 border-rose-300/80 dark:border-rose-800/70'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <span
                  className={`text-xs font-black flex items-center gap-1.5 ${
                    currentAnswer.isCorrect
                      ? 'text-emerald-700 dark:text-emerald-300'
                      : 'text-rose-700 dark:text-rose-300'
                  }`}
                >
                  {currentAnswer.isCorrect ? (
                    <>
                      <CheckCircle2 className="w-4 h-4" />
                      <span>Correct Step Reading</span>
                    </>
                  ) : (
                    <>
                      <XCircle className="w-4 h-4" />
                      <span>Review This Step</span>
                    </>
                  )}
                </span>

                <button
                  type="button"
                  onClick={handleGoNextStep}
                  className="px-3 py-1.5 rounded-xl bg-slate-900 dark:bg-emerald-600 hover:opacity-90 text-white text-xs font-extrabold flex items-center gap-1"
                >
                  <span>
                    {stepIdx < totalSteps - 1
                      ? `Next: Step ${stepIdx + 2}`
                      : 'View Full Report'}
                  </span>
                  <ChevronRight className="w-3.5 h-3.5" />
                </button>
              </div>

              <p className="text-[11px] font-semibold text-slate-800 dark:text-slate-200 leading-relaxed">
                {currentStep.rationaleEn}
              </p>
              <p
                dir="rtl"
                className="text-[11px] font-semibold text-slate-700 dark:text-slate-300 leading-relaxed"
              >
                {currentStep.rationaleAr}
              </p>
            </div>
          )}

          {/* Exam Mode Navigation Footer */}
          {coachMode === 'exam' && (
            <div className="flex items-center justify-between gap-2 pt-1">
              <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                Answered {answeredCount} of {totalSteps} steps
              </span>
              <div className="flex items-center gap-2">
                {stepIdx < totalSteps - 1 && (
                  <button
                    type="button"
                    onClick={() => setStepIdx(stepIdx + 1)}
                    className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold"
                  >
                    Next Step
                  </button>
                )}
                {isAllAnswered && (
                  <button
                    type="button"
                    onClick={handleFinishExam}
                    className="px-3.5 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
                  >
                    <ShieldCheck className="w-3.5 h-3.5" />
                    <span>Grade 7-Step Exam</span>
                  </button>
                )}
              </div>
            </div>
          )}
        </div>
      )}

      {/* FINAL DOCTOR'S GRADING SHEET & MODEL REPORT */}
      {sessionSubmitted && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-emerald-300/80 dark:border-emerald-800/70 p-4 space-y-3.5">
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2.5">
              <div className="w-10 h-10 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                <Award className="w-5 h-5" />
              </div>
              <div>
                <div className="text-sm font-black text-slate-900 dark:text-white">
                  Doctor&apos;s Score: {score} / {totalSteps} ({Math.round((score / totalSteps) * 100)}%)
                </div>
                <div className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300">
                  {session.strip.condition.nameEn}
                </div>
              </div>
            </div>

            <button
              type="button"
              onClick={onNextCase}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Next ECG</span>
            </button>
          </div>

          {/* Step-by-Step Grading Breakdown */}
          <div className="space-y-1.5">
            {session.steps.map((st, idx) => {
              const ans = answers[idx];
              const ok = Boolean(ans?.isCorrect);
              return (
                <div
                  key={st.key}
                  className={`rounded-xl px-3 py-2 border text-[11px] space-y-0.5 ${
                    ok
                      ? 'bg-emerald-50/60 dark:bg-emerald-950/25 border-emerald-200/70 dark:border-emerald-900/50'
                      : 'bg-rose-50/70 dark:bg-rose-950/30 border-rose-200/80 dark:border-rose-900/60'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-black text-slate-900 dark:text-white">
                      {st.stepNumber}. {st.titleEn}
                    </span>
                    {ok ? (
                      <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                    ) : (
                      <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                    )}
                  </div>
                  <div className="text-slate-700 dark:text-slate-300 font-semibold leading-snug">
                    {st.correctSummary}
                  </div>
                  {!ok && (
                    <div
                      dir="rtl"
                      className="text-rose-700 dark:text-rose-300 font-semibold leading-snug pt-0.5"
                    >
                      {st.rationaleAr}
                    </div>
                  )}
                </div>
              );
            })}
          </div>

          {/* Exam-Ready Structured Report */}
          <div className="rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200 dark:border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-black uppercase tracking-wide text-slate-700 dark:text-slate-300 flex items-center gap-1.5">
                <Sparkles className="w-3.5 h-3.5 text-amber-500" />
                <span>Model Doctor&apos;s ECG Report</span>
              </span>
              {onCopyReport && (
                <button
                  type="button"
                  onClick={() => onCopyReport(reportFullText)}
                  className="px-2 py-1 rounded-lg bg-white dark:bg-slate-800 border border-slate-200 dark:border-slate-700 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1"
                >
                  <Copy className="w-3 h-3" />
                  <span>Copy Report</span>
                </button>
              )}
            </div>
            <div className="space-y-1 text-[11px] font-semibold text-slate-700 dark:text-slate-300 leading-relaxed">
              {session.structuredReportLines.map((line, i) => (
                <div key={i}>{line}</div>
              ))}
            </div>
            <div className="pt-1.5 border-t border-slate-200/70 dark:border-slate-800 text-[11px] font-bold text-amber-700 dark:text-amber-300">
              ★ {session.highYieldPearlEn}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
