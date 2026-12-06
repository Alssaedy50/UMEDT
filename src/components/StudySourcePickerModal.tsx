import React, { useMemo, useState, useEffect } from 'react';
import {
  X,
  Search,
  Check,
  Star,
  Sparkles,
  BookOpen,
  MessageSquareQuote,
  GraduationCap,
  Trash2,
  CheckSquare,
  Link2,
  AlertCircle,
  CheckCircle2
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  UnifiedQuizQuestion,
  QuizAttemptRecord
} from '../types/lexicon';
import {
  findSmartMatchedTopicQuestions,
  extractQuizCenterMistakeIds,
  getTopicTitleForQuestion
} from '../utils/studyStudioEngine';
import { MobileSafeInput } from './MobileSafeInput';
import { extractAllTopicMatchesFromText } from '../engine/knowledgeLinker';

export type PickerTabKey = 'terms' | 'sentences' | 'topic_quizzes';

interface StudySourcePickerModalProps {
  isOpen: boolean;
  initialTab?: PickerTabKey;
  onClose: () => void;
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  topics: TopicArticle[];
  topicQuestions: UnifiedQuizQuestion[];
  quizAttempts: QuizAttemptRecord[];
  selectedTermIds: string[];
  selectedSentenceIds: string[];
  selectedTopicQuizIds: string[];
  selectedTopicIds: string[];
  onChangeSelectedTopicIds: (ids: string[]) => void;
  onMarkTermKnown: (termId: string) => void;
  autoIncludeMatchedTopicQuizzes: boolean;
  onChangeSelectedTermIds: (ids: string[]) => void;
  onChangeSelectedSentenceIds: (ids: string[]) => void;
  onChangeSelectedTopicQuizIds: (ids: string[]) => void;
  onChangeAutoIncludeMatchedTopicQuizzes: (enabled: boolean) => void;
  onStartCustomSession: () => void;
}

const PAGE_SIZE = 60;

