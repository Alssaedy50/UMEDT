import React from 'react';
import {
  ArrowLeft,
  BookOpen,
  ChevronDown,
  GraduationCap,
  History,
  Layers,
  MoreHorizontal,
  Search,
  SlidersHorizontal,
  Star,
  X
} from 'lucide-react';
import { MedicalBlock, MedicalSubject, TopicArticle } from '../../types/lexicon';
import { MobileSafeInput } from '../MobileSafeInput';

export interface TopicsHeaderBarProps {
  filteredTopicsCount: number;
  quizQuestionsCount: number;
  visibleSubjectsCount: number;
  blocksCount: number;
  searchQuery: string;
  onSearchQueryChange: (val: string) => void;
  onlyFavoriteTopics: boolean;
  onToggleOnlyFavorites: () => void;
  favoriteTopicsCount: number;
  showFiltersPanel: boolean;
  onToggleFiltersPanel: () => void;
  activeBlockFilter: string;
  activeSubjectFilter: string;
  selectedBlockLabel: string | null;
  selectedSubjectLabel: string | null;
  showAllTopicsFlat?: boolean;
  onToggleShowAllTopics?: () => void;
  lastReadTopic: TopicArticle | null;
  onOpenQuiz: () => void;
  onOpenToolsHub: () => void;
  onOpenSubjectsBrowser: () => void;
  onOpenBlocksManager: () => void;
  onOpenBlockPicker: () => void;
  onOpenSubjectPicker: () => void;
  onOpenTopic: (topic: TopicArticle) => void;
}

