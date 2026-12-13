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
  HelpCircle,
  Search
} from 'lucide-react';
import { DictionaryTerm, TopicArticle } from '../types/lexicon';
import {
  ContextSentenceMatch,
  resolveContextSentenceForTerm,
  resolveTermVocabCategory
} from '../utils/studyStudioEngine';

interface StudyTriageSessionProps {
  /** Unstudied, not-yet-known candidate terms from active screening source */
  candidateTerms: DictionaryTerm[];
  /** Complete Master Target List IDs (from Topics + Screening Cards) */
  masterTargetTermIds: string[];
  dailyNewTarget: number;
  topics: TopicArticle[];
  topicTermCounts: Map<string, number>;
  screeningTopicId: string;
  onChangeScreeningTopicId: (topicId: string) => void;
  contextSentenceByTermId?: Map<string, ContextSentenceMatch>;
  onBackToHub: () => void;
  onMarkKnown: (termId: string, known: boolean) => void;
  onAddToMasterTarget: (termId: string) => void;
  onRemoveFromMasterTarget: (termId: string) => void;
  onTriggerTTS: (text: string, key: string, lang?: string, rate?: number) => void;
  onStartDailyPlan: () => void;
  onOpenExportSheet: () => void;
  onOpenDictionary?: () => void;
}

interface TriageHistoryEntry {
  term: DictionaryTerm;
  decision: 'known' | 'learn';
}