export const StudySourcePickerModal: React.FC<StudySourcePickerModalProps> = ({
  isOpen,
  initialTab = 'terms',
  onClose,
  terms,
  sentences,
  topics,
  topicQuestions,
  quizAttempts,
  selectedTermIds,
  selectedSentenceIds,
  selectedTopicQuizIds,
  selectedTopicIds,
  onChangeSelectedTopicIds,
  onMarkTermKnown,
  autoIncludeMatchedTopicQuizzes,
  onChangeSelectedTermIds,
  onChangeSelectedSentenceIds,
  onChangeSelectedTopicQuizIds,
  onChangeAutoIncludeMatchedTopicQuizzes,
  onStartCustomSession
}) => {
  const [activeTab, setActiveTab] = useState<PickerTabKey>(initialTab);

  // Terms simple search & filter
  const [termQuery, setTermQuery] = useState('');
  const [termFilter, setTermFilter] = useState<'all' | 'favorites' | 'selected'>('all');
  const [termSpecFilter, setTermSpecFilter] = useState('الكل');
  const [termLimit, setTermLimit] = useState(PAGE_SIZE);

  // Sentences simple search & filter
  const [sentenceQuery, setSentenceQuery] = useState('');
  const [sentenceFilter, setSentenceFilter] = useState<'all' | 'favorites' | 'selected'>('all');
  const [sentenceLimit, setSentenceLimit] = useState(PAGE_SIZE);

  // Topic quizzes simple search & filter
  const [quizQuery, setQuizQuery] = useState('');
  const [quizFilter, setQuizFilter] = useState<'all' | 'matched' | 'mistakes' | 'selected'>('all');
  const [quizTopicFilter, setQuizTopicFilter] = useState('الكل');
  const [quizLimit, setQuizLimit] = useState(PAGE_SIZE);

  useEffect(() => {
    if (isOpen) {
      setActiveTab(initialTab);
      setTermLimit(PAGE_SIZE);
      setSentenceLimit(PAGE_SIZE);
      setQuizLimit(PAGE_SIZE);
    }
  }, [isOpen, initialTab]);

  useEffect(() => {
    setTermLimit(PAGE_SIZE);
  }, [termQuery, termFilter, termSpecFilter]);

  useEffect(() => {
    setSentenceLimit(PAGE_SIZE);
  }, [sentenceQuery, sentenceFilter]);

  useEffect(() => {
    setQuizLimit(PAGE_SIZE);
  }, [quizQuery, quizFilter, quizTopicFilter]);

  const selectedTermSet = useMemo(() => new Set(selectedTermIds), [selectedTermIds]);
  const selectedSentenceSet = useMemo(() => new Set(selectedSentenceIds), [selectedSentenceIds]);
  const selectedQuizSet = useMemo(() => new Set(selectedTopicQuizIds), [selectedTopicQuizIds]);
  const selectedTopicSet = useMemo(() => new Set(selectedTopicIds), [selectedTopicIds]);
  // Use the same comprehensive content-based discovery as the Topics library,
  // not only persisted linkedTopicIds. This keeps study counts and study filtering aligned.
  const topicTermIds = useMemo(() => {
    const result = new Map<string, Set<string>>();
    for (const topic of topics) {
      const content = [
        topic.titleEn || topic.title || '',
        topic.titleAr || '',
        topic.subtitle || '',
        ...(topic.sections || []).map((section) => {
          const blocks = (section.contentBlocks || []).map((block) => [
            block.titleEn || '', block.titleAr || '', block.text || '', block.textAr || '',
            ...(block.tableHeaders || []), ...((block.tableRows || []).flat())
          ].join(' ')).join(' ');
          return [
            section.headingEn || '', section.headingAr || '', section.heading || '',
            ...(section.paragraphs || []), blocks
          ].join(' ');
        }),
        ...(topic.images || []).map((image) => image.caption || ''),
        ...(topic.links || []).map((link) => [link.title || '', link.description || ''].join(' '))
      ].join(' ');
      const ids = new Set<string>((topic.termIds || []).filter(Boolean));
      for (const term of terms) {
        if ((term.linkedTopicIds || []).includes(topic.id)) ids.add(term.id);
      }
      for (const match of extractAllTopicMatchesFromText(content, terms)) {
        ids.add(match.termId);
      }
      result.set(topic.id, ids);
    }
    return result;
  }, [topics, terms]);

  const topicTermCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const [topicId, ids] of topicTermIds) counts.set(topicId, ids.size);
    return counts;
  }, [topicTermIds]);

  const topicById = useMemo(() => {
    const m = new Map<string, TopicArticle>();
    for (const t of topics) m.set(t.id, t);
    return m;
  }, [topics]);

  const specialties = useMemo(() => {
    const s = new Set<string>();
    for (const t of terms) {
      const label = (t.specialty || t.category || '').trim();
      if (label) s.add(label);
    }
    return ['الكل', ...Array.from(s).sort()];
  }, [terms]);

  const filteredTerms = useMemo(() => {
    const q = termQuery.trim().toLowerCase();
    return terms.filter((t) => {
      if (t.alreadyKnown === true) return false;
      if (selectedTopicIds.length > 0 &&
          !selectedTopicIds.some((topicId) => topicTermIds.get(topicId)?.has(t.id))) return false;
      if (termFilter === 'favorites' && !t.favorite) return false;
      if (termFilter === 'selected' && !selectedTermSet.has(t.id)) return false;
      if (termSpecFilter !== 'الكل') {
        const label = (t.specialty || t.category || '').trim();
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
  }, [terms, termQuery, termFilter, termSpecFilter, selectedTermSet, selectedTopicIds, topicTermIds]);

  const filteredSentences = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    return sentences.filter((s) => {
      if (sentenceFilter === 'favorites' && !s.favorite) return false;
      if (sentenceFilter === 'selected' && !selectedSentenceSet.has(s.id)) return false;
      if (q) {
        const hay = `${s.en} ${s.ar}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sentences, sentenceQuery, sentenceFilter, selectedSentenceSet]);

  const mistakeQuestionIds = useMemo(
    () => extractQuizCenterMistakeIds(quizAttempts),
    [quizAttempts]
  );

  const smartMatchedQuestions = useMemo(() => {
    const focusTerms =
      selectedTermIds.length > 0
        ? terms.filter((t) => selectedTermSet.has(t.id))
        : terms.filter((t) => t.favorite);
    const focusSentences =
      selectedSentenceIds.length > 0
        ? sentences.filter((s) => selectedSentenceSet.has(s.id))
        : sentences.filter((s) => s.favorite);
    return findSmartMatchedTopicQuestions({
      questions: topicQuestions,
      focusTerms,
      focusSentences,
      maxResults: 120
    });
  }, [
    topicQuestions,
    terms,
    sentences,
    selectedTermIds.length,
    selectedSentenceIds.length,
    selectedTermSet,
    selectedSentenceSet
  ]);

  const smartMatchedSet = useMemo(
    () => new Set(smartMatchedQuestions.map((q) => q.id)),
    [smartMatchedQuestions]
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
      if (quizFilter === 'matched' && !smartMatchedSet.has(item.id)) return false;
      if (quizFilter === 'mistakes' && !mistakeQuestionIds.has(item.id)) return false;
      if (quizTopicFilter !== 'الكل' && item.topicId !== quizTopicFilter) return false;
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
    smartMatchedSet,
    mistakeQuestionIds,
    topicById
  ]);

  if (!isOpen) return null;

  const toggleTerm = (id: string) => {
    onChangeSelectedTermIds(
      selectedTermSet.has(id)
        ? selectedTermIds.filter((x) => x !== id)
        : [...selectedTermIds, id]
    );
  };

  const toggleSentence = (id: string) => {
    onChangeSelectedSentenceIds(
      selectedSentenceSet.has(id)
        ? selectedSentenceIds.filter((x) => x !== id)
        : [...selectedSentenceIds, id]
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

  const totalSelectedCount =
    selectedTermIds.length + selectedSentenceIds.length + selectedTopicQuizIds.length;

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-2xl h-[90dvh] sm:h-[84dvh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Minimal Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              مصادر الدراسة والاختبار
            </h3>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate">
              حدد موضوعات الخطة اليومية أو اختر عناصر جلسة مخصصة
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Clean 3-Tab Switcher */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90">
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
              <span>المصطلحات</span>
              {selectedTermIds.length > 0 && (
                <span className="font-mono text-[10px] opacity-90">({selectedTermIds.length})</span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sentences')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'sentences'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5 shrink-0" />
              <span>الجمل</span>
              {selectedSentenceIds.length > 0 && (
                <span className="font-mono text-[10px] opacity-90">
                  ({selectedSentenceIds.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('topic_quizzes')}
              className={`min-h-[38px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'topic_quizzes'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span>أسئلة المواضيع</span>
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
          {/* TAB 1: TERMS */}
          {activeTab === 'terms' && (
            <>
              <section className="rounded-2xl border border-emerald-500/25 bg-emerald-50/60 dark:bg-emerald-950/20 p-3 space-y-2">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-extrabold text-slate-800 dark:text-slate-100">مصادر المصطلحات اليومية</h4>
                    <p className="text-[10px] text-slate-500 dark:text-slate-400">بدون تحديد موضوعات: كل المكتبة. عند التحديد: المصطلحات المرتبطة بالموضوعات المختارة فقط.</p>
                  </div>
                  <span className="text-[10px] font-bold rounded-lg bg-white dark:bg-slate-900 px-2 py-1">{selectedTopicIds.length ? `${selectedTopicIds.length} موضوع` : 'كل المكتبة'}</span>
                </div>
                <div className="flex flex-wrap gap-1.5">
                  <button type="button" onClick={() => onChangeSelectedTopicIds([])} className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border ${selectedTopicIds.length === 0 ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700'}`}>كل الموضوعات</button>
                  {topics.map((topic) => {
                    const active = selectedTopicSet.has(topic.id);
                    const count = topicTermCounts.get(topic.id) || 0;
                    return <button key={topic.id} type="button" onClick={() => onChangeSelectedTopicIds(active ? selectedTopicIds.filter((id) => id !== topic.id) : [...selectedTopicIds, topic.id])} className={`px-2.5 py-1.5 rounded-lg text-[10px] font-bold border ${active ? 'bg-emerald-600 text-white border-emerald-600' : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'}`} aria-pressed={active}>{topic.title} <span className="opacity-75">({count})</span></button>;
                  })}
                </div>
                {selectedTopicIds.length > 0 && <p className="text-[10px] text-emerald-700 dark:text-emerald-300">سيتم دمج المصطلحات من الموضوعات المختارة دون تكرار المصطلح نفسه.</p>}
              </section>
              <div className="sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={termQuery}
                    onValueChange={setTermQuery}
                    placeholder={`ابحث في كامل المصطلحات (${terms.length.toLocaleString()})...`}
                    className="w-full min-h-[42px] pr-9 pl-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: 'الكل' },
                        { key: 'favorites', label: 'المفضلة' },
                        { key: 'selected', label: `المحددة (${selectedTermIds.length})` }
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
                        aria-label="التخصص"
                        className="min-h-[30px] px-2 py-0.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[140px]"
                      >
                        {specialties.map((s) => (
                          <option key={s} value={s}>
                            {s === 'الكل' ? 'كل التخصصات' : s}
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
                          selectedTermIds,
                          filteredTerms.slice(0, 200).map((t) => t.id),
                          onChangeSelectedTermIds
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>تحديد الظاهر</span>
                    </button>
                    {selectedTermIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeSelectedTermIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold"
                      >
                        مسح
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredTerms.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  لا توجد مصطلحات مطابقة.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredTerms.slice(0, termLimit).map((t) => {
                    const checked = selectedTermSet.has(t.id);
                    return (
                      <div key={t.id} className={`w-full rounded-2xl border px-2 py-2 flex items-center gap-2 ${
                        checked
                          ? 'bg-emerald-500/10 border-emerald-500/50'
                          : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800'
                      }`}>
                        <button
                          type="button"
                          onClick={() => toggleTerm(t.id)}
                          className="flex-1 min-w-0 text-right py-0.5 flex items-center gap-3"
                          aria-pressed={checked}
                        >
                          <div className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                          }`}>
                            {checked && <Check className="w-3.5 h-3.5" />}
                          </div>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <span dir="ltr" className="text-xs sm:text-sm font-mono font-extrabold text-slate-900 dark:text-white truncate">{t.term}</span>
                              {t.favorite && <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0" />}
                            </div>
                            <div className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate mt-0.5">{t.translation}</div>
                          </div>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onMarkTermKnown(t.id);
                            if (selectedTermSet.has(t.id)) {
                              onChangeSelectedTermIds(selectedTermIds.filter((id) => id !== t.id));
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
                      عرض المزيد ({(filteredTerms.length - termLimit).toLocaleString()} متبقي)
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 2: SENTENCES */}
          {activeTab === 'sentences' && (
            <>
              <div className="sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={sentenceQuery}
                    onValueChange={setSentenceQuery}
                    placeholder={`ابحث في الجمل (${sentences.length.toLocaleString()})...`}
                    className="w-full min-h-[42px] pr-9 pl-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5">
                    {(
                      [
                        { key: 'all', label: 'الكل' },
                        { key: 'favorites', label: 'المفضلة' },
                        { key: 'selected', label: `المحددة (${selectedSentenceIds.length})` }
                      ] as const
                    ).map((f) => (
                      <button
                        key={f.key}
                        type="button"
                        onClick={() => setSentenceFilter(f.key)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                          sentenceFilter === f.key
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {f.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addBatch(
                          selectedSentenceIds,
                          filteredSentences.slice(0, 150).map((s) => s.id),
                          onChangeSelectedSentenceIds
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold inline-flex items-center gap-1"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>تحديد الظاهر</span>
                    </button>
                    {selectedSentenceIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeSelectedSentenceIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold"
                      >
                        مسح
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredSentences.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  لا توجد جمل طبية مطابقة.
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredSentences.slice(0, sentenceLimit).map((s) => {
                    const checked = selectedSentenceSet.has(s.id);
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => toggleSentence(s.id)}
                        className={`w-full text-right p-3 rounded-2xl border transition-colors flex items-start gap-3 ${
                          checked
                            ? 'bg-emerald-500/10 border-emerald-500/50'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40'
                        }`}
                      >
                        <div
                          className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 ${
                            checked
                              ? 'bg-emerald-600 border-emerald-600 text-white'
                              : 'border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900'
                          }`}
                        >
                          {checked && <Check className="w-3.5 h-3.5" />}
                        </div>
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex items-start justify-between gap-2">
                            <p
                              dir="ltr"
                              className="text-xs font-mono font-bold text-slate-900 dark:text-white text-left leading-relaxed flex-1"
                            >
                              {s.en}
                            </p>
                            {s.favorite && (
                              <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400 shrink-0 mt-0.5" />
                            )}
                          </div>
                          <p className="text-xs font-bold text-emerald-700 dark:text-emerald-400 leading-relaxed">
                            {s.ar}
                          </p>
                        </div>
                      </button>
                    );
                  })}

                  {filteredSentences.length > sentenceLimit && (
                    <button
                      type="button"
                      onClick={() => setSentenceLimit((prev) => prev + PAGE_SIZE)}
                      className="w-full min-h-[40px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                    >
                      عرض المزيد
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* TAB 3: TOPIC QUIZ CENTER */}
          {activeTab === 'topic_quizzes' && (
            <>
              {/* Single Clean Smart Auto-Match Toggle */}
              <div className="p-3 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 flex items-center justify-between gap-3">
                <div className="min-w-0">
                  <div className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                    <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400 shrink-0" />
                    <span>دمج الأسئلة المرتبطة تلقائياً</span>
                  </div>
                  <p className="text-[11px] text-indigo-700/85 dark:text-indigo-300/85 mt-0.5">
                    يضيف تلقائياً أسئلة المواضيع المرتبطة بمصطلحاتك أثناء الاختبار
                  </p>
                </div>
                <button
                  type="button"
                  role="switch"
                  aria-checked={autoIncludeMatchedTopicQuizzes}
                  onClick={() =>
                    onChangeAutoIncludeMatchedTopicQuizzes(!autoIncludeMatchedTopicQuizzes)
                  }
                  className={`w-11 h-6 rounded-full transition-colors relative shrink-0 ${
                    autoIncludeMatchedTopicQuizzes
                      ? 'bg-indigo-600'
                      : 'bg-slate-300 dark:bg-slate-700'
                  }`}
                >
                  <span
                    className={`block w-4 h-4 rounded-full bg-white shadow-xs transition-transform absolute top-1 ${
                      autoIncludeMatchedTopicQuizzes ? 'right-1' : 'right-6'
                    }`}
                  />
                </button>
              </div>

              <div className="sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 space-y-2 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={quizQuery}
                    onValueChange={setQuizQuery}
                    placeholder={`ابحث في أسئلة المواضيع (${topicQuestions.length})...`}
                    className="w-full min-h-[40px] pr-9 pl-3 py-1.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-indigo-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: 'الكل' },
                        { key: 'matched', label: `المرتبطة (${smartMatchedQuestions.length})` },
                        ...(mistakeQuestionIds.size > 0
                          ? [{ key: 'mistakes' as const, label: `أخطائي (${mistakeQuestionIds.size})` }]
                          : []),
                        { key: 'selected', label: `المحددة (${selectedTopicQuizIds.length})` }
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
                    {topicsWithQuestions.length > 1 && (
                      <select
                        value={quizTopicFilter}
                        onChange={(e) => setQuizTopicFilter(e.target.value)}
                        aria-label="الموضوع"
                        className="min-h-[30px] px-2 py-0.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[150px]"
                      >
                        <option value="الكل">كل المواضيع</option>
                        {topicsWithQuestions.map((t) => (
                          <option key={t.id} value={t.id}>
                            {t.titleAr || t.title || t.titleEn}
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
                      <span>تحديد الظاهر</span>
                    </button>
                    {selectedTopicQuizIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeSelectedTopicQuizIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold"
                      >
                        مسح
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredQuizzes.length === 0 ? (
                <div className="py-12 text-center text-xs font-bold text-slate-400">
                  {topicQuestions.length === 0
                    ? 'لا توجد أسئلة مضافة في مركز اختبارات المواضيع بعد.'
                    : 'لا توجد أسئلة مطابقة.'}
                </div>
              ) : (
                <div className="space-y-1.5">
                  {filteredQuizzes.slice(0, quizLimit).map((q) => {
                    const checked = selectedQuizSet.has(q.id);
                    const isMatched = smartMatchedSet.has(q.id);
                    const isMistake = mistakeQuestionIds.has(q.id);
                    return (
                      <button
                        key={q.id}
                        type="button"
                        onClick={() => toggleQuiz(q.id)}
                        className={`w-full text-right p-3 rounded-2xl border transition-colors flex items-start gap-3 ${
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
                            <span className="text-indigo-600 dark:text-indigo-400 truncate">
                              {getTopicTitleForQuestion(q, topicById)}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isMatched && (
                                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400">
                                  <Link2 className="w-3 h-3" />
                                  <span>مرتبط</span>
                                </span>
                              )}
                              {isMistake && (
                                <span className="inline-flex items-center gap-0.5 text-rose-600 dark:text-rose-400">
                                  <AlertCircle className="w-3 h-3" />
                                  <span>خطأ سابق</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <p
                            dir="ltr"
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
                      عرض المزيد
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Clean Single-Row Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0 flex items-center gap-2">
            <div className="text-[11px] sm:text-xs font-extrabold text-slate-600 dark:text-slate-300 truncate">
              {totalSelectedCount > 0 ? (
                <>
                  <span className="font-mono text-emerald-600 dark:text-emerald-400">
                    {selectedTermIds.length}
                  </span>{' '}
                  مصطلح ·{' '}
                  <span className="font-mono text-sky-600 dark:text-sky-400">
                    {selectedSentenceIds.length}
                  </span>{' '}
                  جملة ·{' '}
                  <span className="font-mono text-indigo-600 dark:text-indigo-400">
                    {selectedTopicQuizIds.length}
                  </span>{' '}
                  سؤال
                </>
              ) : (
                <span>لم يتم تحديد عناصر بعد</span>
              )}
            </div>
            {totalSelectedCount > 0 && (
              <button
                type="button"
                onClick={() => {
                  onChangeSelectedTermIds([]);
                  onChangeSelectedSentenceIds([]);
                  onChangeSelectedTopicQuizIds([]);
                }}
                title="مسح كل التحديد"
                className="p-1.5 rounded-lg text-slate-400 hover:text-rose-500 transition-colors shrink-0"
              >
                <Trash2 className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            disabled={totalSelectedCount === 0}
            onClick={() => {
              onStartCustomSession();
              onClose();
            }}
            className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-40 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 shrink-0 transition-colors"
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span>ابدأ الاختبار ({totalSelectedCount})</span>
          </button>
        </div>
      </div>
    </div>
  );
};
