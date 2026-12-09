import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Check,
  Search,
  Wand2,
  Layers,
  Keyboard,
  ArrowLeftRight,
  SlidersHorizontal,
  Shuffle,
  GraduationCap,
  CalendarDays,
  ChevronDown,
  ChevronUp,
  Star
} from 'lucide-react';
import { TopicArticle, VocabularyStudyPlanState } from '../types/lexicon';
import {
  MemorizationMode,
  MemorizationScope,
  MemorizationDirection,
  UnifiedVocabularyDailyPlanResult,
  VOCABULARY_CATEGORIES
} from '../utils/studyStudioEngine';
import { PickerTabKey } from './StudySourcePickerModal';
import { MobileSafeInput, MobileSafeNumericInput } from './MobileSafeInput';

interface StudyOptionsModalProps {
  isOpen: boolean;
  onClose: () => void;
  studyScope: MemorizationScope;
  onChangeStudyScope: (scope: MemorizationScope) => void;
  studyMode: MemorizationMode;
  onChangeStudyMode: (mode: MemorizationMode) => void;
  direction: MemorizationDirection;
  onChangeDirection: (dir: MemorizationDirection) => void;
  activePlan: VocabularyStudyPlanState;
  dailyPlanResult: UnifiedVocabularyDailyPlanResult;
  onUpdatePlan: (partial: Partial<VocabularyStudyPlanState>) => void;
  topics: TopicArticle[];
  topicTermCounts: Map<string, number>;
  topicQuizCounts: Map<string, number>;
  selectedTopicIds: string[];
  onChangeSelectedTopicIds: (ids: string[]) => void;
  generalFavoritesOnly: boolean;
  onChangeGeneralFavoritesOnly: (enabled: boolean) => void;
  totalLibraryLearnableCount: number;
  totalFavCount: number;
  totalTopicQuizzesCount: number;
  onOpenGranularPicker: (tab: PickerTabKey) => void;
}

