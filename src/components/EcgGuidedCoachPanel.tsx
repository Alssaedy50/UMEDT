import React, { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  CheckCircle2,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  Eye,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  Ruler,
  ShieldAlert,
  Sparkles,
  UserRound,
  XCircle
} from 'lucide-react';
import type {
  EcgCoachMode,
  EcgGuidedSession,
  EcgStepOption
} from '../services/ecgGuidedCoachService';
import { usePracticalArabicEnabled } from '../services/ecgLanguagePref';

interface EcgGuidedCoachPanelProps {
  session: EcgGuidedSession;
  coachMode: EcgCoachMode;
  onCoachModeChange: (mode: EcgCoachMode) => void;
  sourceFilter: 'all_patterns' | 'bank_cases';
  bankCasesCount: number;
  onSourceFilterChange: (src: 'all_patterns' | 'bank_cases') => void;
  onActiveStepChange?: (stepIndex: number, needsCalipers: boolean, isCompleted: boolean) => void;
  onCompleteSession?: (score: number, total: number, atlasCaseId?: string) => void;
  onNextCase: () => void;
  onCopyReport: (text: string) => void;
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
  const [arabicEnabled] = usePracticalArabicEnabled();
  const [stepIdx, setStepIdx] = useState<number>(0);
  const [answers, setAnswers] = useState<Record<number, { optionId: string; isCorrect: boolean }>>({});
  const [showHint, setShowHint] = useState<boolean>(false);
  const [sessionSubmitted, setSessionSubmitted] = useState<boolean>(false);

  // Reset state cleanly whenever a new ECG session loads
  useEffect(() => {
    setStepIdx(0);
    setAnswers({});
    setShowHint(false);
    setSessionSubmitted(false);
  }, [session.id, coachMode]);

  // Collapse hint automatically when changing steps so the ECG trace stays prominent
  useEffect(() => {
    setShowHint(false);
  }, [stepIdx]);

  const currentStep = session.steps[stepIdx] || session.steps[0];
  const currentAnswer = answers[stepIdx] || null;
  const totalSteps = session.steps.length;
  const answeredCount = Object.keys(answers).length;
  const isAllAnswered = answeredCount >= totalSteps;
  const progressPct = Math.round(((sessionSubmitted ? totalSteps : stepIdx + 1) / Math.max(1, totalSteps)) * 100);

  useEffect(() => {
    onActiveStepChange?.(stepIdx, Boolean(currentStep?.needsCalipers), sessionSubmitted);
  }, [stepIdx, currentStep?.needsCalipers, sessionSubmitted, onActiveStepChange]);

  const score = Object.values(answers).filter((a) => a.isCorrect).length;

  const handlePickOption = (opt: EcgStepOption) => {
    if (coachMode === 'guided' && currentAnswer) return;
    if (coachMode === 'exam' && sessionSubmitted) return;

    setAnswers((prev) => ({
      ...prev,
      [stepIdx]: { optionId: opt.id, isCorrect: opt.isCorrect }
    }));
  };

  const handleFinishSession = () => {
    if (sessionSubmitted) return;
    setSessionSubmitted(true);
    onCompleteSession?.(score, totalSteps, session.atlasCaseId);
  };

  const handleGoPrevStep = () => {
    if (stepIdx > 0) setStepIdx(stepIdx - 1);
  };

  const handleGoNextStep = () => {
    if (stepIdx < totalSteps - 1) {
      setStepIdx(stepIdx + 1);
    } else {
      handleFinishSession();
    }
  };

  const handleCopyStructuredReport = () => {
    const header = session.atlasTitleEn || session.strip.condition.nameEn;
    const text = [
      `CVS 12-Point Systematic ECG Report — ${header}`,
      ...session.structuredReportLines,
      ...(session.actionTag ? [`Action: ${session.actionTag}`] : []),
      `Clinical Pearl: ${session.highYieldPearlEn}`
    ].join('\n');
    onCopyReport(text);
  };