export const TopicsHeaderBar: React.FC<TopicsHeaderBarProps> = React.memo(
  ({
    filteredTopicsCount,
    quizQuestionsCount,
    visibleSubjectsCount,
    blocksCount,
    searchQuery,
    onSearchQueryChange,
    onlyFavoriteTopics,
    onToggleOnlyFavorites,
    favoriteTopicsCount,
    showFiltersPanel,
    onToggleFiltersPanel,
    activeBlockFilter,
    activeSubjectFilter,
    selectedBlockLabel,
    selectedSubjectLabel,
    showAllTopicsFlat = false,
    onToggleShowAllTopics,
    lastReadTopic,
    onOpenQuiz,
    onOpenToolsHub,
    onOpenSubjectsBrowser,
    onOpenBlocksManager,
    onOpenBlockPicker,
    onOpenSubjectPicker,
    onOpenTopic
  }) => {
    const isFilterExpanded =
      showFiltersPanel ||
      activeBlockFilter !== 'ALL' ||
      activeSubjectFilter !== 'ALL';

    const scopeHeading =
      activeSubjectFilter !== 'ALL'
        ? selectedSubjectLabel || 'Subject'
        : activeBlockFilter !== 'ALL'
          ? selectedBlockLabel || 'Block'
          : showAllTopicsFlat
            ? 'All Topics'
            : `${filteredTopicsCount} ${filteredTopicsCount === 1 ? 'Topic' : 'Topics'}`;

    const showInlineCountPill =
      activeSubjectFilter !== 'ALL' ||
      activeBlockFilter !== 'ALL' ||
      showAllTopicsFlat;

    const isAllTopicsActive =
      showAllTopicsFlat &&
      activeBlockFilter === 'ALL' &&
      activeSubjectFilter === 'ALL';

    return (
      <div className="space-y-3">
        {/* Row 1: Contextual Scope Summary + Quiz & Tools */}
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2 min-w-0">
            <h1
              dir="auto"
              className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate"
            >
              {scopeHeading}
            </h1>
            {showInlineCountPill && (
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                {filteredTopicsCount}
              </span>
            )}
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onOpenQuiz}
              className="h-8 px-3 rounded-full bg-white dark:bg-slate-900/90 hover:border-emerald-500/50 border border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              title="Quizzes"
            >
              <GraduationCap className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="tabular-nums">{quizQuestionsCount} Qs</span>
            </button>

            <button
              type="button"
              onClick={onOpenToolsHub}
              className="h-8 w-8 rounded-full bg-white dark:bg-slate-900/90 hover:border-emerald-500/50 border border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors"
              title="More Tools"
              aria-label="More Tools"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Open Full-Width Search + Favorites + Collapsible Filter Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <MobileSafeInput
              type="text"
              dir="auto"
              value={searchQuery}
              onValueChange={onSearchQueryChange}
              placeholder="Search topics or terms..."
              className="w-full h-11 pl-10 pr-9 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800/80 text-xs sm:text-sm focus:outline-none focus:border-emerald-500/70 transition-colors"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => onSearchQueryChange('')}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={onToggleOnlyFavorites}
            className={`h-11 px-3 rounded-2xl border text-xs font-extrabold flex items-center gap-1.5 shrink-0 transition-colors ${
              onlyFavoriteTopics
                ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300'
                : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
            title="Favorites"
          >
            <Star
              className={`w-3.5 h-3.5 ${
                onlyFavoriteTopics ? 'fill-amber-400 text-amber-400' : 'text-slate-400'
              }`}
            />
            <span className="tabular-nums">{favoriteTopicsCount}</span>
          </button>

          <button
            type="button"
            onClick={onToggleFiltersPanel}
            className={`h-11 w-11 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
              isFilterExpanded
                ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-slate-300 dark:hover:border-slate-700'
            }`}
            title="Filter by Block & Subject"
            aria-label="Filter by Block & Subject"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Row 3: Unified Lightweight Hierarchy Pill Strip */}
        <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
          <button
            type="button"
            onClick={onOpenBlocksManager}
            className="h-8 px-3 rounded-full bg-white dark:bg-slate-900/90 hover:border-emerald-500/45 border border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title="Blocks & Subjects"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Blocks</span>
            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
              {blocksCount}
            </span>
          </button>

          <button
            type="button"
            onClick={onOpenSubjectsBrowser}
            className="h-8 px-3 rounded-full bg-white dark:bg-slate-900/90 hover:border-emerald-500/45 border border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200 text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 transition-colors"
            title="المواد والمواضيع"
          >
            <BookOpen className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span>Subjects</span>
            <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
              {visibleSubjectsCount}
            </span>
          </button>

          {onToggleShowAllTopics && (filteredTopicsCount > 0 || isAllTopicsActive) && (
            <button
              type="button"
              onClick={onToggleShowAllTopics}
              aria-pressed={isAllTopicsActive}
              className={`h-8 px-3 rounded-full border text-xs font-bold inline-flex items-center gap-1.5 whitespace-nowrap shrink-0 ml-auto transition-colors ${
                isAllTopicsActive
                  ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900/90 hover:border-emerald-500/45 border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span>All</span>
              <span className="font-mono text-[11px] text-emerald-700 dark:text-emerald-300 tabular-nums">
                {filteredTopicsCount}
              </span>
            </button>
          )}
        </div>

        {/* Row 4: Collapsible Block & Subject Pickers */}
        {isFilterExpanded && (
          <div className="grid grid-cols-2 gap-2 pt-0.5">
            <button
              type="button"
              onClick={onOpenBlockPicker}
              className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-1.5 text-left transition-colors min-w-0 ${
                activeBlockFilter !== 'ALL'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">
                {activeBlockFilter === 'ALL' ? (
                  `Block: All (${blocksCount})`
                ) : (
                  <span dir="auto">{selectedBlockLabel || 'Selected Block'}</span>
                )}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            </button>

            <button
              type="button"
              onClick={onOpenSubjectPicker}
              className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-1.5 text-left transition-colors min-w-0 ${
                activeSubjectFilter !== 'ALL'
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                  : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-700 dark:text-slate-200'
              }`}
            >
              <span className="min-w-0 flex-1 truncate">
                {activeSubjectFilter === 'ALL' ? (
                  `Subject: All (${visibleSubjectsCount})`
                ) : (
                  <span dir="auto">{selectedSubjectLabel || 'Selected Subject'}</span>
                )}
              </span>
              <ChevronDown className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            </button>
          </div>
        )}

        {/* Sleek Accent-Edge Recent Topic Resume Banner */}
        {lastReadTopic &&
          !searchQuery &&
          activeBlockFilter === 'ALL' &&
          activeSubjectFilter === 'ALL' &&
          !onlyFavoriteTopics && (
            <button
              type="button"
              onClick={() => onOpenTopic(lastReadTopic)}
              className="w-full px-4 py-2.5 rounded-2xl bg-emerald-500/[0.08] hover:bg-emerald-500/[0.13] border-s-2 border-emerald-500/80 flex items-center justify-between gap-3 text-start transition-colors"
            >
              <div className="min-w-0 flex-1 space-y-0.5">
                <div className="flex items-center gap-1.5 text-[10px] font-extrabold uppercase tracking-wider text-emerald-700 dark:text-emerald-300">
                  <History className="w-3 h-3 shrink-0" />
                  <span>Continue</span>
                </div>
                <div
                  dir="auto"
                  className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug truncate text-start"
                >
                  {lastReadTopic.titleEn || lastReadTopic.titleAr || lastReadTopic.title}
                </div>
              </div>
              <ArrowLeft className="w-4 h-4 text-emerald-600 dark:text-emerald-400 rotate-180 shrink-0" />
            </button>
          )}
      </div>
    );
  }
);

TopicsHeaderBar.displayName = 'TopicsHeaderBar';