export const StudyOptionsModal: React.FC<StudyOptionsModalProps> = ({
  isOpen,
  onClose,
  studyScope,
  onChangeStudyScope,
  studyMode,
  onChangeStudyMode,
  direction,
  onChangeDirection,
  activePlan,
  dailyPlanResult,
  onUpdatePlan,
  topics,
  topicTermCounts,
  topicQuizCounts,
  selectedTopicIds,
  onChangeSelectedTopicIds,
  generalFavoritesOnly,
  onChangeGeneralFavoritesOnly,
  totalLibraryLearnableCount,
  totalFavCount,
  totalTopicQuizzesCount,
  onOpenGranularPicker
}) => {
  const [topicQuery, setTopicQuery] = useState('');
  const [showAdvancedGoals, setShowAdvancedGoals] = useState(false);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const selectedTopicSet = useMemo(() => new Set(selectedTopicIds), [selectedTopicIds]);

  const filteredTopics = useMemo(() => {
    const q = topicQuery.trim().toLowerCase();
    const list = q
      ? topics.filter((t) => {
          const hay = `${t.title || ''} ${t.titleEn || ''} ${t.titleAr || ''} ${t.subtitle || ''}`.toLowerCase();
          return hay.includes(q);
        })
      : topics;
    const countMap = studyScope === 'topic_quizzes' ? topicQuizCounts : topicTermCounts;
    return [...list].sort((a, b) => {
      const aSelected = selectedTopicSet.has(a.id) ? 1 : 0;
      const bSelected = selectedTopicSet.has(b.id) ? 1 : 0;
      if (aSelected !== bSelected) return bSelected - aSelected;
      const aCount = countMap.get(a.id) || 0;
      const bCount = countMap.get(b.id) || 0;
      if ((aCount > 0) !== (bCount > 0)) return bCount - aCount;
      return (a.titleEn || a.title || '').localeCompare(b.titleEn || b.title || '');
    });
  }, [topics, topicQuery, selectedTopicSet, studyScope, topicQuizCounts, topicTermCounts]);

  const categoryWeightsSum = useMemo(
    () =>
      VOCABULARY_CATEGORIES.reduce(
        (acc, cat) => acc + (Number(activePlan.categoryWeights[cat]) || 0),
        0
      ),
    [activePlan.categoryWeights]
  );

  if (!isOpen) return null;

  const toggleTopic = (topicId: string) => {
    const next = selectedTopicSet.has(topicId)
      ? selectedTopicIds.filter((id) => id !== topicId)
      : [...selectedTopicIds, topicId];
    onChangeSelectedTopicIds(next);
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Study Options & Daily Plan"
      className="fixed inset-0 z-[110] bg-slate-950/60 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-xl max-h-[90dvh] sm:max-h-[86dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Mobile Sheet Handle */}
        <div className="pt-2.5 pb-1 sm:hidden flex justify-center shrink-0">
          <div className="w-10 h-1.5 rounded-full bg-slate-300 dark:bg-slate-700" />
        </div>

        {/* Header */}
        <div className="px-5 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-base font-extrabold text-slate-900 dark:text-white truncate">
              Study Options
            </h3>
            <p className="text-xs font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums">
              Day {dailyPlanResult.cycleDayIndex}/7 · New {dailyPlanResult.workloadControl.newCompletedToday}/
              {dailyPlanResult.isReviewOnlyDay ? 0 : activePlan.dailyNewTarget} · Review{' '}
              {dailyPlanResult.workloadControl.reviewCompletedToday}/{activePlan.dailyReviewTarget}
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close study options"
            className="min-h-[42px] min-w-[42px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Scrollable Body */}
        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-4 space-y-5">
          {/* 1. Study Section */}
          <section className="space-y-2">
            <h4 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
              Study Section
            </h4>
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
              {(
                [
                  {
                    key: 'due' as const,
                    label: 'Daily Plan',
                    sub: `${dailyPlanResult.masterTargetUnstudiedCount} in Master Pool`,
                    icon: CalendarDays
                  },
                  {
                    key: 'all' as const,
                    label: 'General Random',
                    sub: `${totalLibraryLearnableCount.toLocaleString()} library terms`,
                    icon: Shuffle
                  },
                  {
                    key: 'topic_quizzes' as const,
                    label: 'Topic Quizzes',
                    sub: `${totalTopicQuizzesCount} questions`,
                    icon: GraduationCap
                  }
                ]
              ).map((item) => {
                const Icon = item.icon;
                const active = studyScope === item.key;
                const activeBg =
                  item.key === 'topic_quizzes'
                    ? 'bg-indigo-600 border-indigo-600 text-white shadow-xs'
                    : 'bg-emerald-600 border-emerald-600 text-white shadow-xs';
                return (
                  <button
                    key={item.key}
                    type="button"
                    onClick={() => onChangeStudyScope(item.key)}
                    className={`min-h-[56px] px-3.5 py-2.5 rounded-2xl border text-left transition-colors flex items-center justify-between sm:flex-col sm:items-start gap-1 ${
                      active
                        ? activeBg
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-100 hover:border-emerald-500/50'
                    }`}
                  >
                    <div className="flex items-center gap-2">
                      <Icon
                        className={`w-4 h-4 shrink-0 ${
                          active
                            ? 'text-white'
                            : item.key === 'topic_quizzes'
                            ? 'text-indigo-600 dark:text-indigo-400'
                            : 'text-emerald-600 dark:text-emerald-400'
                        }`}
                      />
                      <span className="text-xs font-extrabold whitespace-nowrap">
                        {item.label}
                      </span>
                    </div>
                    <span
                      className={`text-[11px] font-semibold tabular-nums ${
                        active ? 'text-white/85' : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      {item.sub}
                    </span>
                  </button>
                );
              })}
            </div>
          </section>

          {/* 2A. GENERAL RANDOM OPTIONS */}
          {studyScope === 'all' && (
            <section className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                    Random Library Pool
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Open shuffled recall across your full dictionary without altering your Daily Plan target list.
                  </p>
                </div>
              </div>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => onChangeGeneralFavoritesOnly(false)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                    !generalFavoritesOnly
                      ? 'bg-emerald-600 border-emerald-600 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Shuffle className="w-3.5 h-3.5 shrink-0" />
                  <span>All Terms ({totalLibraryLearnableCount})</span>
                </button>
                <button
                  type="button"
                  onClick={() => onChangeGeneralFavoritesOnly(true)}
                  className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                    generalFavoritesOnly
                      ? 'bg-amber-500 border-amber-500 text-white'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <Star className="w-3.5 h-3.5 shrink-0" />
                  <span>Favorites ({totalFavCount})</span>
                </button>
              </div>
            </section>
          )}

          {/* 2B. TOPIC FILTER (Shown for Topic Quizzes or optional General Random focus) */}
          {(studyScope === 'topic_quizzes' || studyScope === 'all') && (
            <section className="space-y-2.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex items-center justify-between gap-2">
                <div>
                  <h4 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                    {studyScope === 'topic_quizzes' ? 'Filter Quizzes by Topic' : 'Optional Topic Filter'}
                  </h4>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    {studyScope === 'topic_quizzes'
                      ? 'Practice questions linked to specific topic(s), or keep All Topics.'
                      : 'Narrow random terms to chosen topic(s), or shuffle across All Library.'}
                  </p>
                </div>
                {selectedTopicIds.length > 0 && (
                  <button
                    type="button"
                    onClick={() => onChangeSelectedTopicIds([])}
                    className="text-xs font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline shrink-0"
                  >
                    Clear ({selectedTopicIds.length})
                  </button>
                )}
              </div>

              {topics.length > 6 && (
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={topicQuery}
                    onValueChange={setTopicQuery}
                    placeholder="Filter topics..."
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>
              )}

              <div className="max-h-40 overflow-y-auto pr-0.5 flex flex-wrap gap-1.5">
                <button
                  type="button"
                  onClick={() => onChangeSelectedTopicIds([])}
                  className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-extrabold border transition-colors ${
                    selectedTopicIds.length === 0
                      ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900 border-slate-900 dark:border-white'
                      : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-slate-300'
                  }`}
                >
                  {studyScope === 'topic_quizzes' ? 'All Topics' : 'All Library'}
                </button>
                {filteredTopics.map((topic) => {
                  const active = selectedTopicSet.has(topic.id);
                  const count =
                    studyScope === 'topic_quizzes'
                      ? topicQuizCounts.get(topic.id) || 0
                      : topicTermCounts.get(topic.id) || 0;
                  const label = topic.titleEn || topic.title || topic.titleAr || 'Untitled Topic';
                  return (
                    <button
                      key={topic.id}
                      type="button"
                      dir="auto"
                      onClick={() => toggleTopic(topic.id)}
                      aria-pressed={active}
                      className={`min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold border transition-colors inline-flex items-center gap-1.5 max-w-full ${
                        active
                          ? studyScope === 'topic_quizzes'
                            ? 'bg-indigo-600 text-white border-indigo-600'
                            : 'bg-emerald-600 text-white border-emerald-600'
                          : 'bg-white dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
                      }`}
                    >
                      {active && <Check className="w-3.5 h-3.5 shrink-0" />}
                      <span className="truncate">{label}</span>
                      <span
                        className={`font-mono text-[11px] tabular-nums shrink-0 ${
                          active ? 'text-white/85' : 'text-slate-400'
                        }`}
                      >
                        ({count})
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* 3. Practice Mode & Direction (for vocabulary study) */}
          {studyScope !== 'topic_quizzes' && (
            <section className="space-y-3 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="space-y-2">
                <h4 className="text-xs font-extrabold text-slate-500 dark:text-slate-400">
                  Practice Mode
                </h4>
                <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                  {(
                    [
                      { key: 'adaptive', label: 'Smart Mix', icon: Wand2 },
                      { key: 'flashcards', label: 'Flashcards', icon: Layers },
                      { key: 'spelling', label: 'Typing', icon: Keyboard }
                    ] as const
                  ).map((m) => {
                    const Icon = m.icon;
                    const active = studyMode === m.key;
                    return (
                      <button
                        key={m.key}
                        type="button"
                        onClick={() => onChangeStudyMode(m.key)}
                        className={`min-h-[46px] px-1.5 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex flex-col sm:flex-row items-center justify-center gap-1 transition-colors ${
                          active
                            ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                            : 'text-slate-600 dark:text-slate-400'
                        }`}
                      >
                        <Icon className="w-3.5 h-3.5 shrink-0" />
                        <span className="truncate max-w-full">{m.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>

              {studyMode !== 'spelling' && (
                <div className="space-y-2">
                  <div className="text-xs font-extrabold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                    <ArrowLeftRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                    <span>Card Direction</span>
                  </div>
                  <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800">
                    <button
                      type="button"
                      onClick={() => onChangeDirection('en-ar')}
                      className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-extrabold text-center transition-colors ${
                        direction === 'en-ar'
                          ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Term → Meaning
                    </button>
                    <button
                      type="button"
                      onClick={() => onChangeDirection('ar-en')}
                      className={`min-h-[40px] px-2 py-1.5 rounded-xl text-xs font-extrabold text-center transition-colors ${
                        direction === 'ar-en'
                          ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-xs'
                          : 'text-slate-500 dark:text-slate-400'
                      }`}
                    >
                      Meaning → Term
                    </button>
                  </div>
                </div>
              )}
            </section>
          )}

          {/* 4. Daily Plan Goals & Category Balance (when Daily Plan is active) */}
          {studyScope === 'due' && (
            <section className="space-y-3.5 pt-1 border-t border-slate-100 dark:border-slate-800">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div>
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
                    Daily New Terms Goal
                  </span>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400">
                    Drawn from your Master Target Pool by category balance
                  </span>
                </div>
                <div className="flex items-center gap-1.5 flex-wrap">
                  {[10, 20, 30, 50].map((n) => (
                    <button
                      key={n}
                      type="button"
                      onClick={() => onUpdatePlan({ dailyNewTarget: n })}
                      className={`min-h-[36px] min-w-[40px] px-2.5 rounded-xl text-xs font-extrabold tabular-nums transition-colors ${
                        activePlan.dailyNewTarget === n
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      {n}
                    </button>
                  ))}
                  <MobileSafeNumericInput
                    value={String(activePlan.dailyNewTarget)}
                    min={1}
                    max={500}
                    inputMode="numeric"
                    aria-label="Custom daily new terms goal"
                    onRawChange={(raw) => {
                      if (raw === '') return;
                      const val = Number(raw);
                      if (!Number.isFinite(val) || val < 1) return;
                      onUpdatePlan({ dailyNewTarget: Math.min(500, Math.round(val)) });
                    }}
                    className="w-16 min-h-[36px] px-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 text-slate-900 dark:text-white font-mono text-xs font-bold text-center"
                  />
                </div>
              </div>

              {/* Category Balance (%) */}
              <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    Category Balance (%)
                  </span>
                  <div className="flex items-center gap-2">
                    <span
                      className={`text-[11px] font-mono font-bold tabular-nums ${
                        categoryWeightsSum === 100
                          ? 'text-emerald-600 dark:text-emerald-400'
                          : 'text-amber-600 dark:text-amber-400'
                      }`}
                    >
                      Total {categoryWeightsSum}%
                    </span>
                    {categoryWeightsSum !== 100 && (
                      <button
                        type="button"
                        onClick={() => {
                          const total = VOCABULARY_CATEGORIES.reduce(
                            (sum, c) => sum + Math.max(0, Number(activePlan.categoryWeights[c]) || 0),
                            0
                          );
                          if (total <= 0) {
                            onUpdatePlan({
                              categoryWeights: { Medical: 50, General: 20, Academic: 15, Scientific: 15 }
                            });
                            return;
                          }
                          const rawShares = VOCABULARY_CATEGORIES.map((c) => {
                            const exact = ((Math.max(0, Number(activePlan.categoryWeights[c]) || 0) * 100) / total);
                            return { c, floor: Math.floor(exact), rem: exact - Math.floor(exact) };
                          });
                          let remLeft = 100 - rawShares.reduce((s, r) => s + r.floor, 0);
                          const normalized = { Medical: 0, General: 0, Academic: 0, Scientific: 0 };
                          rawShares.forEach((r) => {
                            normalized[r.c] = r.floor;
                          });
                          rawShares
                            .slice()
                            .sort((a, b) => b.rem - a.rem)
                            .slice(0, Math.max(0, remLeft))
                            .forEach((r) => {
                              normalized[r.c] += 1;
                            });
                          onUpdatePlan({ categoryWeights: normalized });
                        }}
                        className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 hover:underline"
                      >
                        Normalize 100%
                      </button>
                    )}
                  </div>
                </div>

                {/* 1-Tap Presets */}
                <div className="flex flex-wrap gap-1.5">
                  {(
                    [
                      { label: 'Balanced', weights: { Medical: 50, General: 20, Academic: 15, Scientific: 15 } },
                      { label: 'Medical Focus', weights: { Medical: 70, General: 10, Academic: 10, Scientific: 10 } },
                      { label: 'Equal 25%', weights: { Medical: 25, General: 25, Academic: 25, Scientific: 25 } },
                      { label: 'General Focus', weights: { Medical: 20, General: 50, Academic: 15, Scientific: 15 } }
                    ] as const
                  ).map((preset) => {
                    const isActive = VOCABULARY_CATEGORIES.every(
                      (c) => activePlan.categoryWeights[c] === preset.weights[c]
                    );
                    return (
                      <button
                        key={preset.label}
                        type="button"
                        onClick={() => onUpdatePlan({ categoryWeights: { ...preset.weights } })}
                        className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-bold border transition-colors ${
                          isActive
                            ? 'bg-emerald-600 border-emerald-600 text-white'
                            : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300 hover:border-emerald-500/50'
                        }`}
                      >
                        {preset.label}
                      </button>
                    );
                  })}
                </div>

                <div className="grid grid-cols-2 gap-2">
                  {VOCABULARY_CATEGORIES.map((cat) => {
                    const info = dailyPlanResult.categoryBreakdown[cat];
                    return (
                      <label key={cat} className="text-[11px] font-bold text-slate-600 dark:text-slate-300 space-y-1">
                        <div className="flex items-center justify-between gap-1">
                          <span className="truncate">{cat}</span>
                          <span className="font-mono text-[10px] text-slate-500 dark:text-slate-400 tabular-nums shrink-0">
                            {info.allocatedCount}/{info.targetCount}
                            {info.shortfallCount > 0 ? ` (${info.availableCount} in pool)` : ''}
                          </span>
                        </div>
                        <MobileSafeNumericInput
                          value={String(activePlan.categoryWeights[cat])}
                          min={0}
                          max={100}
                          inputMode="numeric"
                          aria-label={`${cat} vocabulary allocation percentage`}
                          onRawChange={(raw) => {
                            if (raw === '') return;
                            const value = Number(raw);
                            if (!Number.isFinite(value)) return;
                            onUpdatePlan({
                              categoryWeights: {
                                ...activePlan.categoryWeights,
                                [cat]: Math.max(0, Math.min(100, value))
                              }
                            });
                          }}
                          className="w-full min-h-[36px] px-2.5 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-slate-900 dark:text-white font-mono text-xs"
                        />
                      </label>
                    );
                  })}
                </div>
              </div>

              {/* Collapsible Daily Review Capacity */}
              <button
                type="button"
                onClick={() => setShowAdvancedGoals((v) => !v)}
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 flex items-center justify-between"
              >
                <span>Daily Review Cap ({activePlan.dailyReviewTarget}/day)</span>
                {showAdvancedGoals ? (
                  <ChevronUp className="w-4 h-4 shrink-0" />
                ) : (
                  <ChevronDown className="w-4 h-4 shrink-0" />
                )}
              </button>

              {showAdvancedGoals && (
                <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      Daily Reviews (min 80)
                    </span>
                    <div className="flex items-center gap-1.5 flex-wrap">
                      {[80, 120, 150, 200].map((n) => (
                        <button
                          key={n}
                          type="button"
                          onClick={() => onUpdatePlan({ dailyReviewTarget: n })}
                          className={`min-h-[34px] px-2.5 rounded-xl text-xs font-extrabold tabular-nums ${
                            activePlan.dailyReviewTarget === n
                              ? 'bg-sky-600 text-white'
                              : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          {n}
                        </button>
                      ))}
                    </div>
                  </div>
                  <p className="text-[11px] text-slate-500 dark:text-slate-400">
                    Day 7 of every weekly cycle is automatically a Review-Only day to consolidate memory without adding new overload.
                  </p>
                </div>
              )}
            </section>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-5 py-3.5 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-2.5 shrink-0">
          <button
            type="button"
            onClick={() => {
              onClose();
              onOpenGranularPicker(studyScope === 'topic_quizzes' ? 'topic_quizzes' : 'terms');
            }}
            className="min-h-[44px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 transition-colors whitespace-nowrap"
          >
            <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>
              {studyScope === 'topic_quizzes' ? 'Pick Topic Quizzes' : 'Edit Target Pool'}
            </span>
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-[44px] px-6 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold transition-colors whitespace-nowrap shadow-xs"
          >
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