  return (
    <div dir="ltr" className="space-y-2.5">
      {/* Patient Information Clinical Banner (Professor's Step 1) */}
      {session.patientInfo && (
        <div className="rounded-xl bg-slate-100/90 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 px-3 py-2 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <UserRound className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 truncate">
              {session.patientInfo}
            </span>
          </div>
          {session.atlasCaseId && (
            <span className="px-2 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[10px] font-mono font-extrabold shrink-0">
              {session.atlasCaseId}
            </span>
          )}
        </div>
      )}

      {/* Optional Mode & Source Header Bar */}
      {!hideModeSourceHeader && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2.5 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
            <button
              type="button"
              onClick={() => onCoachModeChange('guided')}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all ${
                coachMode === 'guided'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Guided</span>
            </button>
            <button
              type="button"
              onClick={() => onCoachModeChange('exam')}
              className={`h-8 px-2.5 rounded-lg text-[11px] font-extrabold flex items-center gap-1.5 transition-all ${
                coachMode === 'exam'
                  ? 'bg-rose-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Exam</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center p-0.5 rounded-xl bg-slate-100 dark:bg-slate-800/90 border border-slate-200/70 dark:border-slate-700/70">
              <button
                type="button"
                onClick={() => onSourceFilterChange('all_patterns')}
                className={`h-7 px-2 rounded-lg text-[10px] font-extrabold transition-all ${
                  sourceFilter === 'all_patterns'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                All
              </button>
              <button
                type="button"
                onClick={() => onSourceFilterChange('bank_cases')}
                disabled={bankCasesCount === 0}
                className={`h-7 px-2 rounded-lg text-[10px] font-extrabold transition-all disabled:opacity-40 ${
                  sourceFilter === 'bank_cases'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Bank ({bankCasesCount})
              </button>
            </div>
            <button
              type="button"
              onClick={onNextCase}
              title="Next ECG Case"
              className="h-8 px-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>New</span>
            </button>
          </div>
        </div>
      )}

      {/* Compact Named Stepper + Progress Bar */}
      <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2.5 space-y-2">
        <div className="flex items-center justify-between gap-2 text-[11px]">
          <span className="font-extrabold text-slate-800 dark:text-slate-100 truncate">
            {sessionSubmitted
              ? 'Complete — 12-Point CVS Report Ready'
              : `Step ${currentStep.stepNumber}/${totalSteps} • ${currentStep.titleEn}`}
          </span>
          <span className="font-mono font-bold text-slate-500 dark:text-slate-400 shrink-0">
            {progressPct}%
          </span>
        </div>

        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className={`h-full rounded-full transition-all duration-300 ${
              coachMode === 'exam' ? 'bg-rose-500' : 'bg-emerald-500'
            }`}
            style={{ width: `${progressPct}%` }}
          />
        </div>

        <div className="flex items-center gap-1">
          {session.steps.map((st, idx) => {
            const ans = answers[idx];
            const isCurrent = idx === stepIdx && !sessionSubmitted;
            const unlocked = sessionSubmitted || coachMode === 'exam' || idx <= answeredCount;

            let pillCls =
              'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-400 border-transparent';
            if (isCurrent) {
              pillCls =
                coachMode === 'exam'
                  ? 'bg-rose-600 text-white border-rose-500 shadow-xs'
                  : 'bg-emerald-600 text-white border-emerald-500 shadow-xs';
            } else if (ans) {
              if (coachMode === 'guided' || sessionSubmitted) {
                pillCls = ans.isCorrect
                  ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                  : 'bg-rose-500/15 text-rose-700 dark:text-rose-300 border-rose-500/30';
              } else {
                pillCls = 'bg-sky-500/15 text-sky-700 dark:text-sky-300 border-sky-500/30';
              }
            }

            return (
              <button
                key={st.key}
                type="button"
                disabled={!unlocked}
                onClick={() => {
                  if (sessionSubmitted) setSessionSubmitted(false);
                  setStepIdx(idx);
                }}
                title={`Step ${st.stepNumber}: ${st.titleEn}`}
                className={`flex-1 h-7 rounded-lg border text-[11px] font-mono font-extrabold transition-all disabled:opacity-40 ${pillCls}`}
              >
                {st.stepNumber}
              </button>
            );
          })}
        </div>
      </div>

      {/* ACTIVE STEP CARD */}
      {!sessionSubmitted && currentStep && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3">
          {/* Compact Step Meta Row */}
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="min-w-0">
              <p className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                {currentStep.questionEn}
              </p>
              {arabicEnabled && (
                <p dir="rtl" className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                  {currentStep.titleAr}
                </p>
              )}
            </div>

            {coachMode === 'guided' && (
              <div className="flex items-center gap-1.5 shrink-0">
                <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-sky-500/12 text-sky-700 dark:text-sky-300 text-[10px] font-bold">
                  <Eye className="w-3 h-3" />
                  <span>{currentStep.lookAtLeads}</span>
                </span>
                {currentStep.needsCalipers && (
                  <span className="inline-flex items-center gap-1 px-2 py-1 rounded-lg bg-amber-500/15 text-amber-700 dark:text-amber-300 text-[10px] font-bold">
                    <Ruler className="w-3 h-3" />
                    <span>Calipers</span>
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => setShowHint((v) => !v)}
                  className={`inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors ${
                    showHint
                      ? 'bg-amber-500 text-white'
                      : 'bg-amber-500/12 text-amber-700 dark:text-amber-300 hover:bg-amber-500/20'
                  }`}
                >
                  <Lightbulb className="w-3 h-3" />
                  <span>{showHint ? 'Hide Hint' : 'Hint'}</span>
                </button>
              </div>
            )}
          </div>

          {/* Collapsible Doctor's Rule Hint (Guided Mode ONLY — collapsed by default!) */}
          {coachMode === 'guided' && showHint && (
            <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 p-2.5 space-y-1.5">
              <p className="text-[11px] font-medium text-amber-950 dark:text-amber-100 leading-relaxed">
                {currentStep.doctorRuleEn}
              </p>
              {arabicEnabled && (
                <p
                  dir="rtl"
                  className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-relaxed pt-1 border-t border-amber-200/60 dark:border-amber-800/50"
                >
                  {currentStep.doctorRuleAr}
                </p>
              )}
            </div>
          )}

          {/* Options Grid */}
          <div className="grid grid-cols-1 gap-2">
            {currentStep.options.map((opt) => {
              const picked = currentAnswer?.optionId === opt.id;
              const revealNow = coachMode === 'guided' && Boolean(currentAnswer);

              let cls =
                'bg-slate-50 dark:bg-slate-800/70 border-slate-200/90 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-emerald-400';
              if (revealNow) {
                if (opt.isCorrect) {
                  cls =
                    'bg-emerald-50 dark:bg-emerald-950/50 border-emerald-500 text-emerald-900 dark:text-emerald-200';
                } else if (picked) {
                  cls = 'bg-rose-50 dark:bg-rose-950/50 border-rose-500 text-rose-900 dark:text-rose-200';
                } else {
                  cls = 'bg-slate-50/60 dark:bg-slate-900/50 border-slate-200/50 dark:border-slate-800 text-slate-400';
                }
              } else if (picked) {
                cls = 'bg-sky-50 dark:bg-sky-950/45 border-sky-500 text-sky-950 dark:text-sky-100';
              }

              return (
                <button
                  key={opt.id}
                  type="button"
                  disabled={coachMode === 'guided' && Boolean(currentAnswer)}
                  onClick={() => handlePickOption(opt)}
                  className={`w-full text-left px-3 py-2.5 rounded-xl border transition-all flex items-start justify-between gap-2 ${cls}`}
                >
                  <div className="min-w-0">
                    <div className="text-xs font-extrabold leading-snug">{opt.label}</div>
                    {opt.detail && (
                      <div className="text-[10.5px] opacity-80 leading-snug mt-0.5">{opt.detail}</div>
                    )}
                  </div>
                  {revealNow && opt.isCorrect && (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0 mt-0.5" />
                  )}
                  {revealNow && picked && !opt.isCorrect && (
                    <XCircle className="w-4 h-4 text-rose-500 shrink-0 mt-0.5" />
                  )}
                </button>
              );
            })}
          </div>

          {/* Immediate Feedback in Guided Mode */}
          {coachMode === 'guided' && currentAnswer && (
            <div
              className={`rounded-xl p-3 border space-y-1.5 ${
                currentAnswer.isCorrect
                  ? 'bg-emerald-500/10 border-emerald-500/30'
                  : 'bg-rose-500/10 border-rose-500/30'
              }`}
            >
              <div className="flex items-center gap-1.5 text-xs font-extrabold">
                {currentAnswer.isCorrect ? (
                  <>
                    <CheckCircle2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                    <span className="text-emerald-800 dark:text-emerald-300">Correct Step Reading</span>
                  </>
                ) : (
                  <>
                    <XCircle className="w-4 h-4 text-rose-600 dark:text-rose-400" />
                    <span className="text-rose-800 dark:text-rose-300">Review This Step</span>
                  </>
                )}
              </div>
              <p className="text-[11.5px] text-slate-800 dark:text-slate-200 leading-relaxed">
                {currentStep.rationaleEn}
              </p>
              {arabicEnabled && (
                <p dir="rtl" className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                  {currentStep.rationaleAr}
                </p>
              )}
            </div>
          )}

          {/* Clean Previous / Next Progression Footer (BOTH Guided & Exam) */}
          <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800">
            <button
              type="button"
              disabled={stepIdx === 0}
              onClick={handleGoPrevStep}
              className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1 transition-colors"
            >
              <ChevronLeft className="w-4 h-4" />
              <span>Prev</span>
            </button>

            <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
              {answeredCount}/{totalSteps} answered
            </span>

            {stepIdx < totalSteps - 1 ? (
              <button
                type="button"
                disabled={coachMode === 'guided' && !currentAnswer}
                onClick={handleGoNextStep}
                className={`h-9 px-3.5 rounded-xl text-white text-xs font-extrabold flex items-center gap-1 transition-colors disabled:opacity-40 ${
                  coachMode === 'exam'
                    ? 'bg-sky-600 hover:bg-sky-500'
                    : 'bg-emerald-600 hover:bg-emerald-500'
                }`}
              >
                <span>Next</span>
                <ChevronRight className="w-4 h-4" />
              </button>
            ) : (
              <button
                type="button"
                disabled={!isAllAnswered}
                onClick={handleFinishSession}
                className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors"
              >
                <Award className="w-3.5 h-3.5" />
                <span>Finish &amp; Report</span>
              </button>
            )}
          </div>
        </div>
      )}

      {/* FINAL GRADING SHEET & PROFESSOR'S 12-POINT CVS REPORT */}
      {sessionSubmitted && (
        <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-4 space-y-3.5">
          <div className="flex flex-wrap items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
            <div className="flex items-center gap-2.5">
              <div
                className={`w-10 h-10 rounded-xl flex items-center justify-center ${
                  score >= 5 ? 'bg-emerald-500/15 text-emerald-500' : 'bg-amber-500/15 text-amber-500'
                }`}
              >
                <Award className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  Score: {score} / {totalSteps} ({Math.round((score / totalSteps) * 100)}%)
                </h3>
                <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  {session.atlasTitleEn || session.strip.condition.nameEn}
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onNextCase}
              className="h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 transition-colors"
            >
              <RefreshCw className="w-3.5 h-3.5" />
              <span>Next Case</span>
            </button>
          </div>

          {/* Emergency / Clinical Action Tag */}
          {session.actionTag && (
            <div className="rounded-xl bg-rose-500/10 border border-rose-500/30 px-3 py-2 flex items-center gap-2">
              <ShieldAlert className="w-4 h-4 text-rose-500 shrink-0" />
              <span className="text-[11px] font-extrabold text-rose-800 dark:text-rose-200">
                Clinical Action: {session.actionTag}
              </span>
            </div>
          )}

          {/* Professor's 12-Point CVS Practical Exam Report */}
          <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-emerald-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                <span>CVS 12-Point Practical Exam Report</span>
              </span>
              <button
                type="button"
                onClick={handleCopyStructuredReport}
                className="px-2.5 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-extrabold text-slate-100 flex items-center gap-1 transition-colors"
              >
                <Copy className="w-3 h-3" />
                <span>Copy</span>
              </button>
            </div>
            <div className="space-y-1 font-mono text-[10.5px] leading-relaxed text-slate-200">
              {session.structuredReportLines.map((line, i) => (
                <div
                  key={i}
                  className={
                    line.startsWith('# Diagnosis')
                      ? 'pt-1 mt-1 border-t border-slate-800 text-emerald-300 font-extrabold'
                      : ''
                  }
                >
                  {line}
                </div>
              ))}
            </div>
            <div className="pt-2 border-t border-slate-800 space-y-1">
              <p className="text-[11px] text-amber-300 flex items-start gap-1.5 leading-relaxed">
                <Sparkles className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                <span>{session.highYieldPearlEn}</span>
              </p>
              {arabicEnabled && (
                <p dir="rtl" className="text-[11px] text-amber-200/90 leading-relaxed">
                  {session.highYieldPearlAr}
                </p>
              )}
            </div>
          </div>

          {/* Step-by-Step Review Breakdown */}
          <div className="space-y-1.5">
            {session.steps.map((st, idx) => {
              const ans = answers[idx];
              const ok = Boolean(ans?.isCorrect);
              return (
                <div
                  key={st.key}
                  className={`rounded-xl p-2.5 border text-[11px] space-y-1 ${
                    ok
                      ? 'bg-emerald-500/5 border-emerald-500/25'
                      : 'bg-rose-500/8 border-rose-500/30'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      {ok ? (
                        <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                      ) : (
                        <XCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                      )}
                      <span>
                        {st.stepNumber}. {st.titleEn}
                      </span>
                    </span>
                    <span className="text-[10px] font-mono font-bold text-slate-500 dark:text-slate-400">
                      {st.lookAtLeads}
                    </span>
                  </div>
                  <p className="text-slate-700 dark:text-slate-200 font-semibold leading-snug">
                    {st.correctSummary}
                  </p>
                  {!ok && (
                    <>
                      <p className="text-slate-600 dark:text-slate-300 leading-relaxed">{st.rationaleEn}</p>
                      {arabicEnabled && (
                        <p dir="rtl" className="text-slate-500 dark:text-slate-400 leading-relaxed">
                          {st.rationaleAr}
                        </p>
                      )}
                    </>
                  )}
                </div>
              );
            })}
          </div>
        </div>
      )}
    </div>
  );
};
