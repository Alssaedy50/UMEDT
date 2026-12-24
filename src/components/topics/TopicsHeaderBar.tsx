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

    return (
      <>
        <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
          {/* Row 1: Title + Count Badge + Quiz & Tools */}
          <div className="flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Topics
              </h1>
              <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
                {filteredTopicsCount}
              </span>
            </div>

            <div className="flex items-center gap-1.5 shrink-0">
              <button
                type="button"
                onClick={onOpenQuiz}
                className="h-8 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
                title="Quizzes"
              >
                <GraduationCap className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span className="tabular-nums">{quizQuestionsCount} Qs</span>
              </button>

              <button
                type="button"
                onClick={onOpenToolsHub}
                className="h-8 w-8 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors"
                title="More Tools"
                aria-label="More Tools"
              >
                <MoreHorizontal className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Row 2: Quick Navigation Row */}
          <div className="grid grid-cols-2 gap-1.5">
            <button
              type="button"
              onClick={onOpenSubjectsBrowser}
              className="h-9 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              title="المواد والمواضيع"
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">Subjects ({visibleSubjectsCount})</span>
            </button>

            <button
              type="button"
              onClick={onOpenBlocksManager}
              className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              title="Blocks & Subjects"
            >
              <Layers className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="truncate">Blocks ({blocksCount})</span>
            </button>
          </div>

          {/* Row 3: Search + Favorites + Collapsible Filter Toggle */}
          <div className="flex items-center gap-2">
            <div className="relative flex-1 min-w-0">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <MobileSafeInput
                type="text"
                dir="auto"
                value={searchQuery}
                onValueChange={onSearchQueryChange}
                placeholder="Search topics or terms..."
                className="w-full h-10 pl-9 pr-9 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:border-emerald-500"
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
              className={`h-10 px-2.5 rounded-xl border text-xs font-extrabold flex items-center gap-1 shrink-0 transition-colors ${
                onlyFavoriteTopics
                  ? 'bg-amber-500/15 border-amber-500/50 text-amber-700 dark:text-amber-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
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
              className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
                isFilterExpanded
                  ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                  : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
              }`}
              title="Filter by Block & Subject"
              aria-label="Filter by Block & Subject"
            >
              <SlidersHorizontal className="w-4 h-4" />
            </button>
          </div>

          {/* Row 4: Collapsible Block & Subject Pickers */}
          {isFilterExpanded && (
            <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
              <button
                type="button"
                onClick={onOpenBlockPicker}
                className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-1.5 text-left transition-colors min-w-0 ${
                  activeBlockFilter !== 'ALL'
                    ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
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
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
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
        </div>

        {/* Compact 1-Line Recent Topic Resume Bar */}
        {lastReadTopic &&
          !searchQuery &&
          activeBlockFilter === 'ALL' &&
          activeSubjectFilter === 'ALL' &&
          !onlyFavoriteTopics && (
            <button
              type="button"
              onClick={() => onOpenTopic(lastReadTopic)}
              className="w-full px-3.5 py-2 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-between gap-2 text-xs transition-colors"
            >
              <div className="flex items-center gap-2 min-w-0">
                <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
                  Continue:
                </span>
                <span
                  dir="auto"
                  className="font-extrabold text-slate-900 dark:text-white leading-snug break-words text-left"
                >
                  {lastReadTopic.titleEn || lastReadTopic.titleAr || lastReadTopic.title}
                </span>
              </div>
              <ArrowLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 rotate-180 shrink-0" />
            </button>
          )}
      </>
    );
  }
);

TopicsHeaderBar.displayName = 'TopicsHeaderBar';
