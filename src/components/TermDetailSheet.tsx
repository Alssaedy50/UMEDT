import React, { useState, useMemo, useEffect } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  Star,
  Volume2,
  Copy,
  Check,
  Edit3,
  ArrowLeft,
  BookOpen,
  Network,
  ChevronDown,
  ChevronUp,
  X,
  Trash2,
  Plus,
  Sparkles,
  FileText,
  AlertTriangle,
  RefreshCw,
  MessageCircle
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  LexiconCategory,
  TopicArticle,
  TermExample
} from '../types/lexicon';
import { extractTopicExampleSentencesForTerm, resolveTermVocabCategory } from '../utils/studyStudioEngine';
import { deriveCompoundTermMorphology } from '../engine/hybridTranslator';
import { runHybridGcNmtPipeline } from '../engine/hybridTranslator';
import { MobileSafeInput, MobileSafeTextarea } from './MobileSafeInput';
import {
  CachedTermExplanation,
  fetchTermExplanation,
  getCachedTermExplanation
} from '../services/termExplanationService';
import { TermMiniChatPopover } from './TermMiniChatPopover';

interface ConcordanceMatch {
  sourceTermId: string;
  sourceTerm: string;
  sourceTranslation: string;
  en: string;
  ar: string;
}

interface SuggestedRelation {
  relatedTermId: string;
  relatedTerm: string;
  relatedTranslation: string;
  sharedSentenceCount: number;
}

interface TermDetailSheetProps {
  activeDetailTerm: DictionaryTerm;
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  topics?: TopicArticle[];
  detailHistory: string[];
  categoryMeta: Record<
    string,
    { label: string; icon: React.ComponentType<{ className?: string }> }
  >;
  speakingKey: string | null;
  copiedId: string | null;
  concordanceMatches: ConcordanceMatch[];
  suggestedRelations: SuggestedRelation[];
  onBack: () => void;
  onClose: () => void;
  onOpenTermDetail: (termId: string) => void;
  onToggleFavorite: (termId: string, e?: React.MouseEvent) => void;
  onToggleAlreadyKnownTerm?: (termId: string, explicitValue?: boolean) => void;
  onTriggerTTS: (text: string, key: string, lang?: string, rate?: number) => void;
  onCopyToClipboard: (text: string, key: string, label?: string) => void;
  renderAutoLinkedText: (text: string, currentTermId?: string) => React.ReactNode;
  onGraphChipClick: (label: string) => void;
  onUpdateTerm: (updatedTerm: DictionaryTerm) => void;
  onDeleteTerm: (termId: string) => void;
  onAddSentenceToTerm: (termId: string, example: TermExample) => void;
  showToast: (message: string, type?: string) => void;
}