export const StudyTriageSession: React.FC<StudyTriageSessionProps> = ({
  candidateTerms,
  masterTargetTermIds,
  dailyNewTarget,
  topics,
  topicTermCounts,
  screeningTopicId,
  onChangeScreeningTopicId,
  contextSentenceByTermId,
  onBackToHub,
  onMarkKnown,
  onAddToMasterTarget,
  onRemoveFromMasterTarget,
  onTriggerTTS,
  onStartDailyPlan,
  onOpenExportSheet,
  onOpenDictionary
}) => {
  const [history, setHistory] = useState<TriageHistoryEntry[]>([]);
  const [skippedKnownCount, setSkippedKnownCount] = useState(0);
  const [addedThisPassCount, setAddedThisPassCount] = useState(0);
  const [peekedMeaning, setPeekedMeaning] = useState(false);
  const [learningExposureTerm, setLearningExposureTerm] = useState<DictionaryTerm | null>(null);
  const [milestoneDismissed, setMilestoneDismissed] = useState(false);

  const masterSet = useMemo(() => new Set(masterTargetTermIds), [masterTargetTermIds]);
  const handledIdsInSession = useMemo(
    () => new Set(history.map((h) => h.term.id)),
    [history]
  );

  // Remaining unscreened candidates (neither alreadyKnown, nor in Master Target List, nor handled in this pass)
  const remainingCandidates = useMemo(
    () =>
      candidateTerms.filter(
        (t) =>
          !t.alreadyKnown &&
          !t.srsData &&
          !masterSet.has(t.id) &&
          !handledIdsInSession.has(t.id)
      ),
    [candidateTerms, masterSet, handledIdsInSession]
  );

  const targetCount = Math.max(1, dailyNewTarget);
  const currentTerm: DictionaryTerm | null =
    learningExposureTerm || remainingCandidates[0] || null;
  const currentContextSentence = useMemo(
    () => resolveContextSentenceForTerm(currentTerm, contextSentenceByTermId),
    [currentTerm, contextSentenceByTermId]
  );

  const masterCount = masterTargetTermIds.length;
  const progressPercent = Math.min(100, Math.round((masterCount / targetCount) * 100));
  const hitDailyMilestone =
    !milestoneDismissed &&
    addedThisPassCount > 0 &&
    masterCount >= targetCount &&
    !learningExposureTerm;

  const handleAlreadyKnow = () => {
    if (!currentTerm || learningExposureTerm) return;
    onMarkKnown(currentTerm.id, true);
    setHistory((prev) => [...prev, { term: currentTerm, decision: 'known' }]);
    setSkippedKnownCount((c) => c + 1);
    setPeekedMeaning(false);
  };

  const handleNeedToLearn = () => {
    if (!currentTerm || learningExposureTerm) return;
    onAddToMasterTarget(currentTerm.id);
    setHistory((prev) => [...prev, { term: currentTerm, decision: 'learn' }]);
    setAddedThisPassCount((c) => c + 1);
    if (peekedMeaning) {
      setPeekedMeaning(false);
    } else {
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
      onRemoveFromMasterTarget(last.term.id);
      setAddedThisPassCount((c) => Math.max(0, c - 1));
    }
  };

  const showComplete = !learningExposureTerm && (!currentTerm || hitDailyMilestone);

  return (
    <div className="space-y-3.5 max-w-2xl mx-auto">
      {/* Compact Header */}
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
              Master Pool{' '}
              <span className="font-mono text-emerald-600 dark:text-emerald-400">
                {masterCount}
              </span>
              <span className="text-slate-400 font-mono"> / {targetCount}+</span>
            </div>
            <div className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate">
              {remainingCandidates.length} unscreened left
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
            {masterCount > 0 && !showComplete && (
              <button
                type="button"
                onClick={onStartDailyPlan}
                className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold whitespace-nowrap shrink-0 transition-colors"
              >
                Daily Plan
              </button>
            )}
          </div>
        </div>

        {/* Clean Source Topic Selector for Screening Cards */}
        {topics.length > 0 && (
          <div className="flex items-center justify-between gap-2 pt-0.5">
            <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400 shrink-0">
              Screen from:
            </span>
            <select
              value={screeningTopicId}
              onChange={(e) => {
                onChangeScreeningTopicId(e.target.value);
                setLearningExposureTerm(null);
                setPeekedMeaning(false);
              }}
              aria-label="Screening source topic"
              className="flex-1 min-w-0 min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-800 dark:text-slate-100"
            >
              <option value="ALL">All Unscreened Library</option>
              {topics.map((t) => {
                const count = topicTermCounts.get(t.id) || 0;
                const title = t.titleEn || t.title || t.titleAr || 'Untitled Topic';
                return (
                  <option key={t.id} value={t.id}>
                    {title} ({count})
                  </option>
                );
              })}
            </select>
          </div>
        )}

        {/* Hairline Progress Bar */}
        <div className="h-1.5 w-full rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden">
          <div
            className="h-full bg-emerald-500 transition-all duration-300"
            style={{ width: `${progressPercent}%` }}
          />
        </div>
      </div>

      {/* Main Body: Milestone / Complete OR Active Screening Card */}
      {showComplete ? (
        <div className="bg-white dark:bg-slate-900 rounded-3xl p-6 sm:p-8 border border-slate-200/80 dark:border-slate-800 text-center space-y-5">
          <div className="w-14 h-14 mx-auto rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
            <Sparkles className="w-7 h-7" />
          </div>

          <div className="space-y-1.5">
            <h3 className="text-lg font-extrabold text-slate-900 dark:text-white">
              {masterCount > 0
                ? `${masterCount} Terms in Master Target Pool`
                : 'No Unscreened Terms Left Here'}
            </h3>
            <p className="text-xs sm:text-sm text-slate-500 dark:text-slate-400 max-w-md mx-auto leading-relaxed">
              {masterCount > 0
                ? `Your Daily Plan will select ${Math.min(targetCount, masterCount)} terms balanced by your category percentages from this Master Pool.`
                : 'Every term in this source is already marked known, already in your Master Pool, or scheduled in reviews.'}
            </p>
          </div>

          {masterCount > 0 ? (
            <div className="space-y-2.5 max-w-sm mx-auto">
              <button
                type="button"
                onClick={onStartDailyPlan}
                className="w-full min-h-[50px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors"
              >
                <Play className="w-4 h-4 shrink-0" />
                <span>Start Daily Plan</span>
              </button>

              <button
                type="button"
                onClick={onOpenExportSheet}
                className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-900 dark:text-white text-xs sm:text-sm font-extrabold flex items-center justify-center gap-2 transition-colors"
              >
                <ImageIcon className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>View Pool &amp; Download HD Image</span>
              </button>

              {remainingCandidates.length > 0 && (
                <button
                  type="button"
                  onClick={() => setMilestoneDismissed(true)}
                  className="w-full min-h-[42px] px-4 py-2 rounded-xl text-xs font-bold text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200 transition-colors"
                >
                  Keep Screening More Terms ({remainingCandidates.length} left)
                </button>
              )}
            </div>
          ) : (
            <div className="space-y-2.5 max-w-sm mx-auto">
              {onOpenDictionary && (
                <button
                  type="button"
                  onClick={onOpenDictionary}
                  className="w-full min-h-[48px] px-5 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors"
                >
                  <Search className="w-4 h-4 shrink-0" />
                  <span>Browse Dictionary</span>
                </button>
              )}
              <button
                type="button"
                onClick={onBackToHub}
                className={`w-full min-h-[44px] px-5 py-2.5 rounded-2xl text-sm font-extrabold transition-colors ${
                  onOpenDictionary
                    ? 'bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100'
                    : 'bg-emerald-600 hover:bg-emerald-500 text-white'
                }`}
              >
                Back to Study Hub
              </button>
            </div>
          )}
        </div>
      ) : currentTerm ? (
        <div className="space-y-3">
          {/* Screening Card */}
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-5 sm:p-7 border border-slate-200/80 dark:border-slate-800 text-center space-y-4">
            <div className="flex items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="font-semibold truncate">
                {resolveTermVocabCategory(currentTerm)}
                {currentTerm.specialty ? ` · ${currentTerm.specialty}` : ''}
              </span>
              <span className="font-mono text-[11px] shrink-0">
                {learningExposureTerm ? 'Added to Master Pool' : 'Screen Term'}
              </span>
            </div>

            <div className="py-2 space-y-2.5">
              <h3
                dir="ltr"
                className="text-2xl sm:text-3xl font-mono font-extrabold text-slate-900 dark:text-white tracking-tight break-words"
              >
                {currentTerm.term}
              </h3>

              <div className="flex items-center justify-center gap-2 pt-1 flex-wrap">
                <button
                  type="button"
                  onClick={() =>
                    onTriggerTTS(currentTerm.term, `triage-tts-${currentTerm.id}`, 'en-US')
                  }
                  className="inline-flex items-center gap-1.5 min-h-[40px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-xs font-extrabold transition-colors"
                >
                  <Volume2 className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                  <span>Pronounce</span>
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onTriggerTTS(currentTerm.term, `triage-tts-slow-${currentTerm.id}`, 'en-US', 0.7)
                  }
                  className="inline-flex items-center gap-1 min-h-[40px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 text-xs font-extrabold transition-colors"
                  title="Slow pronunciation (0.7x)"
                >
                  <Volume2 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>0.7x</span>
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

            {peekedMeaning || learningExposureTerm ? (
              <div
                className={`p-4 rounded-2xl border text-center space-y-2 ${
                  learningExposureTerm
                    ? 'bg-amber-50/70 dark:bg-amber-950/30 border-amber-300/60 dark:border-amber-800/60'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200/80 dark:border-slate-800'
                }`}
              >
                {learningExposureTerm && (
                  <div className="text-[11px] font-extrabold text-amber-700 dark:text-amber-300 flex items-center justify-center gap-1">
                    <BookOpen className="w-3.5 h-3.5" />
                    <span>Added to Master Target Pool ({masterCount} total)</span>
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
                {currentContextSentence && (
                  <div className="pt-2 border-t border-slate-200/70 dark:border-slate-800 text-left space-y-1">
                    <div className="flex items-start justify-between gap-2">
                      <p
                        dir="ltr"
                        className="text-xs font-mono text-slate-700 dark:text-slate-200 leading-relaxed flex-1"
                      >
                        {currentContextSentence.en}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onTriggerTTS(
                            currentContextSentence.en,
                            `triage-sent-${currentTerm.id}`,
                            'en-US'
                          )
                        }
                        aria-label="Pronounce sentence"
                        className="p-1.5 rounded-lg bg-white dark:bg-slate-900 text-emerald-600 dark:text-emerald-400 shrink-0"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    {currentContextSentence.ar && (
                      <p dir="auto" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400">
                        {currentContextSentence.ar}
                      </p>
                    )}
                  </div>
                )}
              </div>
            ) : (
              <p className="text-xs text-slate-400 dark:text-slate-500">
                Mark New to add this term to your Master Target Pool, or I Know It to skip it.
              </p>
            )}
          </div>

          {/* Decision Controls */}
          {learningExposureTerm ? (
            <button
              type="button"
              onClick={handleAdvanceAfterExposure}
              className="w-full min-h-[54px] px-5 py-3 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-xs transition-colors"
            >
              <span>Next Term</span>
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
                  <span>New · Target</span>
                </span>
                <span className="text-[11px] font-semibold opacity-80">Add to Master Pool</span>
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
