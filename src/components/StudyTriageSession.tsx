import React, { useMemo, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  CheckCheck,
  Eye,
  Volume2,
  RotateCcw,
  Sparkles,
  BookOpen,
  Image as ImageIcon,
  Play,
  HelpCircle
} from 'lucide-react';
import { DictionaryTerm } from '../types/lexicon';
import { resolveTermVocabCategory } from '../utils/studyStudioEngine';

interface StudyTriageSessionProps {
  /** Unstudied, not-yet-known candidate terms from active topic(s) or full library */
  candidateTerms: DictionaryTerm[];
  /** Already-confirmed unknown terms still awaiting first SRS study */
  confirmedLearnTermIds: string[];
  dailyNewTarget: number;
  activeTopicLabel: string;
  onBackToHub: () => void;
  onMarkKnown: (termId: string, known: boolean) => void;
  onAddConfirmedLearnTerm: (termId: string) => void;
  onRemoveConfirmedLearnTerm: (termId: string) => void;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  onStartMemorizing: (pickedTerms: DictionaryTerm[]) => void;
  onOpenExportSheet: () => void;
}

interface TriageHistoryEntry {
  term: DictionaryTerm;
  decision: 'known' | 'learn';
}

export const StudyTriageSession: React.FC<StudyTriageSessionProps> = ({
  candidateTerms,
  confirmedLearnTermIds,
  dailyNewTarget,
  activeTopicLabel,
  onBackToHub,
  onMarkKnown,
  onAddConfirmedLearnTerm,
  onRemoveConfirmedLearnTerm,
  onTriggerTTS,
  onStartMemorizing,
  onOpenExportSheet
}) => {
  const [history, setHistory] = useState<TriageHistoryEntry[]>([]);
  const [skippedKnownCount, setSkippedKnownCount] = useState(0);
  const [peekedMeaning, setPeekedMeaning] = useState(false);
  /** When user taps "Don't Know" before peeking, we briefly reveal the meaning on-card as first learning exposure */
  const [learningExposureTerm, setLearningExposureTerm] = useState<DictionaryTerm | null>(null);
  const [overrideContinue, setOverrideContinue] = useState(false);

  const confirmedSet = useMemo(() => new Set(confirmedLearnTermIds), [confirmedLearnTermIds]);
  const handledIdsInSession = useMemo(
    () => new Set(history.map((h) => h.term.id)),
    [history]
  );

  // Terms already confirmed to learn (within current candidate scope)
  const pickedToLearnTerms = useMemo(() => {
    const byId = new Map<string, DictionaryTerm>();
    for (const t of candidateTerms) byId.set(t.id, t);
    const list: DictionaryTerm[] = [];
    for (const id of confirmedLearnTermIds) {
      const found = byId.get(id);
      if (found && !found.alreadyKnown && !found.srsData) {
        list.push(found);
      }
    }
    return list;
  }, [candidateTerms, confirmedLearnTermIds]);

  // Remaining unscreened candidates (neither alreadyKnown, nor confirmed-to-learn, nor handled in this pass)
  const remainingCandidates = useMemo(
    () =>
      candidateTerms.filter(
        (t) =>
          !t.alreadyKnown &&
          !t.srsData &&
          !confirmedSet.has(t.id) &&
          !handledIdsInSession.has(t.id)
      ),
    [candidateTerms, confirmedSet, handledIdsInSession]
  );

  const targetCount = Math.max(1, dailyNewTarget);
  const goalReached = !overrideContinue && pickedToLearnTerms.length >= targetCount;
  const currentTerm: DictionaryTerm | null =
    learningExposureTerm || (!goalReached ? remainingCandidates[0] || null : null);

  const progressPercent = Math.min(
    100,
    Math.round((pickedToLearnTerms.length / targetCount) * 100)
  );

  const handleAlreadyKnow = () => {
    if (!currentTerm || learningExposureTerm) return;
    onMarkKnown(currentTerm.id, true);
    setHistory((prev) => [...prev, { term: currentTerm, decision: 'known' }]);
    setSkippedKnownCount((c) => c + 1);
    setPeekedMeaning(false);
  };

  const handleNeedToLearn = () => {
    if (!currentTerm || learningExposureTerm) return;
    onAddConfirmedLearnTerm(currentTerm.id);
    setHistory((prev) => [...prev, { term: currentTerm, decision: 'learn' }]);
    if (peekedMeaning) {
      // User already saw the translation via Peek Meaning — advance straight to next word
      setPeekedMeaning(false);
    } else {
      // Reveal meaning right on card so user gets immediate first study exposure
      setLearningExposureTerm(currentTerm);
    }
  };

  const handleAdvanceAfterExposure = () => {
    setLearningExposureTerm(null);
    setPeekedMeaning(false);
  };

  const handleUndo = () => {
    if (history.length === 0) return;
    const last = history[history.length - 1];
    setHistory((prev) => prev.slice(0, -1));
    setLearningExposureTerm(null);
    setPeekedMeaning(false);
    if (last.decision === 'known') {
      onMarkKnown(last.term.id, false);
      setSkippedKnownCount((c) => Math.max(0, c - 1));
    } else {
      onRemoveConfirmedLearnTerm(last.term.id);
    }
  };

  const showComplete = !learningExposureTerm && (goalReached || !currentTerm);

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto">
      {/* Compact Zero-Overflow Header */}
      <div className="bg-white dark:bg-slate-900 rounded-3xl p-3 sm:p-4 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
        <div className="flex items-center justify-between gap-2">
          <button
            type="button"
            onClick={onBackToHub}
            className="min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
          >
            <ArrowLeft className="w-4 h-4 shrink-0" />
            <span>Hub</span>
          </button>

          <div className="text-center min-w-0">
            <div className="text-xs font-extrabold text-slate-900 dark:text-white tabular-nums whitespace-nowrap">
              To Learn{' '}
              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                {pickedToLearnTerms.length}/{targetCount}
              </span>
            </div>
            <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {activeTopicLabel}
              {skippedKnownCount > 0 ? ` · ${skippedKnownCount} known` : ''}
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            {history.length > 0 && (
              <button
                type="button"
                onClick={handleUndo}
                title="Undo last decision"
                aria-label="Undo last decision"
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
              >
                <RotateCcw className="w-4 h-4" />
              </button>
            )}
            {pickedToLearnTerms.length > 0 && !showComplete && (
              <button
                type="button"
                onClick={() => onStartMemorizing(pickedToLearnTerms)}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors"
              >
                Study ({pickedToLearnTerms.length})
              </button>
            )}
          </div>
        </div>

        {/* Hairline Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Main Body: Completion OR Active Screening Card */}
      {showComplete ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Sparkles className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {pickedToLearnTerms.length > 0
                ? `${pickedToLearnTerms.length} New Terms Ready to Memorize`
                : 'No Unscreened Terms Left Here'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {pickedToLearnTerms.length > 0
                ? skippedKnownCount > 0
                  ? `You skipped ${skippedKnownCount} terms you already knew and built a focused list of ${pickedToLearnTerms.length} terms to memorize.`
                  : `Your focused list of ${pickedToLearnTerms.length} unknown terms is saved and prioritized for today's study session.`
                : 'Every term in this source is already marked known or in your review schedule.'}
            </p>
          </div>

          {pickedToLearnTerms.length > 0 ? (
            <div className="space-y-2.5 max-w-sm mx-auto">
              <button
                type="button"
                onClick={() => onStartMemorizing(pickedToLearnTerms)}
                className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                <Play className="w-4 h-4 shrink-0" />
                <span>Start Memorizing ({pickedToLearnTerms.length})</span>
              </button>

              <button
                type="button"
                onClick={onOpenExportSheet}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
              >
                <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>View List &amp; Download HD Image</span>
              </button>

              {remainingCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setOverrideContinue(true)}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  Keep Screening More Terms ({remainingCandidates.length} left)
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={onBackToHub}
              className="min-h-[46px] px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold transition-colors"
            >
              Back to Study Hub
            </button>
          )}
        </div>
      ) : currentTerm ? (
        <div className="space-y-3">
          {/* Diagnostic Word Card */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/80 dark:border-slate-800 text-center space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold truncate">
                {resolveTermVocabCategory(currentTerm)}
                {currentTerm.specialty ? ` · ${currentTerm.specialty}` : ''}
              </span>
              <span className="font-mono text-[11px] shrink-0">
                {learningExposureTerm ? 'Added to Learn' : 'Do you know this?'}
              </span>
            </div>

            {/* Term + Pronunciation */}
            <div className="py-3 space-y-2.5">
              <h3
                dir="ltr"
                className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white tracking-tight break-words"
              >
                {currentTerm.term}
              </h3>

              {currentTerm.phonetic && (
                <p dir="ltr" className="text-sm font-mono text-slate-400">
                  {currentTerm.phonetic}
                </p>
              )}

              <div className="flex items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  onClick={() =>
                    onTriggerTTS(currentTerm.term, `triage-tts-${currentTerm.id}`, 'en-US')
                  }
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition-colors"
                >
                  <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Pronounce</span>
                </button>

                {!peekedMeaning && !learningExposureTerm && (
                  <button
                    type="button"
                    onClick={() => setPeekedMeaning(true)}
                    className="inline-flex items-center gap-1.5 min-h-[40px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition-colors"
                  >
                    <Eye className="w-4 h-4 text-sky-600 dark:text-sky-400" />
                    <span>Check Meaning</span>
                  </button>
                )}
              </div>
            </div>

            {/* Revealed Meaning Area (either after Peek or after tapping Don't Know) */}
            {peekedMeaning || learningExposureTerm ? (
              <div
                className={`p-4 rounded-2xl border text-center space-y-1.5 ${
                  learningExposureTerm
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300/60 dark:border-amber-800/60'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {learningExposureTerm && (
                  <div className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Saved to Today&apos;s Learn List ({pickedToLearnTerms.length}/{targetCount})</span>
                  </div>
                )}
                <div
                  dir="auto"
                  className="text-xl sm:text-2xl font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
                >
                  {currentTerm.translation}
                </div>
                {(currentTerm.definitionAr || currentTerm.definitionEn) && (
                  <p
                    dir="auto"
                    className="text-xs sm:text-sm text-slate-600 dark:text-slate-300 leading-relaxed max-w-md mx-auto"
                  >
                    {currentTerm.definitionAr || currentTerm.definitionEn}
                  </p>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Try recalling the meaning first, or tap Check Meaning to verify.
              </p>
            )}
          </div>

          {/* Unmistakable Binary Decision Controls */}
          {learningExposureTerm ? (
            <button
              type="button"
              onClick={handleAdvanceAfterExposure}
              className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <span>Got It · Next Term</span>
              <ArrowRight className="w-4 h-4 shrink-0" />
            </button>
          ) : (
            <div className="grid grid-cols-2 gap-2.5">
              <button
                type="button"
                onClick={handleNeedToLearn}
                className="min-h-[60px] px-3 py-3 rounded-2xl bg-amber-50 dark:bg-amber-950/40 hover:bg-amber-100 dark:hover:bg-amber-950/60 border border-amber-300/70 dark:border-amber-800/70 text-amber-900 dark:text-amber-200 flex flex-col items-center justify-center gap-0.5 transition-colors"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5">
                  <HelpCircle className="w-4 h-4 shrink-0" />
                  <span>Don&apos;t Know</span>
                </span>
                <span className="text-[11px] font-semibold opacity-80">Add to Learn</span>
              </button>

              <button
                type="button"
                onClick={handleAlreadyKnow}
                className="min-h-[60px] px-3 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white flex flex-col items-center justify-center gap-0.5 shadow-xs transition-colors"
              >
                <span className="text-xs sm:text-sm font-extrabold flex items-center gap-1.5">
                  <CheckCheck className="w-4 h-4 shrink-0" />
                  <span>I Know It</span>
                </span>
                <span className="text-[11px] font-semibold opacity-90">Skip Forever</span>
              </button>
            </div>
          )}
        </div>
      ) : null}
    </div>
  );
};