export const TermDetailSheet: React.FC<TermDetailSheetProps> = ({
  activeDetailTerm,
  terms,
  sentences,
  topics = [],
  detailHistory,
  speakingKey,
  copiedId,
  concordanceMatches,
  suggestedRelations,
  onBack,
  onClose,
  onOpenTermDetail,
  onToggleFavorite,
  onToggleAlreadyKnownTerm,
  onTriggerTTS,
  onCopyToClipboard,
  renderAutoLinkedText,
  onGraphChipClick,
  onUpdateTerm,
  onDeleteTerm,
  onAddSentenceToTerm,
  showToast
}) => {
  const [concordanceOpen, setConcordanceOpen] = useState<boolean>(false);
  const [fetchedExplanation, setFetchedExplanation] = useState<CachedTermExplanation | null>(() =>
    getCachedTermExplanation(activeDetailTerm.term)
  );
  const [isFetchingExplanation, setIsFetchingExplanation] = useState<boolean>(false);
  const [miniChatOpen, setMiniChatOpen] = useState<boolean>(false);

  useEffect(() => {
    setFetchedExplanation(getCachedTermExplanation(activeDetailTerm.term));
    setIsFetchingExplanation(false);
    setMiniChatOpen(false);
  }, [activeDetailTerm.id, activeDetailTerm.term]);

  const handleFetchMedicalExplanation = async () => {
    if (isFetchingExplanation) return;
    setIsFetchingExplanation(true);
    try {
      const res = await fetchTermExplanation(activeDetailTerm.term, {
        translationAr: activeDetailTerm.translation,
        forceRefresh: Boolean(fetchedExplanation)
      });
      if (res.ok && res.explanation) {
        setFetchedExplanation(res.explanation);
        const isSavedUserTerm = !activeDetailTerm.id.startsWith('offline-');
        if (isSavedUserTerm) {
          const nextExamples = [...(activeDetailTerm.examples || [])];
          if (
            res.explanation.exampleEn &&
            !nextExamples.some(
              (ex) => ex.en.trim().toLowerCase() === res.explanation!.exampleEn!.trim().toLowerCase()
            )
          ) {
            nextExamples.unshift({
              en: res.explanation.exampleEn,
              ar: res.explanation.exampleAr || ''
            });
          }
          onUpdateTerm({
            ...activeDetailTerm,
            definitionEn: res.explanation.definitionEn || activeDetailTerm.definitionEn,
            definitionAr: res.explanation.definitionAr || activeDetailTerm.definitionAr,
            examples: nextExamples
          });
        }
        showToast(
          res.fromCache
            ? 'تم عرض الشرح المحفوظ أوفلاين'
            : `تم جلب وحفظ الشرح (${res.explanation.sourceLabel})`,
          'success'
        );
      } else {
        showToast(res.errorMessage || 'تعذر جلب الشرح حالياً', 'warning');
      }
    } finally {
      setIsFetchingExplanation(false);
    }
  };
  const [isConfirmingDelete, setIsConfirmingDelete] = useState<boolean>(false);

  // Inline Quick Add Sentence for this Term
  const [isAddingSentence, setIsAddingSentence] = useState<boolean>(false);
  const [newSentEn, setNewSentEn] = useState<string>('');
  const [newSentAr, setNewSentAr] = useState<string>('');

  // Comprehensive Quick Edit Modal State
  const [isEditModalOpen, setIsEditModalOpen] = useState<boolean>(false);

  useAndroidBackHandler(
    Boolean(isEditModalOpen || isConfirmingDelete || miniChatOpen || concordanceOpen),
    () => {
      if (isEditModalOpen) {
        setIsEditModalOpen(false);
        return true;
      }
      if (isConfirmingDelete) {
        setIsConfirmingDelete(false);
        return true;
      }
      if (miniChatOpen) {
        setMiniChatOpen(false);
        return true;
      }
      if (concordanceOpen) {
        setConcordanceOpen(false);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.POPUP
  );
  const [editDraft, setEditDraft] = useState<{
    term: string;
    translation: string;
    phonetic: string;
    pos: string;
    category: LexiconCategory;
    specialty: string;
    umdCode: string;
    definitionAr: string;
    definitionEn: string;
    clinicalNote: string;
    examples: TermExample[];
    synonymsText: string;
    broaderText: string;
    relatedText: string;
  } | null>(null);

  // Independent linked sentences from `sentences` that link to this term (excluding exact duplicates of internal examples)
  const linkedStandaloneSentences = useMemo(() => {
    const directExampleSet = new Set(
      (activeDetailTerm.examples || []).map((e) => e.en.trim().toLowerCase())
    );
    return sentences.filter(
      (s) =>
        (s.linkedTermIds || []).includes(activeDetailTerm.id) &&
        !directExampleSet.has(s.en.trim().toLowerCase())
    );
  }, [sentences, activeDetailTerm]);

  const isMedicalTerm = resolveTermVocabCategory(activeDetailTerm) === 'Medical';
  const effectiveMorphology = useMemo(() => {
    if (!isMedicalTerm) return null;
    if (activeDetailTerm.morphology) return activeDetailTerm.morphology;
    return deriveCompoundTermMorphology(activeDetailTerm.term);
  }, [isMedicalTerm, activeDetailTerm.morphology, activeDetailTerm.term]);

  const topicExampleSentences = useMemo(
    () => extractTopicExampleSentencesForTerm(activeDetailTerm, topics, 2),
    [activeDetailTerm, topics]
  );

  const openFullEditModal = () => {
    setEditDraft({
      term: activeDetailTerm.term,
      translation: activeDetailTerm.translation,
      phonetic: activeDetailTerm.phonetic || '',
      pos: activeDetailTerm.pos || 'Noun',
      category: activeDetailTerm.category,
      specialty: activeDetailTerm.specialty || '',
      umdCode: activeDetailTerm.umdCode || '',
      definitionAr: activeDetailTerm.definitionAr || '',
      definitionEn: activeDetailTerm.definitionEn || '',
      clinicalNote: activeDetailTerm.clinicalNote || '',
      examples:
        Array.isArray(activeDetailTerm.examples) && activeDetailTerm.examples.length > 0
          ? activeDetailTerm.examples.map((ex) => ({ ...ex }))
          : [{ en: '', ar: '' }],
      synonymsText: (activeDetailTerm.relations?.synonyms || []).join(', '),
      broaderText: (activeDetailTerm.relations?.broader || []).join(', '),
      relatedText: (activeDetailTerm.relations?.related || []).join(', ')
    });
    setIsEditModalOpen(true);
  };

  const handleSaveFullEdit = (e: React.FormEvent) => {
    e.preventDefault();
    if (!editDraft) return;

    const cleanExamples = editDraft.examples
      .map((ex) => ({ en: ex.en.trim(), ar: ex.ar.trim() }))
      .filter((ex) => ex.en || ex.ar);

    const parseCsvList = (raw: string) =>
      Array.from(
        new Set(
          raw
            .split(/[,،]/)
            .map((s) => s.trim())
            .filter(Boolean)
        )
      );

    const updated: DictionaryTerm = {
      ...activeDetailTerm,
      term: editDraft.term.trim(),
      termNormalized: editDraft.term.trim().toLowerCase(),
      translation: editDraft.translation.trim(),
      phonetic: '',
      pos: 'term',
      category: 'General',
      specialty: undefined,
      umdCode: undefined,
      definitionAr: editDraft.definitionAr.trim(),
      definitionEn: editDraft.definitionEn.trim(),
      clinicalNote: editDraft.clinicalNote.trim() || undefined,
      examples: cleanExamples,
      relations: {
        synonyms: parseCsvList(editDraft.synonymsText),
        broader: parseCsvList(editDraft.broaderText),
        related: parseCsvList(editDraft.relatedText)
      }
    };

    onUpdateTerm(updated);
    setIsEditModalOpen(false);
    showToast(`Saved all changes to "${updated.term}"`);
  };

  const handleAutoTranslateNewSentence = () => {
    if (!newSentEn.trim()) {
      showToast('Enter the English sentence first to generate its contextual translation.', 'info');
      return;
    }
    const res = runHybridGcNmtPipeline(newSentEn, terms, sentences);
    setNewSentAr(res.layer4FinalOutputAr);
    showToast('Contextual translation generated via GC-NMT');
  };

  const handleConfirmAddSentence = (e: React.FormEvent) => {
    e.preventDefault();
    if (!newSentEn.trim() || !newSentAr.trim()) {
      showToast('Please enter both the English sentence and its translation.', 'info');
      return;
    }
    onAddSentenceToTerm(activeDetailTerm.id, {
      en: newSentEn.trim(),
      ar: newSentAr.trim()
    });
    setNewSentEn('');
    setNewSentAr('');
    setIsAddingSentence(false);
  };

  return (
    <>
      <div
        onClick={onClose}
        className="fixed inset-0 z-[150] bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
      >
        <div
          onClick={(e) => e.stopPropagation()}
          className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col"
        >
          {/* Compact Top Action Bar */}
          <div className="sticky top-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200/80 dark:border-slate-800 px-4 py-2.5 flex items-center justify-between gap-2">
            <div className="flex items-center gap-2 min-w-0">
              {detailHistory.length > 1 && (
                <button
                  type="button"
                  onClick={onBack}
                  className="px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-semibold flex items-center gap-1 shrink-0"
                >
                  <ArrowLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>Back</span>
                </button>
              )}
              <span className="text-xs font-semibold text-slate-500 dark:text-slate-400 break-words">
                Terms
              </span>
            </div>

            <div className="flex items-center gap-1 shrink-0">
              <button
                type="button"
                onClick={(e) => onToggleFavorite(activeDetailTerm.id, e)}
                className={`p-2 rounded-lg transition-colors ${
                  activeDetailTerm.favorite
                    ? 'text-amber-500 bg-amber-500/10'
                    : 'text-slate-400 hover:bg-slate-100 dark:hover:bg-slate-800'
                }`}
                title="Favorite"
              >
                <Star
                  className={`w-4 h-4 ${
                    activeDetailTerm.favorite ? 'fill-amber-400' : ''
                  }`}
                />
              </button>

              <button
                type="button"
                onClick={openFullEditModal}
                className="px-2.5 py-1.5 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-medium flex items-center gap-1 transition-colors whitespace-nowrap"
                title="Edit"
              >
                <Edit3 className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={() => setIsConfirmingDelete((prev) => !prev)}
                className="p-2 rounded-lg text-slate-400 hover:text-rose-500 hover:bg-rose-500/10 transition-colors"
                title="Delete"
              >
                <Trash2 className="w-4 h-4" />
              </button>

              <button
                type="button"
                onClick={onClose}
                className="p-2 rounded-lg text-slate-400 hover:text-slate-900 dark:hover:text-white hover:bg-slate-100 dark:hover:bg-slate-800"
                title="Close"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
          </div>

          {/* Inline Delete Confirmation */}
          {isConfirmingDelete && (
            <div className="px-4 py-2.5 bg-rose-500/10 border-b border-rose-500/30 flex items-center justify-between gap-2 flex-wrap">
              <div className="flex items-center gap-2 text-xs font-semibold text-rose-800 dark:text-rose-200">
                <AlertTriangle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                <span>Permanently delete &ldquo;{activeDetailTerm.term}&rdquo;?</span>
              </div>
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    onDeleteTerm(activeDetailTerm.id);
                    setIsConfirmingDelete(false);
                  }}
                  className="px-3 py-1 rounded-lg bg-rose-600 text-white text-xs font-bold"
                >
                  Delete
                </button>
                <button
                  type="button"
                  onClick={() => setIsConfirmingDelete(false)}
                  className="px-2.5 py-1 rounded-lg bg-white dark:bg-slate-800 text-xs"
                >
                  Cancel
                </button>
              </div>
            </div>
          )}

          {/* Unified Sheet Content — Single Surface with Clean Dividers (Zero Nested Cards) */}
          <div className="px-5 py-4 divide-y divide-slate-200/75 dark:divide-slate-800/80">
            {/* 1. Term Header, Phonetic & Arabic Translation */}
            <div className="pb-4 space-y-2">
              <div
                dir="ltr"
                className="flex items-center justify-between gap-3 flex-wrap"
              >
                <div className="flex items-baseline gap-2.5 flex-wrap">
                  <h1 className="text-lg sm:text-xl font-bold text-slate-900 dark:text-white tracking-tight">
                    {activeDetailTerm.term}
                  </h1>

                  {activeDetailTerm.pos && (
                    <span className="text-[11px] text-slate-400 dark:text-slate-500">
                      ({activeDetailTerm.pos})
                    </span>
                  )}
                </div>


              </div>

              <div dir="auto" className="text-base sm:text-lg font-bold text-emerald-600 dark:text-emerald-400">
                {activeDetailTerm.translation}
              </div>
              <div className="flex flex-wrap items-center gap-2 text-[10px] font-bold">
                <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                  {resolveTermVocabCategory(activeDetailTerm)}
                </span>
                {activeDetailTerm.specialty && (
                  <span className="px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300">
                    {activeDetailTerm.specialty}
                  </span>
                )}
                {onToggleAlreadyKnownTerm && (
                  <button
                    type="button"
                    onClick={() => onToggleAlreadyKnownTerm(activeDetailTerm.id, !activeDetailTerm.alreadyKnown)}
                    className={`px-2.5 py-1 rounded-lg border ${activeDetailTerm.alreadyKnown ? 'bg-emerald-600 text-white border-emerald-600' : 'border-slate-300 dark:border-slate-700 text-slate-600 dark:text-slate-300'}`}
                  >
                    {activeDetailTerm.alreadyKnown ? 'Already known' : 'Mark as known'}
                  </button>
                )}
              </div>
            </div>

            {/* 2. Medical Explanation (Arabic + English) & Automatic Compound Morphology */}
            {(fetchedExplanation ||
              (isMedicalTerm &&
                (activeDetailTerm.definitionAr ||
                  activeDetailTerm.definitionEn ||
                  activeDetailTerm.clinicalNote ||
                  effectiveMorphology))) && (
              <div className="py-3.5 space-y-2.5">
                {(fetchedExplanation?.definitionAr || activeDetailTerm.definitionAr) && (
                  <div className="flex items-start justify-between gap-2">
                    <p
                      dir="auto"
                      className="text-xs sm:text-[13px] text-slate-800 dark:text-slate-100 leading-relaxed flex-1"
                    >
                      {fetchedExplanation?.definitionAr || activeDetailTerm.definitionAr}
                    </p>
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerTTS(
                          fetchedExplanation?.definitionAr || activeDetailTerm.definitionAr || '',
                          `def-ar-tts-${activeDetailTerm.id}`,
                          'ar-SA'
                        )
                      }
                      className="h-6 w-6 rounded-md inline-flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 shrink-0 mt-0.5"
                      title="استمع للشرح العربي"
                      aria-label="Listen to Arabic explanation"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                )}

                {(fetchedExplanation?.definitionEn || activeDetailTerm.definitionEn) && (
                  <p
                    dir="ltr"
                    className="text-xs sm:text-[13px] text-slate-700 dark:text-slate-200 leading-relaxed text-left"
                  >
                    {renderAutoLinkedText(
                      fetchedExplanation?.definitionEn || activeDetailTerm.definitionEn || '',
                      activeDetailTerm.id
                    )}
                  </p>
                )}

                {fetchedExplanation?.exampleEn && (
                  <div className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                    <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed text-left">
                      {fetchedExplanation.exampleEn}
                    </p>
                    {fetchedExplanation.exampleAr && (
                      <p dir="auto" className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
                        {fetchedExplanation.exampleAr}
                      </p>
                    )}
                  </div>
                )}

                {fetchedExplanation?.sourceLabel && (
                  <div className="text-[10px] font-bold text-slate-400 dark:text-slate-500 flex items-center gap-1">
                    <Sparkles className="w-3 h-3 text-violet-500" />
                    <span>{fetchedExplanation.sourceLabel} · محفوظ أوفلاين</span>
                  </div>
                )}

                {activeDetailTerm.clinicalNote && (
                  <p dir="auto" className="text-xs text-amber-700 dark:text-amber-300/90 border-l-2 border-amber-500 pl-2.5 leading-relaxed">
                    <strong className="font-semibold">Clinical Note: </strong>
                    {activeDetailTerm.clinicalNote}
                  </p>
                )}

                {effectiveMorphology && (
                  <div className="mt-2 pt-2 border-t border-slate-200/70 dark:border-slate-700/70 space-y-1.5">
                    <p className="text-xs font-bold text-slate-700 dark:text-slate-200">
                      تحليل أجزاء المصطلح المركّب (Morphology)
                    </p>
                    <div className="flex items-start gap-2 flex-wrap text-xs leading-relaxed">
                      {(effectiveMorphology.parts?.length
                        ? effectiveMorphology.parts
                        : [
                            ...(effectiveMorphology.prefix ? [{ ...effectiveMorphology.prefix, role: 'prefix' as const }] : []),
                            ...(effectiveMorphology.root ? [{ ...effectiveMorphology.root, role: 'root' as const }] : []),
                            ...(effectiveMorphology.suffix ? [{ ...effectiveMorphology.suffix, role: 'suffix' as const }] : [])
                          ]
                      ).map((part, index) => (
                        <span key={`${part.role}-${part.affix}-${index}`} className="inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-emerald-500/10">
                          {index > 0 && <span className="text-slate-400">+</span>}
                          <b dir="ltr" className="font-mono text-emerald-700 dark:text-emerald-400">{part.affix}</b>
                          <span dir="auto" className="text-slate-600 dark:text-slate-300">({part.meaningAr || part.meaningEn})</span>
                        </span>
                      ))}
                    </div>
                    {effectiveMorphology.literalSynthesisAr && (
                      <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                        <b>المعنى التركيبي: </b>
                        {effectiveMorphology.literalSynthesisAr}
                      </p>
                    )}
                  </div>
                )}
              </div>
            )}

            {/* 2b. Automatic Topic Example Sentences (max 2 from study topics) */}
            {topicExampleSentences.length > 0 && (
              <div className="py-3.5 space-y-2.5">
                <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>أمثلة من المواضيع ({topicExampleSentences.length})</span>
                </h2>
                <div className="space-y-2">
                  {topicExampleSentences.map((ex, idx) => (
                    <div key={`${ex.topicId}-${idx}`} className="p-2.5 rounded-xl bg-slate-50 dark:bg-slate-800/50 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-100 leading-relaxed text-left flex-1">
                          {renderAutoLinkedText(ex.en, activeDetailTerm.id)}
                        </p>
                        <button
                          type="button"
                          onClick={() => onTriggerTTS(ex.en, `topic-ex-${activeDetailTerm.id}-${idx}`, 'en-US')}
                          className="p-1 rounded-lg text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 shrink-0"
                          title="استمع للجملة"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {ex.ar && (
                        <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400 leading-relaxed">
                          {ex.ar}
                        </p>
                      )}
                      <div className="text-[10px] font-bold text-emerald-700 dark:text-emerald-400">
                        الموضوع: {ex.topicTitleAr || ex.topicTitleEn}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}

            {/* 3. Contextual Sentences (Clean Divided Rows — No Boxes) */}
            <div className="py-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <h2 className="text-xs font-bold text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                  <FileText className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                  <span>
                    Examples (
                    {(Array.isArray(activeDetailTerm.examples)
                      ? activeDetailTerm.examples.length
                      : 0) + linkedStandaloneSentences.length}
                    )
                  </span>
                </h2>
                <button
                  type="button"
                  onClick={() => setIsAddingSentence((v) => !v)}
                  className="text-xs font-semibold text-emerald-600 dark:text-emerald-400 hover:underline flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add</span>
                </button>
              </div>

              {isAddingSentence && (
                <form
                  onSubmit={handleConfirmAddSentence}
                  className="py-2.5 space-y-2 border-b border-slate-200 dark:border-slate-800"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold text-slate-500">
                      New sentence for {activeDetailTerm.term}
                    </span>
                    <button
                      type="button"
                      onClick={handleAutoTranslateNewSentence}
                      className="text-[11px] font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1"
                    >
                      <Sparkles className="w-3 h-3" />
                      <span>Auto-Translate</span>
                    </button>
                  </div>
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={newSentEn}
                    onValueChange={setNewSentEn}
                    placeholder={`Sentence with ${activeDetailTerm.term}...`}
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-emerald-500"
                    required
                  />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={newSentAr}
                    onValueChange={setNewSentAr}
                    placeholder="Translation (supports Arabic or any language)..."
                    className="w-full px-3 py-2 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-emerald-500"
                    required
                  />
                  <div className="flex items-center gap-2">
                    <button
                      type="submit"
                      className="px-3 py-1.5 rounded-lg bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-bold"
                    >
                      Save
                    </button>
                    <button
                      type="button"
                      onClick={() => setIsAddingSentence(false)}
                      className="px-3 py-1.5 rounded-lg text-xs text-slate-500"
                    >
                      Cancel
                    </button>
                  </div>
                </form>
              )}

              <div className="divide-y divide-slate-100 dark:divide-slate-800/60">
                {(Array.isArray(activeDetailTerm.examples) ? activeDetailTerm.examples : []).map((ex, idx) => (
                  <div key={`direct-${idx}`} className="py-2.5 first:pt-0.5 last:pb-0.5 space-y-1">
                    <div
                      dir="ltr"
                      className="flex items-start justify-between gap-2 text-left"
                    >
                      <p className="text-[13px] text-slate-800 dark:text-slate-100 font-medium leading-relaxed flex-1 min-w-0 break-words">
                        {renderAutoLinkedText(ex.en, activeDetailTerm.id)}
                      </p>
                      <div className="flex items-center gap-0.5 shrink-0 pt-0.5">
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerTTS(
                              ex.en,
                              `sheet-ex-${activeDetailTerm.id}-${idx}`
                            )
                          }
                          className="p-1 rounded text-slate-400 hover:text-emerald-500"
                          title="Pronounce"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            onCopyToClipboard(
                              `${ex.en}\n${ex.ar}`,
                              `copy-ex-${activeDetailTerm.id}-${idx}`,
                              'Sentence copied'
                            )
                          }
                          className="p-1 rounded text-slate-400 hover:text-slate-200"
                          title="Copy"
                        >
                          {copiedId === `copy-ex-${activeDetailTerm.id}-${idx}` ? (
                            <Check className="w-3.5 h-3.5 text-emerald-500" />
                          ) : (
                            <Copy className="w-3.5 h-3.5" />
                          )}
                        </button>
                      </div>
                    </div>
                    <p dir="auto" className="text-xs text-emerald-700 dark:text-emerald-300/95 leading-relaxed">
                      {ex.ar}
                    </p>
                  </div>
                ))}

                {linkedStandaloneSentences.map((sent, idx) => (
                  <div key={`sent-${sent.id}-${idx}`} className="py-2.5 space-y-1">
                    <div
                      dir="ltr"
                      className="flex items-start justify-between gap-2 text-left"
                    >
                      <p className="text-[13px] text-slate-800 dark:text-slate-100 font-medium leading-relaxed flex-1 min-w-0 break-words">
                        {renderAutoLinkedText(sent.en, activeDetailTerm.id)}
                      </p>
                      <button
                        type="button"
                        onClick={() =>
                          onTriggerTTS(sent.en, `sheet-sent-${sent.id}`)
                        }
                        className="p-1 rounded text-slate-400 hover:text-emerald-500 shrink-0 pt-0.5"
                        title="Pronounce"
                      >
                        <Volume2 className="w-3.5 h-3.5" />
                      </button>
                    </div>
                    <p dir="auto" className="text-xs text-emerald-700 dark:text-emerald-300/95 leading-relaxed">
                      {sent.ar}
                    </p>
                  </div>
                ))}
              </div>
            </div>

            {/* 4. Related Terms & Concordance (Compact Inline Footer) */}
            <div className="pt-3.5 space-y-2.5">
              {(activeDetailTerm.relations.synonyms.length > 0 ||
                activeDetailTerm.relations.broader.length > 0 ||
                activeDetailTerm.relations.related.length > 0 ||
                suggestedRelations.length > 0) && (
                <div className="flex items-center gap-x-3 gap-y-1.5 flex-wrap text-xs">
                  <span className="text-slate-400 font-semibold flex items-center gap-1">
                    <Network className="w-3.5 h-3.5 text-emerald-500" />
                    <span>Related:</span>
                  </span>
                  {Array.from(
                    new Set([
                      ...activeDetailTerm.relations.synonyms,
                      ...activeDetailTerm.relations.broader,
                      ...activeDetailTerm.relations.related
                    ])
                  ).map((rel, idx) => (
                    <button
                      key={`rel-${rel}-${idx}`}
                      type="button"
                      onClick={() => onGraphChipClick(rel)}
                      dir="ltr"
                      className="text-emerald-600 dark:text-emerald-400 hover:underline font-medium"
                    >
                      {rel}
                    </button>
                  ))}
                  {suggestedRelations.map((sug, idx) => (
                    <button
                      key={`sug-${sug.relatedTermId}-${idx}`}
                      type="button"
                      onClick={() => onOpenTermDetail(sug.relatedTermId)}
                      dir="ltr"
                      className="text-amber-600 dark:text-amber-400 hover:underline font-medium"
                    >
                      {sug.relatedTerm}
                    </button>
                  ))}
                </div>
              )}

              {concordanceMatches.length > 0 && (
                <div>
                  <button
                    type="button"
                    onClick={() => setConcordanceOpen((o) => !o)}
                    className="flex items-center gap-1.5 text-xs text-slate-500 hover:text-slate-800 dark:hover:text-slate-200"
                  >
                    <span>
                      Occurrences in other terms ({concordanceMatches.length})
                    </span>
                    {concordanceOpen ? (
                      <ChevronUp className="w-3.5 h-3.5" />
                    ) : (
                      <ChevronDown className="w-3.5 h-3.5" />
                    )}
                  </button>
                  {concordanceOpen && (
                    <div className="mt-2 divide-y divide-slate-100 dark:divide-slate-800/60">
                      {concordanceMatches.map((m, idx) => (
                        <div
                          key={idx}
                          onClick={() => onOpenTermDetail(m.sourceTermId)}
                          className="py-2 cursor-pointer text-xs space-y-0.5"
                        >
                          <div
                            dir="ltr"
                            className="font-semibold text-emerald-600 dark:text-emerald-400 text-left"
                          >
                            {m.sourceTerm} ↗
                          </div>
                          <div dir="ltr" className="text-slate-600 dark:text-slate-300 text-left">
                            {m.en}
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              )}
            </div>
          </div>

          {/* Compact Sticky Bottom Action Bar (Small Icons) */}
          <div className="sticky bottom-0 z-20 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-t border-slate-200/80 dark:border-slate-800 px-4 py-2 flex items-center justify-center gap-1.5">
            <button
              type="button"
              onClick={() =>
                onTriggerTTS(activeDetailTerm.term, `main-tts-${activeDetailTerm.id}`, 'en-US', 0.94)
              }
              className={`h-7 w-7 rounded-lg inline-flex items-center justify-center transition-colors ${
                speakingKey === `main-tts-${activeDetailTerm.id}`
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/15'
              }`}
              title="نطق عادي"
              aria-label="Pronounce"
            >
              <Volume2 className="w-3.5 h-3.5" />
            </button>
            <button
              type="button"
              onClick={() =>
                onTriggerTTS(activeDetailTerm.term, `main-tts-slow-${activeDetailTerm.id}`, 'en-US', 0.68)
              }
              className={`h-7 px-2 rounded-lg text-[10px] font-extrabold inline-flex items-center justify-center transition-colors ${
                speakingKey === `main-tts-slow-${activeDetailTerm.id}`
                  ? 'bg-emerald-500 text-slate-950'
                  : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 hover:text-emerald-600'
              }`}
              title="نطق بطيء"
              aria-label="Slow pronunciation"
            >
              0.7x
            </button>
            <button
              type="button"
              onClick={() =>
                onCopyToClipboard(
                  `${activeDetailTerm.term} — ${activeDetailTerm.translation}`,
                  `trans-${activeDetailTerm.id}`,
                  'Term and translation copied'
                )
              }
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:text-slate-800 dark:hover:text-white transition-colors"
              title="نسخ"
              aria-label="Copy"
            >
              {copiedId === `trans-${activeDetailTerm.id}` ? (
                <Check className="w-3.5 h-3.5 text-emerald-500" />
              ) : (
                <Copy className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              disabled={isFetchingExplanation}
              onClick={() => void handleFetchMedicalExplanation()}
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-400 disabled:opacity-50 transition-colors"
              title={fetchedExplanation ? 'تحديث الشرح الطبي' : 'جلب شرح طبي (عربي وإنجليزي)'}
              aria-label="Fetch medical explanation"
            >
              {isFetchingExplanation ? (
                <RefreshCw className="w-3.5 h-3.5 animate-spin" />
              ) : (
                <Sparkles className="w-3.5 h-3.5" />
              )}
            </button>
            <button
              type="button"
              onClick={() => setMiniChatOpen(true)}
              className="h-7 w-7 rounded-lg inline-flex items-center justify-center bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 transition-colors"
              title="اسأل عن هذا المصطلح"
              aria-label="Ask about this term"
            >
              <MessageCircle className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>
      </div>

      {/* ====================================================================
          COMPREHENSIVE EDIT MODAL (All DictionaryTerm Fields)
         ==================================================================== */}
      {isEditModalOpen && editDraft && (
        <div
          onClick={() => setIsEditModalOpen(false)}
          className="fixed inset-0 z-[155] bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4 overflow-y-auto"
        >
          <form
            onClick={(e) => e.stopPropagation()}
            onSubmit={handleSaveFullEdit}
            className="w-full max-w-2xl max-h-[90vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-200 dark:border-slate-800 pb-3">
              <h3 className="text-sm font-bold">
                Edit Term Card ({editDraft.term})
              </h3>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="min-h-[36px] min-w-[36px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Row 1: Term & Translation */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  English Term:
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={editDraft.term}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, term: val })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                  required
                />
              </div>

              <div>
                <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block mb-1">
                  Translation (UMD):
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={editDraft.translation}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, translation: val })
                  }
                  className="w-full px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                  required
                />
              </div>
            </div>

            {/* Pronunciation */}
            <div className="space-y-1">
              <label className="text-xs text-slate-500 block mb-1">
                Phonetic Pronunciation (IPA):
              </label>
              <MobileSafeInput
                type="text"
                dir="ltr"
                value={editDraft.phonetic}
                onValueChange={(val) =>
                  setEditDraft({ ...editDraft, phonetic: val })
                }
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono"
              />
            </div>

            {/* Row 4: Definitions + Clinical Note */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  Translated Definition:
                </label>
                <MobileSafeTextarea
                  rows={3}
                  dir="auto"
                  value={editDraft.definitionAr}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, definitionAr: val })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed"
                  required
                />
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  English Definition:
                </label>
                <MobileSafeTextarea
                  rows={3}
                  dir="auto"
                  value={editDraft.definitionEn}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, definitionEn: val })
                  }
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed"
                />
              </div>
            </div>

            <div>
              <label className="text-xs text-slate-500 block mb-1">
                Clinical Note:
              </label>
              <MobileSafeInput
                type="text"
                dir="auto"
                value={editDraft.clinicalNote}
                onValueChange={(val) =>
                  setEditDraft({ ...editDraft, clinicalNote: val })
                }
                placeholder="Additional diagnostic or pharmacological note..."
                className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
              />
            </div>

            {/* Row 5: Contextual Examples Editor */}
            <div className="space-y-2 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div className="flex items-center justify-between">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                  Contextual Examples ({editDraft.examples.length}):
                </label>
                <button
                  type="button"
                  onClick={() =>
                    setEditDraft({
                      ...editDraft,
                      examples: [...editDraft.examples, { en: '', ar: '' }]
                    })
                  }
                  className="px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold flex items-center gap-1"
                >
                  <Plus className="w-3.5 h-3.5" />
                  <span>Add Example</span>
                </button>
              </div>

              <div className="space-y-2 max-h-48 overflow-y-auto pr-1">
                {editDraft.examples.map((ex, i) => (
                  <div
                    key={i}
                    className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
                  >
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[10px] font-mono text-slate-400">
                        Example #{i + 1}
                      </span>
                      {editDraft.examples.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setEditDraft({
                              ...editDraft,
                              examples: editDraft.examples.filter(
                                (_, idx) => idx !== i
                              )
                            })
                          }
                          className="text-rose-500 hover:text-rose-600 p-1"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      )}
                    </div>
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={ex.en}
                      onValueChange={(val) => {
                        const next = [...editDraft.examples];
                        next[i] = { ...next[i], en: val };
                        setEditDraft({ ...editDraft, examples: next });
                      }}
                      placeholder="English clinical example..."
                      className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-mono"
                    />
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={ex.ar}
                      onValueChange={(val) => {
                        const next = [...editDraft.examples];
                        next[i] = { ...next[i], ar: val };
                        setEditDraft({ ...editDraft, examples: next });
                      }}
                      placeholder="Example translation..."
                      className="w-full px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                ))}
              </div>
            </div>

            {/* Row 6: Knowledge Graph Relations */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 pt-2 border-t border-slate-200 dark:border-slate-800">
              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  Synonyms (comma-separated):
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={editDraft.synonymsText}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, synonymsText: val })
                  }
                  placeholder="Synonym 1, Synonym 2"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  Broader Concepts:
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={editDraft.broaderText}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, broaderText: val })
                  }
                  placeholder="Cardiology, Pathology"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>

              <div>
                <label className="text-xs text-slate-500 block mb-1">
                  Related Terms:
                </label>
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={editDraft.relatedText}
                  onValueChange={(val) =>
                    setEditDraft({ ...editDraft, relatedText: val })
                  }
                  placeholder="Ischemia, Hypoxia"
                  className="w-full px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                />
              </div>
            </div>

            <div className="flex items-center gap-2 pt-3 border-t border-slate-200 dark:border-slate-800">
              <button
                type="submit"
                className="flex-1 min-h-[38px] py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 font-extrabold text-xs"
              >
                Save
              </button>
              <button
                type="button"
                onClick={() => setIsEditModalOpen(false)}
                className="min-h-[38px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-semibold"
              >
                Cancel
              </button>
            </div>
          </form>
        </div>
      )}
      <TermMiniChatPopover
        term={activeDetailTerm.term}
        translationAr={activeDetailTerm.translation}
        open={miniChatOpen}
        onClose={() => setMiniChatOpen(false)}
        onTriggerTTS={onTriggerTTS}
        showToast={showToast}
      />
    </>
  );
};
