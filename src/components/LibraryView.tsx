import React, { useState, useMemo, useRef, useEffect } from 'react';
import {
  Bookmark,
  Layers,
  Check,
  X,
  Volume2,
  Folder,
  Sparkles,
  BookOpen,
  FileText,
  PlusCircle,
  Upload,
  ArrowLeft,
  Search,
  Trash2,
  CheckCircle2,
  AlertCircle,
  FileSpreadsheet,
  ChevronRight,
  ChevronDown,
  Wand2,
  Cloud,
  Download,
  RefreshCw,
  HardDrive,
  GraduationCap,
  Star,
  ExternalLink,
  Network,
  Pill
} from 'lucide-react';
import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  SpacedRepetitionData,
  StudyStats,
  LexiconCategory,
  TermExample,
  MorphologicalAffix,
  ClinicalAbbreviation,
  AcademicExamPackage
} from '../types/lexicon';
import {
  decomposeMedicalWord,
  runHybridGcNmtPipeline,
  lookupQuickWordOrPhraseAr
} from '../engine/hybridTranslator';
import { parseUploadedFile } from '../services/fileParserService';
import {
  normalizeMedicalTermKey,
  getCanonicalTermKey
} from '../utils/termIdentity';
import { FlashcardsStudyStudio } from './FlashcardsStudyStudio';
import { MobileSafeInput, MobileSafeTextarea } from './MobileSafeInput';
import { loadDraft, saveDraft, clearDraft } from '../utils/draftStorage';
import {
  ConciseDataSummary,
  buildConciseDataSummary
} from '../services/telegramBackupService';
import {
  buildCloudLibraryCatalogView,
  downloadCloudLibraryTarget,
  deleteCloudLibraryTargetLocally,
  deleteCloudLibraryTargetPermanently,
  processCloudSyncQueue,
  syncWithRemoteCloudLibrary,
  subscribeToCloudLibraryChanges,
  isCloudSyncOnline,
  computeDeterministicFastHashHex,
  CloudLibraryStateSummary,
  CloudCatalogBookEntry
} from '../services/cloudLibrarySyncService';
import {
  loadAcademicBooks,
  loadMedicalBlocks,
  loadMedicalSubjects,
  toggleBookFavorite,
  saveBookReadingProgress
} from '../services/learningHierarchyService';
import {
  loadQuizQuestions,
  mergeAndDeduplicateQuizQuestions,
  saveQuizQuestions,
  loadQuizAttempts,
  saveQuizAttempt
} from '../services/quizEngineService';
import {
  getLocalMediaRecord,
  downloadRemoteMediaToOfflineCache
} from '../services/mediaStorageService';
import { base64ToUint8Array } from '../utils/downloadHelper';
import {
  importUniversalAiOrLocalContent,
  UniversalImportReport
} from '../services/aiUniversalImportService';
import { AiContentGuideModal } from './AiContentGuideModal';
import { QuizCenterModal } from './QuizCenterModal';
import { DrugImportWorkflowModal } from './DrugImportWorkflowModal';
import { DrugPromptGeneratorModal } from './DrugPromptGeneratorModal';
import { loadMindMaps, MIND_MAPS_UPDATED_EVENT } from '../services/mindMapStorageService';

export interface StagedTermItem {
  id: string;
  term: string;
  translation: string;
  phonetic: string;
  pos: string;
  category: LexiconCategory;
  umdCode?: string;
  definitionAr: string;
  definitionEn: string;
  examples: TermExample[];
  relations: {
    synonyms: string[];
    broader: string[];
    related: string[];
  };
  selected?: boolean;
  isDuplicate?: boolean;
}

export type LibrarySubMode =
  | 'hub'
  | 'favorites'
  | 'add_offline'
  | 'flashcards'
  | 'cloud_library'
  | 'mind_maps';

interface LibraryViewProps {
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  topics?: TopicArticle[];
  studyStats: StudyStats;
  activeCollection: string;
  initialMode?: LibrarySubMode;
  initialDraftTerm?: string;
  initialOpenDrugImport?: boolean;
  onInitialModeConsumed?: () => void;
  onOpenDrugsDictionary?: () => void;
  onOpenCollectionsMenu: () => void;
  onRecordSm2Review: (
    kind: 'term' | 'sentence',
    id: string,
    updatedSrs: SpacedRepetitionData,
    knewIt: boolean
  ) => void;
  onOpenTermDetail: (termId: string) => void;
  onToggleAlreadyKnownTerm?: (termId: string, explicitValue?: boolean) => void;
  onToggleFavoriteTerm: (termId: string, e?: React.MouseEvent) => void;
  onToggleFavoriteSentence: (sentenceId: string, e?: React.MouseEvent) => void;
  onToggleFavoriteTopic?: (topicId: string, e?: React.MouseEvent) => void;
  onOpenTopicFromLibrary?: (topicId: string) => void;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  onSaveManualTerm: (
    newTerm: DictionaryTerm,
    newLinkedSentences: LinkedSentence[]
  ) => void;
  onCommitBatch: (payload: {
    stagedTerms: StagedTermItem[];
    stagedSentences: LinkedSentence[];
    termExampleEnhancements?: Array<{
      termId: string;
      example: { en: string; ar: string };
    }>;
    incomingAffixes?: MorphologicalAffix[];
    incomingAbbreviations?: ClinicalAbbreviation[];
    stayOnCurrentTab?: boolean;
  }) => void;
  onImportFullBackupJson: (rawJson: string) => boolean;
  onImportPackageFile: (
    file: File,
    options?: { importTargetType?: 'all' | 'terms' | 'topics' }
  ) => Promise<void>;
  onImportTopicsBatch?: (incomingTopics: TopicArticle[]) => number;
  onSyncStateUpdated?: (payload: {
    topics: TopicArticle[];
    terms: DictionaryTerm[];
    sentences: LinkedSentence[];
    customAffixes?: MorphologicalAffix[];
    customAbbreviations?: ClinicalAbbreviation[];
  }) => void;
  onUniversalImportComplete?: (report: UniversalImportReport) => void;
  onBackupNowTriggered?: (reason: string) => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
  showToast?: (message: string, type?: string) => void;
}

