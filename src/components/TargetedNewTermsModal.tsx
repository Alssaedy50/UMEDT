import React, { useEffect, useMemo, useState } from 'react';
import {
  X,
  Volume2,
  BookOpen,
  CheckCheck,
  Download,
  Share2,
  Image as ImageIcon,
  ListChecks,
  Search,
  Play,
  Loader2,
  Check,
  Sparkles,
  Trash2
} from 'lucide-react';
import { DictionaryTerm, VocabularyCategory } from '../types/lexicon';
import {
  ContextSentenceMatch,
  resolveContextSentenceForTerm,
  resolveTermVocabCategory,
  VOCABULARY_CATEGORIES
} from '../utils/studyStudioEngine';
import {
  STUDY_SHEET_THEMES,
  STUDY_SHEET_LAYOUTS,
  StudySheetThemeId,
  StudySheetLayoutId,
  RenderedStudySheetResult,
  renderTargetedTermsStudySheet,
  downloadStudySheetImage,
  shareStudySheetImage
} from '../utils/studySheetImageExporter';
import { MobileSafeInput } from './MobileSafeInput';

export type TargetedTermsModalTab = 'list' | 'export';
type TargetedSourceKey = 'today' | 'master' | 'session';

interface TargetedNewTermsModalProps {
  isOpen: boolean;
  initialTab: TargetedTermsModalTab;
  onClose: () => void;
  todayTargetTerms: DictionaryTerm[];
  masterTargetTerms: DictionaryTerm[];
  sessionTerms: DictionaryTerm[];
  contextSentenceByTermId?: Map<string, ContextSentenceMatch>;
  cycleDayIndex: number;
  dailyNewTarget: number;
  isReviewOnlyDay: boolean;
  activeFocusLabel?: string;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  onOpenTermDetail: (termId: string) => void;
  onMarkTermKnown?: (termId: string) => void;
  onRemoveFromMasterList?: (termId: string) => void;
  onClearMasterList?: () => void;
  onOpenDictionary?: () => void;
  onPracticeTerms: (terms: DictionaryTerm[]) => void;
  showToast?: (message: string, type?: string) => void;
}

const CATEGORY_TEXT_COLORS: Record<VocabularyCategory, string> = {
  Medical: 'text-emerald-700 dark:text-emerald-400',
  General: 'text-blue-700 dark:text-blue-400'
};

