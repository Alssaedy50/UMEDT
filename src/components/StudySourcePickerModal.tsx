import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Search,
  Check,
  Star,
  Sparkles,
  BookOpen,
  GraduationCap,
  Trash2,
  CheckSquare,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import {
  DictionaryTerm,
  TopicArticle,
  UnifiedQuizQuestion,
  QuizAttemptRecord
} from '../types/lexicon';
import {
  extractQuizCenterMistakeIds,
  getTopicTitleForQuestion,
  resolveTopicMatchedTermScores,
  sortTermsByTopicRelevance
} from '../utils/studyStudioEngine';
import { MobileSafeInput } from './MobileSafeInput';

export type PickerTabKey = 'terms' | 'topic_quizzes';

interface StudySourcePickerModalProps {
  isOpen: boolean;
  initialTab?: PickerTabKey;
  onClose: () => void;
  terms: DictionaryTerm[];
  topics: TopicArticle[];
  topicQuestions: UnifiedQuizQuestion[];
  quizAttempts: QuizAttemptRecord[];
  masterTargetTermIds: string[];
  selectedTopicQuizIds: string[];
  selectedTopicIds: string[];
  onChangeSelectedTopicIds: (ids: string[]) => void;
  onMarkTermKnown: (termId: string) => void;
  onChangeMasterTargetTermIds: (ids: string[]) => void;
  onChangeSelectedTopicQuizIds: (ids: string[]) => void;
  onStartSelectedTopicQuizzes: () => void;
}

const PAGE_SIZE = 60;

