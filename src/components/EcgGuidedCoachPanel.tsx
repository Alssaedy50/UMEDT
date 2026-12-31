import React, { useEffect, useState } from 'react';
import {
  Activity,
  Award,
  BookOpen,
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ClipboardCheck,
  Copy,
  GraduationCap,
  Lightbulb,
  RefreshCw,
  UserRound,
  X,
  XCircle
} from 'lucide-react';
import type {
  EcgCoachMode,
  EcgGuidedSession,
  EcgStepOption
} from '../services/ecgGuidedCoachService';
import { maskSpoilerPatientInfo } from '../services/ecgGuidedCoachService';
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
  const [pickerOpen, setPickerOpen] = useState<boolean>(false);
  const [sessionSubmitted, setSessionSubmitted] = useState<boolean>(false);

  useEffect(() => {
    setStepIdx(0);
    setAnswers({});
    setShowHint(false);
    setPickerOpen(false);
    setSessionSubmitted(false);
  }, [session.id, coachMode]);

  useEffect(() => {
    setShowHint(false);
    setPickerOpen(false);
  }, [stepIdx]);

  const currentStep = session.steps[stepIdx] || session.steps[0];
  const currentAnswer = answers[stepIdx] || null;
  const selectedOption = currentAnswer
    ? currentStep?.options.find((o) => o.id === currentAnswer.optionId) || null
    : null;
  const correctOption = currentStep?.options.find((o) => o.isCorrect) || null;
  const totalSteps = session.steps.length;
  const answeredCount = Object.keys(answers).length;
  const isAllAnswered = answeredCount >= totalSteps;
  const progressPct = Math.round(((sessionSubmitted ? totalSteps : stepIdx + 1) / Math.max(1, totalSteps)) * 100);

  useEffect(() => {
    onActiveStepChange?.(
      stepIdx,
      Boolean(currentStep?.needsCalipers),
      coachMode === 'learn' ? true : sessionSubmitted
    );
  }, [stepIdx, currentStep?.needsCalipers, sessionSubmitted, coachMode, onActiveStepChange]);

  const score = Object.values(answers).filter((a) => a.isCorrect).length;
  const isLockedGuided = coachMode === 'guided' && Boolean(currentAnswer);

  const handlePickOption = (opt: EcgStepOption) => {
    if (isLockedGuided) return;
    if (coachMode === 'exam' && sessionSubmitted) return;

    setAnswers((prev) => ({
      ...prev,
      [stepIdx]: { optionId: opt.id, isCorrect: opt.isCorrect }
    }));
    setPickerOpen(false);
  };

  const CRITICAL_EMERGENCY_IDS = new Set(['vfib', 'torsades', 'vtach', 'stemi_anterior', 'stemi_inferior', 'av_block_3']);
  const isCriticalEmergency = CRITICAL_EMERGENCY_IDS.has(session.strip.condition.id);
  const missedCriticalDiagnosis = isCriticalEmergency && !answers[totalSteps - 1]?.isCorrect;

  const handleFinishSession = () => {
    if (sessionSubmitted) return;
    setPickerOpen(false);
    setSessionSubmitted(true);
    const effectiveScore = missedCriticalDiagnosis ? Math.min(score, 4) : score;
    onCompleteSession?.(effectiveScore, totalSteps, session.atlasCaseId);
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
      `CVS 12-Point ECG Report — ${header}`,
      ...session.structuredReportLines
    ].join('\n');
    onCopyReport(text);
  };

  const missedSteps = session.steps
    .map((st, idx) => ({ st, idx, ans: answers[idx] }))
    .filter((item) => !item.ans?.isCorrect);

  return (
    <div dir="ltr" className="space-y-2">
      {/* Compact Patient Info Strip */}
      {session.patientInfo && (
        <div className="rounded-xl bg-slate-100/90 dark:bg-slate-800/70 border border-slate-200/80 dark:border-slate-700/70 px-3 py-1.5 flex items-center justify-between gap-2">
          <div className="flex items-center gap-1.5 min-w-0">
            <UserRound className="w-3.5 h-3.5 text-rose-500 shrink-0" />
            <span className="text-[11px] font-bold text-slate-800 dark:text-slate-100 leading-snug">
              {coachMode === 'exam' && !sessionSubmitted ? maskSpoilerPatientInfo(session.patientInfo, session.atlasTitleEn || session.strip.condition.nameEn) : session.patientInfo}
            </span>
          </div>
          {session.atlasCaseId && (
            <span className="px-1.5 py-0.5 rounded-md bg-rose-500/12 text-rose-700 dark:text-rose-300 text-[10px] font-mono font-extrabold shrink-0">
              {session.atlasCaseId}
            </span>
          )}
        </div>
      )}

      {/* Optional 3-Mode & Source Bar */}
      {!hideModeSourceHeader && (
        <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-2 flex flex-wrap items-center justify-between gap-2">
          <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => onCoachModeChange('learn')}
              className={`h-7 px-2.5 rounded-md text-[11px] font-extrabold flex items-center gap-1 transition-all ${
                coachMode === 'learn'
                  ? 'bg-sky-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5" />
              <span>Learn</span>
            </button>
            <button
              type="button"
              onClick={() => onCoachModeChange('guided')}
              className={`h-7 px-2.5 rounded-md text-[11px] font-extrabold flex items-center gap-1 transition-all ${
                coachMode === 'guided'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5" />
              <span>Train</span>
            </button>
            <button
              type="button"
              onClick={() => onCoachModeChange('exam')}
              className={`h-7 px-2.5 rounded-md text-[11px] font-extrabold flex items-center gap-1 transition-all ${
                coachMode === 'exam'
                  ? 'bg-rose-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardCheck className="w-3.5 h-3.5" />
              <span>Exam</span>
            </button>
          </div>

          <div className="flex items-center gap-1.5">
            <div className="inline-flex items-center p-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => onSourceFilterChange('all_patterns')}
                className={`h-7 px-2 rounded-md text-[10px] font-extrabold ${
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
                className={`h-7 px-2 rounded-md text-[10px] font-extrabold disabled:opacity-40 ${
                  sourceFilter === 'bank_cases'
                    ? 'bg-amber-600 text-white'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                Verified ({bankCasesCount})
              </button>
            </div>
            <button
              type="button"
              onClick={onNextCase}
              title="New Case"
              className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1"
            >
              <RefreshCw className="w-3 h-3" />
              <span>New</span>
            </button>
          </div>
        </div>
      )}

      {/* MODE 1: LEARN — ORDERED 7-STEP WALKTHROUGH + 12-POINT REPORT */}
      {coachMode === 'learn' && (
        <div className="space-y-2.5">
          <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 pb-2 border-b border-slate-200/70 dark:border-slate-800">
              <div className="min-w-0">
                <h3 className="text-xs sm:text-sm font-black text-slate-900 dark:text-white truncate">
                  {session.atlasTitleEn || session.strip.condition.nameEn}
                </h3>
                <p className="text-[10.5px] font-semibold text-slate-500 dark:text-slate-400">
                  Step-by-step clinical reading (1 → 7)
                </p>
              </div>
              <div className="flex items-center gap-1 shrink-0">
                <button
                  type="button"
                  onClick={() => onCoachModeChange('guided')}
                  className="h-7 px-2.5 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[10.5px] font-extrabold"
                >
                  Train
                </button>
                <button
                  type="button"
                  onClick={() => onCoachModeChange('exam')}
                  className="h-7 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[10.5px] font-extrabold"
                >
                  Exam
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              {session.steps.map((st) => (
                <div
                  key={st.key}
                  className="rounded-xl bg-slate-50 dark:bg-slate-800/70 border border-slate-200/70 dark:border-slate-700/70 p-2.5 space-y-1"
                >
                  <div className="flex items-center justify-between gap-2">
                    <span className="text-[11.5px] font-black text-slate-900 dark:text-white">
                      {st.stepNumber}. {st.titleEn}
                    </span>
                    <span className="text-[10px] font-mono font-bold text-sky-600 dark:text-sky-400 shrink-0">
                      {st.lookAtLeads}
                    </span>
                  </div>
                  <div className="text-[11.5px] font-extrabold text-emerald-700 dark:text-emerald-300">
                    {st.correctSummary}
                  </div>
                  <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-snug">
                    {st.rationaleEn}
                  </p>
                  {arabicEnabled && st.rationaleAr && (
                    <p dir="rtl" className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {st.rationaleAr}
                    </p>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* 12-Point CVS Practical Exam Report */}
          <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3 space-y-2">
            <div className="flex items-center justify-between gap-2">
              <span className="text-[11px] font-extrabold text-emerald-400 flex items-center gap-1.5">
                <Activity className="w-3.5 h-3.5" />
                <span>CVS 12-Point Report</span>
              </span>
              <button
                type="button"
                onClick={handleCopyStructuredReport}
                className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-extrabold text-slate-100 flex items-center gap-1"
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
          </div>
        </div>
      )}

      {/* MODES 2 & 3: TRAIN (GUIDED) & EXAM */}
      {coachMode !== 'learn' && (
        <>
          {/* Minimal Stepper + Progress */}
          <div className="rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 px-3 py-2 space-y-1.5">
            <div className="h-1 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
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
                      ? 'bg-rose-600 text-white border-rose-500'
                      : 'bg-emerald-600 text-white border-emerald-500';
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
                      if (sessionSubmitted && coachMode === 'exam') return;
                      if (sessionSubmitted) setSessionSubmitted(false);
                      setStepIdx(idx);
                    }}
                    className={`flex-1 h-7 rounded-lg border text-[11px] font-mono font-extrabold transition-all disabled:opacity-35 ${pillCls}`}
                  >
                    {st.stepNumber}
                  </button>
                );
              })}
            </div>
          </div>

          {/* ACTIVE QUESTION CARD WITH POP-UP OPTION PICKER */}
          {!sessionSubmitted && currentStep && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3">
              {/* Direct Question Header */}
              <div className="flex items-start justify-between gap-2">
                <div className="min-w-0">
                  <p className="text-[13px] font-extrabold text-slate-900 dark:text-white leading-snug">
                    {currentStep.questionEn}
                  </p>
                  {arabicEnabled && (
                    <p dir="rtl" className="text-[11.5px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                      {currentStep.titleAr}
                    </p>
                  )}
                </div>

                {coachMode === 'guided' && (
                  <button
                    type="button"
                    onClick={() => setShowHint((v) => !v)}
                    className={`shrink-0 inline-flex items-center gap-1 px-2 py-1 rounded-lg text-[10px] font-extrabold transition-colors ${
                      showHint
                        ? 'bg-amber-500 text-white'
                        : 'bg-amber-500/12 text-amber-700 dark:text-amber-300'
                    }`}
                  >
                    <Lightbulb className="w-3 h-3" />
                    <span>Hint</span>
                  </button>
                )}
              </div>

              {/* Collapsible Hint (Train Mode ONLY) */}
              {coachMode === 'guided' && showHint && (
                <div className="rounded-xl bg-amber-50/90 dark:bg-amber-950/35 border border-amber-200/80 dark:border-amber-800/60 px-3 py-2 space-y-1">
                  <p className="text-[11px] font-medium text-amber-950 dark:text-amber-100 leading-snug">
                    {currentStep.doctorRuleEn}
                  </p>
                  {arabicEnabled && (
                    <p dir="rtl" className="text-[11px] text-amber-900/90 dark:text-amber-200/90 leading-snug">
                      {currentStep.doctorRuleAr}
                    </p>
                  )}
                </div>
              )}

              {/* Pop-up Selector Trigger */}
              <button
                type="button"
                disabled={isLockedGuided}
                onClick={() => setPickerOpen(true)}
                className={`w-full min-h-[44px] px-3.5 py-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-all ${
                  isLockedGuided
                    ? currentAnswer?.isCorrect
                      ? 'bg-emerald-50 dark:bg-emerald-950/40 border-emerald-500 text-emerald-900 dark:text-emerald-200'
                      : 'bg-rose-50 dark:bg-rose-950/40 border-rose-500 text-rose-900 dark:text-rose-200'
                    : selectedOption
                      ? 'bg-sky-50/80 dark:bg-sky-950/35 border-sky-500 text-slate-900 dark:text-white'
                      : 'bg-slate-50 dark:bg-slate-800/80 border-slate-300 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:border-emerald-500'
                }`}
              >
                <span className="text-xs font-extrabold leading-snug truncate">
                  {selectedOption
                    ? selectedOption.label
                    : arabicEnabled
                      ? 'Select answer... / اختر الإجابة...'
                      : 'Select answer...'}
                </span>
                <span className="shrink-0 flex items-center gap-1">
                  {isLockedGuided ? (
                    currentAnswer?.isCorrect ? (
                      <CheckCircle2 className="w-4 h-4 text-emerald-500" />
                    ) : (
                      <XCircle className="w-4 h-4 text-rose-500" />
                    )
                  ) : (
                    <ChevronDown className="w-4 h-4 opacity-70" />
                  )}
                </span>
              </button>

              {/* Concise Clinical Explanation after Answering in Train Mode ONLY */}
              {isLockedGuided && (
                <div
                  className={`rounded-xl px-3 py-2 border space-y-1 ${
                    currentAnswer?.isCorrect
                      ? 'bg-emerald-500/10 border-emerald-500/30'
                      : 'bg-rose-500/10 border-rose-500/30'
                  }`}
                >
                  {!currentAnswer?.isCorrect && correctOption && (
                    <div className="text-[11px] font-extrabold text-emerald-700 dark:text-emerald-300">
                      Correct: {correctOption.label}
                    </div>
                  )}
                  <p className="text-[11px] text-slate-700 dark:text-slate-200 leading-snug">
                    {currentStep.rationaleEn}
                  </p>
                  {arabicEnabled && currentStep.rationaleAr && (
                    <p dir="rtl" className="text-[11px] text-slate-500 dark:text-slate-400 leading-snug">
                      {currentStep.rationaleAr}
                    </p>
                  )}
                </div>
              )}

              {/* Clean Navigation Footer */}
              <div className="flex items-center justify-between gap-2 pt-1.5 border-t border-slate-200/70 dark:border-slate-800">
                <button
                  type="button"
                  disabled={stepIdx === 0}
                  onClick={handleGoPrevStep}
                  className="h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-35 text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1"
                >
                  <ChevronLeft className="w-4 h-4" />
                  <span>Prev</span>
                </button>

                <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                  {stepIdx + 1} / {totalSteps}
                </span>

                {stepIdx < totalSteps - 1 ? (
                  <button
                    type="button"
                    disabled={coachMode === 'guided' && !currentAnswer}
                    onClick={handleGoNextStep}
                    className={`h-9 px-3.5 rounded-xl text-white text-xs font-extrabold flex items-center gap-1 disabled:opacity-40 ${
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
                    className="h-9 px-3.5 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5"
                  >
                    <Award className="w-3.5 h-3.5" />
                    <span>Finish</span>
                  </button>
                )}
              </div>
            </div>
          )}

          {/* POP-UP OPTION PICKER MODAL */}
          {pickerOpen && !sessionSubmitted && currentStep && (
            <div
              className="fixed inset-0 z-50 bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-3"
              onClick={() => setPickerOpen(false)}
            >
              <div
                className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-2xl overflow-hidden"
                onClick={(e) => e.stopPropagation()}
              >
                <div className="px-4 py-3 border-b border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2">
                  <div className="min-w-0">
                    <p className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug">
                      {currentStep.questionEn}
                    </p>
                    {arabicEnabled && (
                      <p dir="rtl" className="text-[11px] font-bold text-slate-500 dark:text-slate-400 mt-0.5">
                        {currentStep.titleAr}
                      </p>
                    )}
                  </div>
                  <button
                    type="button"
                    onClick={() => setPickerOpen(false)}
                    className="p-1 rounded-lg text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>

                <div className="p-2.5 space-y-1.5 max-h-[65vh] overflow-y-auto">
                  {currentStep.options.map((opt) => {
                    const picked = currentAnswer?.optionId === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => handlePickOption(opt)}
                        className={`w-full text-left px-3.5 py-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-2 transition-all ${
                          picked
                            ? 'bg-sky-50 dark:bg-sky-950/50 border-sky-500 text-sky-950 dark:text-sky-100'
                            : 'bg-slate-50 dark:bg-slate-800/75 border-slate-200/80 dark:border-slate-700/80 text-slate-900 dark:text-slate-100 hover:border-emerald-500'
                        }`}
                      >
                        <span className="leading-snug">{opt.label}</span>
                        {picked && <Check className="w-4 h-4 text-sky-500 shrink-0" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* CLEAN FINAL SCORE + 12-POINT CVS REPORT */}
          {sessionSubmitted && (
            <div className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 p-3.5 space-y-3">
              <div className="flex items-center justify-between gap-2 pb-2.5 border-b border-slate-200/80 dark:border-slate-800">
                <div className="flex items-center gap-2">
                  <div
                    className={`w-9 h-9 rounded-xl flex items-center justify-center ${
                      (score >= 5 && !missedCriticalDiagnosis) ? 'bg-emerald-500/15 text-emerald-500' : 'bg-rose-500/15 text-rose-500'
                    }`}
                  >
                    <Award className="w-5 h-5" />
                  </div>
                  <div>
                    <h3 className="text-sm font-black text-slate-900 dark:text-white">
                      {score} / {totalSteps} ({Math.round((score / totalSteps) * 100)}%)
                    </h3>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      {session.atlasTitleEn || session.strip.condition.nameEn}
                    </p>
                    {missedCriticalDiagnosis && (
                      <p className="text-[10.5px] font-extrabold text-rose-500 mt-0.5">
                        Critical Emergency Rhythm Missed — Step 7 must be correct to pass
                      </p>
                    )}
                  </div>
                </div>

                <button
                  type="button"
                  onClick={onNextCase}
                  className="h-9 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1"
                >
                  <RefreshCw className="w-3.5 h-3.5" />
                  <span>Next</span>
                </button>
              </div>

              {/* 12-Point CVS Report */}
              <div className="rounded-xl bg-slate-950 text-slate-100 border border-slate-800 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <span className="text-[11px] font-extrabold text-emerald-400 flex items-center gap-1.5">
                    <Activity className="w-3.5 h-3.5" />
                    <span>CVS 12-Point Report</span>
                  </span>
                  <button
                    type="button"
                    onClick={handleCopyStructuredReport}
                    className="px-2 py-1 rounded-lg bg-slate-800 hover:bg-slate-700 text-[10px] font-extrabold text-slate-100 flex items-center gap-1"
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
              </div>

              {/* Missed Steps Only */}
              {missedSteps.length > 0 && (
                <div className="space-y-1.5">
                  {missedSteps.map(({ st }) => {
                    const corr = st.options.find((o) => o.isCorrect);
                    return (
                      <div
                        key={st.key}
                        className="rounded-xl p-2.5 bg-rose-500/8 border border-rose-500/25 text-[11px] space-y-0.5"
                      >
                        <div className="font-extrabold text-rose-700 dark:text-rose-300 flex items-center gap-1.5">
                          <XCircle className="w-3.5 h-3.5 shrink-0" />
                          <span>{st.questionEn}</span>
                        </div>
                        {corr && (
                          <div className="text-slate-700 dark:text-slate-200 font-semibold pl-5">
                            {corr.label}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          )}
        </>
      )}
    </div>
  );
};