export const TargetedNewTermsModal: React.FC<TargetedNewTermsModalProps> = ({
  isOpen,
  initialTab,
  onClose,
  todayTargetTerms,
  masterTargetTerms,
  sessionTerms,
  contextSentenceByTermId,
  cycleDayIndex,
  dailyNewTarget,
  isReviewOnlyDay,
  activeFocusLabel,
  onTriggerTTS,
  onOpenTermDetail,
  onMarkTermKnown,
  onRemoveFromMasterList,
  onClearMasterList,
  onOpenDictionary,
  onPracticeTerms,
  showToast
}) => {
  const [activeTab, setActiveTab] = useState<TargetedTermsModalTab>(initialTab);
  const [sourceKey, setSourceKey] = useState<TargetedSourceKey>('today');
  const [searchQuery, setSearchQuery] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<'ALL' | VocabularyCategory>('ALL');

  // High-res image export configuration
  const [theme, setTheme] = useState<StudySheetThemeId>('editorial-ivory');
  const [layout, setLayout] = useState<StudySheetLayoutId>('editorial-2col');
  const [includePhonetic, setIncludePhonetic] = useState(true);
  const [includeCategory, setIncludeCategory] = useState(true);
  const [includeDefinition, setIncludeDefinition] = useState(false);
  const [customTitle, setCustomTitle] = useState('');

  const [renderedSheet, setRenderedSheet] = useState<RenderedStudySheetResult | null>(null);
  const [isRendering, setIsRendering] = useState(false);
  const [renderError, setRenderError] = useState<string | null>(null);
  const [isDownloading, setIsDownloading] = useState(false);
  const [isSharing, setIsSharing] = useState(false);

  // Sync initial tab & smart default source whenever modal opens
  useEffect(() => {
    if (!isOpen) return;
    setActiveTab(initialTab);
    setCategoryFilter('ALL');
    setSearchQuery('');
    if (todayTargetTerms.length > 0) {
      setSourceKey('today');
    } else if (masterTargetTerms.length > 0) {
      setSourceKey('master');
    } else if (sessionTerms.length > 0) {
      setSourceKey('session');
    } else {
      setSourceKey('today');
    }
  }, [isOpen, initialTab, todayTargetTerms.length, masterTargetTerms.length, sessionTerms.length]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        onClose();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  const activeSourceTerms = useMemo(() => {
    if (sourceKey === 'today') return todayTargetTerms;
    if (sourceKey === 'master') return masterTargetTerms;
    return sessionTerms;
  }, [sourceKey, todayTargetTerms, masterTargetTerms, sessionTerms]);

  const categoryCounts = useMemo(() => {
    const counts: Record<VocabularyCategory, number> = {
      Medical: 0,
      General: 0
    };
    for (const term of activeSourceTerms) {
      const cat = resolveTermVocabCategory(term);
      counts[cat] = (counts[cat] || 0) + 1;
    }
    return counts;
  }, [activeSourceTerms]);

  const filteredTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return activeSourceTerms.filter((t) => {
      if (categoryFilter !== 'ALL' && resolveTermVocabCategory(t) !== categoryFilter) {
        return false;
      }
      if (!q) return true;
      return (
        t.term.toLowerCase().includes(q) ||
        t.translation.toLowerCase().includes(q) ||
        (t.phonetic && t.phonetic.toLowerCase().includes(q)) ||
        (t.specialty && t.specialty.toLowerCase().includes(q))
      );
    });
  }, [activeSourceTerms, categoryFilter, searchQuery]);

  const exportTerms = useMemo(() => {
    if (categoryFilter === 'ALL') return activeSourceTerms;
    return activeSourceTerms.filter((t) => resolveTermVocabCategory(t) === categoryFilter);
  }, [activeSourceTerms, categoryFilter]);

  const defaultSheetTitle = useMemo(() => {
    if (sourceKey === 'master') return 'Master Target Vocabulary';
    if (sourceKey === 'session') return 'Active Study Session';
    return categoryFilter === 'ALL'
      ? 'Daily Target Terms'
      : `Daily ${categoryFilter} Terms`;
  }, [sourceKey, categoryFilter]);

  useEffect(() => {
    if (!isOpen || activeTab !== 'export') return;
    if (exportTerms.length === 0) {
      setRenderedSheet(null);
      setRenderError(null);
      setIsRendering(false);
      return;
    }

    let cancelled = false;
    setIsRendering(true);
    setRenderError(null);

    const timer = window.setTimeout(() => {
      void renderTargetedTermsStudySheet({
        terms: exportTerms,
        title: customTitle.trim() || defaultSheetTitle,
        subtitle:
          activeFocusLabel && activeFocusLabel !== 'All Library'
            ? activeFocusLabel
            : undefined,
        cycleDayIndex,
        dailyNewTarget,
        theme,
        layout,
        includePhonetic,
        includeCategory,
        includeDefinition
      })
        .then((res) => {
          if (!cancelled) {
            setRenderedSheet(res);
            setIsRendering(false);
          }
        })
        .catch((err) => {
          if (!cancelled) {
            setRenderError(
              err instanceof Error ? err.message : 'Unable to generate study sheet image.'
            );
            setIsRendering(false);
          }
        });
    }, 90);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [
    isOpen,
    activeTab,
    exportTerms,
    customTitle,
    defaultSheetTitle,
    activeFocusLabel,
    cycleDayIndex,
    dailyNewTarget,
    theme,
    layout,
    includePhonetic,
    includeCategory,
    includeDefinition
  ]);

  if (!isOpen) return null;

  const handleDownloadPng = async () => {
    if (!renderedSheet || isDownloading) return;
    setIsDownloading(true);
    try {
      const prefix =
        sourceKey === 'today'
          ? 'umed-target-terms'
          : sourceKey === 'master'
          ? 'umed-master-pool'
          : 'umed-session-terms';
      const result = await downloadStudySheetImage(renderedSheet, prefix);
      if (result.ok) {
        showToast?.(
          `Saved high-res study sheet (${renderedSheet.widthPx}×${renderedSheet.heightPx}px)`,
          'success'
        );
      } else {
        showToast?.(result.message || 'Could not save study sheet image.', 'error');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Failed to export image.', 'error');
    } finally {
      setIsDownloading(false);
    }
  };

  const handleSharePng = async () => {
    if (!renderedSheet || isSharing) return;
    setIsSharing(true);
    try {
      const result = await shareStudySheetImage(renderedSheet, 'umed-target-terms');
      if (result.ok) {
        showToast?.('Study sheet ready to share.', 'success');
      } else {
        showToast?.(result.message || 'Share cancelled or unavailable.', 'info');
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : 'Could not share study sheet image.', 'error');
    } finally {
      setIsSharing(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[120] bg-slate-950/65 backdrop-blur-xs flex items-end sm:items-center justify-center sm:p-4"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Master Target List & High-Resolution Image Studio"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-5xl h-[92dvh] sm:h-[88dvh] bg-white dark:bg-slate-900 rounded-t-3xl sm:rounded-3xl border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header Bar */}
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200/80 dark:border-slate-800 space-y-2.5 shrink-0 bg-white dark:bg-slate-900">
          <div className="flex items-center justify-between gap-2">
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
                Target List &amp; Study Sheet
              </h2>
              <p className="text-[11px] font-medium text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                Day {cycleDayIndex}/7 · Today {todayTargetTerms.length}/{dailyNewTarget} · Master Pool{' '}
                {masterTargetTerms.length}
              </p>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label="Close targeted terms modal"
              className="min-h-[38px] min-w-[38px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 shrink-0 transition-colors"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
            <button
              type="button"
              onClick={() => setActiveTab('list')}
              className={`min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'list'
                  ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ListChecks className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span>Term List</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              className={`min-h-[36px] px-2.5 py-1 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors whitespace-nowrap ${
                activeTab === 'export'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ImageIcon className="w-3.5 h-3.5 shrink-0" />
              <span>HD Image</span>
            </button>
          </div>
        </div>

        {/* Source Switcher */}
        <div className="px-4 sm:px-6 py-2 border-b border-slate-100 dark:border-slate-800/80 bg-slate-50/70 dark:bg-slate-950/50 shrink-0 space-y-1.5">
          <div className={`grid gap-1.5 ${sessionTerms.length > 0 ? 'grid-cols-3' : 'grid-cols-2'}`}>
            <button
              type="button"
              onClick={() => setSourceKey('today')}
              className={`min-h-[34px] px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors tabular-nums truncate ${
                sourceKey === 'today'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Today&apos;s Batch ({todayTargetTerms.length})
            </button>
            <button
              type="button"
              onClick={() => setSourceKey('master')}
              className={`min-h-[34px] px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors tabular-nums truncate ${
                sourceKey === 'master'
                  ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                  : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
              }`}
            >
              Master List ({masterTargetTerms.length})
            </button>
            {sessionTerms.length > 0 && (
              <button
                type="button"
                onClick={() => setSourceKey('session')}
                className={`min-h-[34px] px-2 py-1 rounded-xl text-[11px] font-extrabold transition-colors tabular-nums truncate ${
                  sourceKey === 'session'
                    ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                    : 'bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                }`}
              >
                Session ({sessionTerms.length})
              </button>
            )}
          </div>

          {isReviewOnlyDay && sourceKey === 'today' && (
            <div className="text-[11px] font-bold text-indigo-700 dark:text-indigo-300">
              Day 7 is review-only · Switch to Master List to view saved targets
            </div>
          )}
        </div>

        {/* TAB 1: TARGETED TERMS LIST VIEWER */}
        {activeTab === 'list' ? (
          <div className="flex-1 min-h-0 flex flex-col">
            <div className="flex-1 min-h-0 overflow-y-auto px-4 sm:px-6 py-3 space-y-2">
              <div className="flex flex-col sm:flex-row sm:items-center gap-2 pb-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={searchQuery}
                    onValueChange={setSearchQuery}
                    placeholder="Filter terms..."
                    className="w-full min-h-[38px] pl-9 pr-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs font-medium text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex items-center justify-between gap-2">
                  {VOCABULARY_CATEGORIES.filter((cat) => categoryCounts[cat] > 0).length > 1 && (
                    <div className="flex items-center gap-1 overflow-x-auto pb-0.5 sm:pb-0">
                      <button
                        type="button"
                        onClick={() => setCategoryFilter('ALL')}
                        className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-colors tabular-nums ${
                          categoryFilter === 'ALL'
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        All ({activeSourceTerms.length})
                      </button>
                      {VOCABULARY_CATEGORIES.map((cat) => {
                        const count = categoryCounts[cat];
                        if (count === 0) return null;
                        return (
                          <button
                            key={cat}
                            type="button"
                            onClick={() => setCategoryFilter(cat)}
                            className={`min-h-[32px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold whitespace-nowrap transition-colors tabular-nums ${
                              categoryFilter === cat
                                ? 'bg-emerald-600 text-white'
                                : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {cat} ({count})
                          </button>
                        );
                      })}
                    </div>
                  )}

                  {sourceKey === 'master' && masterTargetTerms.length > 0 && onClearMasterList && (
                    <button
                      type="button"
                      onClick={() => {
                        onClearMasterList();
                        showToast?.('Cleared Master Target List.', 'info');
                      }}
                      className="min-h-[32px] px-2.5 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold whitespace-nowrap shrink-0"
                    >
                      Clear Pool
                    </button>
                  )}
                </div>
              </div>

              <div className="divide-y divide-slate-100 dark:divide-slate-800/80">
                {filteredTerms.length === 0 ? (
                  <div className="py-16 text-center space-y-3 max-w-md mx-auto">
                    <div className="w-12 h-12 mx-auto rounded-2xl bg-slate-100 dark:bg-slate-800 text-slate-400 flex items-center justify-center">
                      <Sparkles className="w-6 h-6" />
                    </div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      {activeSourceTerms.length === 0
                        ? isReviewOnlyDay && sourceKey === 'today'
                          ? 'Day 7 is dedicated to active review'
                          : 'Your Master Target List is empty'
                        : 'No terms match your filter'}
                    </h3>
                    <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
                      {activeSourceTerms.length === 0
                        ? 'Add terms from the built-in Dictionary, Topics, or Screen Cards to build your Master Target List.'
                        : 'Try clearing the search query or selecting another category.'}
                    </p>
                    {activeSourceTerms.length === 0 && onOpenDictionary && (
                      <div className="pt-2">
                        <button
                          type="button"
                          onClick={() => {
                            onClose();
                            onOpenDictionary();
                          }}
                          className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5 shadow-xs transition-colors"
                        >
                          <Search className="w-3.5 h-3.5 shrink-0" />
                          <span>Browse Dictionary</span>
                        </button>
                      </div>
                    )}
                  </div>
                ) : (
                  filteredTerms.map((term, idx) => {
                    const category = resolveTermVocabCategory(term);
                    const ctxSent = resolveContextSentenceForTerm(term, contextSentenceByTermId);
                    const briefDef = term.definitionAr?.trim() || term.definitionEn?.trim() || '';
                    return (
                      <div
                        key={term.id}
                        className="py-3.5 flex flex-col sm:flex-row sm:items-center gap-2.5 sm:gap-4 group"
                      >
                        {/* Index + English Term & Metadata */}
                        <div className="flex items-start gap-3 sm:w-[44%] min-w-0">
                          <span className="text-xs font-mono font-bold tabular-nums text-slate-400 dark:text-slate-500 pt-0.5 w-6 shrink-0">
                            {String(idx + 1).padStart(2, '0')}
                          </span>
                          <div className="min-w-0 flex-1">
                            <div
                              dir="ltr"
                              className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white break-words"
                            >
                              {term.term}
                            </div>
                            <div className="mt-0.5 flex flex-wrap items-center gap-x-2 gap-y-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              <span className={CATEGORY_TEXT_COLORS[category]}>{category}</span>
                              {term.phonetic && (
                                <>
                                  <span aria-hidden="true" className="text-slate-300 dark:text-slate-600">
                                    ·
                                  </span>
                                  <span dir="ltr" className="font-mono text-slate-500 dark:text-slate-400">
                                    {term.phonetic}
                                  </span>
                                </>
                              )}
                            </div>
                          </div>
                        </div>

                        {/* Translation + Context Sentence or Brief Def */}
                        <div className="flex-1 min-w-0 pl-9 sm:pl-0">
                          <div
                            dir="auto"
                            className="text-sm sm:text-base font-extrabold text-emerald-700 dark:text-emerald-400 break-words"
                          >
                            {term.translation}
                          </div>
                          {ctxSent ? (
                            <p
                              dir="ltr"
                              className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5"
                            >
                              {ctxSent.en}
                            </p>
                          ) : briefDef ? (
                            <p
                              dir="auto"
                              className="text-xs text-slate-500 dark:text-slate-400 line-clamp-1 mt-0.5"
                            >
                              {briefDef}
                            </p>
                          ) : null}
                        </div>

                        {/* Row Quick Actions */}
                        <div className="flex items-center gap-1 pl-9 sm:pl-0 shrink-0">
                          <button
                            type="button"
                            onClick={() => onTriggerTTS(term.term, `target-tts-${term.id}`, 'en-US')}
                            title="Pronounce term"
                            aria-label={`Pronounce ${term.term}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-600 dark:text-slate-300 hover:text-emerald-600 dark:hover:text-emerald-400 transition-colors"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              onClose();
                              onOpenTermDetail(term.id);
                            }}
                            title="Open term details"
                            aria-label={`Open details for ${term.term}`}
                            className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 transition-colors"
                          >
                            <BookOpen className="w-4 h-4" />
                          </button>
                          {onMarkTermKnown && (
                            <button
                              type="button"
                              onClick={() => {
                                onMarkTermKnown(term.id);
                                showToast?.(`Marked "${term.term}" as already known.`, 'success');
                              }}
                              title="Mark as already known"
                              aria-label={`Mark ${term.term} as already known`}
                              className="min-h-[36px] px-2.5 flex items-center gap-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-600 hover:text-white text-slate-700 dark:text-slate-200 text-[11px] font-extrabold transition-colors whitespace-nowrap"
                            >
                              <CheckCheck className="w-3.5 h-3.5 shrink-0" />
                              <span>Know</span>
                            </button>
                          )}
                          {onRemoveFromMasterList && (
                            <button
                              type="button"
                              onClick={() => {
                                onRemoveFromMasterList(term.id);
                                showToast?.(`Removed "${term.term}" from Master Target List.`, 'info');
                              }}
                              title="Remove from Master Target List"
                              aria-label={`Remove ${term.term} from Master Target List`}
                              className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-rose-500/15 text-slate-400 hover:text-rose-600 dark:hover:text-rose-400 transition-colors"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            </div>

            {/* Bottom Action Bar */}
            <div className="px-4 sm:px-6 py-3 border-t border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 grid grid-cols-2 gap-2 shrink-0">
              <button
                type="button"
                disabled={filteredTerms.length === 0}
                onClick={() => {
                  onPracticeTerms(filteredTerms);
                  onClose();
                }}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 text-slate-900 dark:text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
              >
                <Play className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                <span>Practice ({filteredTerms.length})</span>
              </button>
              <button
                type="button"
                disabled={activeSourceTerms.length === 0}
                onClick={() => setActiveTab('export')}
                className="min-h-[44px] px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:bg-slate-200 dark:disabled:bg-slate-800 disabled:text-slate-400 dark:disabled:text-slate-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 whitespace-nowrap shadow-xs transition-colors"
              >
                <ImageIcon className="w-4 h-4 shrink-0" />
                <span>HD Image</span>
              </button>
            </div>
          </div>
        ) : (
          /* TAB 2: HIGH-RESOLUTION STUDY POSTER STUDIO */
          <div className="flex-1 min-h-0 grid grid-cols-1 lg:grid-cols-[330px_1fr] overflow-y-auto lg:overflow-hidden">
            {/* Left Configuration Panel */}
            <div className="p-4 sm:p-5 border-b lg:border-b-0 lg:border-r border-slate-200/80 dark:border-slate-800 lg:overflow-y-auto space-y-5 bg-white dark:bg-slate-900">
              <div className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Poster Theme
                </div>
                <div className="grid grid-cols-2 gap-2">
                  {(Object.keys(STUDY_SHEET_THEMES) as StudySheetThemeId[]).map((id) => {
                    const palette = STUDY_SHEET_THEMES[id];
                    const selected = theme === id;
                    return (
                      <button
                        key={id}
                        type="button"
                        onClick={() => setTheme(id)}
                        className={`p-2.5 rounded-2xl border text-left transition-all flex items-center gap-2.5 ${
                          selected
                            ? 'border-emerald-600 ring-1 ring-emerald-600/30 bg-emerald-50/40 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <span
                          className="w-7 h-7 rounded-lg border border-black/10 shrink-0 relative overflow-hidden"
                          style={{ backgroundColor: palette.swatchBg }}
                        >
                          <span
                            className="absolute inset-x-0 top-0 h-1.5"
                            style={{ backgroundColor: palette.swatchAccent }}
                          />
                        </span>
                        <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100 leading-tight">
                          {palette.label}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Page Layout
                </div>
                <div className="space-y-1.5">
                  {STUDY_SHEET_LAYOUTS.map((opt) => {
                    const selected = layout === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        onClick={() => setLayout(opt.id)}
                        className={`w-full px-3 py-2.5 rounded-xl border text-left transition-colors flex items-center justify-between gap-2 ${
                          selected
                            ? 'border-emerald-600 bg-emerald-50/50 dark:bg-emerald-950/30'
                            : 'border-slate-200 dark:border-slate-800 hover:border-slate-300 dark:hover:border-slate-700'
                        }`}
                      >
                        <div>
                          <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                            {opt.label}
                          </div>
                          <div className="text-[11px] text-slate-500 dark:text-slate-400">
                            {opt.description}
                          </div>
                        </div>
                        {selected && (
                          <Check className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Category Filter
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button
                    type="button"
                    onClick={() => setCategoryFilter('ALL')}
                    className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold tabular-nums ${
                      categoryFilter === 'ALL'
                        ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                        : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                    }`}
                  >
                    All ({activeSourceTerms.length})
                  </button>
                  {VOCABULARY_CATEGORIES.map((cat) => {
                    const count = categoryCounts[cat];
                    if (count === 0) return null;
                    return (
                      <button
                        key={cat}
                        type="button"
                        onClick={() => setCategoryFilter(cat)}
                        className={`min-h-[34px] px-2.5 py-1 rounded-xl text-[11px] font-extrabold tabular-nums ${
                          categoryFilter === cat
                            ? 'bg-slate-900 dark:bg-white text-white dark:text-slate-900'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {cat} ({count})
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="space-y-2">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400">
                  Content Details
                </div>
                <div className="space-y-1.5">
                  {(
                    [
                      {
                        label: 'Show Phonetic IPA',
                        checked: includePhonetic,
                        onChange: setIncludePhonetic
                      },
                      {
                        label: 'Show Category Labels',
                        checked: includeCategory,
                        onChange: setIncludeCategory
                      },
                      {
                        label: 'Include Brief Definitions',
                        checked: includeDefinition,
                        onChange: setIncludeDefinition
                      }
                    ] as const
                  ).map((item) => (
                    <label
                      key={item.label}
                      className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 cursor-pointer"
                    >
                      <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                        {item.label}
                      </span>
                      <input
                        type="checkbox"
                        checked={item.checked}
                        onChange={(e) => item.onChange(e.target.checked)}
                        className="w-4 h-4 accent-emerald-600 rounded"
                      />
                    </label>
                  ))}
                </div>
              </div>

              <div className="space-y-1.5">
                <label className="text-[11px] font-extrabold uppercase tracking-wider text-slate-500 dark:text-slate-400 block">
                  Custom Sheet Title (Optional)
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={customTitle}
                  onValueChange={setCustomTitle}
                  placeholder={defaultSheetTitle}
                  className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                />
              </div>

              <div className="space-y-2 pt-1">
                <button
                  type="button"
                  disabled={!renderedSheet || isRendering || isDownloading}
                  onClick={handleDownloadPng}
                  className="w-full min-h-[46px] px-4 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-sm font-extrabold flex items-center justify-center gap-2 shadow-sm transition-colors"
                >
                  {isDownloading ? (
                    <Loader2 className="w-4 h-4 animate-spin" />
                  ) : (
                    <Download className="w-4 h-4" />
                  )}
                  <span>{isDownloading ? 'Saving PNG...' : 'Download High-Res PNG'}</span>
                </button>
                <button
                  type="button"
                  disabled={!renderedSheet || isRendering || isSharing}
                  onClick={handleSharePng}
                  className="w-full min-h-[42px] px-4 py-2 rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 disabled:opacity-45 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-2 transition-colors"
                >
                  {isSharing ? (
                    <Loader2 className="w-3.5 h-3.5 animate-spin" />
                  ) : (
                    <Share2 className="w-3.5 h-3.5" />
                  )}
                  <span>{isSharing ? 'Preparing Share...' : 'Share Image'}</span>
                </button>
              </div>
            </div>

            {/* Right Live High-Res Preview Canvas */}
            <div className="p-4 sm:p-6 bg-slate-100/80 dark:bg-slate-950/90 lg:overflow-y-auto flex flex-col items-center gap-3">
              <div className="w-full max-w-[680px] flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400 tabular-nums">
                <span>
                  {renderedSheet
                    ? `${renderedSheet.widthPx} × ${renderedSheet.heightPx} px · PNG · ${renderedSheet.termCount} terms`
                    : `${exportTerms.length} terms selected`}
                </span>
                <span>Android-Safe Crisp PNG</span>
              </div>

              {exportTerms.length === 0 ? (
                <div className="my-auto py-16 text-center space-y-3 max-w-sm">
                  <ImageIcon className="w-10 h-10 mx-auto text-slate-400" />
                  <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    No terms available to render
                  </h3>
                  <p className="text-xs text-slate-500 dark:text-slate-400">
                    Choose Master List or Active Session above to generate a high-resolution study sheet.
                  </p>
                </div>
              ) : renderError ? (
                <div className="my-auto p-4 rounded-2xl bg-rose-50 dark:bg-rose-950/40 border border-rose-200 dark:border-rose-800 text-xs font-bold text-rose-700 dark:text-rose-300">
                  {renderError}
                </div>
              ) : (
                <div className="relative w-full max-w-[680px]">
                  {renderedSheet && (
                    <img
                      src={renderedSheet.dataUrl}
                      alt={`High-resolution study sheet preview with ${renderedSheet.termCount} targeted terms`}
                      referrerPolicy="no-referrer"
                      className={`w-full h-auto rounded-2xl border border-slate-200/90 dark:border-slate-800 shadow-xl transition-opacity duration-200 ${
                        isRendering ? 'opacity-60' : 'opacity-100'
                      }`}
                    />
                  )}
                  {isRendering && (
                    <div className="absolute inset-0 min-h-[280px] flex items-center justify-center">
                      <div className="px-4 py-2.5 rounded-2xl bg-slate-900/85 text-white text-xs font-extrabold flex items-center gap-2 shadow-lg">
                        <Loader2 className="w-4 h-4 animate-spin text-emerald-400" />
                        <span>Rendering HD Sheet...</span>
                      </div>
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
};