export const LibraryView: React.FC<LibraryViewProps> = ({
  terms,
  sentences,
  topics = [],
  studyStats,
  activeCollection,
  initialMode,
  initialDraftTerm,
  initialOpenDrugImport,
  onInitialModeConsumed,
  onOpenDrugsDictionary,
  onOpenCollectionsMenu,
  onRecordSm2Review,
  onOpenTermDetail,
  onToggleAlreadyKnownTerm,
  onToggleFavoriteTerm,
  onToggleFavoriteSentence,
  onToggleFavoriteTopic,
  onOpenTopicFromLibrary,
  onTriggerTTS,
  onSaveManualTerm,
  onCommitBatch,
  onImportFullBackupJson,
  onImportPackageFile,
  onImportTopicsBatch,
  onSyncStateUpdated,
  onUniversalImportComplete,
  onBackupNowTriggered,
  onSubPageOpenChange,
  showToast
}) => {
  const [libraryMode, setLibraryMode] = useState<LibrarySubMode>(initialMode || 'hub');
  const [favoritesTab, setFavoritesTab] = useState<'terms' | 'sentences' | 'topics' | 'custom'>('terms');
  const [favSearchQuery, setFavSearchQuery] = useState('');

  // Unified Cloud Library & Selective Download state
  const [cloudFilterTab, setCloudFilterTab] = useState<'all' | 'local' | 'cloud'>('all');
  const [cloudSearchQuery, setCloudSearchQuery] = useState('');
  const [expandedBlockIds, setExpandedBlockIds] = useState<Record<string, boolean>>({
    'block-hematology': true
  });
  const [expandedSubjectIds, setExpandedSubjectIds] = useState<Record<string, boolean>>({
    'subj-hematology': true
  });
  const [busyTargetKey, setBusyTargetKey] = useState<string | null>(null);
  const [syncRevision, setSyncRevision] = useState(0);
  const [isAiGuideOpen, setIsAiGuideOpen] = useState(false);
  const [mindMapCount, setMindMapCount] = useState(() => loadMindMaps().length);
  const [activeExamModal, setActiveExamModal] = useState<AcademicExamPackage | null>(null);
  const [bookPdfPreview, setBookPdfPreview] = useState<{
    title: string;
    url: string;
    bookId?: string;
    isObjectUrl?: boolean;
  } | null>(null);

  useEffect(() => {
    return () => {
      if (bookPdfPreview?.isObjectUrl && bookPdfPreview.url.startsWith('blob:')) {
        try {
          URL.revokeObjectURL(bookPdfPreview.url);
        } catch {
          // ignore
        }
      }
    };
  }, [bookPdfPreview]);

  useEffect(() => {
    const refreshMindMapCount = () => setMindMapCount(loadMindMaps().length);
    refreshMindMapCount();
    window.addEventListener(MIND_MAPS_UPDATED_EVENT, refreshMindMapCount);
    return () => window.removeEventListener(MIND_MAPS_UPDATED_EVENT, refreshMindMapCount);
  }, []);

  useEffect(() => {
    const unsub = subscribeToCloudLibraryChanges(() => {
      setSyncRevision((prev) => prev + 1);
    });
    return unsub;
  }, []);

  // Dynamically refresh the remote cloud catalog index whenever the user opens the Cloud Library view
  // (strictly updates the cloud catalog index ONLY; never auto-downloads into local state).
  const autoCatalogSyncedRef = useRef(false);
  useEffect(() => {
    if (libraryMode !== 'cloud_library') {
      autoCatalogSyncedRef.current = false;
      return;
    }
    if (autoCatalogSyncedRef.current || !isCloudSyncOnline()) return;
    autoCatalogSyncedRef.current = true;
    let cancelled = false;
    setBusyTargetKey('catalog:refresh');
    void syncWithRemoteCloudLibrary({
      localTerms: terms,
      localSentences: sentences,
      localTopics: topics
    })
      .then((res) => {
        if (cancelled) return;
        setSyncRevision((prev) => prev + 1);
        if (res.syncError) {
          showToast?.(`Failed to sync cloud catalog: ${res.syncError}`, 'info');
        }
      })
      .catch(() => {
        // Keep current cached catalog on transient network error
      })
      .finally(() => {
        if (!cancelled) {
          setBusyTargetKey((prev) => (prev === 'catalog:refresh' ? null : prev));
        }
      });
    return () => {
      cancelled = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [libraryMode]);

  const cloudSummary: CloudLibraryStateSummary = useMemo(
    () => {
      if (libraryMode === 'flashcards') {
        return {
          status: 'idle',
          blocks: [],
          subjects: [],
          topics: [],
          books: [],
          exams: [],
          terms: [],
          sentences: [],
          totals: {
            blocks: 0,
            subjects: 0,
            topics: 0,
            books: 0,
            exams: 0,
            downloadedCount: 0,
            availableCount: 0,
            updatesCount: 0
          },
          lastSyncedAt: null
        } as unknown as CloudLibraryStateSummary;
      }
      return buildCloudLibraryCatalogView({
        localTopics: topics,
        localTerms: terms,
        localSentences: sentences
      });
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [libraryMode, topics, terms, sentences, syncRevision]
  );

  const initialManualDraft = useMemo(
    () =>
      loadDraft('library_manual_term', {
        term: '',
        translation: '',
        phonetic: '',
        collection: '',
        defAr: '',
        defEn: '',
        sentenceEn: '',
        sentenceAr: ''
      }),
    []
  );

  // Offline Add & Import state (Popup / Secondary Modals)
  const [activeIngestModal, setActiveIngestModal] = useState<
    'manual_term' | 'file_upload' | 'paste_text' | 'permanent_delete' | null
  >(null);
  const [isDrugImportModalOpen, setIsDrugImportModalOpen] = useState(false);
  const [isDrugPromptModalOpen, setIsDrugPromptModalOpen] = useState(false);
  const [showImportCapabilities, setShowImportCapabilities] = useState(false);

  useEffect(() => {
    if (initialOpenDrugImport) {
      setLibraryMode('add_offline');
      setIsDrugImportModalOpen(true);
      onInitialModeConsumed?.();
    }
  }, [initialOpenDrugImport, onInitialModeConsumed]);
  const [pendingDeleteTarget, setPendingDeleteTarget] = useState<{
    targetType: 'block' | 'subject' | 'topic' | 'book' | 'exam' | 'all_data';
    targetId: string;
    titleLabel: string;
    isDownloaded: boolean;
  } | null>(null);
  const [manualTerm, setManualTerm] = useState(initialManualDraft.term);
  const [manualTranslation, setManualTranslation] = useState(initialManualDraft.translation);
  const [manualPhonetic, setManualPhonetic] = useState(initialManualDraft.phonetic);
  const [manualCollection, setManualCollection] = useState(initialManualDraft.collection);
  const [manualDefAr, setManualDefAr] = useState(initialManualDraft.defAr);
  const [manualDefEn, setManualDefEn] = useState(initialManualDraft.defEn);
  const [manualSentenceEn, setManualSentenceEn] = useState(initialManualDraft.sentenceEn);
  const [manualSentenceAr, setManualSentenceAr] = useState(initialManualDraft.sentenceAr);
  const [addAlsoToFavorites, setAddAlsoToFavorites] = useState(true);
  const [showOptionalManualFields, setShowOptionalManualFields] = useState(false);
  const manualTermInputRef = useRef<HTMLInputElement | null>(null);
  const manualTranslationInputRef = useRef<HTMLInputElement | null>(null);
  const [offlineFeedback, setOfflineFeedback] = useState<{
    type: 'success' | 'error';
    message: string;
  } | null>(null);
  const [lastDataSummary, setLastDataSummary] = useState<ConciseDataSummary | null>(null);

  // File & Batch Import state
  const [importDataType, setImportDataType] = useState<'terms' | 'topics'>('terms');
  const [rawBatchInput, setRawBatchInput] = useState(() => loadDraft<string>('library_batch_paste', ''));
  const [stagedItems, setStagedItems] = useState<StagedTermItem[]>([]);
  const [isParsingFile, setIsParsingFile] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    const hasDraft = Boolean(
      manualTerm.trim() ||
        manualTranslation.trim() ||
        manualPhonetic.trim() ||
        manualCollection.trim() ||
        manualDefAr.trim() ||
        manualDefEn.trim() ||
        manualSentenceEn.trim() ||
        manualSentenceAr.trim()
    );
    if (!hasDraft) {
      clearDraft('library_manual_term');
      return;
    }
    saveDraft('library_manual_term', {
      term: manualTerm,
      translation: manualTranslation,
      phonetic: manualPhonetic,
      collection: manualCollection,
      defAr: manualDefAr,
      defEn: manualDefEn,
      sentenceEn: manualSentenceEn,
      sentenceAr: manualSentenceAr
    });
  }, [
    manualTerm,
    manualTranslation,
    manualPhonetic,
    manualCollection,
    manualDefAr,
    manualDefEn,
    manualSentenceEn,
    manualSentenceAr
  ]);

  useEffect(() => {
    if (!rawBatchInput.trim()) {
      clearDraft('library_batch_paste');
    } else {
      saveDraft('library_batch_paste', rawBatchInput);
    }
  }, [rawBatchInput]);

  useEffect(() => {
    if (initialMode) {
      setLibraryMode(initialMode);
      if (initialDraftTerm && initialDraftTerm.trim()) {
        setManualTerm(initialDraftTerm.trim());
        setActiveIngestModal('manual_term');
      }
      onInitialModeConsumed?.();
    }
  }, [initialMode, initialDraftTerm, onInitialModeConsumed]);

  useEffect(() => {
    const isOpenedPage =
      libraryMode !== 'hub' ||
      Boolean(bookPdfPreview) ||
      Boolean(activeExamModal) ||
      isAiGuideOpen ||
      isDrugImportModalOpen ||
      isDrugPromptModalOpen ||
      showImportCapabilities ||
      activeIngestModal !== null ||
      Boolean(pendingDeleteTarget);
    onSubPageOpenChange?.(isOpenedPage);
    return () => onSubPageOpenChange?.(false);
  }, [
    libraryMode,
    bookPdfPreview,
    activeExamModal,
    isAiGuideOpen,
    isDrugImportModalOpen,
    isDrugPromptModalOpen,
    showImportCapabilities,
    activeIngestModal,
    pendingDeleteTarget,
    onSubPageOpenChange
  ]);

  const existingTermSet = useMemo(() => {
    if (libraryMode === 'flashcards') return new Set<string>();
    return new Set(terms.map((t) => getCanonicalTermKey(t)).filter(Boolean));
  }, [libraryMode, terms]);

  const favoriteTerms = useMemo(() => {
    if (libraryMode === 'flashcards') return [];
    let base = terms.filter((t) => t.favorite);
    if (activeCollection && activeCollection !== 'الكل') {
      base = base.filter((t) => (t.collections || []).includes(activeCollection));
    }
    if (favSearchQuery.trim()) {
      const q = favSearchQuery.toLowerCase().trim();
      base = base.filter(
        (t) =>
          t.term.toLowerCase().includes(q) ||
          t.translation.toLowerCase().includes(q) ||
          t.definitionAr.toLowerCase().includes(q)
      );
    }
    return base;
  }, [libraryMode, terms, activeCollection, favSearchQuery]);

  const favoriteSentences = useMemo(() => {
    if (libraryMode === 'flashcards') return [];
    let base = sentences.filter((s) => s.favorite);
    if (favSearchQuery.trim()) {
      const q = favSearchQuery.toLowerCase().trim();
      base = base.filter(
        (s) =>
          s.en.toLowerCase().includes(q) ||
          s.ar.toLowerCase().includes(q)
      );
    }
    return base;
  }, [libraryMode, sentences, favSearchQuery]);

  const favoriteTopics = useMemo(() => {
    if (libraryMode === 'flashcards') return [];
    let base = topics.filter((t) => t.favorite);
    if (favSearchQuery.trim()) {
      const q = favSearchQuery.toLowerCase().trim();
      base = base.filter(
        (t) =>
          t.title.toLowerCase().includes(q) ||
          (t.titleEn && t.titleEn.toLowerCase().includes(q)) ||
          (t.titleAr && t.titleAr.toLowerCase().includes(q)) ||
          t.subtitle.toLowerCase().includes(q)
      );
    }
    return base;
  }, [libraryMode, topics, favSearchQuery]);

  const customAddedTerms = useMemo(() => {
    if (libraryMode === 'flashcards') return [];
    return terms.filter(
      (t) =>
        t.id.startsWith('u-') ||
        t.id.startsWith('custom-') ||
        t.id.startsWith('topic-term-')
    );
  }, [libraryMode, terms]);

  const totalFavoritesCount = useMemo(() => {
    if (libraryMode === 'flashcards') return 0;
    return (
      terms.filter((t) => t.favorite).length +
      sentences.filter((s) => s.favorite).length +
      topics.filter((t) => t.favorite).length
    );
  }, [libraryMode, terms, sentences, topics]);

  // Study due count for Hub Card 4 badge
  const dueFlashcardsCount = useMemo(() => {
    if (libraryMode === 'flashcards') return 0;
    const now = Date.now();
    const dueTermsCount = terms.filter(
      (t) => t.term?.trim() && t.translation?.trim() && (!t.srsData || t.srsData.nextReviewAt <= now)
    ).length;
    const dueSentencesCount = sentences.filter(
      (s) => s.en?.trim() && s.ar?.trim() && s.srsData && s.srsData.nextReviewAt <= now
    ).length;
    const totalDue = dueTermsCount + dueSentencesCount;
    return totalDue > 0 ? totalDue : terms.length + sentences.length;
  }, [libraryMode, terms, sentences]);

  // Offline auto-assist using local morphology + GC-NMT engine + common vocabulary fallback
  const handleAutoAssistOffline = () => {
    const clean = (manualTermInputRef.current?.value ?? manualTerm).trim();
    if (!clean) {
      setOfflineFeedback({
        type: 'error',
        message: 'Please enter the English term first.'
      });
      return;
    }
    if (clean !== manualTerm) {
      setManualTerm(clean);
    }

    const commonFallbackMap: Record<string, string> = {
      world: 'عالم',
      heart: 'قلب',
      blood: 'دم',
      pressure: 'ضغط',
      'blood pressure': 'ضغط الدم',
      hypertension: 'ارتفاع ضغط الدم',
      hypotension: 'انخفاض ضغط الدم',
      cell: 'خلية',
      pain: 'ألم',
      disease: 'مرض',
      patient: 'مريض',
      treatment: 'علاج',
      therapy: 'معالجة',
      brain: 'دماغ',
      liver: 'كبد',
      kidney: 'كلية',
      lung: 'رئة',
      bone: 'عظم',
      muscle: 'عضلة',
      nerve: 'عصب',
      artery: 'شريان',
      vein: 'وريد',
      fever: 'حمى',
      infection: 'عدوى',
      inflammation: 'التهاب',
      surgery: 'جراحة',
      medicine: 'طب / دواء',
      symptom: 'عرض',
      diagnosis: 'تشخيص',
      syndrome: 'متلازمة',
      acute: 'حاد',
      chronic: 'مزمن',
      normal: 'طبيعي',
      high: 'مرتفع',
      low: 'منخفض',
      health: 'صحة',
      system: 'جهاز / نظام',
      science: 'علم',
      study: 'دراسة',
      test: 'اختبار / فحص'
    };

    const morph = decomposeMedicalWord(clean, terms);
    const quick = lookupQuickWordOrPhraseAr(clean, terms);
    const gcNmt = runHybridGcNmtPipeline(clean, terms, sentences);

    const hasMorph = Boolean(
      morph.prefix || (morph.roots && morph.roots.length > 0) || morph.suffix
    );
    const bestTranslation =
      quick?.translationAr ||
      commonFallbackMap[clean.toLowerCase()] ||
      (hasMorph && morph.synthesizedAr && morph.synthesizedAr !== 'مصطلح أحادي الجذر'
        ? morph.synthesizedAr
        : gcNmt.layer4FinalOutputAr && gcNmt.layer4FinalOutputAr.toLowerCase() !== clean.toLowerCase()
        ? gcNmt.layer4FinalOutputAr
        : '');

    const currentAr = (manualTranslationInputRef.current?.value ?? manualTranslation).trim();
    if (!currentAr && bestTranslation) {
      setManualTranslation(bestTranslation);
      if (manualTranslationInputRef.current) {
        manualTranslationInputRef.current.value = bestTranslation;
      }
      setOfflineFeedback(null);
    }

    const morphSummary = [
      morph.prefix ? `Prefix ${morph.prefix.affix} (${morph.prefix.meaningEn || morph.prefix.meaningAr})` : null,
      ...(morph.roots || []).map((r) => `Root ${r.affix} (${r.meaningEn || r.meaningAr})`),
      morph.suffix ? `Suffix ${morph.suffix.affix} (${morph.suffix.meaningEn || morph.suffix.meaningAr})` : null
    ]
      .filter(Boolean)
      .join(' + ');

    if (!manualDefAr.trim() && morphSummary) {
      setManualDefAr(`Morphology: ${morphSummary}.`);
    }
  };

  const handleSaveManualEntry = (e?: React.FormEvent) => {
    if (e) e.preventDefault();
    const domEn = manualTermInputRef.current?.value ?? '';
    const domAr = manualTranslationInputRef.current?.value ?? '';
    const cleanEn = (domEn || manualTerm).trim();
    const cleanAr = (domAr || manualTranslation).trim();

    const termWords = cleanEn ? cleanEn.replace(/\s+/g, ' ').split(' ') : [];
    const validTermWord = /^[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*$/;
    if (!cleanEn || !cleanAr || termWords.length < 1 || termWords.length > 2 || termWords.some((word) => !validTermWord.test(word))) {
      setOfflineFeedback({
        type: 'error',
        message: 'Enter a 1- or 2-word English term along with its translation (do not enter a full sentence).'
      });
      if (!cleanEn) {
        manualTermInputRef.current?.focus();
      } else {
        manualTranslationInputRef.current?.focus();
      }
      return;
    }

    const newId = `u-manual-${Date.now()}`;
    const examples: TermExample[] = [];
    const linkedSentences: LinkedSentence[] = [];

    if (manualSentenceEn.trim()) {
      const sEn = manualSentenceEn.trim();
      const sAr =
        manualSentenceAr.trim() ||
        runHybridGcNmtPipeline(sEn, terms, sentences).layer4FinalOutputAr ||
        cleanAr;
      examples.push({ en: sEn, ar: sAr });
      linkedSentences.push({
        id: `sen-manual-${Date.now()}`,
        en: sEn,
        ar: sAr,
        category: 'General',
        sourceType: 'manual',
        linkedTermIds: [newId],
        tags: [cleanEn],
        favorite: addAlsoToFavorites,
        createdAt: 'Just now'
      });
    }

    const cleanCollection = manualCollection.trim();
    const newTermObj: DictionaryTerm = {
      id: newId,
      term: cleanEn,
      termNormalized: normalizeMedicalTermKey(cleanEn),
      translation: cleanAr,
      phonetic: manualPhonetic.trim(),
      pos: 'term',
      category: 'General',
      keepEnglish: true,
      favorite: addAlsoToFavorites,
      collections: cleanCollection ? [cleanCollection] : ['Manual Entry'],
      ingestedAt: 'Just now',
      definitionAr: manualDefAr.trim(),
      definitionEn: manualDefEn.trim(),
      examples,
      relations: {
        synonyms: [],
        broader: [],
        related: []
      }
    };

    onSaveManualTerm(newTermObj, linkedSentences);

    setLastDataSummary(
      buildConciseDataSummary({
        terms: [newTermObj],
        sentences: linkedSentences,
        topics: [],
        blocks: [],
        subjects: [],
        questions: [],
        sourceLabel: 'Manual Entry'
      })
    );

    setOfflineFeedback({
      type: 'success',
      message: `Saved "${cleanEn}" (${cleanAr}) successfully.`
    });

    setManualTerm('');
    setManualTranslation('');
    if (manualTermInputRef.current) manualTermInputRef.current.value = '';
    if (manualTranslationInputRef.current) manualTranslationInputRef.current.value = '';
    setManualPhonetic('');
    setManualDefAr('');
    setManualDefEn('');
    setManualSentenceEn('');
    setManualSentenceAr('');
  };

  const parseRawTextToStaged = (
    text: string,
    sourceFileName = 'Offline Import',
    targetTypeOverride?: 'terms' | 'topics'
  ) => {
    const trimmed = text.trim();
    if (!trimmed) return;
    const effectiveTargetType = targetTypeOverride || importDataType;

    // 1. Universal JSON / Markdown ```json ... ``` / High-density || lines / Markdown Hierarchy & Tables / Backups
    const looksStructuredOrRich =
      trimmed.startsWith('{') ||
      trimmed.startsWith('[') ||
      /```(?:json|jsonl|js|ts)?/i.test(trimmed) ||
      trimmed.includes('||') ||
      /^#{1,4}\s*(?:block|subject|topic)\s*:/im.test(trimmed) ||
      /^\|.+\|.+\|$/m.test(trimmed);

    if (looksStructuredOrRich || effectiveTargetType === 'topics') {
      const report = importUniversalAiOrLocalContent({
        rawText: text,
        sourceLabel: sourceFileName,
        syncToCloud: false,
        importTargetType: effectiveTargetType
      });
      if (report.success) {
        onUniversalImportComplete?.(report);
        setSyncRevision((prev) => prev + 1);
        const summary = buildConciseDataSummary({
          terms: report.updatedTerms,
          sentences: report.updatedSentences,
          topics: report.updatedTopics,
          questions: report.updatedState.questions,
          sourceLabel: sourceFileName,
          rawSizeBytes: new Blob([trimmed]).size
        });
        setLastDataSummary(summary);
        setOfflineFeedback({
          type: 'success',
          message: [
            report.messageAr || `Imported successfully (${report.summaryText}).`,
            ...report.warnings.slice(0, 3)
          ].join(' ')
        });
        setRawBatchInput('');
        return;
      }

      if (effectiveTargetType === 'topics' || trimmed.startsWith('{') || trimmed.startsWith('[')) {
        setStagedItems([]);
        setOfflineFeedback({
          type: 'error',
          message: report.messageAr
        });
        return;
      }
    }

    const lines = trimmed
      .split(/\r?\n/)
      .map((l) => l.trim())
      .filter((l) => l.length > 1);

    const nextStaged: StagedTermItem[] = [];
    let rejectedInvalidTerms = 0;
    lines.forEach((line, idx) => {
      const parts = line.includes('\t')
        ? line.split('\t')
        : line.includes(' - ')
        ? line.split(' - ')
        : line.includes(' : ')
        ? line.split(' : ')
        : line.split(',');

      const tEn = (parts[0] || '')
        .trim()
        .replace(/^["']|["']$/g, '')
        .replace(/^\s*[-–—•·*]+\s*/, '')
        .replace(/\s+/g, ' ');
      if (!tEn || tEn.toLowerCase() === 'term') return;
      const termWords = tEn.split(' ');
      const validTermWord =
        /^[A-Za-z0-9α-ωΑ-Ωµμ]+(?:[-'’/+.()[\],][A-Za-z0-9α-ωΑ-Ωµμ+]*)*[+²³)]?$/;
      if (
        termWords.length < 1 ||
        termWords.length > 6 ||
        !/[A-Za-z]/.test(tEn) ||
        termWords.some((word) => !validTermWord.test(word))
      ) {
        rejectedInvalidTerms += 1;
        return;
      }

      const quick = lookupQuickWordOrPhraseAr(tEn, terms);
      const tAr = (parts[1] || '').trim().replace(/^["']|["']$/g, '') || quick?.translationAr || '';
      if (!tAr || !/[\u0600-\u06FF]/.test(tAr) || /^(مصطلح طبي|ترجمة عربية|غير معروف)$/i.test(tAr)) {
        rejectedInvalidTerms += 1;
        return;
      }
      const defAr = (parts[2] || '').trim().replace(/^["']|["']$/g, '');
      const defEn = (parts[3] || '').trim().replace(/^["']|["']$/g, '');

      nextStaged.push({
        id: `stg-line-${Date.now()}-${idx}`,
        term: tEn,
        translation: tAr,
        phonetic: '',
        pos: 'term',
        category: 'General',
        definitionAr: defAr,
        definitionEn: defEn,
        examples: [],
        relations: {
          synonyms: [],
          broader: [],
          related: []
        },
        selected: true,
        isDuplicate: existingTermSet.has(normalizeMedicalTermKey(tEn))
      });
    });

    setStagedItems(nextStaged);
    if (nextStaged.length === 0) {
      setOfflineFeedback({
        type: 'error',
        message: `No valid terms found. Skipped ${rejectedInvalidTerms} invalid records.`
      });
    } else {
      setOfflineFeedback({
        type: 'success',
        message: `Parsed ${nextStaged.length} terms offline. Skipped ${rejectedInvalidTerms} invalid records.`
      });
    }
  };

  const handleFileUpload = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    const lower = file.name.toLowerCase();
    const isZip = lower.endsWith('.zip');
    const isJson = lower.endsWith('.json');

    if (!isZip && !isJson) {
      setOfflineFeedback({
        type: 'error',
        message: 'Unsupported file format. Only .json and .zip files are accepted alongside pasted text.'
      });
      return;
    }

    if (isZip) {
      setIsParsingFile(true);
      try {
        await onImportPackageFile(file, { importTargetType: importDataType });
        const summary = buildConciseDataSummary({
          terms,
          sentences,
          topics,
          sourceLabel: file.name,
          rawSizeBytes: file.size
        });
        setLastDataSummary(summary);
        setOfflineFeedback({
          type: 'success',
          message: `Processed ZIP archive (${file.name}) as ${
            importDataType === 'terms' ? 'Terms' : 'Topics'
          }.`
        });
      } catch (err) {
        setOfflineFeedback({
          type: 'error',
          message: err instanceof Error ? err.message : 'Failed to import ZIP file.'
        });
      } finally {
        setIsParsingFile(false);
      }
      return;
    }

    setIsParsingFile(true);
    try {
      const parsed = await parseUploadedFile(file);
      setRawBatchInput(parsed.extractedText);
      parseRawTextToStaged(parsed.extractedText, file.name, importDataType);
    } catch (err) {
      setOfflineFeedback({
        type: 'error',
        message: err instanceof Error ? err.message : 'Failed to read uploaded JSON file.'
      });
    } finally {
      setIsParsingFile(false);
    }
  };

  const handleCommitStagedBatch = () => {
    const selected = stagedItems.filter((i) => i.selected !== false);
    if (selected.length === 0) return;

    onCommitBatch({
      stagedTerms: selected,
      stagedSentences: [],
      stayOnCurrentTab: true
    });

    setLastDataSummary(
      buildConciseDataSummary({
        terms: selected as unknown as DictionaryTerm[],
        sentences: [],
        topics: [],
        blocks: [],
        subjects: [],
        questions: [],
        sourceLabel: 'Offline Batch Import'
      })
    );

    setStagedItems([]);
    setRawBatchInput('');
    setOfflineFeedback({
      type: 'success',
      message: `Saved ${selected.length} terms to the offline dictionary.`
    });
  };

  const handleDownloadTarget = async (
    targetType: 'block' | 'subject' | 'topic' | 'book' | 'exam' | 'dictionary',
    targetId: string
  ) => {
    if (!isCloudSyncOnline()) {
      showToast?.('Internet connection is required to download from Cloud Library.', 'info');
      return;
    }
    const key = `${targetType}:${targetId}`;
    setBusyTargetKey(key);
    try {
      const res = await downloadCloudLibraryTarget({
        targetType,
        targetId,
        currentTopics: topics,
        currentTerms: terms,
        currentSentences: sentences
      });
      if (res.success) {
        onSyncStateUpdated?.({
          topics: res.updatedTopics,
          terms: res.updatedTerms,
          sentences: res.updatedSentences,
          ...(res.updatedAffixes ? { customAffixes: res.updatedAffixes } : {}),
          ...(res.updatedAbbreviations
            ? { customAbbreviations: res.updatedAbbreviations }
            : {})
        });
        setSyncRevision((prev) => prev + 1);
        onBackupNowTriggered?.(`Cloud Download (${targetType})`);
      }
      showToast?.(res.messageAr, res.success ? 'success' : 'info');
    } finally {
      setBusyTargetKey(null);
    }
  };

  const handleDeleteTargetLocally = async (
    targetType: 'block' | 'subject' | 'topic' | 'book' | 'exam',
    targetId: string
  ) => {
    const key = `${targetType}:${targetId}`;
    setBusyTargetKey(key);
    let completed = false;
    try {
      const res = await deleteCloudLibraryTargetLocally({
        targetType,
        targetId,
        currentTopics: topics,
        currentTerms: terms,
        currentSentences: sentences
      });
      if (!res.success) throw new Error(res.messageAr || 'Failed to delete local copy.');
      onSyncStateUpdated?.({
        topics: res.updatedTopics,
        terms: res.updatedTerms,
        sentences
      });
      setSyncRevision((prev) => prev + 1);
      onBackupNowTriggered?.(`Local Delete (${targetType})`);
      showToast?.(res.messageAr, 'success');
      completed = true;
    } catch (error) {
      showToast?.(error instanceof Error ? error.message : 'An error occurred during local deletion.', 'error');
    } finally {
      setBusyTargetKey(null);
      if (completed) setPendingDeleteTarget(null);
    }
  };

  const handleDeleteTargetPermanently = async (
    targetType: 'block' | 'subject' | 'topic' | 'book' | 'exam' | 'all_data',
    targetId: string
  ) => {
    const key = `perm:${targetType}:${targetId}`;
    setBusyTargetKey(key);
    let completed = false;
    try {
      const res = await deleteCloudLibraryTargetPermanently({
        targetType,
        targetId,
        currentTopics: topics,
        currentTerms: terms,
        currentSentences: sentences
      });
      if (!res.success) throw new Error(res.messageAr || 'Failed to permanently delete.');
      onSyncStateUpdated?.({
        topics: res.updatedTopics,
        terms: res.updatedTerms,
        sentences: res.updatedSentences
      });
      setSyncRevision((prev) => prev + 1);
      onBackupNowTriggered?.(`Permanent Delete (${targetType})`);
      setOfflineFeedback({
        type: 'success',
        message: res.messageAr
      });
      showToast?.(res.messageAr, 'success');
      completed = true;
    } catch (error) {
      const message = error instanceof Error ? error.message : 'An error occurred during permanent deletion.';
      setOfflineFeedback({ type: 'error', message });
      showToast?.(message, 'error');
    } finally {
      setBusyTargetKey(null);
      if (completed) setPendingDeleteTarget(null);
    }
  };

  const closeBookPdfPreview = () => {
    setBookPdfPreview((prev) => {
      if (prev?.isObjectUrl && prev.url.startsWith('blob:') && typeof URL !== 'undefined') {
        try {
          URL.revokeObjectURL(prev.url);
        } catch {
          // ignore
        }
      }
      return null;
    });
  };

  const handleOpenCloudBook = async (bk: CloudCatalogBookEntry) => {
    const localBook = loadAcademicBooks().find((item) => item.id === bk.id);
    const pdfHref = (
      localBook?.downloadUrl ||
      localBook?.pdfUrl ||
      bk.downloadUrl ||
      bk.pdfUrl ||
      ''
    ).trim();
    const idbKey =
      localBook?.mediaIdbKey ||
      (pdfHref.startsWith('http://') || pdfHref.startsWith('https://')
        ? `idb-${computeDeterministicFastHashHex(pdfHref).slice(0, 16)}`
        : '');

    if (localBook) {
      saveBookReadingProgress(bk.id, {
        lastReadPage: Math.max(1, localBook.lastReadPage || 1),
        readingProgressPercent: Math.max(5, localBook.readingProgressPercent || 0)
      });
      setSyncRevision((prev) => prev + 1);
    }

    if (idbKey) {
      const cached = await getLocalMediaRecord(idbKey);
      if (cached?.dataUrl) {
        let previewUrl = cached.dataUrl;
        let isObjectUrl = false;
        if (cached.dataUrl.startsWith('data:') && typeof URL !== 'undefined' && typeof URL.createObjectURL === 'function') {
          try {
            const commaIdx = cached.dataUrl.indexOf(',');
            const header = commaIdx !== -1 ? cached.dataUrl.slice(5, commaIdx) : '';
            const mime = header.split(';')[0] || 'application/pdf';
            const body = commaIdx !== -1 ? cached.dataUrl.slice(commaIdx + 1) : '';
            if (header.includes('base64') && body) {
              const bytes = base64ToUint8Array(body);
              previewUrl = URL.createObjectURL(
                new Blob(
                  [bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer],
                  { type: mime }
                )
              );
              isObjectUrl = true;
            }
          } catch {
            previewUrl = cached.dataUrl;
          }
        }
        setBookPdfPreview({
          title: bk.titleAr || bk.titleEn,
          url: previewUrl,
          bookId: bk.id,
          isObjectUrl
        });
        return;
      }
    }
    if (pdfHref) {
      setBookPdfPreview({
        title: bk.titleAr || bk.titleEn,
        url: pdfHref,
        bookId: bk.id,
        isObjectUrl: false
      });
      return;
    }
    showToast?.('No PDF file is linked to this book currently.', 'info');
  };

  const handleRefreshCloudCatalog = async () => {
    if (!isCloudSyncOnline()) {
      showToast?.('Internet connection is required to refresh the Cloud Library catalog.', 'info');
      return;
    }
    setBusyTargetKey('catalog:refresh');
    try {
      await processCloudSyncQueue({ forceRetryFailed: true });
      const syncRes = await syncWithRemoteCloudLibrary({
        localTerms: terms,
        localSentences: sentences,
        localTopics: topics
      });
      setSyncRevision((prev) => prev + 1);
      if (syncRes.syncError) {
        showToast?.(`Failed to sync cloud repository: ${syncRes.syncError}`, 'info');
      } else if (!syncRes.fetchedFromRemote) {
        showToast?.('Unable to reach the UMEDT-DATA repository right now; check your connection and try again.', 'info');
      } else {
        const cloudTermsCount = syncRes.mirror.terms?.length || 0;
        const skippedNote =
          (syncRes.skippedInvalidRecordsCount || 0) > 0
            ? ` (skipped ${syncRes.skippedInvalidRecordsCount} incomplete records)`
            : '';
        showToast?.(
          cloudTermsCount > 0
            ? `Cloud catalog refreshed (${cloudTermsCount} terms available)${skippedNote}; tap Download to fetch.`
            : `Cloud catalog refreshed${skippedNote}; tap Download on any item to fetch.`
        );
      }
    } finally {
      setBusyTargetKey(null);
    }
  };

  const syncStatusLabelAr: Record<string, string> = {
    synced: 'Synced',
    pending: 'Uploading',
    syncing: 'Syncing...',
    failed: 'Failed'
  };

  const filteredCloudBooks = useMemo(() => {
    const q = cloudSearchQuery.trim().toLowerCase();
    return (cloudSummary.books || []).filter((bk) => {
      if (cloudFilterTab === 'local' && !bk.isDownloaded) return false;
      if (cloudFilterTab === 'cloud' && bk.isDownloaded) return false;
      if (!q) return true;
      return (
        bk.titleAr.toLowerCase().includes(q) ||
        bk.titleEn.toLowerCase().includes(q) ||
        bk.authorsLabel.toLowerCase().includes(q)
      );
    });
  }, [cloudSummary.books, cloudFilterTab, cloudSearchQuery]);

  const filteredCloudExams = useMemo(() => {
    const q = cloudSearchQuery.trim().toLowerCase();
    const downloadedIds = new Set(cloudSummary.downloadedExamIds || []);
    return (cloudSummary.exams || []).filter((ex) => {
      const isDl = downloadedIds.has(ex.id);
      if (cloudFilterTab === 'local' && !isDl) return false;
      if (cloudFilterTab === 'cloud' && isDl) return false;
      if (!q) return true;
      return (
        (ex.titleAr || '').toLowerCase().includes(q) ||
        (ex.titleEn || '').toLowerCase().includes(q) ||
        (ex.descriptionAr || '').toLowerCase().includes(q)
      );
    });
  }, [cloudSummary.exams, cloudSummary.downloadedExamIds, cloudFilterTab, cloudSearchQuery]);

  const filteredDynamicCollections = useMemo(() => {
    const q = cloudSearchQuery.trim().toLowerCase();
    return (cloudSummary.dynamicCollections || []).map((col) => {
      const matchedItems = (col.items || []).filter((it) => {
        if (!q) return true;
        return (
          (it.titleAr || '').toLowerCase().includes(q) ||
          (it.titleEn || '').toLowerCase().includes(q) ||
          (it.summaryAr || '').toLowerCase().includes(q) ||
          (it.summaryEn || '').toLowerCase().includes(q)
        );
      });
      return { ...col, items: matchedItems };
    }).filter((col) => col.items.length > 0);
  }, [cloudSummary.dynamicCollections, cloudSearchQuery]);

  const filteredCloudBlocks = useMemo(() => {
    const q = cloudSearchQuery.trim().toLowerCase();
    return cloudSummary.blocks
      .map((blk) => {
        const subjects = blk.subjects
          .map((subj) => {
            const matchedTopics = subj.topics.filter((tp) => {
              if (cloudFilterTab === 'local' && !tp.isDownloaded) return false;
              if (cloudFilterTab === 'cloud' && tp.isDownloaded) return false;
              if (!q) return true;
              return (
                tp.titleAr.toLowerCase().includes(q) ||
                tp.titleEn.toLowerCase().includes(q) ||
                subj.titleAr.toLowerCase().includes(q) ||
                subj.titleEn.toLowerCase().includes(q) ||
                blk.titleAr.toLowerCase().includes(q) ||
                blk.titleEn.toLowerCase().includes(q)
              );
            });
            return {
              ...subj,
              topics: matchedTopics
            };
          })
          .filter((subj) => {
            if (subj.topics.length > 0) return true;
            if (q) {
              const matchesSubj =
                subj.titleAr.toLowerCase().includes(q) ||
                subj.titleEn.toLowerCase().includes(q) ||
                subj.code.toLowerCase().includes(q);
              if (!matchesSubj) return false;
            }
            if (cloudFilterTab === 'local') return subj.isDownloaded;
            if (cloudFilterTab === 'cloud') return !subj.isDownloaded;
            return true;
          });

        return {
          ...blk,
          subjects
        };
      })
      .filter((blk) => {
        if (blk.subjects.length > 0) return true;
        if (q) {
          const matchesBlk =
            blk.titleAr.toLowerCase().includes(q) ||
            blk.titleEn.toLowerCase().includes(q) ||
            blk.code.toLowerCase().includes(q);
          if (!matchesBlk) return false;
        }
        if (cloudFilterTab === 'local') return blk.isDownloaded;
        if (cloudFilterTab === 'cloud') return !blk.isDownloaded;
        return true;
      });
  }, [cloudSummary.blocks, cloudFilterTab, cloudSearchQuery]);

  // Unified accurate counts across Topics, Standalone Blocks, Books, Exams & Cloud Dictionary
  const cloudCatalogCounts = useMemo(() => {
    const standaloneBlocks = cloudSummary.blocks.filter(
      (b) => b.totalTopicsCount === 0
    );
    const hasDictPack = (cloudSummary.cloudDictionaryTotalCount || 0) > 0 ? 1 : 0;
    const isDictDownloaded =
      hasDictPack === 1 &&
      (cloudSummary.cloudTermsDownloadedCount ?? cloudSummary.cloudDictionaryDownloadedCount ?? 0) >=
        (cloudSummary.cloudTermsTotalCount ?? cloudSummary.cloudDictionaryTotalCount ?? 0);

    const allTotal =
      cloudSummary.totalCloudTopicsCount +
      standaloneBlocks.length +
      (cloudSummary.totalCloudBooksCount || 0) +
      (cloudSummary.totalCloudExamsCount || 0) +
      hasDictPack;

    const localTotal =
      cloudSummary.downloadedTopicsCount +
      standaloneBlocks.filter((b) => b.isDownloaded).length +
      (cloudSummary.downloadedBooksCount || 0) +
      (cloudSummary.downloadedExamsCount || 0) +
      (isDictDownloaded ? 1 : 0);

    const cloudOnlyTotal = Math.max(0, allTotal - localTotal);
    return { allTotal, localTotal, cloudOnlyTotal };
  }, [cloudSummary]);

  return (
    <div className="space-y-2 pb-5">
      {/* ====================================================================
          MODE 1: LIBRARY MAIN HUB (COMPACT CARDS - 1 TO 2 WORDS)
         ==================================================================== */}
      {libraryMode === 'hub' && (
        <div className="space-y-3">
          <div className="grid grid-cols-2 lg:grid-cols-4 gap-3">
            {/* CARD 1: UNIFIED CLOUD LIBRARY */}
            <button
              type="button"
              onClick={() => setLibraryMode('cloud_library')}
              className="group text-left bg-white dark:bg-slate-900 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 rounded-3xl p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <Cloud className="w-5 h-5" />
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold font-mono tabular-nums">
                  {cloudSummary.totalCloudTopicsCount > 0
                    ? `${cloudSummary.downloadedTopicsCount}/${cloudSummary.totalCloudTopicsCount}`
                    : `${cloudCatalogCounts.localTotal}/${cloudCatalogCounts.allTotal}`}
                </span>
              </div>

              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                  Cloud Library
                </h3>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>{syncStatusLabelAr[cloudSummary.overallSyncStatus]}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
            </button>

            {/* CARD 2: FAVORITES */}
            <button
              type="button"
              onClick={() => setLibraryMode('favorites')}
              className="group text-left bg-white dark:bg-slate-900 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 rounded-3xl p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="w-10 h-10 rounded-2xl bg-amber-500/10 border border-amber-500/20 flex items-center justify-center text-amber-600 dark:text-amber-400 shrink-0">
                  <Bookmark className="w-5 h-5 fill-current" />
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-amber-500/10 text-amber-700 dark:text-amber-300 text-[11px] font-extrabold font-mono tabular-nums">
                  {totalFavoritesCount}
                </span>
              </div>

              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                  Favorites
                </h3>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span dir="auto" className="truncate">{activeCollection === 'الكل' ? 'All' : activeCollection}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
            </button>

            {/* CARD 3: ADD & IMPORT */}
            <button
              type="button"
              onClick={() => setLibraryMode('add_offline')}
              className="group text-left bg-white dark:bg-slate-900 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 rounded-3xl p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="w-10 h-10 rounded-2xl bg-emerald-500/10 border border-emerald-500/20 flex items-center justify-center text-emerald-600 dark:text-emerald-400 shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold font-mono tabular-nums">
                  {terms.length.toLocaleString()}
                </span>
              </div>

              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                  Import &amp; Add
                </h3>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>{customAddedTerms.length > 0 ? `${customAddedTerms.length.toLocaleString()} custom` : 'Files · Manual'}</span>
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
            </button>

            {/* CARD 4: FLASHCARDS */}
            <button
              type="button"
              onClick={() => setLibraryMode('flashcards')}
              className="group text-left bg-white dark:bg-slate-900 hover:border-emerald-500/60 dark:hover:border-emerald-500/50 rounded-3xl p-4 border border-slate-200/90 dark:border-slate-800 shadow-xs hover:shadow-md transition-all flex flex-col justify-between gap-3"
            >
              <div className="flex items-center justify-between gap-2 w-full">
                <div className="w-10 h-10 rounded-2xl bg-sky-500/10 border border-sky-500/20 flex items-center justify-center text-sky-600 dark:text-sky-400 shrink-0">
                  <Layers className="w-5 h-5" />
                </div>
                <span className="px-2 py-0.5 rounded-lg bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold font-mono tabular-nums">
                  {dueFlashcardsCount.toLocaleString()}
                </span>
              </div>

              <div className="space-y-0.5 min-w-0">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors truncate">
                  Study &amp; Quiz
                </h3>
                <div className="flex items-center justify-between text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  <span>Cards · MCQ · Spelling</span>
                  <ChevronRight className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                </div>
              </div>
            </button>
          </div>

          {/* Mind-map count summary strip outside the 4-card grid */}
          <div className="rounded-2xl border border-violet-200/80 dark:border-violet-900/50 bg-violet-50/50 dark:bg-violet-950/10 px-4 py-2.5 flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="w-8 h-8 rounded-xl bg-violet-500/10 border border-violet-500/20 flex items-center justify-center text-violet-600 dark:text-violet-400 shrink-0">
                <Network className="w-4 h-4" />
              </div>
              <div className="flex items-center gap-2 flex-wrap min-w-0">
                <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">Interactive Mind Maps</h3>
                <span className="text-[11px] font-bold text-slate-500 dark:text-slate-400">· Total saved maps</span>
              </div>
            </div>
            <span className="px-2.5 py-0.5 rounded-lg bg-violet-500/10 text-violet-700 dark:text-violet-300 text-xs font-extrabold font-mono tabular-nums shrink-0">
              {mindMapCount.toLocaleString()}
            </span>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 1B: UNIFIED CLOUD LIBRARY & SELECTIVE DOWNLOAD MANAGER
         ==================================================================== */}
      {libraryMode === 'cloud_library' && (
        <div className="space-y-2">
          <div className="bg-white dark:bg-slate-900 rounded-2xl p-2.5 sm:p-3.5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-2">
            {/* Top Bar: Clean 2-Row Mobile-Safe Header (Zero Overlap) */}
            <div className="space-y-1.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 min-w-0">
                  <button
                    type="button"
                    onClick={() => setLibraryMode('hub')}
                    className="min-h-[34px] px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors shrink-0"
                  >
                    <ArrowLeft className="w-4 h-4" />
                    <span>Back</span>
                  </button>
                  <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                    Cloud Library
                  </h2>
                </div>

                <span className="min-h-[30px] px-2 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 inline-flex items-center gap-1 whitespace-nowrap shrink-0">
                  {cloudSummary.overallSyncStatus === 'synced' && (
                    <CheckCircle2 className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                  )}
                  {cloudSummary.overallSyncStatus === 'failed' && (
                    <AlertCircle className="w-3.5 h-3.5 text-rose-500 shrink-0" />
                  )}
                  {(cloudSummary.overallSyncStatus === 'pending' ||
                    cloudSummary.overallSyncStatus === 'syncing') && (
                    <RefreshCw
                      className={`w-3.5 h-3.5 text-amber-500 shrink-0 ${
                        cloudSummary.overallSyncStatus === 'syncing' ? 'animate-spin' : ''
                      }`}
                    />
                  )}
                  <span>{syncStatusLabelAr[cloudSummary.overallSyncStatus]}</span>
                </span>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  disabled={busyTargetKey === 'catalog:refresh'}
                  onClick={() => void handleRefreshCloudCatalog()}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors disabled:opacity-50 whitespace-nowrap shrink-0"
                >
                  <RefreshCw
                    className={`w-3.5 h-3.5 ${
                      busyTargetKey === 'catalog:refresh' ? 'animate-spin' : ''
                    }`}
                  />
                  <span>Refresh</span>
                </button>

                <button
                  type="button"
                  onClick={() => setIsAiGuideOpen(true)}
                  className="min-h-[32px] px-2.5 py-1 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-extrabold flex items-center gap-1 transition-colors whitespace-nowrap shrink-0"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>AI Prompt</span>
                </button>
              </div>
            </div>

            {/* Compact Storage Strip */}
            <div className="px-1 py-0.5 flex flex-wrap items-center justify-between gap-1.5 text-[10px] font-bold text-slate-500 dark:text-slate-400">
              <div className="flex items-center gap-2">
                <HardDrive className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>
                  Local: <strong className="font-mono tabular-nums">{cloudSummary.localTotalLabel}</strong>
                </span>
                <span aria-hidden="true">·</span>
                <span>
                  Cloud: <strong className="font-mono tabular-nums">{cloudSummary.cloudTotalLabel}</strong>
                </span>
              </div>

              {(cloudSummary.pendingCount > 0 || cloudSummary.failedCount > 0) && (
                <span className="font-mono tabular-nums text-amber-600 dark:text-amber-400">
                  Pending upload: {cloudSummary.pendingCount}
                </span>
              )}
            </div>

            {/* Responsive 3-Column Filter Tabs (No Overlap on Narrow Screens) */}
            <div className="flex flex-col sm:flex-row items-stretch sm:items-center justify-between gap-1.5">
              <div className="grid grid-cols-3 gap-1 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800/90 w-full sm:w-auto">
                <button
                  type="button"
                  onClick={() => setCloudFilterTab('all')}
                  className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 leading-tight text-center ${
                    cloudFilterTab === 'all'
                      ? 'bg-white dark:bg-slate-900 text-slate-900 dark:text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate">All</span>
                  <span className="font-mono text-[10px] opacity-80">
                    ({cloudCatalogCounts.allTotal})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudFilterTab('local')}
                  className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 leading-tight text-center ${
                    cloudFilterTab === 'local'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate">Local Library</span>
                  <span className="font-mono text-[10px] opacity-85">
                    ({cloudCatalogCounts.localTotal})
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setCloudFilterTab('cloud')}
                  className={`min-h-[34px] px-1.5 sm:px-3 py-1 rounded-lg text-[10px] sm:text-[11px] font-extrabold transition-colors flex items-center justify-center gap-1 leading-tight text-center ${
                    cloudFilterTab === 'cloud'
                      ? 'bg-emerald-600 text-white shadow-xs'
                      : 'text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <span className="truncate">Cloud Library</span>
                  <span className="font-mono text-[10px] opacity-85">
                    ({cloudCatalogCounts.cloudOnlyTotal})
                  </span>
                </button>
              </div>

              <div className="relative flex-1 min-w-0 sm:max-w-md">
                <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
                <MobileSafeInput
                  type="text"
                  dir="auto"
                  value={cloudSearchQuery}
                  onValueChange={setCloudSearchQuery}
                  placeholder="Search..."
                  className="w-full min-h-[36px] pl-9 pr-9 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-medium text-left focus:outline-none focus:border-emerald-500"
                />
                {cloudSearchQuery.length > 0 && (
                  <button
                    type="button"
                    aria-label="Clear search"
                    title="Clear search"
                    onClick={() => setCloudSearchQuery('')}
                    className="absolute right-2 top-1/2 -translate-y-1/2 min-h-[28px] min-w-[28px] rounded-lg text-slate-400 hover:text-rose-500 flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            </div>

            {/* Hierarchical Tree: Blocks -> Subjects -> Topics */}
            <div className="space-y-2.5">
              {filteredCloudBlocks.length === 0 &&
              filteredCloudBooks.length === 0 &&
              filteredCloudExams.length === 0 &&
              filteredDynamicCollections.length === 0 &&
              (cloudSummary.cloudDictionaryTotalCount || 0) === 0 ? (
                <div className="px-3 py-4 text-center rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/70 dark:border-slate-800 text-[11px] font-bold text-slate-500">
                  {!isCloudSyncOnline()
                    ? 'Internet connection is required to load the Cloud Library.'
                    : cloudFilterTab === 'local'
                    ? 'Local Library is empty — download items from Cloud Library.'
                    : 'No items match the current search or filter.'}
                </div>
              ) : (
                filteredCloudBlocks.map((blk) => {
                  const isBlockExpanded = Boolean(expandedBlockIds[blk.id]);
                  const blockBusy = busyTargetKey === `block:${blk.id}`;

                  return (
                    <div
                      key={blk.id}
                      className="rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-950/60 overflow-hidden"
                    >
                      {/* Block Row Header */}
                      <div className="p-3 sm:p-3.5 flex items-center justify-between gap-2.5 bg-white dark:bg-slate-900">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBlockIds((prev) => ({
                              ...prev,
                              [blk.id]: !prev[blk.id]
                            }))
                          }
                          className="flex items-start gap-2 text-left min-w-0 flex-1"
                        >
                          <ChevronDown
                            className={`w-4 h-4 mt-1 text-slate-400 shrink-0 transition-transform ${
                              isBlockExpanded ? 'rotate-180 text-emerald-500' : ''
                            }`}
                          />
                          <div className="min-w-0 flex-1 space-y-1">
                            <h3 dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                              {blk.titleEn || blk.titleAr}
                            </h3>
                            <div className="text-[11px] text-slate-500 dark:text-slate-400 font-bold flex flex-wrap items-center gap-1.5 font-mono tabular-nums">
                              <span>
                                {blk.downloadedTopicsCount}/{blk.totalTopicsCount} topics
                              </span>
                              <span aria-hidden="true">·</span>
                              <span>{blk.sizeLabel}</span>
                              <span aria-hidden="true">·</span>
                              <span
                                className={
                                  blk.isDownloaded
                                    ? 'text-emerald-600 dark:text-emerald-400'
                                    : 'text-amber-600 dark:text-amber-400'
                                }
                              >
                                {blk.isDownloaded
                                  ? 'Local'
                                  : blk.isPartiallyDownloaded
                                  ? 'Partial'
                                  : 'Cloud'}
                              </span>
                            </div>
                          </div>
                        </button>

                        {/* Block Action Buttons */}
                        <div className="flex items-center gap-1.5 shrink-0">
                          {!blk.isDownloaded && (
                            <button
                              type="button"
                              disabled={blockBusy}
                              onClick={() => void handleDownloadTarget('block', blk.id)}
                              className="min-h-[36px] px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1 disabled:opacity-50"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                          )}

                          <button
                            type="button"
                            disabled={blockBusy}
                            aria-label="Delete block"
                            title="Delete block"
                            onClick={() =>
                              setPendingDeleteTarget({
                                targetType: 'block',
                                targetId: blk.id,
                                titleLabel: blk.titleEn || blk.titleAr,
                                isDownloaded: Boolean(blk.isDownloaded || blk.isPartiallyDownloaded)
                              })
                            }
                            className="min-h-[36px] min-w-[36px] p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center disabled:opacity-50"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>

                      {/* Subjects inside Block */}
                      {isBlockExpanded && (
                        <div className="p-2.5 space-y-2 border-t border-slate-100 dark:border-slate-800">
                          {blk.subjects.map((subj) => {
                            const isSubjExpanded = Boolean(expandedSubjectIds[subj.id]);
                            const subjBusy = busyTargetKey === `subject:${subj.id}`;

                            return (
                              <div
                                key={subj.id}
                                className="rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden"
                              >
                                <div className="p-2.5 sm:p-3 flex items-center justify-between gap-2">
                                  <button
                                    type="button"
                                    onClick={() =>
                                      setExpandedSubjectIds((prev) => ({
                                        ...prev,
                                        [subj.id]: !prev[subj.id]
                                      }))
                                    }
                                    className="flex items-start gap-2 text-left min-w-0 flex-1"
                                  >
                                    <ChevronDown
                                      className={`w-4 h-4 mt-0.5 text-slate-400 shrink-0 transition-transform ${
                                        isSubjExpanded ? 'rotate-180 text-emerald-500' : ''
                                      }`}
                                    />
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                                        {subj.titleEn || subj.titleAr}
                                      </div>
                                      <div className="text-[11px] text-slate-500 dark:text-slate-400 font-mono tabular-nums">
                                        {subj.downloadedTopicsCount}/{subj.totalTopicsCount} topics ·{' '}
                                        {subj.sizeLabel} ·{' '}
                                        {subj.isDownloaded ? 'Local' : 'Cloud'}
                                      </div>
                                    </div>
                                  </button>

                                  <div className="flex items-center gap-1.5 shrink-0">
                                    {!subj.isDownloaded && (
                                      <button
                                        type="button"
                                        disabled={subjBusy}
                                        onClick={() =>
                                          void handleDownloadTarget('subject', subj.id)
                                        }
                                        className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center gap-1 disabled:opacity-50"
                                      >
                                        <Download className="w-3 h-3" />
                                        <span>Download</span>
                                      </button>
                                    )}

                                    <button
                                      type="button"
                                      disabled={subjBusy}
                                      aria-label="Delete subject"
                                      title="Delete subject"
                                      onClick={() =>
                                        setPendingDeleteTarget({
                                          targetType: 'subject',
                                          targetId: subj.id,
                                          titleLabel: subj.titleEn || subj.titleAr,
                                          isDownloaded: Boolean(
                                            subj.isDownloaded || subj.isPartiallyDownloaded
                                          )
                                        })
                                      }
                                      className="min-h-[34px] min-w-[34px] p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center disabled:opacity-50"
                                    >
                                      <Trash2 className="w-3.5 h-3.5" />
                                    </button>
                                  </div>
                                </div>

                                {/* Topics inside Subject */}
                                {isSubjExpanded && subj.topics.length > 0 && (
                                  <div className="divide-y divide-slate-100 dark:divide-slate-800/80 border-t border-slate-100 dark:border-slate-800 bg-slate-50/50 dark:bg-slate-950/50">
                                    {subj.topics.map((tp) => {
                                      const tpBusy = busyTargetKey === `topic:${tp.id}`;
                                      return (
                                        <div
                                          key={tp.id}
                                          className="px-3 py-2.5 flex items-center justify-between gap-2 text-xs"
                                        >
                                          <div className="min-w-0 flex-1 space-y-0.5">
                                            <div dir="auto" className="font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                                              {tp.titleEn || tp.titleAr}
                                            </div>
                                            <div className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400 flex items-center gap-1.5">
                                              <span>{tp.sizeLabel}</span>
                                              <span aria-hidden="true">·</span>
                                              <span
                                                className={
                                                  tp.isDownloaded
                                                    ? 'text-emerald-600 dark:text-emerald-400 font-bold'
                                                    : 'text-amber-600 dark:text-amber-400 font-bold'
                                                }
                                              >
                                                {tp.isDownloaded ? 'Local' : 'Cloud'}
                                              </span>
                                            </div>
                                          </div>

                                          <div className="flex items-center gap-1.5 shrink-0">
                                            {tp.isDownloaded ? (
                                              <>
                                                {onOpenTopicFromLibrary && (
                                                  <button
                                                    type="button"
                                                    onClick={() => onOpenTopicFromLibrary(tp.id)}
                                                    className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold text-[11px]"
                                                  >
                                                    Open
                                                  </button>
                                                )}
                                              </>
                                            ) : (
                                              <button
                                                type="button"
                                                disabled={tpBusy}
                                                onClick={() =>
                                                  void handleDownloadTarget('topic', tp.id)
                                                }
                                                className="min-h-[34px] px-2.5 py-1 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-[11px] flex items-center gap-1 disabled:opacity-50"
                                              >
                                                <Download className="w-3 h-3" />
                                                <span>Download</span>
                                              </button>
                                            )}
                                            <button
                                              type="button"
                                              disabled={tpBusy}
                                              aria-label="Delete topic"
                                              title="Delete topic"
                                              onClick={() =>
                                                setPendingDeleteTarget({
                                                  targetType: 'topic',
                                                  targetId: tp.id,
                                                  titleLabel: tp.titleEn || tp.titleAr,
                                                  isDownloaded: tp.isDownloaded
                                                })
                                              }
                                              className="min-h-[34px] min-w-[34px] p-1.5 rounded-lg bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center disabled:opacity-50"
                                            >
                                              <Trash2 className="w-3.5 h-3.5" />
                                            </button>
                                          </div>
                                        </div>
                                      );
                                    })}
                                  </div>
                                )}
                              </div>
                            );
                          })}
                        </div>
                      )}
                    </div>
                  );
                })
              )}
            </div>

            {/* Academic Books & PDF References Section */}
            {filteredCloudBooks.length > 0 && (
              <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-emerald-500" />
                    <span>Books &amp; References ({filteredCloudBooks.length})</span>
                  </span>
                </div>

                <div className="space-y-2">
                  {filteredCloudBooks.map((bk) => {
                    const bkBusy = busyTargetKey === `book:${bk.id}`;
                    return (
                      <div
                        key={bk.id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div dir="auto" className="font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                            {bk.titleEn || bk.titleAr}
                          </div>
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate font-mono tabular-nums">
                            {bk.authorsLabel} · {bk.fileFormat.toUpperCase()} · {bk.sizeLabel}
                            {bk.readingProgressPercent ? ` · ${bk.readingProgressPercent}%` : ''} ·{' '}
                            <span
                              className={
                                bk.isDownloaded
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {bk.isDownloaded ? 'Local' : 'Cloud'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {bk.isDownloaded && (
                            <button
                              type="button"
                              onClick={() => {
                                toggleBookFavorite(bk.id);
                                setSyncRevision((prev) => prev + 1);
                                onBackupNowTriggered?.('Updated book favorite');
                              }}
                              aria-label="Favorite book"
                              className="min-h-[40px] min-w-[40px] rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex items-center justify-center shrink-0"
                            >
                              <Star
                                className={`w-4 h-4 ${
                                  bk.favorite
                                    ? 'fill-amber-400 text-amber-400'
                                    : 'text-slate-400'
                                }`}
                              />
                            </button>
                          )}
                          {bk.isDownloaded ? (
                            <button
                              type="button"
                              onClick={() => void handleOpenCloudBook(bk)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold text-xs whitespace-nowrap shrink-0"
                            >
                              Open
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={bkBusy}
                              onClick={() => void handleDownloadTarget('book', bk.id)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center gap-1 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={bkBusy}
                            aria-label="Delete book"
                            title="Delete book"
                            onClick={() =>
                              setPendingDeleteTarget({
                                targetType: 'book',
                                targetId: bk.id,
                                titleLabel: bk.titleEn || bk.titleAr,
                                isDownloaded: bk.isDownloaded
                              })
                            }
                            className="min-h-[40px] min-w-[40px] p-2 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-700 dark:text-rose-300 flex items-center justify-center disabled:opacity-50 shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Cloud Dictionary & Lexicon Pack (Manual Download Only) */}
            {(cloudSummary.cloudDictionaryTotalCount || 0) > 0 && (() => {
              const totalDict = cloudSummary.cloudDictionaryTotalCount || 0;
              const downloadedDict = cloudSummary.cloudDictionaryDownloadedCount || 0;
              const pendingUpdates =
                cloudSummary.cloudDictionaryUpdateCount ?? Math.max(0, totalDict - downloadedDict);
              const isFullyUpToDate = downloadedDict >= totalDict && pendingUpdates === 0;
              const isUpdateOnly = downloadedDict >= totalDict && pendingUpdates > 0;
              const cloudTermsTotal = cloudSummary.cloudTermsTotalCount ?? 0;
              const cloudTermsDownloaded = cloudSummary.cloudTermsDownloadedCount ?? 0;
              const cloudSentencesTotal = cloudSummary.cloudSentencesTotalCount ?? 0;
              const localOnlyExtraTerms = Math.max(0, terms.length - cloudTermsDownloaded);

              if (cloudFilterTab === 'local' && downloadedDict === 0) return null;
              if (cloudFilterTab === 'cloud' && isFullyUpToDate) return null;

              return (
                <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center justify-between gap-2.5 text-xs">
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="font-extrabold text-slate-900 dark:text-white leading-snug">
                        Cloud Medical Dictionary
                      </div>
                      <div className="text-[11px] font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                        Total local dictionary:{' '}
                        <strong className="font-mono tabular-nums text-emerald-600 dark:text-emerald-400">
                          {terms.length.toLocaleString()}
                        </strong>{' '}
                        terms
                        {localOnlyExtraTerms > 0 && (
                          <span className="text-slate-500 dark:text-slate-400">
                            {' '}
                            ({localOnlyExtraTerms.toLocaleString()} imported locally)
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono tabular-nums flex flex-wrap items-center gap-x-1.5 gap-y-0.5">
                        <span>
                          Cloud: {cloudTermsDownloaded.toLocaleString()}/{cloudTermsTotal.toLocaleString()} terms
                        </span>
                        {cloudSentencesTotal > 0 && (
                          <>
                            <span aria-hidden="true">·</span>
                            <span>{cloudSentencesTotal.toLocaleString()} sentences</span>
                          </>
                        )}
                        <span aria-hidden="true">·</span>
                        <span
                          className={
                            isFullyUpToDate
                              ? 'text-emerald-600 dark:text-emerald-400'
                              : 'text-amber-600 dark:text-amber-400'
                          }
                        >
                          {isFullyUpToDate
                            ? 'Local & Up to date'
                            : isUpdateOnly
                              ? `Update available (${pendingUpdates})`
                              : 'Cloud'}
                        </span>
                      </div>
                    </div>
                    {!isFullyUpToDate && (
                      <button
                        type="button"
                        disabled={busyTargetKey === 'dictionary:all'}
                        onClick={() => void handleDownloadTarget('dictionary', 'all')}
                        className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center gap-1 disabled:opacity-50 whitespace-nowrap shrink-0"
                      >
                        <Download className="w-3.5 h-3.5" />
                        <span>{isUpdateOnly ? 'Update' : 'Download'}</span>
                      </button>
                    )}
                  </div>
                </div>
              );
            })()}

            {/* Academic Exam Packages Section */}
            {filteredCloudExams.length > 0 && (
              <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <GraduationCap className="w-4 h-4 text-emerald-500" />
                    <span>Assessment Exams ({filteredCloudExams.length})</span>
                  </span>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {filteredCloudExams.map((ex) => {
                    const qCount = ex.questions?.length || ex.questionIds?.length || 0;
                    const passPct = ex.passingScorePercent ?? ex.passingPercent;
                    const isExDownloaded = Boolean(
                      cloudSummary.downloadedExamIds?.includes(ex.id)
                    );
                    const exBusy = busyTargetKey === `exam:${ex.id}`;
                    return (
                      <div
                        key={ex.id}
                        className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 flex items-center justify-between gap-2.5 text-xs"
                      >
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div dir="auto" className="font-extrabold text-slate-900 dark:text-white leading-snug break-words">
                            {ex.titleEn || ex.titleAr}
                          </div>
                          <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono tabular-nums truncate">
                            {qCount > 0 ? `${qCount} Qs` : 'Course Exam'}
                            {ex.durationMinutes ? ` · ${ex.durationMinutes} min` : ''}
                            {typeof passPct === 'number' ? ` · Pass ${passPct}%` : ''} ·{' '}
                            <span
                              className={
                                isExDownloaded
                                  ? 'text-emerald-600 dark:text-emerald-400'
                                  : 'text-amber-600 dark:text-amber-400'
                              }
                            >
                              {isExDownloaded ? 'Local' : 'Cloud'}
                            </span>
                          </div>
                        </div>

                        <div className="flex items-center gap-1.5 shrink-0">
                          {isExDownloaded ? (
                            <button
                              type="button"
                              onClick={() => setActiveExamModal(ex)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold text-xs whitespace-nowrap shrink-0"
                            >
                              Start Exam
                            </button>
                          ) : (
                            <button
                              type="button"
                              disabled={exBusy}
                              onClick={() => void handleDownloadTarget('exam', ex.id)}
                              className="min-h-[40px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white font-extrabold text-xs flex items-center gap-1 disabled:opacity-50 whitespace-nowrap shrink-0"
                            >
                              <Download className="w-3.5 h-3.5" />
                              <span>Download</span>
                            </button>
                          )}
                          <button
                            type="button"
                            disabled={exBusy}
                            onClick={() =>
                              setPendingDeleteTarget({
                                targetType: 'exam',
                                targetId: ex.id,
                                titleLabel: ex.titleEn || ex.titleAr,
                                isDownloaded: isExDownloaded
                              })
                            }
                            className="min-h-[40px] px-2.5 py-1.5 rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-300 font-extrabold text-xs flex items-center gap-1 disabled:opacity-50 whitespace-nowrap shrink-0"
                          >
                            <Trash2 className="w-3.5 h-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>
            )}

            {/* Auto-Discovered Extensible Catalog Collections (generic_card fallback) */}
            {filteredDynamicCollections.length > 0 && (
              <div className="pt-2 space-y-2 border-t border-slate-100 dark:border-slate-800">
                <div className="flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200">
                  <span className="flex items-center gap-1.5">
                    <Layers className="w-4 h-4 text-emerald-500" />
                    <span>Auto-Discovered Collections ({filteredDynamicCollections.length})</span>
                  </span>
                </div>

                <div className="space-y-2.5">
                  {filteredDynamicCollections.map((col) => (
                    <div
                      key={col.id}
                      className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-950/70 space-y-2"
                    >
                      <div className="flex items-center justify-between gap-2 text-xs">
                        <span dir="auto" className="font-extrabold text-slate-900 dark:text-white">
                          {col.displayNameEn || col.displayNameAr || col.name || col.id}
                        </span>
                        <span className="text-[11px] font-mono tabular-nums text-slate-500 dark:text-slate-400">
                          {col.items.length} items · {col.contentType}
                        </span>
                      </div>

                      <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                        {col.items.map((item) => {
                          const extHref = item.downloadUrl || item.rawUrl || item.url || '';
                          const cacheKey = extHref
                            ? `idb-${computeDeterministicFastHashHex(extHref).slice(0, 16)}`
                            : '';
                          const cacheBusy = busyTargetKey === `dyn:${col.id}:${item.id}`;
                          return (
                            <div
                              key={item.id}
                              className="p-2.5 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-white dark:bg-slate-900 space-y-1.5 text-xs"
                            >
                              <div dir="auto" className="font-extrabold text-slate-900 dark:text-white break-words">
                                {item.titleEn || item.titleAr || item.id}
                              </div>
                              {(item.summaryEn || item.summaryAr || item.descriptionEn || item.descriptionAr) && (
                                <p dir="auto" className="text-[11px] text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                                  {item.summaryEn || item.summaryAr || item.descriptionEn || item.descriptionAr}
                                </p>
                              )}
                              <div className="flex items-center justify-between gap-2 pt-0.5 text-[11px] text-slate-400">
                                <span className="truncate">
                                  {(item.tags || []).slice(0, 3).join(' · ') || col.id}
                                </span>
                                {extHref && (
                                  <div className="flex items-center gap-1.5 shrink-0">
                                    <button
                                      type="button"
                                      disabled={cacheBusy}
                                      onClick={async () => {
                                        if (!cacheKey) return;
                                        setBusyTargetKey(`dyn:${col.id}:${item.id}`);
                                        try {
                                          const cached = await downloadRemoteMediaToOfflineCache({
                                            url: extHref,
                                            id: cacheKey,
                                            fileName: `${item.id}`,
                                            mimeType: item.mimeType
                                          });
                                          showToast?.(
                                            cached.success
                                              ? 'Saved item for offline access.'
                                              : cached.errorAr || cached.messageAr || 'Failed to save item.',
                                            cached.success ? undefined : 'info'
                                          );
                                        } finally {
                                          setBusyTargetKey(null);
                                        }
                                      }}
                                      className="inline-flex items-center gap-1 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap"
                                      title="Download offline"
                                    >
                                      <Download className="w-3 h-3" />
                                      <span>Offline</span>
                                    </button>
                                    <a
                                      href={extHref}
                                      target="_blank"
                                      rel="noopener noreferrer"
                                      className="inline-flex items-center gap-1 text-emerald-600 dark:text-emerald-400 font-bold whitespace-nowrap shrink-0"
                                    >
                                      <span>Open</span>
                                      <ExternalLink className="w-3 h-3" />
                                    </a>
                                  </div>
                                )}
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 2: DEDICATED FAVORITES PAGE (OPENED ONLY AFTER CLICKING CARD)
         ==================================================================== */}
      {libraryMode === 'favorites' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-3.5">
            <div className="flex flex-wrap items-center justify-start gap-2">
              <button
                type="button"
                onClick={() => setLibraryMode('hub')}
                className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1 transition-colors"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back</span>
              </button>
              <button
                type="button"
                onClick={onOpenCollectionsMenu}
                className="h-8 px-2.5 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border border-emerald-500/20 text-[11px] font-bold flex items-center gap-1.5"
              >
                <Folder className="w-3.5 h-3.5" />
                <span dir="auto">Folder: {activeCollection === 'الكل' ? 'All' : activeCollection}</span>
              </button>
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white ml-1">
                Words &amp; Favorites ({totalFavoritesCount})
              </h2>
            </div>

            {/* Search inside favorites */}
            <div className="relative">
              <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <MobileSafeInput
                type="text"
                dir="auto"
                value={favSearchQuery}
                onValueChange={setFavSearchQuery}
                placeholder="Search favorites..."
                className="w-full min-h-[42px] pl-10 pr-4 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-medium focus:outline-none focus:border-emerald-500"
              />
            </div>

            {/* Sub-tabs inside Favorites Page */}
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2">
              <button
                type="button"
                onClick={() => setFavoritesTab('terms')}
                className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  favoritesTab === 'terms'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <BookOpen className="w-3.5 h-3.5 shrink-0" />
                <span>Terms ({favoriteTerms.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setFavoritesTab('sentences')}
                className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  favoritesTab === 'sentences'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <FileText className="w-3.5 h-3.5 shrink-0" />
                <span>Sentences ({favoriteSentences.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setFavoritesTab('topics')}
                className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  favoritesTab === 'topics'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <Sparkles className="w-3.5 h-3.5 shrink-0" />
                <span>Topics ({favoriteTopics.length})</span>
              </button>

              <button
                type="button"
                onClick={() => setFavoritesTab('custom')}
                className={`min-h-[40px] px-3 py-2 rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  favoritesTab === 'custom'
                    ? 'bg-emerald-600 text-white shadow-xs'
                    : 'bg-slate-100 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <PlusCircle className="w-3.5 h-3.5 shrink-0" />
                <span>Added Locally ({customAddedTerms.length})</span>
              </button>
            </div>
          </div>

          {/* Favorites Tab 1: Favorite Terms */}
          {favoritesTab === 'terms' && (
            <div className="space-y-2.5">
              {favoriteTerms.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 text-center border border-slate-200/80 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-500">
                    No favorite terms yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {favoriteTerms.map((term) => (
                    <div
                      key={term.id}
                      onClick={() => onOpenTermDetail(term.id)}
                      className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40 transition-all cursor-pointer flex items-start justify-between gap-3 shadow-2xs"
                    >
                      <div className="space-y-1 min-w-0 flex-1">
                        <div className="flex items-center gap-2 flex-wrap">
                          <span
                            dir="ltr"
                            className="font-mono font-extrabold text-sm sm:text-base text-slate-900 dark:text-white break-words"
                          >
                            {term.term}
                          </span>
                          <span className="text-xs font-mono text-slate-400">
                            {term.phonetic}
                          </span>
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onTriggerTTS(term.term, `fav-tts-${term.id}`);
                            }}
                            className="p-1.5 rounded-lg text-slate-400 hover:text-emerald-600 hover:bg-emerald-50 dark:hover:bg-emerald-950/50 transition-colors"
                            title="Pronounce term"
                          >
                            <Volume2 className="w-4 h-4" />
                          </button>
                        </div>
                        <p dir="auto" className="text-sm font-bold text-emerald-700 dark:text-emerald-400">
                          {term.translation}
                        </p>
                        <p dir="auto" className="text-xs text-slate-500 dark:text-slate-400 line-clamp-2 leading-relaxed">
                          {term.definitionAr || term.definitionEn}
                        </p>
                      </div>

                      <button
                        type="button"
                        onClick={(e) => onToggleFavoriteTerm(term.id, e)}
                        className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 hover:bg-rose-50 hover:text-rose-500 transition-colors shrink-0"
                        title="Remove from favorites"
                      >
                        <Bookmark className="w-4 h-4 fill-current" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Favorites Tab 2: Favorite Sentences */}
          {favoritesTab === 'sentences' && (
            <div className="space-y-2.5">
              {favoriteSentences.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 text-center border border-slate-200/80 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-500">
                    No saved clinical sentences in favorites yet.
                  </p>
                </div>
              ) : (
                favoriteSentences.map((sen) => (
                  <div
                    key={sen.id}
                    className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-3"
                  >
                    <div className="space-y-1.5 flex-1 min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold">
                          {sen.category}
                        </span>
                        <button
                          type="button"
                          onClick={() => onTriggerTTS(sen.en, `fav-sen-${sen.id}`)}
                          className="p-1 rounded-lg text-slate-400 hover:text-emerald-600"
                        >
                          <Volume2 className="w-4 h-4" />
                        </button>
                      </div>
                      <p
                        dir="ltr"
                        className="text-xs sm:text-sm font-medium text-slate-900 dark:text-slate-100 text-left leading-relaxed"
                      >
                        {sen.en}
                      </p>
                      <p dir="auto" className="text-xs sm:text-sm text-emerald-700 dark:text-emerald-300 leading-relaxed">
                        {sen.ar}
                      </p>
                    </div>
                    <button
                      type="button"
                      onClick={(e) => onToggleFavoriteSentence(sen.id, e)}
                      className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 shrink-0"
                    >
                      <Bookmark className="w-4 h-4 fill-current" />
                    </button>
                  </div>
                ))
              )}
            </div>
          )}

          {/* Favorites Tab 3: Favorite Topics */}
          {favoritesTab === 'topics' && (
            <div className="space-y-2.5">
              {favoriteTopics.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 text-center border border-slate-200/80 dark:border-slate-800">
                  <p className="text-xs font-bold text-slate-500">
                    No favorite topics saved yet.
                  </p>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {favoriteTopics.map((topic) => (
                    <div
                      key={topic.id}
                      onClick={() => onOpenTopicFromLibrary?.(topic.id)}
                      className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40 cursor-pointer flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          {topic.category}
                        </span>
                        <h4 dir="auto" className="text-sm font-extrabold text-slate-900 dark:text-white">
                          {topic.titleEn || topic.titleAr || topic.title}
                        </h4>
                        {topic.titleAr && topic.titleEn && (
                          <p dir="auto" className="text-xs text-slate-500">
                            {topic.titleAr}
                          </p>
                        )}
                      </div>
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          onToggleFavoriteTopic?.(topic.id, e);
                        }}
                        className="p-2 rounded-xl bg-amber-50 dark:bg-amber-950/40 text-amber-500 shrink-0"
                      >
                        <Bookmark className="w-4 h-4 fill-current" />
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}

          {/* Favorites Tab 4: Custom Locally Added Terms */}
          {favoritesTab === 'custom' && (
            <div className="space-y-2.5">
              {customAddedTerms.length === 0 ? (
                <div className="bg-white dark:bg-slate-900 rounded-3xl p-8 text-center border border-slate-200/80 dark:border-slate-800 space-y-3">
                  <p className="text-xs font-bold text-slate-500">
                    You have not added any custom terms manually yet.
                  </p>
                  <button
                    type="button"
                    onClick={() => setLibraryMode('add_offline')}
                    className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <PlusCircle className="w-4 h-4" />
                    <span>Add Term Offline</span>
                  </button>
                </div>
              ) : (
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {customAddedTerms.map((term) => (
                    <div
                      key={term.id}
                      onClick={() => onOpenTermDetail(term.id)}
                      className="bg-white dark:bg-slate-900 rounded-2xl p-4 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500/40 cursor-pointer flex items-start justify-between gap-3"
                    >
                      <div className="space-y-1 min-w-0">
                        <span
                          dir="ltr"
                          className="font-mono font-extrabold text-sm text-slate-900 dark:text-white block"
                        >
                          {term.term}
                        </span>
                        <p dir="auto" className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                          {term.translation}
                        </p>
                        <p dir="auto" className="text-xs text-slate-500 line-clamp-2">{term.definitionAr || term.definitionEn}</p>
                      </div>
                      <span className="px-2 py-1 rounded-lg bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-[11px] font-bold shrink-0">
                        Local
                      </span>
                    </div>
                  ))}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ====================================================================
          MODE 3: ORGANIZED DATA ENTRY & LOCAL UPLOAD HUB (POPUP LAUNCHERS)
         ==================================================================== */}
      {libraryMode === 'add_offline' && (
        <div className="space-y-4">
          <div className="bg-white dark:bg-slate-900 rounded-3xl p-4 sm:p-5 border border-slate-200/80 dark:border-slate-800 shadow-xs space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <button
                  type="button"
                  onClick={() => setLibraryMode('hub')}
                  className="min-h-[40px] px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center gap-1.5"
                >
                  <ArrowLeft className="w-4 h-4" />
                  <span>Back</span>
                </button>
                <h2 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Data Entry, Upload &amp; Management
                </h2>
              </div>

              <input
                ref={fileInputRef}
                type="file"
                accept=".json,.zip"
                onChange={handleFileUpload}
                className="hidden"
              />
            </div>

            {offlineFeedback && (
              <div
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
                  offlineFeedback.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                }`}
              >
                <div className="flex items-center gap-2">
                  {offlineFeedback.type === 'success' ? (
                    <CheckCircle2 className="w-4 h-4 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertCircle className="w-4 h-4 text-rose-500 shrink-0" />
                  )}
                  <span dir="auto">{offlineFeedback.message}</span>
                </div>
                <button
                  type="button"
                  onClick={() => setOfflineFeedback(null)}
                  className="p-1 rounded-lg hover:bg-black/5"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {lastDataSummary && (
              <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-emerald-500/40 flex flex-wrap items-center justify-between gap-2 text-xs font-bold">
                <span dir="auto" className="text-emerald-700 dark:text-emerald-400">
                  {lastDataSummary.sourceLabel}: {lastDataSummary.shortText}
                </span>
                <span className="font-mono text-[11px] text-slate-400">
                  {lastDataSummary.sizeKB} KB
                </span>
              </div>
            )}

            {/* 5 Dedicated Popup Launcher Cards */}
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
              {/* Popup Option 1: AI Prompt Configurator & Generator */}
              <button
                type="button"
                onClick={() => setIsAiGuideOpen(true)}
                className="group p-4 rounded-2xl border-2 border-emerald-500/30 hover:border-emerald-500 bg-emerald-500/5 hover:bg-emerald-500/10 text-left transition-all flex items-center justify-between gap-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Generate AI Prompt
                </h3>
                <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                  <Sparkles className="w-5 h-5" />
                </div>
              </button>

              {/* Popup Option 2: Upload Local File / ZIP / Backup */}
              <button
                type="button"
                onClick={() => setActiveIngestModal('file_upload')}
                className="group p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 bg-slate-50/70 dark:bg-slate-950/60 text-left transition-all flex items-center justify-between gap-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Upload File
                </h3>
                <div className="w-10 h-10 rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                  <Upload className="w-5 h-5" />
                </div>
              </button>

              {/* Popup Option 3: Paste AI Text / Code / High-Density Stream */}
              <button
                type="button"
                onClick={() => setActiveIngestModal('paste_text')}
                className="group p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 bg-slate-50/70 dark:bg-slate-950/60 text-left transition-all flex items-center justify-between gap-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Paste Text
                </h3>
                <div className="w-10 h-10 rounded-2xl bg-purple-500/15 text-purple-600 dark:text-purple-400 flex items-center justify-center shrink-0">
                  <Wand2 className="w-5 h-5" />
                </div>
              </button>

              {/* Popup Option 4: Quick Manual Term Entry */}
              <button
                type="button"
                onClick={() => setActiveIngestModal('manual_term')}
                className="group p-4 rounded-2xl border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 bg-slate-50/70 dark:bg-slate-950/60 text-left transition-all flex items-center justify-between gap-3"
              >
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  Add Term Manually
                </h3>
                <div className="w-10 h-10 rounded-2xl bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center shrink-0">
                  <PlusCircle className="w-5 h-5" />
                </div>
              </button>

              {/* Popup Option 5: Permanent Data Deletion Manager */}
              <button
                type="button"
                onClick={() => setActiveIngestModal('permanent_delete')}
                className="sm:col-span-2 group p-4 rounded-2xl border border-rose-500/30 hover:border-rose-500 bg-rose-500/5 hover:bg-rose-500/10 text-left transition-all flex items-center justify-between gap-3"
              >
                <h3 className="text-sm font-extrabold text-rose-800 dark:text-rose-300">
                  Permanent Deletion
                </h3>
                <div className="w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
              </button>
            </div>

            {/* Dedicated Drug Database Workflow (Strictly Isolated from Medical Terms) */}
            <div className="pt-4 border-t border-slate-200/80 dark:border-slate-800 space-y-3">
              <div className="flex items-center justify-between gap-2 flex-wrap">
                <div className="flex items-center gap-2">
                  <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center">
                    <Pill className="w-4 h-4" />
                  </div>
                  <div>
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Drug Database
                    </h3>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Dedicated drug workflow separate from medical terms · Formats: JSON · XLSX · ZIP
                    </p>
                  </div>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                {/* Operation 1: Import Drug Data */}
                <button
                  type="button"
                  onClick={() => setIsDrugImportModalOpen(true)}
                  className="group p-4 rounded-2xl border-2 border-emerald-500/35 hover:border-emerald-500 bg-emerald-500/5 hover:bg-emerald-500/10 text-left transition-all flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Import Drug Data
                    </h4>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Upload .json, .xlsx, or .zip bundles with images
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-2xl bg-emerald-600 text-white flex items-center justify-center shrink-0">
                    <Upload className="w-5 h-5" />
                  </div>
                </button>

                {/* Operation 2: Generate Drug Data Prompt (Local Only) */}
                <button
                  type="button"
                  onClick={() => setIsDrugPromptModalOpen(true)}
                  className="group p-4 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-emerald-500/60 bg-slate-50/80 dark:bg-slate-950/70 text-left transition-all flex items-center justify-between gap-3"
                >
                  <div className="space-y-0.5 min-w-0">
                    <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                      Generate Drug Data Prompt
                    </h4>
                    <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Create a ready-to-copy prompt for ChatGPT &amp; Gemini
                    </p>
                  </div>
                  <div className="w-10 h-10 rounded-2xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center shrink-0">
                    <Sparkles className="w-5 h-5" />
                  </div>
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ====================================================================
          MODE 4: SMART STUDY STUDIO (SM-2 FLASHCARDS + MCQ + SPELLING QUIZ)
         ==================================================================== */}
      {libraryMode === 'flashcards' && (
        <FlashcardsStudyStudio
          terms={terms}
          sentences={sentences}
          topics={topics}
          onBack={() => setLibraryMode('hub')}
          onTriggerTTS={onTriggerTTS}
          onRecordSm2Review={onRecordSm2Review}
          onToggleFavoriteTerm={onToggleFavoriteTerm}
          onToggleFavoriteSentence={onToggleFavoriteSentence}
          onOpenTermDetail={onOpenTermDetail}
          onToggleAlreadyKnownTerm={onToggleAlreadyKnownTerm}
          onOpenTopicFromLibrary={onOpenTopicFromLibrary}
          showToast={showToast}
        />
      )}

      {/* ====================================================================
          POPUP MODALS FOR DATA ENTRY, UPLOAD, PASTE & PERMANENT DELETION
         ==================================================================== */}

      {/* 1. Popup Modal: Manual Term Entry */}
      {activeIngestModal === 'manual_term' && (
        <div
          onClick={() => {
            if (!manualTerm.trim() && !manualTranslation.trim() && !manualDefAr.trim()) {
              setActiveIngestModal(null);
            }
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-amber-500/10 text-amber-600 dark:text-amber-400 flex items-center justify-center">
                  <PlusCircle className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    Add Term Manually
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    All fields are optional except the English term and its translation
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveIngestModal(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {offlineFeedback && (
              <div
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
                  offlineFeedback.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                }`}
              >
                <span dir="auto">{offlineFeedback.message}</span>
                <button type="button" onClick={() => setOfflineFeedback(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            <form onSubmit={handleSaveManualEntry} noValidate className="space-y-3.5">
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="space-y-1">
                  <div className="flex items-center justify-between gap-2">
                    <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                      English Term *
                    </label>
                    <button
                      type="button"
                      onClick={handleAutoAssistOffline}
                      className="text-[11px] font-extrabold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1 hover:underline"
                    >
                      <Wand2 className="w-3.5 h-3.5" />
                      <span>Auto-Translate</span>
                    </button>
                  </div>
                  <MobileSafeInput
                    ref={manualTermInputRef}
                    type="text"
                    dir="auto"
                    value={manualTerm}
                    onValueChange={(val) => {
                      setManualTerm(val);
                      if (offlineFeedback) setOfflineFeedback(null);
                    }}
                    placeholder="e.g., Cardiomyopathy"
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-mono font-bold text-left focus:outline-none focus:border-emerald-500"
                  />
                </div>

                <div className="space-y-1">
                  <label className="text-xs font-extrabold text-slate-700 dark:text-slate-200 block">
                    Translation *
                  </label>
                  <MobileSafeInput
                    ref={manualTranslationInputRef}
                    type="text"
                    dir="auto"
                    value={manualTranslation}
                    onValueChange={(val) => {
                      setManualTranslation(val);
                      if (offlineFeedback) setOfflineFeedback(null);
                    }}
                    placeholder="Enter translation (Arabic or English)..."
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs sm:text-sm font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                <div className="flex items-center gap-3">
                  <label className="inline-flex items-center gap-1.5 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={addAlsoToFavorites}
                      onChange={(e) => setAddAlsoToFavorites(e.target.checked)}
                      className="w-4 h-4 rounded text-emerald-600 focus:ring-emerald-500"
                    />
                    <span>Add to Favorites</span>
                  </label>

                  <button
                    type="button"
                    onClick={() => setShowOptionalManualFields((prev) => !prev)}
                    className="text-xs font-bold text-emerald-600 dark:text-emerald-400 inline-flex items-center gap-1"
                  >
                    <ChevronDown
                      className={`w-3.5 h-3.5 transition-transform ${
                        showOptionalManualFields ? 'rotate-180' : ''
                      }`}
                    />
                    <span>
                      {showOptionalManualFields
                        ? 'Hide Optional Fields'
                        : 'More Fields (Optional)'}
                    </span>
                  </button>
                </div>

                <button
                  type="submit"
                  className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs transition-all"
                >
                  <Check className="w-4 h-4" />
                  <span>Save Term</span>
                </button>
              </div>

              {showOptionalManualFields && (
                <div className="space-y-3 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="grid grid-cols-1 gap-3">
                    <div className="space-y-1">
                      <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                        Folder (Optional)
                      </label>
                      <MobileSafeInput
                        type="text"
                        dir="auto"
                        value={manualCollection}
                        onValueChange={setManualCollection}
                        placeholder="Manual Entry"
                        className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                      />
                    </div>
                  </div>

                  <div className="space-y-1">
                    <label className="text-xs font-bold text-slate-600 dark:text-slate-300 block">
                      Definition (Optional)
                    </label>
                    <MobileSafeTextarea
                      rows={2}
                      dir="auto"
                      value={manualDefAr}
                      onValueChange={setManualDefAr}
                      placeholder="Short definition (optional)..."
                      className="w-full p-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={manualSentenceEn}
                      onValueChange={setManualSentenceEn}
                      placeholder="Example sentence (optional)..."
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs text-left"
                    />
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={manualSentenceAr}
                      onValueChange={setManualSentenceAr}
                      placeholder="Sentence translation (optional)..."
                      className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>
                </div>
              )}
            </form>
          </div>
        </div>
      )}

      {/* 2. Unified Popup Modal: File Upload & Paste Text */}
      {(activeIngestModal === 'file_upload' || activeIngestModal === 'paste_text') && (
        <div
          onClick={() => {
            if (
              activeIngestModal === 'file_upload' ||
              (!rawBatchInput.trim() && stagedItems.length === 0)
            ) {
              setActiveIngestModal(null);
            }
          }}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-sky-500/15 text-sky-600 dark:text-sky-400 flex items-center justify-center">
                  {activeIngestModal === 'file_upload' ? (
                    <Upload className="w-4 h-4" />
                  ) : (
                    <Wand2 className="w-4 h-4" />
                  )}
                </div>
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  {activeIngestModal === 'file_upload' ? 'Upload File' : 'Paste Text'}
                </h3>
              </div>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => setShowImportCapabilities(true)}
                  className="min-h-[40px] px-3 rounded-xl bg-sky-500/10 text-sky-700 dark:text-sky-300 text-[11px] font-extrabold inline-flex items-center gap-1.5"
                >
                  <BookOpen className="w-4 h-4" />
                  <span>Guide</span>
                </button>
                <button
                  type="button"
                  onClick={() => setActiveIngestModal(null)}
                  className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {/* Mode Switcher Tabs: File Upload vs Paste Text */}
            <div className="grid grid-cols-2 gap-2 p-1 rounded-2xl bg-slate-100 dark:bg-slate-800">
              <button
                type="button"
                onClick={() => {
                  setActiveIngestModal('file_upload');
                  setOfflineFeedback(null);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  activeIngestModal === 'file_upload'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Upload className="w-3.5 h-3.5" />
                <span>Upload File</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setActiveIngestModal('paste_text');
                  setOfflineFeedback(null);
                }}
                className={`min-h-[40px] rounded-xl text-xs font-extrabold flex items-center justify-center gap-1.5 transition-all ${
                  activeIngestModal === 'paste_text'
                    ? 'bg-white dark:bg-slate-900 text-emerald-700 dark:text-emerald-300 shadow-xs'
                    : 'text-slate-600 dark:text-slate-300'
                }`}
              >
                <Wand2 className="w-3.5 h-3.5" />
                <span>Paste Text</span>
              </button>
            </div>

            {/* Shared Data Type Selector */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => {
                  setImportDataType('terms');
                  setOfflineFeedback(null);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
                  importDataType === 'terms'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <FileText className="w-4 h-4 shrink-0" />
                <span>Terms</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setImportDataType('topics');
                  setStagedItems([]);
                  setOfflineFeedback(null);
                }}
                className={`min-h-[42px] px-3 py-2 rounded-xl border text-xs font-extrabold flex items-center justify-center gap-2 transition-all ${
                  importDataType === 'topics'
                    ? 'bg-emerald-600 text-white border-emerald-600 shadow-xs'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200'
                }`}
              >
                <Layers className="w-4 h-4 shrink-0" />
                <span>Topics</span>
              </button>
            </div>

            {offlineFeedback && (
              <div
                className={`p-3 rounded-2xl border flex items-center justify-between gap-3 text-xs font-bold ${
                  offlineFeedback.type === 'success'
                    ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-800 dark:text-emerald-300'
                    : 'bg-rose-500/10 border-rose-500/30 text-rose-800 dark:text-rose-300'
                }`}
              >
                <span dir="auto">{offlineFeedback.message}</span>
                <button type="button" onClick={() => setOfflineFeedback(null)}>
                  <X className="w-4 h-4" />
                </button>
              </div>
            )}

            {activeIngestModal === 'file_upload' ? (
              <button
                type="button"
                disabled={isParsingFile}
                onClick={() => fileInputRef.current?.click()}
                className="w-full p-6 rounded-2xl border-2 border-dashed border-emerald-500/40 hover:border-emerald-500 bg-emerald-500/5 hover:bg-emerald-500/10 text-center flex flex-col items-center justify-center gap-2.5 transition-all"
              >
                <div className="w-12 h-12 rounded-2xl bg-emerald-600 text-white flex items-center justify-center">
                  <FileSpreadsheet className="w-6 h-6" />
                </div>
                <div className="space-y-1">
                  <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                    {isParsingFile
                      ? 'Reading and parsing file...'
                      : `Choose File (${importDataType === 'terms' ? 'Terms' : 'Topics'})`}
                  </h4>
                  <p className="text-xs font-bold text-slate-500 dark:text-slate-400">
                    .json · .zip
                  </p>
                </div>
              </button>
            ) : (
              <div className="space-y-3">
                <MobileSafeTextarea
                  rows={8}
                  dir="auto"
                  value={rawBatchInput}
                  onValueChange={setRawBatchInput}
                  placeholder={
                    importDataType === 'terms'
                      ? 'Paste term lines (TERM || ...) or JSON...'
                      : 'Paste topic JSON payload...'
                  }
                  className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed"
                />

                <div className="flex items-center justify-between gap-2 flex-wrap">
                  <button
                    type="button"
                    onClick={() => {
                      setActiveIngestModal(null);
                      setIsAiGuideOpen(true);
                    }}
                    className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5"
                  >
                    <Sparkles className="w-3.5 h-3.5" />
                    <span>Generate Prompt</span>
                  </button>

                  <button
                    type="button"
                    onClick={() =>
                      parseRawTextToStaged(
                        rawBatchInput,
                        importDataType === 'terms'
                          ? 'Pasted Text (Terms)'
                          : 'Pasted Text (Topics)',
                        importDataType
                      )
                    }
                    className="min-h-[42px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-sm"
                  >
                    <Wand2 className="w-4 h-4" />
                    <span>Parse &amp; Import</span>
                  </button>
                </div>
              </div>
            )}

            {stagedItems.length > 0 && (
              <div className="space-y-3 pt-3 border-t border-slate-200 dark:border-slate-800">
                <div className="flex items-center justify-between flex-wrap gap-2">
                  <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                    Terms Ready to Save ({stagedItems.filter((i) => i.selected !== false).length}):
                  </span>
                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={() => setStagedItems([])}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold text-slate-600 dark:text-slate-300 inline-flex items-center gap-1"
                    >
                      <Trash2 className="w-3.5 h-3.5" />
                      <span>Clear</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleCommitStagedBatch();
                        setActiveIngestModal(null);
                      }}
                      className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                    >
                      <Check className="w-4 h-4" />
                      <span>
                        Save All ({stagedItems.filter((i) => i.selected !== false).length})
                      </span>
                    </button>
                  </div>
                </div>

                <div className="max-h-56 overflow-y-auto space-y-2 pr-1">
                  {stagedItems.map((item, idx) => (
                    <div
                      key={item.id}
                      className="p-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3"
                    >
                      <label className="flex items-center gap-3 flex-1 min-w-0 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={item.selected !== false}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setStagedItems((prev) =>
                              prev.map((it, i) =>
                                i === idx ? { ...it, selected: checked } : it
                              )
                            );
                          }}
                          className="w-4 h-4 rounded text-emerald-600"
                        />
                        <div className="min-w-0 flex-1">
                          <div className="flex items-center gap-2 flex-wrap">
                            <span
                              dir="ltr"
                              className="font-mono font-extrabold text-xs text-slate-900 dark:text-white"
                            >
                              {item.term}
                            </span>
                            <span dir="auto" className="text-xs font-bold text-emerald-600 dark:text-emerald-400">
                              {item.translation}
                            </span>
                          </div>
                        </div>
                      </label>
                    </div>
                  ))}
                </div>
              </div>
            )}
          </div>
        </div>
      )}

      {/* 4. Popup Modal: Permanent Deletion Manager (Blocks, Subjects, Topics, Books, Exams, All Data) */}
      {activeIngestModal === 'permanent_delete' && (
        <div
          onClick={() => setActiveIngestModal(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[88dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-6 shadow-2xl space-y-4"
          >
            <div className="flex items-center justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-2">
                <div className="w-9 h-9 rounded-xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center">
                  <Trash2 className="w-4 h-4" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    Permanent Data Deletion (App &amp; Cloud)
                  </h3>
                  <p className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                    Permanently deletes a block, subject, or topic from local storage and Cloud Library
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setActiveIngestModal(null)}
                className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {/* Blocks List for Permanent Deletion */}
            <div className="space-y-2.5">
              <h4 className="text-xs font-extrabold text-slate-700 dark:text-slate-300">
                Academic Blocks &amp; Contents ({cloudSummary.blocks.length})
              </h4>
              {cloudSummary.blocks.length === 0 ? (
                <div className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-500 text-center">
                  No blocks registered yet.
                </div>
              ) : (
                <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
                  {cloudSummary.blocks.map((blk) => (
                    <div
                      key={blk.id}
                      className="p-3 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-3"
                    >
                      <div className="min-w-0">
                        <div dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                          {blk.titleEn || blk.titleAr}
                        </div>
                        <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400 font-mono">
                          {blk.code} · {blk.subjects.length} subjects · {blk.totalTopicsCount} topics
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() =>
                          setPendingDeleteTarget({
                            targetType: 'block',
                            targetId: blk.id,
                            titleLabel: blk.titleEn || blk.titleAr,
                            isDownloaded: Boolean(blk.isDownloaded || blk.isPartiallyDownloaded)
                          })
                        }
                        className="min-h-[38px] px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
                      >
                        <Trash2 className="w-3.5 h-3.5" />
                        <span>Delete Permanently</span>
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>

            {/* Wipe All Data Permanently Option */}
            <div className="pt-3 border-t border-slate-200 dark:border-slate-800 flex items-center justify-between gap-3 flex-wrap">
              <div className="space-y-0.5">
                <div className="text-xs font-extrabold text-rose-700 dark:text-rose-400">
                  Wipe All Data Permanently
                </div>
                <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                  Deletes all blocks, subjects, topics, terms, books, and exams from both app and cloud
                </div>
              </div>
              <button
                type="button"
                onClick={() =>
                  setPendingDeleteTarget({
                    targetType: 'all_data',
                    targetId: 'all',
                    titleLabel: 'All App & Cloud Library Data',
                    isDownloaded: true
                  })
                }
                className="min-h-[40px] px-4 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <Trash2 className="w-4 h-4" />
                <span>Delete All Data</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* 5. Popup Modal: Delete Confirmation (Local Only vs Permanent App + Cloud) */}
      {pendingDeleteTarget && (
        <div
          onClick={() => setPendingDeleteTarget(null)}
          className="fixed inset-0 z-50 bg-black/65 backdrop-blur-xs flex items-center justify-center p-3 sm:p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 shadow-2xl space-y-4"
          >
            <div className="flex items-start justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <div className="w-10 h-10 rounded-2xl bg-rose-500/15 text-rose-600 dark:text-rose-400 flex items-center justify-center shrink-0">
                  <Trash2 className="w-5 h-5" />
                </div>
                <div>
                  <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                    Confirm Data Deletion
                  </h3>
                  <p dir="auto" className="text-xs font-bold text-rose-600 dark:text-rose-400 mt-0.5 break-words">
                    {pendingDeleteTarget.titleLabel}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setPendingDeleteTarget(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <p className="text-xs font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
              {pendingDeleteTarget.targetType === 'block'
                ? 'Choose the deletion type for this block and its subjects, topics, books, and exams:'
                : 'Choose the deletion type:'}
            </p>

            <div className="space-y-2.5">
              {pendingDeleteTarget.isDownloaded &&
                pendingDeleteTarget.targetType !== 'all_data' && (
                  <button
                    type="button"
                    disabled={busyTargetKey === `${pendingDeleteTarget.targetType}:${pendingDeleteTarget.targetId}`}
                    onClick={() =>
                      void handleDeleteTargetLocally(
                        pendingDeleteTarget.targetType as
                          | 'block'
                          | 'subject'
                          | 'topic'
                          | 'book'
                          | 'exam',
                        pendingDeleteTarget.targetId
                      )
                    }
                    className="w-full p-3.5 rounded-2xl border border-slate-200 dark:border-slate-700 hover:border-amber-500 bg-slate-50 dark:bg-slate-950 text-left space-y-0.5 transition-colors"
                  >
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      1. Delete Local Copy Only (Free Space)
                    </div>
                    <div className="text-[11px] font-bold text-slate-500 dark:text-slate-400">
                      Removes files from your device while keeping the item available in Cloud Library to re-download later
                    </div>
                  </button>
                )}

              <button
                type="button"
                disabled={busyTargetKey === `perm:${pendingDeleteTarget.targetType}:${pendingDeleteTarget.targetId}`}
                onClick={() =>
                  void handleDeleteTargetPermanently(
                    pendingDeleteTarget.targetType,
                    pendingDeleteTarget.targetId
                  )
                }
                className="w-full p-3.5 rounded-2xl border border-rose-500/40 hover:border-rose-500 bg-rose-600 hover:bg-rose-500 text-white text-left space-y-0.5 transition-colors shadow-sm"
              >
                <div className="text-xs font-extrabold flex items-center justify-between">
                  <span>Delete Permanently from App &amp; Cloud</span>
                  <Trash2 className="w-4 h-4" />
                </div>
                <div className="text-[11px] font-bold text-rose-100">
                  Permanently removes this item and all related data from the app and the Cloud Library index
                </div>
              </button>
            </div>
          </div>
        </div>
      )}

      {showImportCapabilities && (
        <div onClick={() => setShowImportCapabilities(false)} className="fixed inset-0 z-[70] bg-black/70 backdrop-blur-sm flex items-center justify-center p-3 sm:p-5">
          <section role="dialog" aria-modal="true" aria-labelledby="umedt-import-capabilities-title" onClick={(e) => e.stopPropagation()} className="w-full max-w-2xl max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-4 sm:p-6 shadow-2xl space-y-4">
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 id="umedt-import-capabilities-title" className="text-base font-extrabold text-slate-900 dark:text-white">UMEDT Reading &amp; Import Capabilities Guide</h3>
                <p className="mt-1 text-xs leading-relaxed text-slate-500 dark:text-slate-400">Overview of the file types and data structures supported by the app, along with extraction limits.</p>
              </div>
              <button type="button" onClick={() => setShowImportCapabilities(false)} className="min-h-[40px] min-w-[40px] rounded-xl bg-slate-100 dark:bg-slate-800 flex items-center justify-center shrink-0" aria-label="Close"><X className="w-4 h-4" /></button>
            </div>
            <section className="space-y-2">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">1. Supported Import Formats</h4>
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                {[
                  ['Direct Text (Paste)', 'Paste term lines (TERM || ...) or raw JSON directly into the paste modal.'],
                  ['JSON Files (.json)', 'Primary file format: reads terms, topics, or full backups encoded in JSON.'],
                  ['ZIP Archives (.zip)', 'Secondary file format: inspects compressed archives and extracts supported data safely.']
                ].map(([format,description]) => <div key={format} className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-3 space-y-1"><div className="text-xs font-extrabold text-sky-700 dark:text-sky-300">{format}</div><p className="text-[11px] leading-relaxed text-slate-600 dark:text-slate-300">{description}</p></div>)}
              </div>
              <p className="text-[11px] font-bold rounded-xl bg-rose-500/10 text-rose-700 dark:text-rose-300 p-3">Only .json and .zip files are accepted alongside pasted text. Other formats, SQLite databases, and executables are rejected for security.</p>
            </section>
            <section className="space-y-2">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">2. Recognized Data Records</h4>
              <div className="flex flex-wrap gap-2">
                {['Medical Blocks', 'Medical Subjects', 'Topics', 'Topic Sections', 'Content Blocks', 'Terms', 'Sentences & Examples', 'Morphological Affixes', 'Clinical Abbreviations', 'Quiz Questions', 'Exam Packages', 'Academic Books', 'Media Assets', 'User Study Notes', 'Quiz Attempts', 'Study Statistics', 'Dynamic Catalogs'].map((item) => <span key={item} className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-[11px] font-bold text-slate-700 dark:text-slate-200">{item}</span>)}
              </div>
              <p className="text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">Topics can be linked to blocks and subjects while preserving IDs and relationships from compatible packages.</p>
            </section>
            <section className="space-y-2">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">3. Topic Components &amp; Media</h4>
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                {[
                  ['Text & Headings', 'English and Arabic headings, subheadings, paragraphs, and lists.'],
                  ['Tables & Data', 'Structured tables, rows, columns, and comparison matrices.'],
                  ['Images & Diagrams', 'Images, image links, and media bundled inside packages.'],
                  ['Audio & Video', 'Audio and video files or links depending on format and source.'],
                  ['PDF & Attachments', 'PDF files, documents, and attachments linked to a topic.'],
                  ['External Links', 'Reference links, sources, and educational websites.'],
                  ['Questions & Quizzes', 'MCQs, options, answers, and explanations when present in data.'],
                  ['Clinical Elements', 'Terms, abbreviations, examples, sentences, and structured clinical notes.']
                ].map(([heading,description]) => <div key={heading} className="rounded-2xl border border-slate-200 dark:border-slate-700 p-3"><div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">{heading}</div><p className="mt-1 text-[11px] leading-relaxed text-slate-500 dark:text-slate-400">{description}</p></div>)}
              </div>
              <p className="text-[11px] leading-relaxed text-amber-700 dark:text-amber-300 rounded-xl bg-amber-500/10 p-3">Reading a file does not automatically convert every embedded element into standalone blocks. Embedded images in PDFs or Office files and non-extractable media may require separate files or links. Warnings are shown if any part cannot be extracted.</p>
            </section>
            <div className="flex justify-end"><button type="button" onClick={() => setShowImportCapabilities(false)} className="min-h-[42px] px-5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold">Got It</button></div>
          </section>
        </div>
      )}


      <AiContentGuideModal
        isOpen={isAiGuideOpen}
        onClose={() => setIsAiGuideOpen(false)}
        onOpenPasteModal={(targetType) => {
          if (targetType) setImportDataType(targetType);
          setOfflineFeedback(null);
          setActiveIngestModal('paste_text');
        }}
        onOpenUploadModal={(targetType) => {
          if (targetType) setImportDataType(targetType);
          setOfflineFeedback(null);
          setActiveIngestModal('file_upload');
        }}
        showToast={showToast}
      />

      <DrugImportWorkflowModal
        isOpen={isDrugImportModalOpen}
        onClose={() => setIsDrugImportModalOpen(false)}
        onOpenDrugPromptGenerator={() => setIsDrugPromptModalOpen(true)}
        onNavigateToDrugsDictionary={onOpenDrugsDictionary}
        showToast={(msg, type) => showToast?.(msg, type)}
      />

      <DrugPromptGeneratorModal
        isOpen={isDrugPromptModalOpen}
        onClose={() => setIsDrugPromptModalOpen(false)}
        onOpenDrugImport={() => setIsDrugImportModalOpen(true)}
        showToast={(msg, type) => showToast?.(msg, type)}
      />

      {activeExamModal && (
        <QuizCenterModal
          isOpen={true}
          onClose={() => setActiveExamModal(null)}
          blocks={loadMedicalBlocks()}
          subjects={loadMedicalSubjects()}
          topics={topics}
          terms={terms}
          questions={loadQuizQuestions(topics, terms)}
          attempts={loadQuizAttempts()}
          initialBlockId={activeExamModal.blockId || null}
          initialSubjectId={activeExamModal.subjectId || null}
          initialTopicId={activeExamModal.topicIds?.[0] || null}
          initialExam={activeExamModal}
          onSaveQuestions={(incomingQ) => {
            const current = loadQuizQuestions(topics, terms);
            const merged = mergeAndDeduplicateQuizQuestions(current, incomingQ, {
              conflictPolicy: 'merge',
              blocks: loadMedicalBlocks(),
              subjects: loadMedicalSubjects(),
              topics
            });
            saveQuizQuestions(merged.mergedQuestions);
            setSyncRevision((prev) => prev + 1);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-save' } })
              );
            }
          }}
          onReplaceAllQuestions={(nextAll) => {
            saveQuizQuestions(nextAll);
            setSyncRevision((prev) => prev + 1);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-update' } })
              );
            }
          }}
          onDeleteQuestion={(qId) => {
            const current = loadQuizQuestions(topics, terms);
            saveQuizQuestions(current.filter((item) => item.id !== qId));
            setSyncRevision((prev) => prev + 1);
            if (typeof window !== 'undefined') {
              window.dispatchEvent(
                new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-delete' } })
              );
            }
          }}
          onSaveAttempt={(attempt) => saveQuizAttempt(attempt)}
          onOpenTermDetail={(termId) => {
            setActiveExamModal(null);
            onOpenTermDetail(termId);
          }}
          showToast={(msg, tp) => showToast?.(msg, tp)}
        />
      )}

      {bookPdfPreview && (
        <div
          onClick={closeBookPdfPreview}
          className="fixed inset-0 z-50 bg-black/70 backdrop-blur-xs flex items-center justify-center p-3 sm:p-5"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-4xl h-[86dvh] rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 flex flex-col overflow-hidden shadow-2xl"
          >
            <div className="px-4 py-3 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-3">
              <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white truncate">
                {bookPdfPreview.title}
              </h3>
              <button
                type="button"
                onClick={closeBookPdfPreview}
                className="min-h-[44px] min-w-[44px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <iframe
              src={bookPdfPreview.url}
              title={bookPdfPreview.title}
              className="flex-1 w-full bg-slate-100 dark:bg-slate-950 border-0"
            />
          </div>
        </div>
      )}
    </div>
  );
};