export const StudySourcePickerModal: React.FC<StudySourcePickerModalProps> = ({
  isOpen,
  initialTab = 'terms',
  onClose,
  terms,
  topics,
  topicQuestions,
  quizAttempts,
  masterTargetTermIds,
  selectedTopicQuizIds,
  selectedTopicIds,
  onChangeSelectedTopicIds,
  onMarkTermKnown,
  onChangeMasterTargetTermIds,
  onChangeSelectedTopicQuizIds,
  onStartSelectedTopicQuizzes
}) => {
  const [activeTab, setActiveTab] = useState<PickerTabKey>(initialTab);

  // Terms search & filter
  const [termQuery, setTermQuery] = useState('');
  const [termFilter, setTermFilter] = useState<'all' | 'favorites' | 'selected'>('all');
  const [termSpecFilter, setTermSpecFilter] = useState('All');
  const [termLimit, setTermLimit] = useState(PAGE_SIZE);

  // Topic quizzes search & filter
  const [quizQuery, setQuizQuery] = useState('');
  const [quizFilter, setQuizFilter] = useState<'all' | 'mistakes' | 'selected'>('all');
  const [quizTopicFilter, setQuizTopicFilter] = useState('All');
  const [quizLimit, setQuizLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setTermLimit(PAGE_SIZE);
      setQuizLimit(PAGE_SIZE);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, onClose]);

  useEffect(() => {
    setTermLimit(PAGE_SIZE);
  }, [termQuery, termFilter, termSpecFilter]);

  useEffect(() => {
    setQuizLimit(PAGE_SIZE);
  }, [quizQuery, quizFilter, quizTopicFilter]);

  const masterTargetSet = useMemo(() => new Set(masterTargetTermIds), [masterTargetTermIds]);
  const selectedQuizSet = useMemo(() => new Set(selectedTopicQuizIds), [selectedTopicQuizIds]);
  const topicTermScores = useMemo(
    () => resolveTopicMatchedTermScores(topics, terms),
    [topics, terms]
  );

  const selectedTopicScores = useMemo(() => {
    const merged = new Map<string, number>();
    for (const topicId of selectedTopicIds) {
      const scoreMap = topicTermScores.get(topicId);
      if (scoreMap) {
        for (const [termId, score] of scoreMap) {
          const prev = merged.get(termId) ?? 0;
          if (score > prev) merged.set(termId, score);
        }
      }
    }
    return merged;
  }, [selectedTopicIds, topicTermScores]);

  const topicById = useMemo(() => {
    const m = new Map<string, TopicArticle>();
    for (const t of topics) m.set(t.id, t);
    return m;
  }, [topics]);

  const specialties = useMemo(() => {
    const s = new Set<string>();
    for (const t of terms) {
      const label = (t.specialty || t.vocabCategory || t.category || '').trim();
      if (label) s.add(label);
    }
    return ['All', ...Array.from(s).sort()];
  }, [terms]);

  const filteredTerms = useMemo(() => {
    const q = termQuery.trim().toLowerCase();
    const list = terms.filter((t) => {
      if (t.alreadyKnown === true) return false;
      if (selectedTopicIds.length > 0 && !selectedTopicScores.has(t.id)) return false;
      if (termFilter === 'favorites' && !t.favorite) return false;
      if (termFilter === 'selected' && !masterTargetSet.has(t.id)) return false;
      if (termSpecFilter !== 'All') {
        const label = (t.specialty || t.vocabCategory || t.category || '').trim();
        if (label !== termSpecFilter) return false;
      }
      if (q) {
        const hay = `${t.term} ${t.translation} ${t.specialty || ''} ${t.category || ''} ${
          t.umdCode || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    if (selectedTopicIds.length > 0) {
      return sortTermsByTopicRelevance(list, selectedTopicScores, masterTargetTermIds);
    }
    return list;
  }, [
    terms,
    termQuery,
    termFilter,
    termSpecFilter,
    masterTargetSet,
    selectedTopicIds,
    selectedTopicScores,
    masterTargetTermIds
  ]);

  const mistakeQuestionIds = useMemo(
    () => extractQuizCenterMistakeIds(quizAttempts),
    [quizAttempts]
  );

  const topicsWithQuestions = useMemo(() => {
    const ids = new Set<string>();
    for (const q of topicQuestions) {
      if (q.topicId) ids.add(q.topicId);
    }
    return topics.filter((t) => ids.has(t.id));
  }, [topics, topicQuestions]);

  const filteredQuizzes = useMemo(() => {
    const q = quizQuery.trim().toLowerCase();
    return topicQuestions.filter((item) => {
      if (quizFilter === 'selected' && !selectedQuizSet.has(item.id)) return false;
      if (quizFilter === 'mistakes' && !mistakeQuestionIds.has(item.id)) return false;
      if (quizTopicFilter !== 'All' && item.topicId !== quizTopicFilter) return false;
      if (q) {
        const topicTitle = getTopicTitleForQuestion(item, topicById);
        const hay = `${item.questionEn} ${item.questionAr || ''} ${topicTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    topicQuestions,
    quizQuery,
    quizFilter,
    quizTopicFilter,
    selectedQuizSet,
    mistakeQuestionIds,
    topicById
  ]);

  if (!isOpen) return null;

  const toggleTerm = (id: string) => {
    onChangeMasterTargetTermIds(
      masterTargetSet.has(id)
        ? masterTargetTermIds.filter((x) => x !== id)
        : [id, ...masterTargetTermIds]
    );
  };

  const toggleQuiz = (id: string) => {
    onChangeSelectedTopicQuizIds(
      selectedQuizSet.has(id)
        ? selectedTopicQuizIds.filter((x) => x !== id)
        : [...selectedTopicQuizIds, id]
    );
  };

  const addBatch = (current: string[], incoming: string[], setter: (ids: string[]) => void) => {
    const set = new Set(current);
    for (const id of incoming) set.add(id);
    setter(Array.from(set));
  };

  return (
    <div
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Master Target Pool & Topic Quizzes Picker"
      className="fixed inset-0 z-[115] bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[90dvh] sm:h-[84dvh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              Target Pool &amp; Quizzes
            </h3>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              Add terms to your Master Target Pool or pick standalone Topic Quizzes
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 2-Tab Switcher (Sentences integrated into Terms, never standalone) */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-2 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90">
            <button
              type="button"
              onClick={() => setActiveTab('terms')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'terms'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span>Master Target Pool</span>
              {masterTargetTermIds.length > 0 && (
                <span className="font-mono text-[10px] opacity-90">
                  ({masterTargetTermIds.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('topic_quizzes')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'topic_quizzes'
                  ? 'bg-indigo-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>Topic Quizzes</span>
              {selectedTopicQuizIds.length > 0 && (
                <span className="font-mono text-[10px] opacity-90">
                  ({selectedTopicQuizIds.length})
                </span>
              )}
            </button>
          </div>
        </div>

        {/* Scrollable Picker Content */}
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-2.5">
          {/* TAB 1: MASTER TARGET POOL TERMS */}
          {activeTab === 'terms' && (
            <>
              {selectedTopicIds.length > 0 && (
                <div className="flex items-center justify-between gap-2 px-3 py-2 rounded-xl bg-emerald-50 dark:bg-emerald-950/30 border border-emerald-500/25 text-xs">
                  <span className="font-bold text-emerald-800 dark:text-emerald-200 truncate">
                    Filtered to {selectedTopicIds.length} topic{selectedTopicIds.length > 1 ? 's' : ''}
                  </span>
                  <button
                    type="button"
                    onClick={() => onChangeSelectedTopicIds([])}
                    className="font-extrabold text-emerald-700 dark:text-emerald-400 hover:underline shrink-0"
                  >
                    Show All Library
                  </button>
                </div>
              )}
              <div className="sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={termQuery}
                    onValueChange={setTermQuery}
                    placeholder={`Search terms (${terms.length.toLocaleString()})...`}
                    className="w-full min-h-[42px] pl-9 pr-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: 'All' },
                        { key: 'favorites', label: 'Favorites' },
                        { key: 'selected', label: `In Pool (${masterTargetTermIds.length})` }
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setTermFilter(f.key)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                          termFilter === f.key
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {specialties.length > 2 && (
                      <select
                        value={termSpecFilter}
                        onChange={(e) => setTermSpecFilter(e.target.value)}
                        aria-label="Specialty"
                        className="min-h-[30px] px-2 py-0.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[140px]"
                      >
                        {specialties.map((s) => (
                          <option key={s} value={s}>
                            {s === 'All' ? 'All Specialties' : s}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addBatch(
                          masterTargetTermIds,
                          filteredTerms.slice(0, 200).map((t) => t.id),
                          onChangeMasterTargetTermIds
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>Add Visible</span>
                    </button>
                    {masterTargetTermIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeMasterTargetTermIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredTerms.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  No matching terms found.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredTerms.slice(0, termLimit).map((t) => {
                    const checked = masterTargetSet.has(t.id);
                    return (
                      <div
                        key={t.id}
                        className={`w-full rounded-2xl border px-2 py-2 flex items-center gap-2 ${
                          checked
                            ? 'bg-emerald-500/10 border-emerald-500/50'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800'
                        }`}
                      >
                        <button
                          type="button"
                          onClick={() => toggleTerm(t.id)}
                          className="flex-1 min-w-0 text-left py-0.5 flex items-center gap-3"
                          aria-pressed={checked}
                        >
                          <div
                            className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${
                              checked
                                ? 'bg-emerald-600 border-emerald-600 text-white'
                                : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                            }`}
                          >
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span
                                dir="ltr"
                                className="text-xs sm:text-sm font-mono font-extrabold text-slate-900 dark:text-white truncate"
                              >
                                {t.term}
                              </span>
                              {t.favorite && (
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />
                              )}
                            </div>
                            <div
                              dir="auto"
                              className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate mt-0.5"
                            >
                              {t.translation}
                            </div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onMarkTermKnown(t.id);
                            if (masterTargetSet.has(t.id)) {
                              onChangeMasterTargetTermIds(
                                masterTargetTermIds.filter((id) => id !== t.id)
                              );
                            }
                          }}
                          title="Mark as already known"
                          aria-label={`Mark ${t.term} as already known`}
                          className="min-h-[36px] min-w-[36px] rounded-xl border border-emerald-500/30 text-emerald-700 dark:text-emerald-300 flex items-center justify-center shrink-0"
                        >
                          <CheckCircle2 className="w-4 h-4" />
                        </button>
                      </div>
                    );
                  })}

                  {filteredTerms.length > termLimit && (
                    <button
                      type="button"
                      onClick={() => setTermLimit((prev) => prev + PAGE_SIZE)}
                      className="w-full min-h-[40px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                    >
                      Show More ({(filteredTerms.length - termLimit).toLocaleString()} remaining)
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: STANDALONE TOPIC QUIZZES */}
          {activeTab === 'topic_quizzes' && (
            <>
              <div className="sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={quizQuery}
                    onValueChange={setQuizQuery}
                    placeholder={`Search topic questions (${topicQuestions.length})...`}
                    className="w-full min-h-[40px] pl-9 pr-3 py-1.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-indigo-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: 'All' },
                        ...(mistakeQuestionIds.size > 0
                          ? [{ key: 'mistakes' as const, label: `My Mistakes (${mistakeQuestionIds.size})` }]
                          : []),
                        { key: 'selected', label: `Selected (${selectedTopicQuizIds.length})` }
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setQuizFilter(f.key)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                          quizFilter === f.key
                            ? 'bg-indigo-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                    {topicsWithQuestions.length > 0 && (
                      <select
                        value={quizTopicFilter}
                        onChange={(e) => setQuizTopicFilter(e.target.value)}
                        aria-label="Topic"
                        className="min-h-[30px] px-2 py-0.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[160px]"
                      >
                        <option value="All">All Topics</option>
                        {topicsWithQuestions.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.titleEn || t.title || t.titleAr}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addBatch(
                          selectedTopicQuizIds,
                          filteredQuizzes.slice(0, 100).map((q) => q.id),
                          onChangeSelectedTopicQuizIds
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>Select Visible</span>
                    </button>
                    {selectedTopicQuizIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeSelectedTopicQuizIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold"
                      >
                        Clear
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredQuizzes.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  {topicQuestions.length === 0
                    ? 'No questions added in the Topic Quiz Center yet.'
                    : 'No matching questions found.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredQuizzes.slice(0, quizLimit).map((q) => {
                    const checked = selectedQuizSet.has(q.id);
                    const isMistake = mistakeQuestionIds.has(q.id);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => toggleQuiz(q.id)}
                        className={`w-full text-left p-3 rounded-2xl border transition-colors flex items-start gap-3 ${
                          checked
                            ? 'bg-indigo-500/10 border-indigo-500/50'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800 hover:border-indigo-500/40'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-indigo-600 border-indigo-600 text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-center justify-between gap-2 text-[10px] font-bold">
                            <span
                              dir="auto"
                              className="text-indigo-600 dark:text-indigo-400 truncate"
                            >
                              {getTopicTitleForQuestion(q, topicById)}
                            </span>
                            {isMistake && (
                              <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400 shrink-0">
                                <AlertCircle className="w-3 h-3" />
                                <span>Past Mistake</span>
                              </span>
                            )}
                          </div>
                          <p
                            dir="auto"
                            className="text-xs font-bold text-slate-900 dark:text-white text-left line-clamp-2 leading-relaxed"
                          >
                            {q.questionEn}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  {filteredQuizzes.length > quizLimit && (
                    <button
                      type="button"
                      onClick={() => setQuizLimit((prev) => prev + PAGE_SIZE)}
                      className="w-full min-h-[40px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                    >
                      Show More
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <div className="text-[11px] sm:text-xs font-extrabold text-slate-600 dark:text-slate-300 truncate">
              {activeTab === 'terms' ? (
                <span>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    {masterTargetTermIds.length}
                  </span>{' '}
                  in Master Target Pool
                </span>
              ) : (
                <span>
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                    {selectedTopicQuizIds.length}
                  </span>{' '}
                  questions selected
                </span>
              )}
            </div>
            {(activeTab === 'terms' ? masterTargetTermIds.length : selectedTopicQuizIds.length) >
              0 && (
              <button
                type="button"
                onClick={() => {
                  if (activeTab === 'terms') {
                    onChangeMasterTargetTermIds([]);
                  } else {
                    onChangeSelectedTopicQuizIds([]);
                  }
                }}
                title="Clear selection"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          {activeTab === 'terms' ? (
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Check className="w-4 h-4 shrink-0" />
              <span>Done ({masterTargetTermIds.length})</span>
            </button>
          ) : (
            <button
              type="button"
              disabled={selectedTopicQuizIds.length === 0}
              onClick={() => {
                onStartSelectedTopicQuizzes();
                onClose();
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>Start Quiz ({selectedTopicQuizIds.length})</span>
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
