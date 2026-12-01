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
  BookmarkPlus,
  FolderHeart,
  Shuffle,
  CheckSquare,
  Filter,
  AlertCircle,
  Link2
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  MedicalBlock,
  MedicalSubject,
  UnifiedQuizQuestion,
  QuizAttemptRecord
} from '../types/lexicon';
import {
  SavedStudyDeck,
  findSmartMatchedTopicQuestions,
  extractQuizCenterMistakeIds,
  shuffleCopy,
  getTopicTitleForQuestion
} from '../utils/studyStudioEngine';
import { MobileSafeInput } from './MobileSafeInput';

export type PickerTabKey = 'terms' | 'sentences' | 'topic_quizzes';

interface StudySourcePickerModalProps {
  isOpen: boolean;
  initialTab?: PickerTabKey;
  onClose: () => void;
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  topics: TopicArticle[];
  blocks: MedicalBlock[];
  subjects: MedicalSubject[];
  topicQuestions: UnifiedQuizQuestion[];
  quizAttempts: QuizAttemptRecord[];
  selectedTermIds: string[];
  selectedSentenceIds: string[];
  selectedTopicQuizIds: string[];
  autoIncludeMatchedTopicQuizzes: boolean;
  maxAutoTopicQuizzes: number;
  savedDecks: SavedStudyDeck[];
  onChangeSelectedTermIds: (ids: string[]) => void;
  onChangeSelectedSentenceIds: (ids: string[]) => void;
  onChangeSelectedTopicQuizIds: (ids: string[]) => void;
  onChangeAutoIncludeMatchedTopicQuizzes: (enabled: boolean) => void;
  onChangeMaxAutoTopicQuizzes: (count: number) => void;
  onSaveDeck: (name: string) => void;
  onLoadDeck: (deck: SavedStudyDeck) => void;
  onDeleteDeck: (deckId: string) => void;
  onStartCustomSession: () => void;
}

const PAGE_SIZE = 60;

const QUIZ_TYPE_BADGE_AR: Record<string, string> = {
  single_choice: 'اختيار متعدد',
  multiple_select: 'متعدد الإجابات',
  true_false: 'صح / خطأ',
  matching: 'مطابقة',
  fill_blank: 'أكمل الفراغ',
  short_answer: 'إجابة قصيرة',
  image_based: 'سؤال مصوّر'
};

export const StudySourcePickerModal: React.FC<StudySourcePickerModalProps> = ({
  isOpen,
  initialTab = 'terms',
  onClose,
  terms,
  sentences,
  topics,
  blocks,
  subjects,
  topicQuestions,
  quizAttempts,
  selectedTermIds,
  selectedSentenceIds,
  selectedTopicQuizIds,
  autoIncludeMatchedTopicQuizzes,
  maxAutoTopicQuizzes,
  savedDecks,
  onChangeSelectedTermIds,
  onChangeSelectedSentenceIds,
  onChangeSelectedTopicQuizIds,
  onChangeAutoIncludeMatchedTopicQuizzes,
  onChangeMaxAutoTopicQuizzes,
  onSaveDeck,
  onLoadDeck,
  onDeleteDeck,
  onStartCustomSession
}) => {
  const [activeTab, setActiveTab] = useState<PickerTabKey>(initialTab);

  // Terms filters
  const [termQuery, setTermQuery] = useState('');
  const [termQuickFilter, setTermQuickFilter] = useState<
    'all' | 'selected' | 'due' | 'favorites' | 'unstudied' | 'hard'
  >('all');
  const [termCatFilter, setTermCatFilter] = useState('الكل');
  const [termSpecFilter, setTermSpecFilter] = useState('الكل');
  const [termColFilter, setTermColFilter] = useState('الكل');
  const [termLimit, setTermLimit] = useState(PAGE_SIZE);

  // Sentences filters
  const [sentenceQuery, setSentenceQuery] = useState('');
  const [sentenceQuickFilter, setSentenceQuickFilter] = useState<
    'all' | 'selected' | 'favorites' | 'due'
  >('all');
  const [sentenceLimit, setSentenceLimit] = useState(PAGE_SIZE);

  // Topic quizzes filters
  const [quizQuery, setQuizQuery] = useState('');
  const [quizQuickFilter, setQuizQuickFilter] = useState<
    'all' | 'selected' | 'matched' | 'mistakes'
  >('all');
  const [quizBlockFilter, setQuizBlockFilter] = useState('الكل');
  const [quizSubjectFilter, setQuizSubjectFilter] = useState('الكل');
  const [quizTopicFilter, setQuizTopicFilter] = useState('الكل');
  const [quizLimit, setQuizLimit] = useState(PAGE_SIZE);

  // Save deck inline UI
  const [isSavingDeck, setIsSavingDeck] = useState(false);
  const [deckNameInput, setDeckNameInput] = useState('');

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
  }, [termQuery, termQuickFilter, termCatFilter, termSpecFilter, termColFilter]);

  useEffect(() => {
    setSentenceLimit(PAGE_SIZE);
  }, [sentenceQuery, sentenceQuickFilter]);

  useEffect(() => {
    setQuizLimit(PAGE_SIZE);
  }, [quizQuery, quizQuickFilter, quizBlockFilter, quizSubjectFilter, quizTopicFilter]);

  const selectedTermSet = useMemo(() => new Set(selectedTermIds), [selectedTermIds]);
  const selectedSentenceSet = useMemo(() => new Set(selectedSentenceIds), [selectedSentenceIds]);
  const selectedQuizSet = useMemo(() => new Set(selectedTopicQuizIds), [selectedTopicQuizIds]);

  const topicById = useMemo(() => {
    const m = new Map<string, TopicArticle>();
    for (const t of topics) m.set(t.id, t);
    return m;
  }, [topics]);

  const categories = useMemo(() => {
    const s = new Set<string>();
    for (const t of terms) if (t.category?.trim()) s.add(t.category.trim());
    return ['الكل', ...Array.from(s).sort()];
  }, [terms]);

  const specialties = useMemo(() => {
    const s = new Set<string>();
    for (const t of terms) if (t.specialty?.trim()) s.add(t.specialty.trim());
    return ['الكل', ...Array.from(s).sort()];
  }, [terms]);

  const collections = useMemo(() => {
    const s = new Set<string>();
    for (const t of terms) {
      for (const c of t.collections || []) {
        if (c?.trim()) s.add(c.trim());
      }
    }
    return ['الكل', ...Array.from(s).sort()];
  }, [terms]);

  const filteredTerms = useMemo(() => {
    const q = termQuery.trim().toLowerCase();
    const now = Date.now();
    return terms.filter((t) => {
      if (termQuickFilter === 'selected' && !selectedTermSet.has(t.id)) return false;
      if (termQuickFilter === 'favorites' && !t.favorite) return false;
      if (termQuickFilter === 'due' && !(t.srsData && t.srsData.nextReviewAt <= now)) return false;
      if (termQuickFilter === 'unstudied' && Boolean(t.srsData)) return false;
      if (
        termQuickFilter === 'hard' &&
        !(t.srsData && (t.srsData.easeFactor < 2.25 || t.srsData.repetitions === 0))
      ) {
        return false;
      }
      if (termCatFilter !== 'الكل' && t.category !== termCatFilter) return false;
      if (termSpecFilter !== 'الكل' && (t.specialty || '').trim() !== termSpecFilter) return false;
      if (
        termColFilter !== 'الكل' &&
        !(Array.isArray(t.collections) && t.collections.includes(termColFilter))
      ) {
        return false;
      }
      if (q) {
        const hay = `${t.term} ${t.translation} ${t.specialty || ''} ${t.umdCode || ''} ${
          t.definitionAr || ''
        }`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    terms,
    termQuery,
    termQuickFilter,
    termCatFilter,
    termSpecFilter,
    termColFilter,
    selectedTermSet
  ]);

  const filteredSentences = useMemo(() => {
    const q = sentenceQuery.trim().toLowerCase();
    const now = Date.now();
    return sentences.filter((s) => {
      if (sentenceQuickFilter === 'selected' && !selectedSentenceSet.has(s.id)) return false;
      if (sentenceQuickFilter === 'favorites' && !s.favorite) return false;
      if (sentenceQuickFilter === 'due' && !(s.srsData && s.srsData.nextReviewAt <= now)) {
        return false;
      }
      if (q) {
        const hay = `${s.en} ${s.ar} ${(s.tags || []).join(' ')}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [sentences, sentenceQuery, sentenceQuickFilter, selectedSentenceSet]);

  const mistakeQuestionIds = useMemo(
    () => extractQuizCenterMistakeIds(quizAttempts),
    [quizAttempts]
  );

  // Smart matched Topic Quiz Center questions for the currently selected or favorite terms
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
      maxResults: 150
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

  const visibleSubjects = useMemo(() => {
    if (quizBlockFilter === 'الكل') return subjects;
    return subjects.filter((s) => s.blockId === quizBlockFilter);
  }, [subjects, quizBlockFilter]);

  const visibleTopics = useMemo(() => {
    return topics.filter((t) => {
      if (quizBlockFilter !== 'الكل' && t.blockId !== quizBlockFilter) return false;
      if (quizSubjectFilter !== 'الكل' && t.subjectId !== quizSubjectFilter) return false;
      return true;
    });
  }, [topics, quizBlockFilter, quizSubjectFilter]);

  const filteredQuizzes = useMemo(() => {
    const q = quizQuery.trim().toLowerCase();
    return topicQuestions.filter((item) => {
      if (quizQuickFilter === 'selected' && !selectedQuizSet.has(item.id)) return false;
      if (quizQuickFilter === 'matched' && !smartMatchedSet.has(item.id)) return false;
      if (quizQuickFilter === 'mistakes' && !mistakeQuestionIds.has(item.id)) return false;
      if (quizBlockFilter !== 'الكل' && item.blockId !== quizBlockFilter) return false;
      if (quizSubjectFilter !== 'الكل' && item.subjectId !== quizSubjectFilter) return false;
      if (quizTopicFilter !== 'الكل' && item.topicId !== quizTopicFilter) return false;
      if (q) {
        const topicTitle = getTopicTitleForQuestion(item, topicById);
        const hay = `${item.questionEn} ${item.questionAr || ''} ${item.explanationAr || ''} ${
          item.sourceLabel || ''
        } ${topicTitle}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
  }, [
    topicQuestions,
    quizQuery,
    quizQuickFilter,
    quizBlockFilter,
    quizSubjectFilter,
    quizTopicFilter,
    selectedQuizSet,
    smartMatchedSet,
    mistakeQuestionIds,
    topicById
  ]);

  if (!isOpen) return null;

  const toggleTerm = (id: string) => {
    if (selectedTermSet.has(id)) {
      onChangeSelectedTermIds(selectedTermIds.filter((x) => x !== id));
    } else {
      onChangeSelectedTermIds([...selectedTermIds, id]);
    }
  };

  const toggleSentence = (id: string) => {
    if (selectedSentenceSet.has(id)) {
      onChangeSelectedSentenceIds(selectedSentenceIds.filter((x) => x !== id));
    } else {
      onChangeSelectedSentenceIds([...selectedSentenceIds, id]);
    }
  };

  const toggleQuiz = (id: string) => {
    if (selectedQuizSet.has(id)) {
      onChangeSelectedTopicQuizIds(selectedTopicQuizIds.filter((x) => x !== id));
    } else {
      onChangeSelectedTopicQuizIds([...selectedTopicQuizIds, id]);
    }
  };

  const addBatchTerms = (idsToAdd: string[]) => {
    const merged = new Set(selectedTermIds);
    for (const id of idsToAdd) merged.add(id);
    onChangeSelectedTermIds(Array.from(merged));
  };

  const addBatchSentences = (idsToAdd: string[]) => {
    const merged = new Set(selectedSentenceIds);
    for (const id of idsToAdd) merged.add(id);
    onChangeSelectedSentenceIds(Array.from(merged));
  };

  const addBatchQuizzes = (idsToAdd: string[]) => {
    const merged = new Set(selectedTopicQuizIds);
    for (const id of idsToAdd) merged.add(id);
    onChangeSelectedTopicQuizIds(Array.from(merged));
  };

  const totalSelectedCount =
    selectedTermIds.length + selectedSentenceIds.length + selectedTopicQuizIds.length;

  const handleConfirmSaveDeck = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = deckNameInput.trim();
    if (!clean || totalSelectedCount === 0) return;
    onSaveDeck(clean);
    setDeckNameInput('');
    setIsSavingDeck(false);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-end sm:items-center justify-center p-0 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="w-full max-w-3xl h-[92dvh] sm:h-[88dvh] rounded-t-3xl sm:rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
      >
        {/* Header */}
        <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3 shrink-0">
          <div className="min-w-0">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white flex items-center gap-2">
              <Filter className="w-4 h-4 text-emerald-600 dark:text-emerald-400 shrink-0" />
              <span className="truncate">مُنشئ جلسة الاستذكار الذكي</span>
            </h3>
            <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate mt-0.5">
              وصول كامل لجميع المصطلحات ({terms.length.toLocaleString()}) والجمل (
              {sentences.length.toLocaleString()}) وأسئلة المواضيع (
              {topicQuestions.length.toLocaleString()})
            </p>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="إغلاق"
            className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0 transition-colors"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Saved Decks Strip (if any or saving) */}
        {(savedDecks.length > 0 || isSavingDeck) && (
          <div className="px-4 py-2 bg-slate-50/80 dark:bg-slate-950/60 border-b border-slate-100 dark:border-slate-800 shrink-0 space-y-2">
            {isSavingDeck && (
              <form onSubmit={handleConfirmSaveDeck} className="flex items-center gap-2">
                <MobileSafeInput
                  type="text"
                  value={deckNameInput}
                  onValueChange={setDeckNameInput}
                  placeholder="اسم القائمة المخصصة (مثال: مصطلحات القلبية)..."
                  className="flex-1 min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-emerald-500/50 text-xs font-bold text-slate-900 dark:text-white outline-none"
                />
                <button
                  type="submit"
                  disabled={!deckNameInput.trim()}
                  className="min-h-[38px] px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs font-extrabold whitespace-nowrap"
                >
                  حفظ
                </button>
                <button
                  type="button"
                  onClick={() => setIsSavingDeck(false)}
                  className="min-h-[38px] px-2.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold"
                >
                  إلغاء
                </button>
              </form>
            )}

            {savedDecks.length > 0 && (
              <div className="flex items-center gap-1.5 overflow-x-auto pb-0.5">
                <span className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 flex items-center gap-1 shrink-0">
                  <FolderHeart className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>قوائمي:</span>
                </span>
                {savedDecks.map((deck) => {
                  const deckTotal =
                    deck.termIds.length + deck.sentenceIds.length + deck.topicQuizIds.length;
                  return (
                    <div
                      key={deck.id}
                      className="inline-flex items-center gap-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 pr-2.5 pl-1 py-1 shrink-0"
                    >
                      <button
                        type="button"
                        onClick={() => onLoadDeck(deck)}
                        className="text-[11px] font-extrabold text-slate-700 dark:text-slate-200 hover:text-emerald-600 dark:hover:text-emerald-400 flex items-center gap-1"
                      >
                        <span>{deck.name}</span>
                        <span className="font-mono text-[10px] text-slate-400">({deckTotal})</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => onDeleteDeck(deck.id)}
                        title="حذف القائمة"
                        className="p-1 rounded-lg text-slate-400 hover:text-rose-500 transition-colors"
                      >
                        <X className="w-3 h-3" />
                      </button>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* 3 Source Tabs */}
        <div className="px-4 pt-3 pb-2 shrink-0">
          <div className="grid grid-cols-3 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90">
            <button
              type="button"
              onClick={() => setActiveTab('terms')}
              className={`min-h-[40px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'terms'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <BookOpen className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">المصطلحات</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  activeTab === 'terms'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {selectedTermIds.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('sentences')}
              className={`min-h-[40px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'sentences'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <MessageSquareQuote className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">الجمل</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  activeTab === 'sentences'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {selectedSentenceIds.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('topic_quizzes')}
              className={`min-h-[40px] px-2 py-1.5 rounded-xl text-[11px] sm:text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                activeTab === 'topic_quizzes'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
              }`}
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span className="truncate">أسئلة المواضيع</span>
              <span
                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono tabular-nums ${
                  activeTab === 'topic_quizzes'
                    ? 'bg-white/20 text-white'
                    : 'bg-slate-200/80 dark:bg-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                {selectedTopicQuizIds.length}
              </span>
            </button>
          </div>
        </div>

        {/* Body Content */}
        <div className="flex-1 overflow-y-auto px-4 pb-4 space-y-3">
          {/* ==============================================================
              TAB 1: FULL LEXICON TERMS PICKER
             ============================================================== */}
          {activeTab === 'terms' && (
            <>
              <div className="space-y-2 sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={termQuery}
                    onValueChange={setTermQuery}
                    placeholder="ابحث في كامل القائمة بالإنجليزية أو العربية أو التخصص..."
                    className="w-full min-h-[42px] pr-9 pl-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                {/* Smart filter row */}
                <div className="flex items-center gap-1.5 flex-wrap">
                  {(
                    [
                      { key: 'all', label: 'الكل' },
                      { key: 'selected', label: `المحددة (${selectedTermIds.length})` },
                      { key: 'favorites', label: 'المفضلة' },
                      { key: 'due', label: 'المستحقة SM-2' },
                      { key: 'hard', label: 'الصعبة' },
                      { key: 'unstudied', label: 'الجديدة' }
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setTermQuickFilter(chip.key)}
                      className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                        termQuickFilter === chip.key
                          ? 'bg-emerald-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:bg-slate-200 dark:hover:bg-slate-700'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                {/* Facet dropdowns + Batch Smart Pickers */}
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {categories.length > 2 && (
                      <select
                        value={termCatFilter}
                        onChange={(e) => setTermCatFilter(e.target.value)}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none"
                      >
                        {categories.map((c) => (
                          <option key={c} value={c}>
                            التصنيف: {c}
                          </option>
                        ))}
                      </select>
                    )}
                    {specialties.length > 2 && (
                      <select
                        value={termSpecFilter}
                        onChange={(e) => setTermSpecFilter(e.target.value)}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none max-w-[170px]"
                      >
                        {specialties.map((s) => (
                          <option key={s} value={s}>
                            التخصص: {s}
                          </option>
                        ))}
                      </select>
                    )}
                    {collections.length > 2 && (
                      <select
                        value={termColFilter}
                        onChange={(e) => setTermColFilter(e.target.value)}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 outline-none max-w-[160px]"
                      >
                        {collections.map((c) => (
                          <option key={c} value={c}>
                            المجموعة: {c}
                          </option>
                        ))}
                      </select>
                    )}
                  </div>

                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        addBatchTerms(
                          shuffleCopy(filteredTerms)
                            .slice(0, 15)
                            .map((t) => t.id)
                        )
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold flex items-center gap-1 hover:bg-sky-500/20"
                    >
                      <Shuffle className="w-3 h-3" />
                      <span>عشوائي (15)</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        addBatchTerms(filteredTerms.slice(0, 300).map((t) => t.id))
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold flex items-center gap-1 hover:bg-emerald-500/20"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>تحديد المطابق ({Math.min(filteredTerms.length, 300)})</span>
                    </button>
                    {selectedTermIds.length > 0 && (
                      <button
                        type="button"
                        onClick={() => onChangeSelectedTermIds([])}
                        className="min-h-[30px] px-2 py-1 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold flex items-center gap-1 hover:bg-rose-500/20"
                      >
                        <Trash2 className="w-3 h-3" />
                        <span>مسح</span>
                      </button>
                    )}
                  </div>
                </div>
              </div>

              {filteredTerms.length === 0 ? (
                <div className="py-10 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                  لا توجد مصطلحات مطابقة لخيارات البحث الحالية.
                </div>
              ) : (
                <div className="space-y-1.5">
                  <div className="text-[11px] font-bold text-slate-400 flex items-center justify-between px-1">
                    <span>
                      عرض {Math.min(termLimit, filteredTerms.length).toLocaleString()} من{' '}
                      {filteredTerms.length.toLocaleString()} مصطلح
                    </span>
                    <span className="font-mono">
                      المحدد: {selectedTermIds.length.toLocaleString()}
                    </span>
                  </div>

                  {filteredTerms.slice(0, termLimit).map((t) => {
                    const checked = selectedTermSet.has(t.id);
                    const isDue = Boolean(t.srsData && t.srsData.nextReviewAt <= Date.now());
                    return (
                      <button
                        key={t.id}
                        type="button"
                        onClick={() => toggleTerm(t.id)}
                        className={`w-full text-right p-3 rounded-2xl border transition-colors flex items-center gap-3 ${
                          checked
                            ? 'bg-emerald-500/10 border-emerald-500/50'
                            : 'bg-slate-50/70 dark:bg-slate-950/50 border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40'
                        }`}
                      >
                        <div
                          className={`w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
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
                            <div className="flex items-center gap-1.5 shrink-0">
                              {t.favorite && (
                                <Star className="w-3.5 h-3.5 fill-amber-400 text-amber-400" />
                              )}
                              {isDue && (
                                <span className="text-[10px] font-bold text-amber-600 dark:text-amber-400">
                                  مستحق
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="flex items-center justify-between gap-2 mt-0.5">
                            <span className="text-xs font-bold text-emerald-700 dark:text-emerald-400 truncate">
                              {t.translation}
                            </span>
                            <span className="text-[10px] font-mono text-slate-400 shrink-0 truncate max-w-[120px]">
                              {t.specialty || t.category}
                            </span>
                          </div>
                        </div>
                      </button>
                    );
                  })}

                  {filteredTerms.length > termLimit && (
                    <button
                      type="button"
                      onClick={() => setTermLimit((prev) => prev + PAGE_SIZE)}
                      className="w-full min-h-[42px] rounded-2xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      عرض {Math.min(PAGE_SIZE, filteredTerms.length - termLimit)} مصطلح إضافي (متبقي{' '}
                      {(filteredTerms.length - termLimit).toLocaleString()})
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* ==============================================================
              TAB 2: SENTENCES PICKER (FAVORITE & FULL SENTENCE LIST)
             ============================================================== */}
          {activeTab === 'sentences' && (
            <>
              <div className="space-y-2 sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={sentenceQuery}
                    onValueChange={setSentenceQuery}
                    placeholder="ابحث في الجمل الطبية بالإنجليزية أو العربية..."
                    className="w-full min-h-[42px] pr-9 pl-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs sm:text-sm font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    {(
                      [
                        { key: 'all', label: `الكل (${sentences.length})` },
                        { key: 'selected', label: `المحددة (${selectedSentenceIds.length})` },
                        {
                          key: 'favorites',
                          label: `المفضلة (${sentences.filter((s) => s.favorite).length})`
                        },
                        { key: 'due', label: 'المستحقة SM-2' }
                      ] as const
                    ).map((chip) => (
                      <button
                        key={chip.key}
                        type="button"
                        onClick={() => setSentenceQuickFilter(chip.key)}
                        className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                          sentenceQuickFilter === chip.key
                            ? 'bg-emerald-600 text-white'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                        }`}
                      >
                        {chip.label}
                      </button>
                    ))}
                  </div>

                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        addBatchSentences(filteredSentences.slice(0, 150).map((s) => s.id))
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold flex items-center gap-1 hover:bg-emerald-500/20"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>تحديد المطابق</span>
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
                <div className="py-10 text-center text-xs font-bold text-slate-500 dark:text-slate-400">
                  لا توجد جمل طبية مطابقة حالياً.
                </div>
              ) : (
                <div className="space-y-2">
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
                          className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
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
                      className="w-full min-h-[42px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                    >
                      عرض المزيد من الجمل
                    </button>
                  )}
                </div>
              )}
            </>
          )}

          {/* ==============================================================
              TAB 3: TOPICS QUIZ CENTER INTEGRATION
             ============================================================== */}
          {activeTab === 'topic_quizzes' && (
            <>
              {/* Smart Auto-Integration Card */}
              <div className="p-3.5 rounded-2xl bg-indigo-50/70 dark:bg-indigo-950/30 border border-indigo-200/80 dark:border-indigo-800/60 space-y-2.5">
                <div className="flex items-start justify-between gap-3">
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold text-indigo-900 dark:text-indigo-200 flex items-center gap-1.5">
                      <Sparkles className="w-3.5 h-3.5 text-indigo-600 dark:text-indigo-400" />
                      <span>الدمج الذكي التلقائي من مركز اختبارات المواضيع</span>
                    </div>
                    <p className="text-[11px] text-indigo-700/85 dark:text-indigo-300/85 leading-relaxed">
                      يربط تلقائياً أسئلة المواضيع التي تحتوي على مصطلحاتك المختارة أو المفضلة داخل جلسة الاستذكار.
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

                <div className="flex flex-wrap items-center justify-between gap-2 pt-1 border-t border-indigo-200/60 dark:border-indigo-800/40">
                  <div className="flex items-center gap-1.5 flex-wrap">
                    <button
                      type="button"
                      disabled={smartMatchedQuestions.length === 0}
                      onClick={() =>
                        addBatchQuizzes(smartMatchedQuestions.map((q) => q.id))
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-indigo-600 hover:bg-indigo-500 disabled:opacity-40 text-white text-[11px] font-extrabold flex items-center gap-1"
                    >
                      <Link2 className="w-3 h-3" />
                      <span>إضافة المرتبطة بمصطلحاتي ({smartMatchedQuestions.length})</span>
                    </button>
                    {mistakeQuestionIds.size > 0 && (
                      <button
                        type="button"
                        onClick={() => addBatchQuizzes(Array.from(mistakeQuestionIds))}
                        className="min-h-[30px] px-2.5 py-1 rounded-xl bg-rose-500/15 text-rose-700 dark:text-rose-300 text-[11px] font-extrabold flex items-center gap-1 hover:bg-rose-500/25"
                      >
                        <AlertCircle className="w-3 h-3" />
                        <span>إضافة أخطائي السابقة ({mistakeQuestionIds.size})</span>
                      </button>
                    )}
                  </div>

                  {autoIncludeMatchedTopicQuizzes && (
                    <div className="flex items-center gap-1.5 text-[11px] font-bold text-indigo-800 dark:text-indigo-200">
                      <span>حد التلقائي:</span>
                      <select
                        value={maxAutoTopicQuizzes}
                        onChange={(e) => onChangeMaxAutoTopicQuizzes(Number(e.target.value))}
                        className="min-h-[28px] px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-indigo-300 dark:border-indigo-700 font-mono text-[11px]"
                      >
                        <option value={4}>4 أسئلة</option>
                        <option value={8}>8 أسئلة</option>
                        <option value={15}>15 سؤالاً</option>
                        <option value={25}>25 سؤالاً</option>
                      </select>
                    </div>
                  )}
                </div>
              </div>

              {/* Hierarchy & Search Filters */}
              <div className="space-y-2 sticky top-0 bg-white dark:bg-slate-900 pt-1 pb-2 z-10 border-b border-slate-100 dark:border-slate-800/80">
                <div className="relative">
                  <Search className="w-4 h-4 text-slate-400 absolute right-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <MobileSafeInput
                    type="text"
                    value={quizQuery}
                    onValueChange={setQuizQuery}
                    placeholder="ابحث في بنك أسئلة مركز المواضيع..."
                    className="w-full min-h-[40px] pr-9 pl-3 py-1.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 focus:border-emerald-500 text-xs font-bold text-slate-900 dark:text-white outline-none"
                  />
                </div>

                <div className="flex flex-wrap items-center gap-1.5">
                  {(
                    [
                      { key: 'all', label: `الكل (${topicQuestions.length})` },
                      { key: 'selected', label: `المحددة (${selectedTopicQuizIds.length})` },
                      { key: 'matched', label: `مرتبطة بمصطلحاتي (${smartMatchedQuestions.length})` },
                      { key: 'mistakes', label: `أخطائي السابقة (${mistakeQuestionIds.size})` }
                    ] as const
                  ).map((chip) => (
                    <button
                      key={chip.key}
                      type="button"
                      onClick={() => setQuizQuickFilter(chip.key)}
                      className={`min-h-[30px] px-2.5 py-1 rounded-xl text-[11px] font-bold transition-colors ${
                        quizQuickFilter === chip.key
                          ? 'bg-indigo-600 text-white'
                          : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                      }`}
                    >
                      {chip.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div className="flex flex-wrap items-center gap-1.5">
                    {blocks.length > 0 && (
                      <select
                        value={quizBlockFilter}
                        onChange={(e) => {
                          setQuizBlockFilter(e.target.value);
                          setQuizSubjectFilter('الكل');
                          setQuizTopicFilter('الكل');
                        }}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[150px]"
                      >
                        <option value="الكل">البلوك: الكل</option>
                        {blocks.map((b) => (
                          <option key={b.id} value={b.id}>
                            {b.titleAr || b.titleEn}
                          </option>
                        ))}
                      </select>
                    )}
                    {visibleSubjects.length > 0 && (
                      <select
                        value={quizSubjectFilter}
                        onChange={(e) => {
                          setQuizSubjectFilter(e.target.value);
                          setQuizTopicFilter('الكل');
                        }}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[150px]"
                      >
                        <option value="الكل">المادة: الكل</option>
                        {visibleSubjects.map((s) => (
                          <option key={s.id} value={s.id}>
                            {s.titleAr || s.titleEn}
                          </option>
                        ))}
                      </select>
                    )}
                    {visibleTopics.length > 0 && (
                      <select
                        value={quizTopicFilter}
                        onChange={(e) => setQuizTopicFilter(e.target.value)}
                        className="min-h-[32px] px-2 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200 max-w-[170px]"
                      >
                        <option value="الكل">الموضوع: الكل</option>
                        {visibleTopics.map((t) => (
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
                        addBatchQuizzes(filteredQuizzes.slice(0, 100).map((q) => q.id))
                      }
                      className="min-h-[30px] px-2.5 py-1 rounded-xl bg-indigo-500/10 text-indigo-700 dark:text-indigo-300 text-[11px] font-extrabold flex items-center gap-1 hover:bg-indigo-500/20"
                    >
                      <CheckSquare className="w-3 h-3" />
                      <span>تحديد المطابق ({Math.min(filteredQuizzes.length, 100)})</span>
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
                <div className="py-10 text-center space-y-2">
                  <p className="text-xs font-extrabold text-slate-600 dark:text-slate-300">
                    {topicQuestions.length === 0
                      ? 'لا توجد أسئلة مضافة في مركز اختبارات المواضيع حالياً.'
                      : 'لا توجد أسئلة مطابقة للتصفية الحالية.'}
                  </p>
                  <p className="text-[11px] text-slate-400">
                    بمجرد إضافة أو استيراد أسئلة داخل مركز اختبارات المواضيع ستظهر هنا تلقائياً.
                  </p>
                </div>
              ) : (
                <div className="space-y-2">
                  {filteredQuizzes.slice(0, quizLimit).map((q) => {
                    const checked = selectedQuizSet.has(q.id);
                    const isMatched = smartMatchedSet.has(q.id);
                    const topicName = getTopicTitleForQuestion(q, topicById);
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
                          className={`mt-0.5 w-5 h-5 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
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
                              {topicName}
                            </span>
                            <div className="flex items-center gap-1.5 shrink-0">
                              {isMatched && (
                                <span className="text-emerald-600 dark:text-emerald-400">
                                  مرتبط
                                </span>
                              )}
                              <span className="text-slate-400">
                                {QUIZ_TYPE_BADGE_AR[q.type] || q.type}
                              </span>
                            </div>
                          </div>
                          <p
                            dir="ltr"
                            className="text-xs font-bold text-slate-900 dark:text-white text-left line-clamp-2 leading-relaxed"
                          >
                            {q.questionEn}
                          </p>
                          {q.questionAr && (
                            <p className="text-[11px] text-slate-600 dark:text-slate-400 line-clamp-2">
                              {q.questionAr}
                            </p>
                          )}
                        </div>
                      </button>
                    );
                  })}

                  {filteredQuizzes.length > quizLimit && (
                    <button
                      type="button"
                      onClick={() => setQuizLimit((prev) => prev + PAGE_SIZE)}
                      className="w-full min-h-[42px] rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200"
                    >
                      عرض المزيد من أسئلة المواضيع
                    </button>
                  )}
                </div>
              )}
            </>
          )}
        </div>

        {/* Sticky Footer */}
        <div className="px-4 py-3 border-t border-slate-100 dark:border-slate-800 bg-white dark:bg-slate-900 flex flex-wrap items-center justify-between gap-2.5 shrink-0">
          <div className="flex items-center gap-2 min-w-0">
            <div className="text-[11px] sm:text-xs font-extrabold text-slate-700 dark:text-slate-200 truncate">
              المختار:{' '}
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
              سؤال مواضيع
            </div>
            {totalSelectedCount > 0 && !isSavingDeck && (
              <button
                type="button"
                onClick={() => setIsSavingDeck(true)}
                title="حفظ الاختيار الحالي كقائمة مخصصة"
                className="min-h-[34px] px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center gap-1 shrink-0"
              >
                <BookmarkPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span className="hidden sm:inline">حفظ كقائمة</span>
              </button>
            )}
          </div>

          <div className="flex items-center gap-2 mr-auto">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200"
            >
              إغلاق
            </button>
            <button
              type="button"
              disabled={totalSelectedCount === 0}
              onClick={() => {
                onStartCustomSession();
                onClose();
              }}
              className="min-h-[42px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-xs sm:text-sm font-extrabold flex items-center gap-1.5 transition-colors"
            >
              <Sparkles className="w-4 h-4 shrink-0" />
              <span>ابدأ الاختبار بالمختار ({totalSelectedCount})</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
