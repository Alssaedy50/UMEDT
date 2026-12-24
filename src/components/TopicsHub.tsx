import React, { useState, useMemo, useRef, useEffect } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  Search,
  Plus,
  ArrowLeft,
  Star,
  Volume2,
  BookOpen,
  Download,
  FileText,
  Image as ImageIcon,
  Link2,
  Paperclip,
  Trash2,
  Edit3,
  X,
  Sparkles,
  Stethoscope,
  Cpu,
  Code2,
  Globe,
  Clock,
  Eye,
  Upload,
  Layers,
  FolderKanban,
  GraduationCap,
  History,
  BookmarkCheck,
  BookmarkPlus,
  ListFilter,
  SlidersHorizontal,
  MoreHorizontal,
  ChevronDown,
  Check,
  Network,
  Pill,
  Copy,
  ZoomIn,
  RefreshCw,
  MessageCircle
} from 'lucide-react';
import { loadDraft, saveDraft, clearDraft } from '../utils/draftStorage';
import { fetchTermExplanation, getCachedTermExplanation } from '../services/termExplanationService';
import { TermMiniChatPopover } from './TermMiniChatPopover';
import {
  loadStudyStudioPrefs,
  addTermToStudyQueue,
  addMultipleTermsToStudyQueue,
  toggleTermInStudyQueue,
  resolveTopicMatchedTermScores,
  sortTermsByTopicRelevance
} from '../utils/studyStudioEngine';
import {
  DictionaryTerm,
  LinkedSentence,
  TopicArticle,
  TopicCategory,
  TopicSection,
  TopicImageItem,
  TopicLinkItem,
  TopicAttachmentItem,
  TermExample,
  MedicalBlock,
  MedicalSubject,
  UnifiedQuizQuestion,
  QuizAttemptRecord,
  RecentLearningItem,
  StudiedTermLogEntry,
  AcademicExamPackage,
  MediaAssetRecord,
  UserStudyNoteRecord
} from '../types/lexicon';
import { TOPIC_CATEGORY_META } from '../data/topicsSeedData';
import {
  EXTRA_LINKABLE_ALIASES,
  CLINICAL_ABBREVIATIONS
} from '../data/medicalLexiconData';
import {
  extractDetailedTermMatchesFromText,
  extractAllTopicMatchesFromText,
  extractLinkedTermsFromText
} from '../engine/knowledgeLinker';
import {
  runHybridGcNmtPipeline,
  decomposeMedicalWord,
  translateWithGeminiAI,
  lookupQuickWordOrPhraseAr,
  extractInlineBilingualPairsFromText,
  buildEnglishInflectionCandidates
} from '../engine/hybridTranslator';
import { extractOfflineTermsFromText, lookupOfflineExactTerm, offlineEntryToDictionaryTerm } from '../services/offlineDictionaryService';
import {
  loadMedicalBlocks,
  saveMedicalBlocks,
  loadMedicalSubjects,
  saveMedicalSubjects,
  enrichAllTopicsWithHierarchy,
  syncContentBlocksToLegacyTopicFields,
  loadRecentLearningItems,
  recordRecentLearningItem,
  loadStudiedTermsLog,
  recordStudiedTermEvent,
  loadAcademicExams,
  loadMediaAssetsIndex,
  loadUserStudyNotes,
  upsertUserStudyNote,
  deleteUserStudyNote
} from '../services/learningHierarchyService';
import {
  loadQuizQuestions,
  mergeAndDeduplicateQuizQuestions,
  saveQuizQuestions,
  loadQuizAttempts,
  saveQuizAttempt
} from '../services/quizEngineService';
import {
  SectionContentBlocksRenderer,
  SectionContentBlocksEditor
} from './TopicContentBlockEditor';
import { MobileSafeInput, MobileSafeTextarea } from './MobileSafeInput';
import { QuizCenterModal } from './QuizCenterModal';
import { GranularExportModal } from './GranularExportModal';
import { MindMapStudioModal } from './MindMapStudioModal';
import { InteractiveMindMapCanvas } from './InteractiveMindMapCanvas';
import { MindMapDocument } from '../types/mindMap';
import {
  loadMindMaps,
  getMindMapsForTopic,
  MIND_MAPS_UPDATED_EVENT
} from '../services/mindMapStorageService';
import {
  subscribeToCloudLibraryChanges,
  computeDeterministicFastHashHex
} from '../services/cloudLibrarySyncService';
import {
  getLocalMediaRecord,
  openMediaInExternalApp,
  detectExternalMediaKind,
  downloadRemoteMediaToOfflineCache,
  isDownloadableMediaUrl
} from '../services/mediaStorageService';
import {
  prepareAndDownloadFile,
  base64ToUint8Array
} from '../utils/downloadHelper';
import type { DrugRecord } from '../types/drug';
import {
  DRUGS_UPDATED_EVENT,
  hydrateDrugsFromIndexedDb,
  loadDrugs
} from '../services/drugStorageService';
import {
  resolveLinkedDrugsForTopic,
  toggleBidirectionalDrugTopicLink
} from '../services/pharmacologyLinkService';

interface TopicsHubProps {
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  sentences: LinkedSentence[];
  initialTopicId?: string | null;
  onInitialTopicConsumed?: () => void;
  onSaveTopic: (topic: TopicArticle, isEdit: boolean) => void;
  onDeleteTopic: (topicId: string) => void;
  onToggleFavoriteTopic: (topicId: string, e?: React.MouseEvent) => void;
  onToggleFavoriteTerm?: (termId: string, e?: React.MouseEvent) => void;
  onToggleAlreadyKnownTerm?: (termId: string, explicitValue?: boolean) => void;
  onOpenTermDetail: (termId: string, fallbackTerm?: DictionaryTerm) => void;
  onSaveNewTermFromTopic: (
    newTerm: DictionaryTerm,
    newLinkedSentences: LinkedSentence[]
  ) => void;
  onAddSentenceToExistingTerm: (termId: string, example: TermExample) => void;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  onHierarchyChanged?: (reason: string) => void;
  onOpenFullScreenMindMapStudio?: (ctx?: {
    blockId?: string;
    subjectId?: string;
    topicId?: string;
  }) => void;
  onOpenDrug?: (drugId: string) => void;
  onOpenFlashcards?: () => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
  showToast: (message: string, type?: string) => void;
}

interface SelectionInspectionState {
  selectedText: string;
  quotedSentenceEn: string;
  quotedSentenceAr: string;
  matchedTerm: DictionaryTerm | null;
  suggestedTranslationAr: string;
  suggestedDefinitionAr: string;
  suggestedPhonetic: string;
  suggestedPos: string;
  morphologySummary?: string;
}

type HubPopupModal =
  | null
  | 'filter_hierarchy'
  | 'block_picker'
  | 'subject_picker'
  | 'tools_hub'
  | 'blocks_manager'
  | 'subjects_manager'
  | 'saved_terms'
  | 'recent_activity'
  | 'new_topic_setup'
  | 'subjects_topics_browser';

const CATEGORY_ICON_MAP: Record<
  TopicCategory | 'All',
  React.ComponentType<{ className?: string }>
> = {
  All: Layers,
  Medical: Stethoscope,
  Technology: Code2,
  AI: Cpu,
  History: BookOpen,
  General: Globe
};

function mapTopicCategoryToDictionaryCategory(
  cat: TopicCategory
): DictionaryTerm['category'] {
  if (cat === 'Medical') return 'Medical';
  if (cat === 'AI') return 'AI';
  if (cat === 'Technology') return 'Programming';
  return 'General';
}

function extractContainingSentence(fullText: string, selectedText: string): string {
  const cleanSelected = selectedText.trim();
  if (!cleanSelected) return '';

  const paragraphs = fullText
    .split(/\n+/)
    .map((p) => p.trim())
    .filter(Boolean);

  for (const para of paragraphs) {
    if (para.toLowerCase().includes(cleanSelected.toLowerCase())) {
      const rawSentences = para
        .split(/(?<=[.!?؟])\s+/)
        .map((s) => s.trim())
        .filter(Boolean);

      for (const sent of rawSentences) {
        if (sent.toLowerCase().includes(cleanSelected.toLowerCase())) {
          return sent;
        }
      }
      return para;
    }
  }

  return cleanSelected;
}

export const TopicsHub: React.FC<TopicsHubProps> = React.memo(({
  topics: rawTopics,
  terms,
  sentences,
  initialTopicId,
  onInitialTopicConsumed,
  onSaveTopic,
  onDeleteTopic,
  onToggleFavoriteTopic,
  onToggleFavoriteTerm,
  onToggleAlreadyKnownTerm,
  onOpenTermDetail,
  onSaveNewTermFromTopic,
  onAddSentenceToExistingTerm,
  onTriggerTTS,
  onHierarchyChanged,
  onOpenDrug,
  onOpenFlashcards,
  onSubPageOpenChange,
  showToast
}) => {
  // 1. Hierarchical Platform State
  const [blocks, setBlocks] = useState<MedicalBlock[]>(() => loadMedicalBlocks());
  const [subjects, setSubjects] = useState<MedicalSubject[]>(() =>
    loadMedicalSubjects()
  );

  const topics = useMemo(
    () => enrichAllTopicsWithHierarchy(rawTopics, blocks, subjects),
    [rawTopics, blocks, subjects]
  );

  const [quizQuestions, setQuizQuestions] = useState<UnifiedQuizQuestion[]>(() =>
    loadQuizQuestions(rawTopics, terms)
  );
  const [quizAttempts, setQuizAttempts] = useState<QuizAttemptRecord[]>(() =>
    loadQuizAttempts()
  );
  const [recentLearning, setRecentLearning] = useState<RecentLearningItem[]>(() =>
    loadRecentLearningItems()
  );
  const [studiedTermsLog, setStudiedTermsLog] = useState<StudiedTermLogEntry[]>(
    () => loadStudiedTermsLog()
  );
  const [mediaAssets, setMediaAssets] = useState<MediaAssetRecord[]>(() =>
    loadMediaAssetsIndex()
  );
  const [academicExams, setAcademicExams] = useState<AcademicExamPackage[]>(() =>
    loadAcademicExams()
  );
  const [userNotes, setUserNotes] = useState<UserStudyNoteRecord[]>(() =>
    loadUserStudyNotes()
  );
  const [mindMaps, setMindMaps] = useState<MindMapDocument[]>(() => loadMindMaps());
  const [topicOfflineMediaUrls, setTopicOfflineMediaUrls] = useState<
    Record<string, string>
  >({});
  const [savingMediaIds, setSavingMediaIds] = useState<Record<string, boolean>>({});
  const [inlinePdfPreviewIds, setInlinePdfPreviewIds] = useState<Record<string, boolean>>({});
  const [failedMediaIds, setFailedMediaIds] = useState<Record<string, boolean>>({});
  const [showAllTopicsFlat, setShowAllTopicsFlat] = useState<boolean>(false);
  const [visibleTopicsLimit, setVisibleTopicsLimit] = useState<number>(40);
  const [showFiltersPanel, setShowFiltersPanel] = useState<boolean>(false);
  const [newNoteTitle, setNewNoteTitle] = useState<string>('');
  const [newNoteContent, setNewNoteContent] = useState<string>('');
  const [isNotesPanelOpen, setIsNotesPanelOpen] = useState<boolean>(false);
  const [studyQueueTermIds, setStudyQueueTermIds] = useState<string[]>(() => {
    const p = loadStudyStudioPrefs();
    return Array.from(new Set([...p.selectedTermIds, ...p.confirmedLearnTermIds]));
  });

  useEffect(() => {
    const syncStudyQueue = () => {
      const p = loadStudyStudioPrefs();
      setStudyQueueTermIds(Array.from(new Set([...p.selectedTermIds, ...p.confirmedLearnTermIds])));
    };
    window.addEventListener('umed:study-prefs-updated', syncStudyQueue);
    return () => window.removeEventListener('umed:study-prefs-updated', syncStudyQueue);
  }, []);

  const handleToggleTermDailyTarget = (dt: DictionaryTerm) => {
    const res = toggleTermInStudyQueue(dt.id);
    setStudyQueueTermIds(
      Array.from(new Set([...res.prefs.selectedTermIds, ...res.prefs.confirmedLearnTermIds]))
    );
    if (res.inQueue && dt.alreadyKnown && onToggleAlreadyKnownTerm) {
      onToggleAlreadyKnownTerm(dt.id, false);
    }
    showToast(
      res.inQueue
        ? `Added "${dt.term}" to Today's Daily Targets`
        : `Removed "${dt.term}" from Today's Daily Targets`,
      res.inQueue ? 'success' : 'info'
    );
    return res.inQueue;
  };

  const handleAddAllTopicTermsToDailyTarget = (topicTerms: DictionaryTerm[]) => {
    const unstudiedIds = topicTerms
      .filter((t) => !t.srsData && !t.alreadyKnown)
      .map((t) => t.id);
    const targetIds = unstudiedIds.length > 0 ? unstudiedIds : topicTerms.map((t) => t.id);
    if (targetIds.length === 0) return;
    const updated = addMultipleTermsToStudyQueue(targetIds);
    setStudyQueueTermIds(
      Array.from(new Set([...updated.selectedTermIds, ...updated.confirmedLearnTermIds]))
    );
    showToast(
      `Added ${targetIds.length} topic terms to Today's Daily Targets`,
      'success'
    );
  };

  const rawTopicsRef = useRef(rawTopics);
  const termsRef = useRef(terms);
  const didHydrateRefs = useRef(false);
  rawTopicsRef.current = rawTopics;
  termsRef.current = terms;

  useEffect(() => {
    // Initial state is already loaded synchronously in useState(() => ...);
    // avoid double-reading all stores on mount which stalls Android WebView first paint.
    if (!didHydrateRefs.current) {
      didHydrateRefs.current = true;
      return;
    }
    setQuizQuestions(loadQuizQuestions(rawTopics, terms));
  }, [rawTopics, terms]);

  useEffect(() => {
    const refreshHierarchyAndQuizzes = () => {
      setBlocks(loadMedicalBlocks());
      setSubjects(loadMedicalSubjects());
      setMediaAssets(loadMediaAssetsIndex());
      setAcademicExams(loadAcademicExams());
      setUserNotes(loadUserStudyNotes());
      setQuizAttempts(loadQuizAttempts());
      setQuizQuestions(loadQuizQuestions(rawTopicsRef.current, termsRef.current));
      setMindMaps(loadMindMaps());
    };
    const refreshMindMapsOnly = () => {
      setMindMaps(loadMindMaps());
    };
    const refreshDrugs = () => {
      setDrugs(loadDrugs());
    };
    let activeMounted = true;
    void hydrateDrugsFromIndexedDb().then((loadedDrugs) => {
      if (activeMounted) setDrugs(loadedDrugs);
    });
    const unsubscribeCloud = subscribeToCloudLibraryChanges(refreshHierarchyAndQuizzes);
    window.addEventListener('umed:data-mutated', refreshHierarchyAndQuizzes);
    window.addEventListener(MIND_MAPS_UPDATED_EVENT, refreshMindMapsOnly);
    window.addEventListener(DRUGS_UPDATED_EVENT, refreshDrugs);
    return () => {
      activeMounted = false;
      unsubscribeCloud();
      window.removeEventListener('umed:data-mutated', refreshHierarchyAndQuizzes);
      window.removeEventListener(MIND_MAPS_UPDATED_EVENT, refreshMindMapsOnly);
      window.removeEventListener(DRUGS_UPDATED_EVENT, refreshDrugs);
    };
  }, []);

  const [drugs, setDrugs] = useState<DrugRecord[]>(() => loadDrugs());
  const [isDrugLinkPopupOpen, setIsDrugLinkPopupOpen] = useState<boolean>(false);
  const [drugLinkSearch, setDrugLinkSearch] = useState<string>('');

  // 2. Navigation & Clean Popup Card States
  const [viewMode, setViewMode] = useState<'list' | 'reader' | 'editor'>('list');
  const [activePopup, setActivePopup] = useState<HubPopupModal>(null);

  const [activeBlockFilter, setActiveBlockFilter] = useState<string>('ALL');
  const [activeSubjectFilter, setActiveSubjectFilter] = useState<string>('ALL');
  const [onlyFavoriteTopics, setOnlyFavoriteTopics] = useState<boolean>(false);
  const [savedTermsFilterScope, setSavedTermsFilterScope] = useState<string>('ALL');

  const [selectedTopicId, setSelectedTopicId] = useState<string | null>(
    topics[0]?.id || null
  );
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [selectedCategory, setSelectedCategory] = useState<TopicCategory | 'All'>(
    'All'
  );

  // Popup Cards for Specific Topic (Terms Preview & Quick Actions Menu)
  const [termsPopupTopicId, setTermsPopupTopicId] = useState<string | null>(null);
  const [expandedBrowserSubjectIds, setExpandedBrowserSubjectIds] = useState<Record<string, boolean>>({});
  const [aiEnrichScope, setAiEnrichScope] = useState<'missing' | 'all'>('missing');

  const isTermMissingClinicalExplanation = (dt: DictionaryTerm): boolean => {
    const defEn = (dt.definitionEn || '').trim();
    const defAr = (dt.definitionAr || '').trim();
    const trans = (dt.translation || '').trim();

    const isBoilerplateEn =
      defEn.startsWith('Medical term composed of ') ||
      defEn.startsWith('WHO Unified Medical Dictionary clinical term');
    const isBoilerplateAr =
      defAr.startsWith('التحليل الطبي للمصطلح:') ||
      defAr.startsWith('مصطلح طبي معتمد في القاموس الطبي الموحد');
    const isTopicSentenceAsDefEn =
      Boolean(defEn) &&
      Array.isArray(dt.examples) &&
      dt.examples.some((ex) => (ex.en || '').trim().toLowerCase() === defEn.toLowerCase());

    const hasEn = defEn.length >= 12 && !isBoilerplateEn && !isTopicSentenceAsDefEn;
    const hasAr = defAr.length >= 12 && defAr !== trans && !isBoilerplateAr;
    return !hasEn || !hasAr;
  };

  const buildTopicTermsAiEnrichmentPrompt = (
    topic: TopicArticle,
    targetTerms: DictionaryTerm[]
  ): string => {
    const topicLabel = [topic.titleEn || topic.title, topic.titleAr || topic.subtitle]
      .filter(Boolean)
      .join(' — ');
    const termLines = targetTerms.map(
      (t, idx) => `${idx + 1}. ${t.term}${t.translation ? ` (${t.translation})` : ''}`
    );
    return [
      'You are a medical lexicographer enriching UMEDT medical terminology records with concise clinical explanations in BOTH English and Arabic.',
      '',
      `TOPIC CONTEXT: ${topicLabel}`,
      `TOTAL TERMS TO EXPLAIN: ${targetTerms.length}`,
      '',
      'STRICT RULES:',
      '- Explain EVERY term in the list below — do not skip any term and do not add unrelated general English words.',
      '- Every record MUST include:',
      '  1. term: exact English medical term',
      '  2. translation: accurate, concise Arabic medical translation',
      '  3. category: "Medical" and vocabCategory: "Medical"',
      '  4. definitionEn: concise, high-yield English clinical explanation (1-2 sentences)',
      '  5. definitionAr: concise, accurate Arabic clinical explanation (1-2 sentences)',
      '  6. relations.synonyms: verified established synonyms only (or empty array [])',
      '- OUTPUT DELIVERY (UMEDT DIRECT IMPORT):',
      '  * If your environment supports creating downloadable files, create and provide a ready-to-download UTF-8 file named "umedt-terms.json" (or a ZIP archive named "umedt-terms.zip" containing "terms.json" at its root) matching the exact schema below so it can be imported directly into UMEDT Library -> Terms.',
      '  * If file download creation is unavailable in your environment, return ONLY the exact valid UTF-8 JSON object directly with zero Markdown fences, preface, or commentary.',
      '- Do NOT include phonetic/IPA, examples, IDs, or hierarchy fields (blockId, subjectId, topicId, linkedTopicIds).',
      '',
      'EXPECTED JSON STRUCTURE:',
      JSON.stringify(
        {
          terms: [
            {
              term: 'Myocardial infarction',
              translation: 'احتشاء عضلة القلب',
              category: 'Medical',
              vocabCategory: 'Medical',
              definitionEn:
                'Irreversible injury and coagulative necrosis of cardiac muscle caused by prolonged coronary ischemia.',
              definitionAr:
                'تلف غير عكوس ونخر تخثري في عضلة القلب ناتج عن نقص التروية التاجية لفترة طويلة.',
              relations: { synonyms: ['Heart attack'], broader: [], related: [] }
            }
          ]
        },
        null,
        2
      ),
      '',
      'TERMS LIST:',
      ...termLines
    ].join('\n');
  };
  const [actionMenuTopicId, setActionMenuTopicId] = useState<string | null>(null);

  // Reader Popup Cards
  const [isTocSheetOpen, setIsTocSheetOpen] = useState<boolean>(false);
  const [isReaderTermsPopupOpen, setIsReaderTermsPopupOpen] = useState<boolean>(false);
  const [isReaderOptionsPopupOpen, setIsReaderOptionsPopupOpen] = useState<boolean>(false);

  // Modals (Quiz Center & Granular Export)
  const [isQuizModalOpen, setIsQuizModalOpen] = useState<boolean>(false);
  const [quizInitialBlockId, setQuizInitialBlockId] = useState<string | null>(null);
  const [quizInitialSubjectId, setQuizInitialSubjectId] = useState<string | null>(
    null
  );
  const [quizInitialTopicId, setQuizInitialTopicId] = useState<string | null>(null);
  const [quizInitialExam, setQuizInitialExam] = useState<AcademicExamPackage | null>(
    null
  );
  const [quizInitialTab, setQuizInitialTab] = useState<
    'runner' | 'builder' | 'history'
  >('runner');

  const [isExportModalOpen, setIsExportModalOpen] = useState<boolean>(false);
  const [exportInitialBlockId, setExportInitialBlockId] = useState<string | null>(
    null
  );
  const [exportInitialSubjectId, setExportInitialSubjectId] = useState<
    string | null
  >(null);
  const [exportInitialTopicId, setExportInitialTopicId] = useState<string | null>(
    null
  );

  // Mind Map Studio Modal State
  const [isMindMapStudioOpen, setIsMindMapStudioOpen] = useState<boolean>(false);
  const [mindMapInitialTopic, setMindMapInitialTopic] = useState<TopicArticle | null>(
    null
  );
  const [mindMapInitialId, setMindMapInitialId] = useState<string | null>(null);

  // Create/Edit Block or Subject Popup Card
  const [hierarchyModalMode, setHierarchyModalMode] = useState<
    null | 'block' | 'subject'
  >(null);
  const [hierarchyModalSession, setHierarchyModalSession] = useState<number>(0);
  const [editingHierarchyId, setEditingHierarchyId] = useState<string | null>(null);
  const [hTitleEn, setHTitleEn] = useState<string>('');
  const [hTitleAr, setHTitleAr] = useState<string>('');
  const [hDescAr, setHDescAr] = useState<string>('');
  const [hCode, setHCode] = useState<string>('');
  const [hParentBlockId, setHParentBlockId] = useState<string>('');
  const hTitleEnInputRef = useRef<HTMLInputElement | null>(null);
  const hCodeInputRef = useRef<HTMLInputElement | null>(null);
  const hTitleArInputRef = useRef<HTMLInputElement | null>(null);
  const hParentBlockSelectRef = useRef<HTMLSelectElement | null>(null);

  const openHierarchyModal = (
    mode: 'block' | 'subject',
    options?: {
      editingId?: string | null;
      titleEn?: string;
      titleAr?: string;
      code?: string;
      descAr?: string;
      parentBlockId?: string;
    }
  ) => {
    setEditingHierarchyId(options?.editingId ?? null);
    setHTitleEn(options?.titleEn ?? '');
    setHTitleAr(options?.titleAr ?? '');
    setHCode(options?.code ?? '');
    setHDescAr(options?.descAr ?? '');
    if (options?.parentBlockId !== undefined) {
      setHParentBlockId(options.parentBlockId);
    }
    setHierarchyModalSession((prev) => prev + 1);
    setHierarchyModalMode(mode);
  };

  // Quick Setup Modal State before opening New Topic Editor
  const [setupBlockId, setSetupBlockId] = useState<string>('block-hematology');
  const [setupSubjectId, setSetupSubjectId] = useState<string>('subj-hematology');
  const [setupPickerMode, setSetupPickerMode] = useState<null | 'block' | 'subject'>(null);

  // Block Deletion Safety System State
  const [blockDeleteTarget, setBlockDeleteTarget] = useState<MedicalBlock | null>(null);
  const [blockDeleteMode, setBlockDeleteMode] = useState<'unlink_keep' | 'cascade_all'>('unlink_keep');
  const [blockDeleteConfirmed, setBlockDeleteConfirmed] = useState<boolean>(false);

  // Double-Click / Selection Quick Translation Popup Card State
  const [isFetchingSelectionExplanation, setIsFetchingSelectionExplanation] =
    useState<boolean>(false);
  const [selectionMiniChatOpen, setSelectionMiniChatOpen] = useState<boolean>(false);
  const [selectionState, setSelectionState] =
    useState<SelectionInspectionState | null>(null);
  const [editableNewTerm, setEditableNewTerm] = useState<string>('');
  const [editableTranslationAr, setEditableTranslationAr] = useState<string>('');
  const [editableDefinitionAr, setEditableDefinitionAr] = useState<string>('');
  const [editableExampleEn, setEditableExampleEn] = useState<string>('');
  const [editableExampleAr, setEditableExampleAr] = useState<string>('');
  const [editableCategory, setEditableCategory] =
    useState<DictionaryTerm['category']>('Medical');
  const [isRefiningWithAI, setIsRefiningWithAI] = useState<boolean>(false);
  const topicNewTermInputRef = useRef<HTMLInputElement | null>(null);
  const topicTranslationArInputRef = useRef<HTMLInputElement | null>(null);

  // Rich Publisher / Editor State
  const [editingTopicId, setEditingTopicId] = useState<string | null>(null);
  const [editorSession, setEditorSession] = useState<number>(0);
  const [draftTitleEn, setDraftTitleEn] = useState<string>('');
  const [draftTitleAr, setDraftTitleAr] = useState<string>('');
  const [draftSubtitle, setDraftSubtitle] = useState<string>('');
  const draftTitleEnInputRef = useRef<HTMLInputElement | null>(null);
  const draftTitleArInputRef = useRef<HTMLInputElement | null>(null);
  const [draftCategory, setDraftCategory] = useState<TopicCategory>('Medical');
  const [draftBlockId, setDraftBlockId] = useState<string>('');
  const [draftSubjectId, setDraftSubjectId] = useState<string>('');
  const [draftRelatedTopicIds, setDraftRelatedTopicIds] = useState<string[]>([]);
  const [draftAuthor, setDraftAuthor] = useState<string>('Knowledge System Editor');
  const [draftSections, setDraftSections] = useState<TopicSection[]>([
    {
      id: 'sec-1',
      headingEn: 'Introduction & Clinical Overview',
      headingAr: '',
      heading: 'Introduction & Clinical Overview',
      paragraphs: [''],
      contentBlocks: [
        {
          id: 'cb-init-1',
          type: 'paragraph',
          order: 1,
          text: ''
        }
      ]
    }
  ]);
  const [draftImages, setDraftImages] = useState<TopicImageItem[]>([]);
  const [draftLinks, setDraftLinks] = useState<TopicLinkItem[]>([]);
  const [draftAttachments, setDraftAttachments] = useState<TopicAttachmentItem[]>(
    []
  );

  const [newImageUrl, setNewImageUrl] = useState<string>('');
  const [newImageCaption, setNewImageCaption] = useState<string>('');
  const [newLinkTitle, setNewLinkTitle] = useState<string>('');
  const [newLinkUrl, setNewLinkUrl] = useState<string>('');
  const [newLinkDesc, setNewLinkDesc] = useState<string>('');
  const [showBulkPasteHelper, setShowBulkPasteHelper] = useState<boolean>(false);
  const [bulkRawArticleText, setBulkRawArticleText] = useState<string>('');

  const imageFileInputRef = useRef<HTMLInputElement | null>(null);
  const attachmentFileInputRef = useRef<HTMLInputElement | null>(null);
  const articleProseRef = useRef<HTMLDivElement | null>(null);
  const [saveAlsoAsFavorite, setSaveAlsoAsFavorite] = useState<boolean>(true);

  useEffect(() => {
    if (initialTopicId) {
      setSelectedTopicId(initialTopicId);
      setSelectionState(null);
      setViewMode('reader');
      onInitialTopicConsumed?.();
    }
  }, [initialTopicId, onInitialTopicConsumed]);

  useEffect(() => {
    const isOpenedPage =
      viewMode !== 'list' ||
      isQuizModalOpen ||
      isExportModalOpen ||
      isMindMapStudioOpen ||
      isDrugLinkPopupOpen ||
      activePopup !== null ||
      termsPopupTopicId !== null ||
      actionMenuTopicId !== null ||
      hierarchyModalMode !== null ||
      Boolean(blockDeleteTarget) ||
      Boolean(selectionState);
    onSubPageOpenChange?.(isOpenedPage);
    return () => onSubPageOpenChange?.(false);
  }, [
    viewMode,
    isQuizModalOpen,
    isExportModalOpen,
    isMindMapStudioOpen,
    isDrugLinkPopupOpen,
    activePopup,
    termsPopupTopicId,
    actionMenuTopicId,
    hierarchyModalMode,
    blockDeleteTarget,
    selectionState,
    onSubPageOpenChange
  ]);

  const activeTopic = useMemo(
    () => topics.find((t) => t.id === selectedTopicId) || topics[0] || null,
    [topics, selectedTopicId]
  );

  const [topicMediaSettledId, setTopicMediaSettledId] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    setFailedMediaIds({});
    if (!activeTopic) {
      setTopicMediaSettledId(null);
      return;
    }
    const linked = mediaAssets.filter(
      (ma) =>
        ma.topicId === activeTopic.id ||
        (ma.linkedEntityType === 'topic' && ma.linkedEntityId === activeTopic.id) ||
        (activeTopic.subjectId &&
          (ma.subjectId === activeTopic.subjectId ||
            (ma.linkedEntityType === 'subject' &&
              ma.linkedEntityId === activeTopic.subjectId))) ||
        (activeTopic.blockId &&
          (ma.blockId === activeTopic.blockId ||
            (ma.linkedEntityType === 'block' && ma.linkedEntityId === activeTopic.blockId)))
    );
    const linkedQuestionsWithImages = quizQuestions.filter(
      (q) =>
        q.imageUrl &&
        (q.topicId === activeTopic.id ||
          (activeTopic.subjectId && q.subjectId === activeTopic.subjectId))
    );
    if (linked.length === 0 && linkedQuestionsWithImages.length === 0) {
      setTopicOfflineMediaUrls({});
      setTopicMediaSettledId(activeTopic.id);
      return;
    }
    void (async () => {
      const nextMap: Record<string, string> = {};
      const missingRemoteImages: Array<{
        targetId: string;
        href: string;
        key: string;
        fileName: string;
        mimeType?: string;
      }> = [];

      for (const ma of linked) {
        const href = (ma.rawUrl || ma.url || '').trim();
        const key =
          ma.mediaIdbKey ||
          (href.startsWith('idb://')
            ? href.slice(6).trim()
            : href.startsWith('http://') || href.startsWith('https://')
            ? `topic-img-${activeTopic.id}-${computeDeterministicFastHashHex(href).slice(0, 16)}`
            : '');
        const legacyKey =
          href.startsWith('http://') || href.startsWith('https://')
            ? `idb-${computeDeterministicFastHashHex(href).slice(0, 16)}`
            : '';
        let found = false;
        if (key) {
          const rec = (await getLocalMediaRecord(key)) || (legacyKey ? await getLocalMediaRecord(legacyKey) : null);
          if (rec?.dataUrl) {
            nextMap[ma.id] = rec.dataUrl;
            found = true;
          }
        }
        const detectedKind = detectExternalMediaKind(href, ma.mimeType, ma.fileName);
        const isImg =
          ma.kind === 'image' ||
          detectedKind.kind === 'image' ||
          (ma.mimeType || '').startsWith('image/');
        if (
          !found &&
          isImg &&
          key &&
          /^https?:\/\//i.test(href) &&
          typeof navigator !== 'undefined' &&
          navigator.onLine !== false
        ) {
          missingRemoteImages.push({
            targetId: ma.id,
            href,
            key,
            fileName: ma.fileName || ma.titleEn || `${ma.id}.png`,
            mimeType: ma.mimeType || 'image/png'
          });
        }
      }
      for (const q of linkedQuestionsWithImages) {
        const imgUrl = (q.imageUrl || '').trim();
        const key = imgUrl.startsWith('idb://')
          ? imgUrl.slice(6).trim()
          : /^https?:\/\//i.test(imgUrl)
          ? `topic-img-${activeTopic.id}-${computeDeterministicFastHashHex(imgUrl).slice(0, 16)}`
          : '';
        const legacyKey = /^https?:\/\//i.test(imgUrl)
          ? `idb-${computeDeterministicFastHashHex(imgUrl).slice(0, 16)}`
          : '';
        let found = false;
        if (key) {
          const rec = (await getLocalMediaRecord(key)) || (legacyKey ? await getLocalMediaRecord(legacyKey) : null);
          if (rec?.dataUrl) {
            nextMap[q.id] = rec.dataUrl;
            found = true;
          }
        }
        if (
          !found &&
          key &&
          /^https?:\/\//i.test(imgUrl) &&
          typeof navigator !== 'undefined' &&
          navigator.onLine !== false
        ) {
          missingRemoteImages.push({
            targetId: q.id,
            href: imgUrl,
            key,
            fileName: `quiz-${q.id}.png`,
            mimeType: 'image/png'
          });
        }
      }

      if (!cancelled) {
        setTopicOfflineMediaUrls(nextMap);
      }

      // One-time permanent save to IndexedDB for remote topic images (deleted only when topic is deleted)
      if (!cancelled && missingRemoteImages.length > 0) {
        await Promise.all(
          missingRemoteImages.map(async (item) => {
            try {
              const res = await downloadRemoteMediaToOfflineCache({
                url: item.href,
                id: item.key,
                topicId: activeTopic.id,
                fileName: item.fileName,
                preferredMimeType: item.mimeType
              });
              if (!cancelled && res.success && res.dataUrl) {
                setTopicOfflineMediaUrls((prev) => ({
                  ...prev,
                  [item.targetId]: res.dataUrl
                }));
              }
            } catch {
              // ignore network/CORS failure; falls back to direct URL
            }
          })
        );
      }

      if (!cancelled) {
        setTopicMediaSettledId(activeTopic.id);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [activeTopic, mediaAssets, quizQuestions]);

  const blockMap = useMemo(
    () => new Map<string, MedicalBlock>(blocks.map((b) => [b.id, b])),
    [blocks]
  );
  const subjectMap = useMemo(
    () => new Map<string, MedicalSubject>(subjects.map((s) => [s.id, s])),
    [subjects]
  );

  // Map each topic ID to its relevance-ranked MEDICAL dictionary terms only (excluding General English)
  const detectedTermsByTopicId = useMemo(() => {
    const medicalTermsOnly = terms.filter(
      (t) =>
        t.vocabCategory === 'Medical' ||
        t.category === 'Medical' ||
        (t.category !== 'General' && t.vocabCategory !== 'General')
    );
    const map: Record<string, DictionaryTerm[]> = {};
    const termById = new Map<string, DictionaryTerm>(medicalTermsOnly.map((t) => [t.id, t]));
    const termByLower = new Map<string, DictionaryTerm>(
      medicalTermsOnly.map((t) => [t.term.trim().toLowerCase(), t])
    );
    const scoresByTopic = resolveTopicMatchedTermScores(topics, medicalTermsOnly);

    for (const topic of topics) {
      const scoreMap = scoresByTopic.get(topic.id) || new Map<string, number>();
      const uniqueTerms: DictionaryTerm[] = [];
      const seenIds = new Set<string>();

      for (const termId of scoreMap.keys()) {
        const found = termById.get(termId);
        if (found && !seenIds.has(termId)) {
          seenIds.add(termId);
          uniqueTerms.push(found);
        }
      }

      if (CLINICAL_ABBREVIATIONS.length > 0) {
        const combinedText = [
          topic.titleEn || topic.title,
          topic.titleAr || '',
          topic.subtitle || '',
          ...topic.sections.map((s) => {
            const blocksText = (s.contentBlocks || [])
              .map((cb) => `${cb.titleEn || ''} ${cb.text || ''} ${(cb.tableHeaders || []).join(' ')}`)
              .join(' ');
            return `${s.headingEn || ''} ${s.heading || ''} ${(s.paragraphs || []).join(' ')} ${blocksText}`;
          })
        ].join(' ');
        const abbrTokens = combinedText.match(/\b[A-Za-z][A-Za-z0-9/-]{1,8}\b/g) || [];
        const abbrTokenSet = new Set(abbrTokens.map((tok) => tok.toLowerCase()));
        for (const abbrEntry of CLINICAL_ABBREVIATIONS) {
          const abbrLow = abbrEntry.abbr.toLowerCase();
          if (abbrTokenSet.has(abbrLow) || abbrTokenSet.has(`${abbrLow}s`)) {
            const expTerm = termByLower.get(abbrEntry.defaultExpansionEn.toLowerCase());
            if (expTerm && !seenIds.has(expTerm.id)) {
              seenIds.add(expTerm.id);
              uniqueTerms.push(expTerm);
            }
          }
        }
      }

      map[topic.id] = sortTermsByTopicRelevance(uniqueTerms, scoreMap);
    }
    return map;
  }, [topics, terms]);

  const [offlineDetectedTermsByTopicId, setOfflineDetectedTermsByTopicId] = useState<
    Record<string, DictionaryTerm[]>
  >({});
  const extractedOfflineTopicIdsRef = useRef<Set<string>>(new Set());
  const [knownOfflineTermKeys, setKnownOfflineTermKeys] = useState<string[]>(() => {
    try {
      const raw = localStorage.getItem('umedt_known_offline_terms_v1');
      const parsed = raw ? JSON.parse(raw) : [];
      return Array.isArray(parsed) ? parsed.filter((v): v is string => typeof v === 'string') : [];
    } catch {
      return [];
    }
  });
  const toggleKnownOfflineTerm = (termText: string) => {
    const key = termText.trim().toLowerCase();
    if (!key) return;
    setKnownOfflineTermKeys((prev) => {
      const next = prev.includes(key) ? prev.filter((k) => k !== key) : [...prev, key];
      try {
        localStorage.setItem('umedt_known_offline_terms_v1', JSON.stringify(next));
      } catch {
        // ignore storage quota errors
      }
      return next;
    });
  };
  const [readerZoom, setReaderZoom] = useState<number>(1);

  useAndroidBackHandler(
    Boolean(
      selectionMiniChatOpen ||
        termsPopupTopicId ||
        actionMenuTopicId ||
        isReaderTermsPopupOpen ||
        isTocSheetOpen ||
        isReaderOptionsPopupOpen ||
        isDrugLinkPopupOpen ||
        isNotesPanelOpen ||
        setupPickerMode
    ),
    () => {
      if (selectionMiniChatOpen) {
        setSelectionMiniChatOpen(false);
        return true;
      }
      if (setupPickerMode) {
        setSetupPickerMode(null);
        return true;
      }
      if (actionMenuTopicId) {
        setActionMenuTopicId(null);
        return true;
      }
      if (termsPopupTopicId) {
        setTermsPopupTopicId(null);
        return true;
      }
      if (isReaderTermsPopupOpen) {
        setIsReaderTermsPopupOpen(false);
        return true;
      }
      if (isTocSheetOpen) {
        setIsTocSheetOpen(false);
        return true;
      }
      if (isReaderOptionsPopupOpen) {
        setIsReaderOptionsPopupOpen(false);
        return true;
      }
      if (isDrugLinkPopupOpen) {
        setIsDrugLinkPopupOpen(false);
        return true;
      }
      if (isNotesPanelOpen) {
        setIsNotesPanelOpen(false);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.POPUP
  );

  useAndroidBackHandler(
    Boolean(
      hierarchyModalMode ||
        activePopup ||
        isQuizModalOpen ||
        isExportModalOpen ||
        isMindMapStudioOpen
    ),
    () => {
      if (hierarchyModalMode) {
        setHierarchyModalMode(null);
        return true;
      }
      if (isQuizModalOpen) {
        setIsQuizModalOpen(false);
        return true;
      }
      if (isExportModalOpen) {
        setIsExportModalOpen(false);
        return true;
      }
      if (isMindMapStudioOpen) {
        setIsMindMapStudioOpen(false);
        return true;
      }
      if (activePopup) {
        setActivePopup(null);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.MODAL
  );

  useAndroidBackHandler(
    viewMode === 'reader' || viewMode === 'editor',
    () => {
      setViewMode('list');
      return true;
    },
    BACK_PRIORITY.SUBPAGE
  );
  const readerPinchStartDistRef = useRef<number>(0);
  const readerLastTapRef = useRef<{ time: number; x: number; y: number }>({ time: 0, x: 0, y: 0 });
  const readerPinchStartZoomRef = useRef<number>(1);

  useEffect(() => {
    setReaderZoom(1);
  }, [activeTopic, viewMode]);

  const buildTopicCorpusText = (topic: TopicArticle): string =>
    [
      topic.titleEn || topic.title || '',
      topic.subtitle || '',
      ...topic.sections.map((s) => {
        const blocksText = (s.contentBlocks || [])
          .map((cb) =>
            [
              cb.titleEn || '',
              cb.text || '',
              ...(cb.tableHeaders || []),
              ...((cb.tableRows || []).flat())
            ].join(' ')
          )
          .join(' ');
        return `${s.headingEn || s.heading || ''} ${(s.paragraphs || []).join(' ')} ${blocksText}`;
      })
    ].join(' ');

  const normalizeBaseTermKey = (raw: string): string => {
    const low = raw.trim().toLowerCase();
    const parenIdx = low.indexOf(' (');
    return (parenIdx !== -1 ? low.slice(0, parenIdx) : low).replace(/\s+/g, ' ').trim();
  };

  const getMergedTopicMedicalTerms = (topicId: string): DictionaryTerm[] => {
    const personal = detectedTermsByTopicId[topicId] || [];
    const offline = offlineDetectedTermsByTopicId[topicId] || [];
    if (offline.length === 0) return personal;
    if (personal.length === 0) return offline;
    const seen = new Set<string>();
    for (const t of personal) {
      seen.add(t.term.trim().toLowerCase());
      seen.add(normalizeBaseTermKey(t.term));
    }
    const combined = [...personal];
    for (const item of offline) {
      const rawKey = item.term.trim().toLowerCase();
      const baseKey = normalizeBaseTermKey(item.term);
      if (!seen.has(rawKey) && !seen.has(baseKey)) {
        seen.add(rawKey);
        seen.add(baseKey);
        combined.push(item);
      }
    }
    return combined;
  };

  useEffect(() => {
    const priorityTopic =
      (viewMode === 'reader' && activeTopic) ||
      (termsPopupTopicId ? topics.find((t) => t.id === termsPopupTopicId) || null : null);
    if (!priorityTopic || extractedOfflineTopicIdsRef.current.has(priorityTopic.id)) {
      return;
    }

    let cancelled = false;
    const timer = window.setTimeout(async () => {
      if (cancelled) return;
      const topicCorpus = buildTopicCorpusText(priorityTopic);
      const englishWords = topicCorpus.match(/[A-Za-z]{3,}/g) || [];
      if (englishWords.length < 3) {
        extractedOfflineTopicIdsRef.current.add(priorityTopic.id);
        return;
      }
      const existingTerms = detectedTermsByTopicId[priorityTopic.id] || [];
      const excludeLower = new Set<string>();
      for (const t of existingTerms) {
        excludeLower.add(t.term.trim().toLowerCase());
        excludeLower.add(normalizeBaseTermKey(t.term));
      }
      const resolved = await extractOfflineTermsFromText(topicCorpus, excludeLower, 250, true);
      if (!cancelled) {
        extractedOfflineTopicIdsRef.current.add(priorityTopic.id);
        setOfflineDetectedTermsByTopicId((prev) => ({
          ...prev,
          [priorityTopic.id]: resolved
        }));
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [viewMode, activeTopic, termsPopupTopicId, topics, detectedTermsByTopicId]);

  // Category Counts
  const categoryCounts = useMemo(() => {
    const counts: Record<TopicCategory | 'All', number> = {
      All: topics.length,
      Medical: 0,
      Technology: 0,
      AI: 0,
      History: 0,
      General: 0
    };
    for (const t of topics) {
      if (counts[t.category] !== undefined) {
        counts[t.category] += 1;
      }
    }
    return counts;
  }, [topics]);

  // Filtered Topics
  const filteredTopics = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    return topics.filter((topic) => {
      if (onlyFavoriteTopics && !topic.favorite) {
        return false;
      }
      if (selectedCategory !== 'All' && topic.category !== selectedCategory) {
        return false;
      }
      if (activeBlockFilter !== 'ALL') {
        const linkedSubj = topic.subjectId ? subjectMap.get(topic.subjectId) : undefined;
        const belongsToBlock =
          topic.blockId === activeBlockFilter ||
          (linkedSubj && linkedSubj.blockId === activeBlockFilter);
        if (!belongsToBlock) {
          return false;
        }
      }
      if (
        activeSubjectFilter !== 'ALL' &&
        topic.subjectId !== activeSubjectFilter
      ) {
        return false;
      }
      if (!q) return true;
      const inTitle =
        topic.title.toLowerCase().includes(q) ||
        (topic.titleEn || '').toLowerCase().includes(q) ||
        (topic.titleAr || '').toLowerCase().includes(q);
      const inSubtitle = (topic.subtitle || '').toLowerCase().includes(q);
      const inAuthor = topic.author.toLowerCase().includes(q);
      const inSections = topic.sections.some(
        (s) =>
          (s.heading || '').toLowerCase().includes(q) ||
          (s.headingEn || '').toLowerCase().includes(q) ||
          (s.paragraphs || []).some((p) => p.toLowerCase().includes(q))
      );
      const inDetectedTerms = (detectedTermsByTopicId[topic.id] || []).some(
        (dt) =>
          dt.term.toLowerCase().includes(q) ||
          dt.translation.toLowerCase().includes(q)
      );
      return inTitle || inSubtitle || inAuthor || inSections || inDetectedTerms;
    });
  }, [
    topics,
    onlyFavoriteTopics,
    selectedCategory,
    activeBlockFilter,
    activeSubjectFilter,
    searchQuery,
    detectedTermsByTopicId,
    subjectMap
  ]);



  // Saved & Topic-Linked Terms
  const topicLinkedAndStudiedTerms = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const seen = new Set<string>();
    const list: Array<{
      term: DictionaryTerm;
      topicTitles: string[];
      subjectId?: string;
      blockId?: string;
    }> = [];

    const studiedIdSet = new Set(studiedTermsLog.map((e) => e.termId));

    for (const topic of topics) {
      const detected = getMergedTopicMedicalTerms(topic.id);
      for (const dt of detected) {
        const isSavedFromTopic =
          (dt.collections || []).includes('Extracted from Topics') ||
          (dt.collections || []).includes('مستخرج من المواضيع') ||
          (dt.linkedTopicIds || []).includes(topic.id) ||
          dt.favorite ||
          studiedIdSet.has(dt.id);

        if (!isSavedFromTopic && savedTermsFilterScope === 'SAVED_ONLY') {
          continue;
        }

        if (
          savedTermsFilterScope !== 'ALL' &&
          savedTermsFilterScope !== 'SAVED_ONLY' &&
          topic.subjectId !== savedTermsFilterScope &&
          topic.blockId !== savedTermsFilterScope
        ) {
          continue;
        }

        if (
          q &&
          !dt.term.toLowerCase().includes(q) &&
          !dt.translation.toLowerCase().includes(q) &&
          !dt.definitionAr.toLowerCase().includes(q)
        ) {
          continue;
        }

        if (!seen.has(dt.id)) {
          seen.add(dt.id);
          list.push({
            term: dt,
            topicTitles: [topic.titleEn || topic.title],
            subjectId: topic.subjectId,
            blockId: topic.blockId
          });
        } else {
          const existing = list.find((item) => item.term.id === dt.id);
          const tTitle = topic.titleEn || topic.title;
          if (existing && !existing.topicTitles.includes(tTitle)) {
            existing.topicTitles.push(tTitle);
          }
        }
      }
    }

    return list;
  }, [
    topics,
    detectedTermsByTopicId,
    studiedTermsLog,
    savedTermsFilterScope,
    searchQuery
  ]);

  const activeFiltersCount =
    (activeBlockFilter !== 'ALL' ? 1 : 0) +
    (activeSubjectFilter !== 'ALL' ? 1 : 0) +
    (onlyFavoriteTopics ? 1 : 0) +
    (selectedCategory !== 'All' ? 1 : 0);

  const favoriteTopicsCount = useMemo(
    () => topics.filter((t) => t.favorite).length,
    [topics]
  );

  const visibleSubjects = useMemo(
    () =>
      activeBlockFilter === 'ALL'
        ? subjects
        : subjects.filter((s) => s.blockId === activeBlockFilter),
    [subjects, activeBlockFilter]
  );

  const cleanSectionHeading = (raw?: string): string =>
    String(raw || '')
      .replace(/^(?:\d+|[\u0660-\u0669]+)[.)\-:]\s*/, '')
      .trim();

  // Return complete, exact Block and Subject names typed by the user without trimming punctuation or cutting words
  const getShortBlockNameAr = (block?: MedicalBlock): string => {
    if (!block) return '';
    const rawEn = String(block.titleEn || '').trim();
    const rawAr = String(block.titleAr || '').trim();
    const validEn = /[\p{L}\p{N}]/u.test(rawEn) ? rawEn : '';
    const validAr = /[\p{L}\p{N}]/u.test(rawAr) ? rawAr : '';
    return validEn || validAr || block.code;
  };

  const getShortSubjectNameAr = (subj?: MedicalSubject): string => {
    if (!subj) return '';
    const rawEn = String(subj.titleEn || '').trim();
    const rawAr = String(subj.titleAr || '').trim();
    const validEn = /[\p{L}\p{N}]/u.test(rawEn) ? rawEn : '';
    const validAr = /[\p{L}\p{N}]/u.test(rawAr) ? rawAr : '';
    return validEn || validAr || subj.code;
  };

  const lastReadTopic = useMemo(() => {
    const recentTopicItem = recentLearning.find((item) => item.entityType === 'topic');
    if (!recentTopicItem) return null;
    return topics.find((t) => t.id === recentTopicItem.entityId) || null;
  }, [recentLearning, topics]);

  const openNewTopicSetupModal = () => {
    const defaultBlock =
      activeBlockFilter !== 'ALL'
        ? activeBlockFilter
        : blocks[0]?.id || 'block-hematology';
    const matchingSubj =
      activeSubjectFilter !== 'ALL'
        ? activeSubjectFilter
        : subjects.find((s) => s.blockId === defaultBlock)?.id ||
          subjects[0]?.id ||
          '';
    setSetupBlockId(defaultBlock);
    setSetupSubjectId(matchingSubj);
    setSetupPickerMode(null);
    setActivePopup('new_topic_setup');
  };

  // Open a Topic in Reader and Record in Recent Learning
  const handleOpenTopicInReader = (topic: TopicArticle) => {
    setSelectedTopicId(topic.id);
    setSelectionState(null);
    setActionMenuTopicId(null);
    setTermsPopupTopicId(null);
    setActivePopup(null);
    setViewMode('reader');
    const updatedRecent = recordRecentLearningItem({
      entityType: 'topic',
      entityId: topic.id,
      titleEn: topic.titleEn || topic.title,
      titleAr: topic.titleAr || topic.subtitle || topic.title,
      subtitle: subjectMap.get(topic.subjectId || '')?.titleEn,
      blockId: topic.blockId,
      subjectId: topic.subjectId
    });
    setRecentLearning(updatedRecent);
  };

  // Open Term Detail and Record Studied Term Log
  const handleOpenTermWithStudyLog = (term: DictionaryTerm) => {
    const updatedLog = recordStudiedTermEvent({
      termId: term.id,
      term: term.term,
      translationAr: term.translation,
      topicId: activeTopic?.id,
      subjectId: activeTopic?.subjectId,
      blockId: activeTopic?.blockId,
      action: 'viewed'
    });
    setStudiedTermsLog(updatedLog);
    setSelectionMiniChatOpen(false);
    setSelectionState(null);
    onOpenTermDetail(term.id, term);
  };

  // Launch Quiz Center for a specific scope
  const openQuizForScope = (opts?: {
    blockId?: string;
    subjectId?: string;
    topicId?: string;
    exam?: AcademicExamPackage | null;
    tab?: 'runner' | 'builder' | 'history';
  }) => {
    setActivePopup(null);
    setActionMenuTopicId(null);
    setIsReaderOptionsPopupOpen(false);
    setQuizInitialBlockId(opts?.blockId || null);
    setQuizInitialSubjectId(opts?.subjectId || null);
    setQuizInitialTopicId(opts?.topicId || null);
    setQuizInitialExam(opts?.exam || null);
    setQuizInitialTab(opts?.tab || 'runner');
    setIsQuizModalOpen(true);
  };

  // Launch Granular Export Modal for a specific scope
  const openExportForScope = (opts?: {
    blockId?: string;
    subjectId?: string;
    topicId?: string;
  }) => {
    setActivePopup(null);
    setActionMenuTopicId(null);
    setIsReaderOptionsPopupOpen(false);
    setExportInitialBlockId(opts?.blockId || null);
    setExportInitialSubjectId(opts?.subjectId || null);
    setExportInitialTopicId(opts?.topicId || null);
    setIsExportModalOpen(true);
  };

  // Launch Interactive Mind Map Studio
  const openMindMapStudio = (opts?: {
    topic?: TopicArticle | null;
    mindMapId?: string | null;
  }) => {
    setActivePopup(null);
    setActionMenuTopicId(null);
    setIsReaderOptionsPopupOpen(false);
    setMindMapInitialTopic(opts?.topic ?? null);
    setMindMapInitialId(opts?.mindMapId ?? null);
    setIsMindMapStudioOpen(true);
  };

  // Embed or update an interactive mind map directly inside a Topic's structured blocks
  const handleEmbedMindMapInTopic = (
    targetTopic: TopicArticle,
    mindMap: MindMapDocument
  ) => {
    const existingEmbedded = targetTopic.sections.some((sec) =>
      (sec.contentBlocks || []).some(
        (cb) =>
          cb.type === 'mind_map' &&
          (cb.mindMapId === mindMap.id || cb.mindMapData?.id === mindMap.id)
      )
    );

    const updatedSections = existingEmbedded
      ? targetTopic.sections.map((sec) => ({
          ...sec,
          contentBlocks: (sec.contentBlocks || []).map((cb) =>
            cb.type === 'mind_map' &&
            (cb.mindMapId === mindMap.id || cb.mindMapData?.id === mindMap.id)
              ? {
                  ...cb,
                  titleEn: mindMap.titleEn || mindMap.title,
                  titleAr: mindMap.title,
                  mindMapId: mindMap.id,
                  mindMapData: mindMap
                }
              : cb
          )
        }))
      : (() => {
          const newBlock = {
            id: `cb-mindmap-${Date.now()}`,
            type: 'mind_map' as const,
            order: (targetTopic.sections[0]?.contentBlocks?.length || 0) + 1,
            titleEn: mindMap.titleEn || mindMap.title,
            titleAr: mindMap.title,
            mindMapId: mindMap.id,
            mindMapData: mindMap
          };
          if (targetTopic.sections.length === 0) {
            return [
              {
                id: `sec-mindmap-${Date.now()}`,
                headingEn: 'Interactive Mind Map',
                headingAr: '',
                heading: 'Interactive Mind Map',
                paragraphs: [],
                contentBlocks: [newBlock]
              }
            ];
          }
          return targetTopic.sections.map((sec, idx) => {
            if (idx !== 0) return sec;
            const existingBlocks =
              sec.contentBlocks ||
              (sec.paragraphs || []).map((p, pIdx) => ({
                id: `cb-${sec.id}-${pIdx}`,
                type: 'paragraph' as const,
                order: pIdx + 1,
                text: p
              }));
            return {
              ...sec,
              contentBlocks: [...existingBlocks, newBlock]
            };
          });
        })();

    onSaveTopic(
      {
        ...targetTopic,
        sections: updatedSections
      },
      true
    );
    showToast(
      existingEmbedded
        ? `Mind map updated inside "${targetTopic.titleEn || targetTopic.titleAr}"`
        : `Mind map inserted into "${targetTopic.titleEn || targetTopic.titleAr}"`,
      'success'
    );
  };

  // Save/Create Medical Block or Subject
  const handleSaveHierarchyEntity = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const formData = new FormData(e.currentTarget);
    const liveEn =
      hTitleEnInputRef.current?.value ??
      (typeof formData.get('hierarchyTitleEn') === 'string'
        ? String(formData.get('hierarchyTitleEn'))
        : hTitleEn);
    const liveAr =
      hTitleArInputRef.current?.value ??
      (typeof formData.get('hierarchyTitleAr') === 'string'
        ? String(formData.get('hierarchyTitleAr'))
        : hTitleAr);
    const liveCode =
      hCodeInputRef.current?.value ??
      (typeof formData.get('hierarchyCode') === 'string'
        ? String(formData.get('hierarchyCode'))
        : hCode);
    const liveParentBlockId =
      hParentBlockSelectRef.current?.value ??
      (typeof formData.get('hierarchyParentBlockId') === 'string'
        ? String(formData.get('hierarchyParentBlockId'))
        : hParentBlockId);

    const cleanEn = liveEn.trim();
    const cleanAr = liveAr.trim();
    const cleanCode = liveCode.trim();
    if (!cleanEn && !cleanAr) {
      showToast('Please enter a name before saving', 'info');
      return;
    }

    const effectiveEn = cleanEn || cleanAr;
    const effectiveAr = cleanAr || cleanEn;
    const nowIso = new Date().toISOString();

    if (hierarchyModalMode === 'block') {
      const existingBlock = editingHierarchyId
        ? blocks.find((b) => b.id === editingHierarchyId)
        : undefined;
      const nextBlock: MedicalBlock = {
        id: editingHierarchyId || `block-custom-${Date.now()}`,
        code: (
          cleanCode ||
          (() => {
            const rawEn = effectiveEn.replace(/[^A-Za-z0-9\s]/g, ' ').trim();
            const words = rawEn.split(/\s+/).filter(Boolean);
            if (words.length >= 2) {
              return `BLK-${words.slice(0, 3).map((w) => w[0]).join('').toUpperCase()}`;
            }
            if (words.length === 1 && words[0].length >= 2) {
              return `BLK-${words[0].slice(0, 4).toUpperCase()}`;
            }
            return `BLK-${String(blocks.length + 1).padStart(2, '0')}`;
          })()
        ).toUpperCase(),
        titleEn: effectiveEn,
        titleAr: effectiveAr,
        descriptionEn: effectiveEn,
        descriptionAr: hDescAr.trim() || effectiveAr,
        colorAccent: existingBlock?.colorAccent || 'emerald',
        order: existingBlock?.order ?? blocks.length + 1,
        createdAt: existingBlock?.createdAt || nowIso,
        updatedAt: nowIso
      };
      const nextBlocks = editingHierarchyId
        ? blocks.map((b) => (b.id === editingHierarchyId ? nextBlock : b))
        : [...blocks, nextBlock];
      setBlocks(nextBlocks);
      saveMedicalBlocks(nextBlocks);
      setSetupBlockId(nextBlock.id);
      setDraftBlockId(nextBlock.id);
      const firstSubjInBlock = subjects.find((s) => s.blockId === nextBlock.id);
      setSetupSubjectId(firstSubjInBlock ? firstSubjInBlock.id : '');
      if (firstSubjInBlock) {
        setDraftSubjectId(firstSubjInBlock.id);
      }
      showToast(
        editingHierarchyId
          ? `Block "${effectiveEn}" updated`
          : `Block "${effectiveEn}" created`
      );
      onHierarchyChanged?.(
        editingHierarchyId
          ? `Edit block: ${effectiveEn}`
          : `Add block: ${effectiveEn}`
      );
    } else if (hierarchyModalMode === 'subject') {
      const existingSubject = editingHierarchyId
        ? subjects.find((s) => s.id === editingHierarchyId)
        : undefined;
      const nextSubj: MedicalSubject = {
        id: editingHierarchyId || `subj-custom-${Date.now()}`,
        blockId: liveParentBlockId || undefined,
        isStandalone: !liveParentBlockId,
        code: (cleanCode || 'SUBJ').toUpperCase(),
        titleEn: effectiveEn,
        titleAr: effectiveAr,
        descriptionEn: effectiveEn,
        descriptionAr: hDescAr.trim() || effectiveAr,
        order: existingSubject?.order ?? subjects.length + 1,
        createdAt: existingSubject?.createdAt || nowIso,
        updatedAt: nowIso
      };
      const nextSubjects = editingHierarchyId
        ? subjects.map((s) => (s.id === editingHierarchyId ? nextSubj : s))
        : [...subjects, nextSubj];
      setSubjects(nextSubjects);
      saveMedicalSubjects(nextSubjects);
      if (nextSubj.blockId) {
        setSetupBlockId(nextSubj.blockId);
        setDraftBlockId(nextSubj.blockId);
      }
      setSetupSubjectId(nextSubj.id);
      setDraftSubjectId(nextSubj.id);
      showToast(
        editingHierarchyId
          ? `Subject "${effectiveEn}" updated`
          : `Subject "${effectiveEn}" created`
      );
      onHierarchyChanged?.(
        editingHierarchyId
          ? `Edit subject: ${effectiveEn}`
          : `Add subject: ${effectiveEn}`
      );
    }

    setHierarchyModalMode(null);
    setEditingHierarchyId(null);
  };

  const openBlockDeleteSafetyModal = (block: MedicalBlock) => {
    setBlockDeleteTarget(block);
    setBlockDeleteMode('unlink_keep');
    setBlockDeleteConfirmed(false);
  };

  const handleExecuteSafeBlockDelete = () => {
    if (!blockDeleteTarget || !blockDeleteConfirmed) return;
    const targetId = blockDeleteTarget.id;
    const linkedSubjects = subjects.filter((s) => s.blockId === targetId);
    const linkedTopics = topics.filter((t) => t.blockId === targetId);

    // 1. Remove block from blocks list and persist
    const nextBlocks = blocks.filter((b) => b.id !== targetId);
    setBlocks(nextBlocks);
    saveMedicalBlocks(nextBlocks);

    if (blockDeleteMode === 'unlink_keep') {
      // Unlink subjects so they remain standalone
      const nextSubjects = subjects.map((s) =>
        s.blockId === targetId ? { ...s, blockId: undefined, isStandalone: true } : s
      );
      setSubjects(nextSubjects);
      saveMedicalSubjects(nextSubjects);

      // Unlink topics so they remain intact
      for (const tp of linkedTopics) {
        onSaveTopic({ ...tp, blockId: '' }, true);
      }

      showToast(
        `Block "${blockDeleteTarget.titleEn || blockDeleteTarget.titleAr}" deleted safely; kept ${linkedSubjects.length} subjects and ${linkedTopics.length} topics.`
      );
    } else {
      // Cascade delete linked subjects and topics
      const nextSubjects = subjects.filter((s) => s.blockId !== targetId);
      setSubjects(nextSubjects);
      saveMedicalSubjects(nextSubjects);

      for (const tp of linkedTopics) {
        onDeleteTopic(tp.id);
      }

      showToast(
        `Block "${blockDeleteTarget.titleEn || blockDeleteTarget.titleAr}" deleted along with ${linkedSubjects.length} subjects and ${linkedTopics.length} linked topics.`
      );
    }

    if (activeBlockFilter === targetId) {
      setActiveBlockFilter('ALL');
      setActiveSubjectFilter('ALL');
    }
    onHierarchyChanged?.(`Delete block: ${blockDeleteTarget.titleEn || blockDeleteTarget.titleAr}`);
    setBlockDeleteTarget(null);
    setBlockDeleteConfirmed(false);
  };

  const handleDeleteSubjectSafely = (subj: MedicalSubject) => {
    const nextSubjects = subjects.filter((s) => s.id !== subj.id);
    setSubjects(nextSubjects);
    saveMedicalSubjects(nextSubjects);
    if (activeSubjectFilter === subj.id) {
      setActiveSubjectFilter('ALL');
    }
    onHierarchyChanged?.(`Delete subject: ${subj.titleEn || subj.titleAr}`);
    showToast(`Subject "${subj.titleEn || subj.titleAr}" deleted while keeping its topics.`);
  };

  // Match only an exact one- or two-word entry in the canonical dictionary.
  const findTermForSelectedString = (rawSelection: string): DictionaryTerm | null => {
    const cleaned = rawSelection
      .replace(/^[.,;:!?()[\]{}"'«»“”‘’—–-]+|[.,;:!?()[\]{}"'«»“”‘’—–-]+$/g, '')
      .trim()
      .replace(/\s+/g, ' ');
    const words = cleaned ? cleaned.split(' ') : [];
    const validWord = /^[A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*$/;
    if (words.length < 1 || words.length > 2 || words.some((word) => !validWord.test(word))) {
      return null;
    }
    const normalize = (value: string) => value
      .normalize('NFKC')
      .toLowerCase()
      .replace(/[’‘]/g, "'")
      .replace(/[‐‑‒–—]/g, '-')
      .replace(/[^a-z0-9'-]+/g, ' ')
      .replace(/\s+/g, ' ')
      .trim();
    const normalized = normalize(cleaned);
    return terms.find((item) => normalize(item.termNormalized || item.term) === normalized) || null;
  };

  const extractWordAtPoint = (clientX: number, clientY: number): string => {
    if (typeof window === 'undefined' || typeof document === 'undefined') return '';

    const sel = window.getSelection();
    const selStr = sel ? sel.toString().trim() : '';
    if (selStr && selStr.length >= 2) {
      return selStr;
    }

    let textNode: Node | null = null;
    let offset = 0;

    const docWithCaret = document as Document & {
      caretPositionFromPoint?: (
        x: number,
        y: number
      ) => { offsetNode: Node; offset: number } | null;
    };

    if (typeof document.caretRangeFromPoint === 'function') {
      const range = document.caretRangeFromPoint(clientX, clientY);
      if (range) {
        textNode = range.startContainer;
        offset = range.startOffset;
      }
    } else if (typeof docWithCaret.caretPositionFromPoint === 'function') {
      const pos = docWithCaret.caretPositionFromPoint(clientX, clientY);
      if (pos) {
        textNode = pos.offsetNode;
        offset = pos.offset;
      }
    }

    if (!textNode || textNode.nodeType !== Node.TEXT_NODE) return '';
    const content = textNode.textContent || '';
    if (!content) return '';

    const wordCharRegex = /[a-zA-Z0-9\u0600-\u06FF'-]/;
    let start = Math.min(offset, content.length - 1);
    let end = start;

    if (
      !wordCharRegex.test(content[start] || '') &&
      start > 0 &&
      wordCharRegex.test(content[start - 1] || '')
    ) {
      start -= 1;
      end = start;
    }

    while (start > 0 && wordCharRegex.test(content[start - 1])) {
      start -= 1;
    }
    while (end < content.length && wordCharRegex.test(content[end])) {
      end += 1;
    }

    const selectedWord = content.slice(start, end).trim();
    if (findTermForSelectedString(selectedWord)) return selectedWord;

    // A tap on either token can resolve an exact two-word dictionary entry.
    const before = content.slice(0, start).match(/([A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*)\s*$/)?.[1];
    const after = content.slice(end).match(/^\s*([A-Za-z0-9]+(?:[-'][A-Za-z0-9]+)*)/)?.[1];
    const adjacentCandidates = [
      before ? before + ' ' + selectedWord : '',
      after ? selectedWord + ' ' + after : ''
    ].filter(Boolean);
    const exactPair = adjacentCandidates.find((candidate) => findTermForSelectedString(candidate));
    return exactPair || selectedWord;
  };

  const lastDoubleTapTranslateAtRef = useRef<number>(0);

  const resolveTextNodeFromCaret = (node: Node | null, offset: number): { textNode: Text; offset: number } | null => {
    if (!node) return null;
    if (node.nodeType === Node.TEXT_NODE) {
      return { textNode: node as Text, offset };
    }
    if (node.nodeType === Node.ELEMENT_NODE) {
      const el = node as Element;
      const candidates: Array<{ n: Node | undefined; fromEnd: boolean }> = [
        { n: el.childNodes[offset], fromEnd: false },
        { n: el.childNodes[offset - 1], fromEnd: true },
        { n: el.childNodes[offset + 1], fromEnd: false }
      ];
      for (const { n, fromEnd } of candidates) {
        if (!n) continue;
        if (n.nodeType === Node.TEXT_NODE && (n.textContent || '').trim()) {
          const len = (n.textContent || '').length;
          return { textNode: n as Text, offset: fromEnd ? Math.max(0, len - 1) : 0 };
        }
        if (n.nodeType === Node.ELEMENT_NODE) {
          const walker = document.createTreeWalker(n, NodeFilter.SHOW_TEXT);
          let found: Text | null = null;
          let cur = walker.nextNode();
          while (cur) {
            if ((cur.textContent || '').trim()) {
              found = cur as Text;
              if (!fromEnd) break;
            }
            cur = walker.nextNode();
          }
          if (found) {
            const len = (found.textContent || '').length;
            return { textNode: found, offset: fromEnd ? Math.max(0, len - 1) : 0 };
          }
        }
      }
    }
    return null;
  };

  const extractWordContextFromTextAtOffset = (
    text: string,
    rawOffset: number
  ): { word: string; prevWord: string; nextWord: string } => {
    if (!text) return { word: '', prevWord: '', nextWord: '' };
    const isWordChar = (ch: string) => /[A-Za-z0-9\u0600-\u06FF'-]/.test(ch);
    let idx = Math.max(0, Math.min(rawOffset, text.length - 1));
    if (!isWordChar(text[idx] || '')) {
      if (idx > 0 && isWordChar(text[idx - 1] || '')) idx -= 1;
      else if (idx + 1 < text.length && isWordChar(text[idx + 1] || '')) idx += 1;
      else if (idx > 1 && isWordChar(text[idx - 2] || '')) idx -= 2;
      else if (idx + 2 < text.length && isWordChar(text[idx + 2] || '')) idx += 2;
      else return { word: '', prevWord: '', nextWord: '' };
    }
    let start = idx;
    let end = idx + 1;
    while (start > 0 && isWordChar(text[start - 1])) start -= 1;
    while (end < text.length && isWordChar(text[end])) end += 1;
    const word = text.slice(start, end).trim();

    let prevWord = '';
    const beforeSlice = text.slice(0, start);
    const prevMatch = beforeSlice.match(/([A-Za-z0-9\u0600-\u06FF'-]{2,})\s+$/);
    if (prevMatch) prevWord = prevMatch[1];

    let nextWord = '';
    const afterSlice = text.slice(end);
    const nextMatch = afterSlice.match(/^\s+([A-Za-z0-9\u0600-\u06FF'-]{2,})/);
    if (nextMatch) nextWord = nextMatch[1];

    return { word, prevWord, nextWord };
  };

  const extractWordAtTapPoint = (
    clientX?: number,
    clientY?: number
  ): { word: string; prevWord: string; nextWord: string } => {
    if (typeof window === 'undefined' || typeof document === 'undefined') {
      return { word: '', prevWord: '', nextWord: '' };
    }
    if (typeof clientX === 'number' && typeof clientY === 'number') {
      try {
        let node: Node | null = null;
        let offset = 0;
        const docAny = document as unknown as {
          caretPositionFromPoint?: (x: number, y: number) => { offsetNode: Node; offset: number } | null;
          caretRangeFromPoint?: (x: number, y: number) => Range | null;
        };
        if (typeof docAny.caretPositionFromPoint === 'function') {
          const pos = docAny.caretPositionFromPoint(clientX, clientY);
          if (pos) {
            node = pos.offsetNode;
            offset = pos.offset;
          }
        }
        if (!node && typeof docAny.caretRangeFromPoint === 'function') {
          const range = docAny.caretRangeFromPoint(clientX, clientY);
          if (range) {
            node = range.startContainer;
            offset = range.startOffset;
          }
        }
        const resolved = resolveTextNodeFromCaret(node, offset);
        if (resolved) {
          const ctx = extractWordContextFromTextAtOffset(resolved.textNode.textContent || '', resolved.offset);
          if (ctx.word && ctx.word.length >= 2) return ctx;
        }
        // Fallback: if tapped directly on an inline span/strong/mark holding a single short term
        const hitEl = document.elementFromPoint(clientX, clientY);
        if (hitEl && hitEl.childElementCount === 0) {
          const inlineTxt = (hitEl.textContent || '').trim();
          if (inlineTxt && inlineTxt.length >= 2 && inlineTxt.length <= 40 && !/\n/.test(inlineTxt) && inlineTxt.split(/\s+/).length <= 3) {
            return { word: inlineTxt, prevWord: '', nextWord: '' };
          }
        }
      } catch {
        // fall through to selection fallback
      }
    }
    const selText = window.getSelection()?.toString().trim() || '';
    if (selText && selText.length >= 2 && selText.length <= 48 && !/\n/.test(selText)) {
      return { word: selText, prevWord: '', nextWord: '' };
    }
    return { word: '', prevWord: '', nextWord: '' };
  };

  const handleDoubleTapTranslate = async (clientX?: number, clientY?: number) => {
    if (!activeTopic) return;
    const now = Date.now();
    if (now - lastDoubleTapTranslateAtRef.current < 320) return;
    lastDoubleTapTranslateAtRef.current = now;

    const stripEdgePunct = (s: string) =>
      s
        .replace(/^[.,;:!?()[\]{}"'«»“”‘’—–-]+|[.,;:!?()[\]{}"'«»“”‘’—–-]+$/g, '')
        .trim();

    const tapCtx = extractWordAtTapPoint(clientX, clientY);
    const cleaned = stripEdgePunct(tapCtx.word);
    if (!cleaned || cleaned.length < 2) return;

    const prevClean = stripEdgePunct(tapCtx.prevWord);
    const nextClean = stripEdgePunct(tapCtx.nextWord);

    // 1. Check compound 2-word medical terms first (e.g. "myocardial infarction", "aortic dissection", "fatty streaks")
    const phraseCandidates = [
      prevClean ? `${prevClean} ${cleaned}` : '',
      nextClean ? `${cleaned} ${nextClean}` : ''
    ].filter(Boolean);

    for (const phrase of phraseCandidates) {
      const personalPhrase = findTermForSelectedString(phrase);
      if (personalPhrase) {
        inspectUserSelection(phrase);
        return;
      }
      const umdPhraseHit = await lookupOfflineExactTerm(phrase, true);
      if (umdPhraseHit?.translation) {
        const offlineTerm = offlineEntryToDictionaryTerm(umdPhraseHit);
        setSelectionState({
          selectedText: phrase,
          quotedSentenceEn: '',
          quotedSentenceAr: '',
          matchedTerm: offlineTerm,
          suggestedTranslationAr: offlineTerm.translation,
          suggestedDefinitionAr: offlineTerm.definitionAr,
          suggestedPhonetic: offlineTerm.phonetic,
          suggestedPos: offlineTerm.pos
        });
        return;
      }
    }

    // 2. Single-word lookup in personal dictionary
    const existingTerm = findTermForSelectedString(cleaned);
    if (existingTerm) {
      inspectUserSelection(cleaned);
      return;
    }

    // 3. Single-word lookup in built-in offline dictionaries (WHO UMD Medical first, then General English)
    const offlineHit = await lookupOfflineExactTerm(cleaned);
    if (offlineHit?.translation) {
      const offlineTerm = offlineEntryToDictionaryTerm(offlineHit);
      setSelectionState({
        selectedText: cleaned,
        quotedSentenceEn: '',
        quotedSentenceAr: '',
        matchedTerm: offlineTerm,
        suggestedTranslationAr: offlineTerm.translation,
        suggestedDefinitionAr: offlineTerm.definitionAr,
        suggestedPhonetic: offlineTerm.phonetic,
        suggestedPos: offlineTerm.pos
      });
      return;
    }

    // 4. Quick glossary / clinical abbreviations fallback
    const quickHit = lookupQuickWordOrPhraseAr(cleaned, terms, [], '', {});
    if (quickHit?.translationAr) {
      inspectUserSelection(cleaned);
      return;
    }

    // 5. Medical morphology decomposition fallback (for compound Greco-Latin words not listed verbatim)
    const morphFallback = decomposeMedicalWord(cleaned, terms);
    if (
      (morphFallback.prefix || (morphFallback.roots && morphFallback.roots.length > 0) || morphFallback.suffix) &&
      morphFallback.synthesizedAr &&
      morphFallback.synthesizedAr !== 'مصطلح أحادي الجذر'
    ) {
      inspectUserSelection(cleaned);
      return;
    }

    showToast(`"${cleaned}" غير موجودة في القاموس`, 'info');
  };

  const handleCopyActiveTopicText = async () => {
    if (!activeTopic) return;
    const parts: string[] = [
      activeTopic.titleEn || activeTopic.title || '',
      activeTopic.titleAr && activeTopic.titleAr !== activeTopic.titleEn ? activeTopic.titleAr : ''
    ].filter(Boolean);
    for (const sec of activeTopic.sections) {
      if (sec.headingEn || sec.heading) parts.push(`\n${sec.headingEn || sec.heading}`);
      if (sec.headingAr) parts.push(sec.headingAr);
      for (const para of sec.paragraphs || []) {
        if (para.trim()) parts.push(para.trim());
      }
      for (const cb of sec.contentBlocks || []) {
        if (cb.text?.trim()) parts.push(cb.text.trim());
      }
    }
    try {
      await navigator.clipboard.writeText(parts.join('\n'));
      showToast('تم نسخ نص الموضوع', 'success');
    } catch {
      showToast('تعذر النسخ', 'error');
    }
  };

  const handleCopyTopicSection = async (section: TopicSection) => {
    const parts: string[] = [];
    const hEn = cleanSectionHeading(section.headingEn || section.heading);
    const hAr = cleanSectionHeading(section.headingAr);
    if (hEn) parts.push(hEn);
    if (hAr && hAr !== hEn) parts.push(hAr);
    for (const para of section.paragraphs || []) {
      if (para?.trim()) parts.push(para.trim());
    }
    for (const cb of section.contentBlocks || []) {
      if (cb.titleEn?.trim()) parts.push(cb.titleEn.trim());
      if (cb.titleAr?.trim() && cb.titleAr.trim() !== cb.titleEn?.trim()) parts.push(cb.titleAr.trim());
      if (cb.text?.trim()) parts.push(cb.text.trim());
      if (cb.textAr?.trim() && cb.textAr.trim() !== cb.text?.trim()) parts.push(cb.textAr.trim());
      if (cb.type === 'table' && (cb.tableHeaders?.length || cb.tableRows?.length)) {
        if (cb.tableHeaders?.length) parts.push(cb.tableHeaders.join(' | '));
        for (const row of cb.tableRows || []) {
          if (row.some((cell) => String(cell || '').trim())) {
            parts.push(row.map((cell) => String(cell || '').trim()).join(' | '));
          }
        }
      }
    }
    const finalText = parts.join('\n').trim();
    if (!finalText) return;
    try {
      await navigator.clipboard.writeText(finalText);
      showToast('تم نسخ القسم بالكامل', 'success');
    } catch {
      showToast('تعذر النسخ', 'error');
    }
  };

  const handleCycleReaderZoom = () => {
    setReaderZoom((prev) => {
      if (prev < 1.15) return 1.25;
      if (prev < 1.4) return 1.5;
      return 1;
    });
  };

  const inspectUserSelection = (rawText?: string) => {
    if (!activeTopic) return;

    let selectedStr = rawText ?? '';
    if (!selectedStr && typeof window !== 'undefined' && window.getSelection) {
      const sel = window.getSelection();
      selectedStr = sel ? sel.toString() : '';
    }

    const cleaned = selectedStr
      .replace(/^[.,;:!?()[\]{}"'«»“”‘’—–-]+|[.,;:!?()[\]{}"'«»“”‘’—–-]+$/g, '')
      .trim();

    if (!cleaned || cleaned.length < 2 || cleaned.length > 1500) {
      return;
    }

    const fullArticleCorpus = [
      activeTopic.titleEn || activeTopic.title,
      ...activeTopic.sections.map((s) => {
        const blocksText = (s.contentBlocks || [])
          .map((cb) =>
            [
              cb.titleEn || '',
              cb.titleAr || '',
              cb.text || '',
              cb.textAr || '',
              ...(cb.tableHeaders || []),
              ...((cb.tableRows || []).flat())
            ].join(' ')
          )
          .join('\n');
        return `${s.headingEn || s.heading || ''}.\n${(s.paragraphs || []).join(
          '\n\n'
        )}\n${blocksText}`;
      })
    ].join('\n\n');

    // Collect pre-translated inline bilingual pairs inside the active topic
    const inlinePairs = extractInlineBilingualPairsFromText(fullArticleCorpus);
    if (activeTopic.titleEn && activeTopic.titleAr) {
      inlinePairs[activeTopic.titleEn.trim().toLowerCase()] = activeTopic.titleAr.trim();
    }
    for (const sec of activeTopic.sections) {
      if (sec.headingEn && sec.headingAr) {
        inlinePairs[sec.headingEn.trim().toLowerCase()] = sec.headingAr.trim();
      }
      for (const cb of sec.contentBlocks || []) {
        if (cb.titleEn && cb.titleAr) {
          inlinePairs[cb.titleEn.trim().toLowerCase()] = cb.titleAr.trim();
        }
      }
    }

    const containingSentence = extractContainingSentence(
      fullArticleCorpus,
      cleaned
    );

    const sentenceTranslationResult = runHybridGcNmtPipeline(
      containingSentence,
      terms,
      sentences
    );
    const quotedSentenceAr =
      sentenceTranslationResult.layer4FinalOutputAr || containingSentence;

    const existingTerm = findTermForSelectedString(cleaned);

    if (existingTerm) {
      const updatedLog = recordStudiedTermEvent({
        termId: existingTerm.id,
        term: existingTerm.term,
        translationAr: existingTerm.translation,
        topicId: activeTopic.id,
        subjectId: activeTopic.subjectId,
        blockId: activeTopic.blockId,
        action: 'viewed'
      });
      setStudiedTermsLog(updatedLog);

      setSelectionState({
        selectedText: cleaned,
        quotedSentenceEn: containingSentence,
        quotedSentenceAr,
        matchedTerm: existingTerm,
        suggestedTranslationAr: existingTerm.translation,
        suggestedDefinitionAr: existingTerm.definitionAr,
        suggestedPhonetic: existingTerm.phonetic,
        suggestedPos: existingTerm.pos
      });
      return;
    }

    const morphResult = decomposeMedicalWord(cleaned, terms);
    const hasRealMorphology = Boolean(
      morphResult.prefix ||
        (morphResult.roots && morphResult.roots.length > 0) ||
        morphResult.suffix
    );

    const quickLookup = lookupQuickWordOrPhraseAr(
      cleaned,
      terms,
      [],
      containingSentence,
      inlinePairs
    );

    const morphAr =
      hasRealMorphology &&
      morphResult.synthesizedAr &&
      morphResult.synthesizedAr !== 'مصطلح أحادي الجذر'
        ? morphResult.synthesizedAr
        : '';

    const suggestedTranslation =
      quickLookup?.translationAr || morphAr || '';

    const morphPartsSummary = [
      morphResult.prefix
        ? `Prefix ${morphResult.prefix.affix} (${morphResult.prefix.meaningAr})`
        : null,
      ...(morphResult.roots || []).map(
        (r) => `Root ${r.affix} (${r.meaningAr})`
      ),
      morphResult.suffix
        ? `Suffix ${morphResult.suffix.affix} (${morphResult.suffix.meaningAr})`
        : null
    ]
      .filter(Boolean)
      .join(' + ');

    const defaultDefAr = quickLookup?.definitionAr
      ? quickLookup.definitionAr
      : morphPartsSummary
        ? `Morphology: ${morphPartsSummary}.`
        : '';

    const mappedCat = mapTopicCategoryToDictionaryCategory(activeTopic.category);

    setEditableNewTerm(
      quickLookup?.expansionEn
        ? `${cleaned} (${quickLookup.expansionEn})`
        : cleaned
    );
    setEditableTranslationAr(suggestedTranslation);
    setEditableDefinitionAr(defaultDefAr);
    setEditableExampleEn(containingSentence);
    setEditableExampleAr(quotedSentenceAr);
    setEditableCategory(mappedCat);

    setSelectionState({
      selectedText: cleaned,
      quotedSentenceEn: containingSentence,
      quotedSentenceAr,
      matchedTerm: null,
      suggestedTranslationAr: suggestedTranslation,
      suggestedDefinitionAr: defaultDefAr,
      suggestedPhonetic: '',
      suggestedPos: cleaned.includes(' ') ? 'phrase' : 'noun',
      morphologySummary: morphPartsSummary || undefined
    });

    // Seamless fallback to the built-in 189,788 offline dictionary (WHO Medical + General English)
    if (!quickLookup?.translationAr) {
      void lookupOfflineExactTerm(cleaned).then((offlineHit) => {
        if (!offlineHit?.translation) return;
        setSelectionState((prev) => {
          if (!prev || prev.selectedText !== cleaned || prev.matchedTerm) return prev;
          return {
            ...prev,
            suggestedTranslationAr: offlineHit.translation
          };
        });
        setEditableTranslationAr((prevVal) =>
          !prevVal.trim() || prevVal === morphAr ? offlineHit.translation : prevVal
        );
      });
    }
  };

  const handleRefineUnknownWordWithGemini = async () => {
    if (!selectionState || isRefiningWithAI) return;
    setIsRefiningWithAI(true);
    try {
      const wordRes = await translateWithGeminiAI(
        editableNewTerm,
        [],
        editableTranslationAr || editableNewTerm
      );
      const sentRes = await translateWithGeminiAI(
        editableExampleEn,
        [],
        editableExampleAr || editableExampleEn
      );
      if (wordRes.layer4FinalOutputAr) {
        setEditableTranslationAr(wordRes.layer4FinalOutputAr);
      }
      if (sentRes.layer4FinalOutputAr) {
        setEditableExampleAr(sentRes.layer4FinalOutputAr);
      }
      showToast('Contextual translation refined successfully');
    } catch {
      showToast('Could not connect to server; using local offline engine', 'info');
    } finally {
      setIsRefiningWithAI(false);
    }
  };

  const handleInstantSaveUnknownTerm = (e: React.FormEvent) => {
    e.preventDefault();
    const domTerm = topicNewTermInputRef.current?.value ?? '';
    const domTrans = topicTranslationArInputRef.current?.value ?? '';
    const cleanTerm = (domTerm || editableNewTerm).trim();
    const cleanTrans = (domTrans || editableTranslationAr).trim();
    if (!cleanTerm || !cleanTrans) {
      showToast('Please enter both the term and its translation before saving', 'info');
      return;
    }

    const newTermId = `topic-term-${Date.now()}`;
    const cleanExEn = editableExampleEn.trim();
    const cleanExAr = editableExampleAr.trim();

    const examples: TermExample[] = cleanExEn
      ? [{ en: cleanExEn, ar: cleanExAr || cleanTrans }]
      : [];

    const relatedIds = extractLinkedTermsFromText(
      `${cleanTerm} ${cleanExEn} ${editableDefinitionAr}`,
      terms
    );
    const relatedNames = relatedIds
      .map((id) => terms.find((t) => t.id === id)?.term)
      .filter((name): name is string => Boolean(name));

    const subjTitle = activeTopic?.subjectId
      ? subjectMap.get(activeTopic.subjectId)?.titleEn ||
        subjectMap.get(activeTopic.subjectId)?.titleAr
      : undefined;

    const newTermObj: DictionaryTerm = {
      id: newTermId,
      term: cleanTerm,
      termNormalized: cleanTerm.toLowerCase(),
      translation: cleanTrans,
      phonetic: selectionState?.suggestedPhonetic || '',
      pos: selectionState?.suggestedPos || 'noun',
      category: editableCategory,
      specialty:
        subjTitle ||
        (activeTopic
          ? TOPIC_CATEGORY_META[activeTopic.category].labelEn
          : 'Topics & Articles'),
      keepEnglish: true,
      favorite: saveAlsoAsFavorite,
      collections: [
        'Extracted from Topics',
        ...(subjTitle ? [subjTitle] : [])
      ],
      linkedTopicIds: activeTopic ? [activeTopic.id] : [],
      linkedSubjectIds: activeTopic?.subjectId ? [activeTopic.subjectId] : [],
      linkedBlockIds: activeTopic?.blockId ? [activeTopic.blockId] : [],
      lastStudiedAt: new Date().toISOString(),
      studyCount: 1,
      ingestedAt: 'Just now',
      definitionAr: editableDefinitionAr.trim(),
      definitionEn: '',
      examples,
      relations: {
        synonyms: [],
        broader: [],
        related: relatedNames
      }
    };

    const newLinkedSentences: LinkedSentence[] = cleanExEn
      ? [
          {
            id: `sent-topic-${Date.now()}`,
            en: cleanExEn,
            ar: cleanExAr || cleanTrans,
            category: editableCategory,
            specialty: activeTopic?.titleEn || activeTopic?.title || 'Topics',
            sourceType: 'long_text',
            linkedTermIds: [newTermId, ...relatedIds],
            tags: [cleanTerm],
            favorite: false,
            createdAt: 'Just now · Quoted from Topic'
          }
        ]
      : [];

    onSaveNewTermFromTopic(newTermObj, newLinkedSentences);
    const updatedStudyPrefs = addTermToStudyQueue(newTermId);
    setStudyQueueTermIds(
      Array.from(new Set([...updatedStudyPrefs.selectedTermIds, ...updatedStudyPrefs.confirmedLearnTermIds]))
    );

    const updatedLog = recordStudiedTermEvent({
      termId: newTermId,
      term: cleanTerm,
      translationAr: cleanTrans,
      topicId: activeTopic?.id,
      subjectId: activeTopic?.subjectId,
      blockId: activeTopic?.blockId,
      action: 'saved_from_topic'
    });
    setStudiedTermsLog(updatedLog);

    setSelectionState({
      selectedText: cleanTerm,
      quotedSentenceEn: cleanExEn,
      quotedSentenceAr: cleanExAr,
      matchedTerm: newTermObj,
      suggestedTranslationAr: cleanTrans,
      suggestedDefinitionAr: newTermObj.definitionAr,
      suggestedPhonetic: newTermObj.phonetic,
      suggestedPos: newTermObj.pos
    });
  };

  // Start Creating a New Topic
  const openCreateTopicEditor = (opts?: {
    blockId?: string;
    subjectId?: string;
  }) => {
    const savedTopicDraft = loadDraft<{
      titleEn: string;
      titleAr: string;
      subtitle: string;
      category: TopicCategory;
      blockId: string;
      subjectId: string;
      author: string;
      sections: TopicSection[];
    } | null>('topic_composer_v1', null);

    setActivePopup(null);
    setActionMenuTopicId(null);
    setEditingTopicId(null);
    const defaultBlock =
      opts?.blockId ||
      savedTopicDraft?.blockId ||
      (activeBlockFilter !== 'ALL' ? activeBlockFilter : blocks[0]?.id || '');
    const defaultSubj =
      opts?.subjectId ||
      savedTopicDraft?.subjectId ||
      (activeSubjectFilter !== 'ALL'
        ? activeSubjectFilter
        : subjects.find((s) => s.blockId === defaultBlock)?.id ||
          subjects[0]?.id ||
          '');
    setDraftTitleEn(savedTopicDraft?.titleEn || '');
    setDraftTitleAr(savedTopicDraft?.titleAr || '');
    setDraftSubtitle(savedTopicDraft?.subtitle || '');
    setDraftCategory(
      savedTopicDraft?.category || (selectedCategory === 'All' ? 'Medical' : selectedCategory)
    );
    setDraftBlockId(defaultBlock);
    setDraftSubjectId(defaultSubj);
    setDraftRelatedTopicIds([]);
    setDraftAuthor(savedTopicDraft?.author || 'Knowledge System Editor');
    setDraftSections(
      savedTopicDraft?.sections && savedTopicDraft.sections.length > 0
        ? savedTopicDraft.sections
        : [
            {
              id: `sec-${Date.now()}-1`,
              headingEn: 'Introduction & Clinical Overview',
              headingAr: '',
              heading: 'Introduction & Clinical Overview',
              paragraphs: [''],
              contentBlocks: [
                {
                  id: `cb-${Date.now()}-1`,
                  type: 'paragraph',
                  order: 1,
                  text: ''
                }
              ]
            }
          ]
    );
    setDraftImages([]);
    setDraftLinks([]);
    setDraftAttachments([]);
    setShowBulkPasteHelper(false);
    setBulkRawArticleText('');
    setEditorSession((prev) => prev + 1);
    setViewMode('editor');
  };

  // Start Editing an Existing Topic
  const openEditTopicEditor = (topic: TopicArticle, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setActivePopup(null);
    setActionMenuTopicId(null);
    setIsReaderOptionsPopupOpen(false);
    setEditingTopicId(topic.id);
    setDraftTitleEn(topic.titleEn || topic.title);
    setDraftTitleAr(topic.titleAr || topic.subtitle || '');
    setDraftSubtitle(topic.subtitle || '');
    setDraftCategory(topic.category);
    const existingTopicSubject = topic.subjectId
      ? subjects.find((s) => s.id === topic.subjectId)
      : undefined;
    const resolvedBlockId =
      topic.blockId && blocks.some((b) => b.id === topic.blockId)
        ? topic.blockId
        : existingTopicSubject && blocks.some((b) => b.id === existingTopicSubject.blockId)
          ? existingTopicSubject.blockId
          : '';
    const resolvedSubjectId =
      existingTopicSubject &&
      (!resolvedBlockId || existingTopicSubject.blockId === resolvedBlockId)
        ? existingTopicSubject.id
        : '';
    setDraftBlockId(resolvedBlockId);
    setDraftSubjectId(resolvedSubjectId);
    setDraftRelatedTopicIds(topic.relatedTopicIds || []);
    setDraftAuthor(topic.author);
    setDraftSections(
      topic.sections.length > 0
        ? topic.sections.map((s) => ({
            id: s.id,
            headingEn: s.headingEn || s.heading || '',
            headingAr: s.headingAr || '',
            heading: s.heading || '',
            paragraphs: [...(s.paragraphs || [])],
            contentBlocks: s.contentBlocks ? [...s.contentBlocks] : undefined
          }))
        : [
            {
              id: `sec-${Date.now()}`,
              headingEn: 'Main Section',
              headingAr: '',
              heading: 'Main Section',
              paragraphs: [''],
              contentBlocks: [
                {
                  id: `cb-${Date.now()}-1`,
                  type: 'paragraph',
                  order: 1,
                  text: ''
                }
              ]
            }
          ]
    );
    setDraftImages([...topic.images]);
    setDraftLinks([...topic.links]);
    setDraftAttachments([...topic.attachments]);
    setShowBulkPasteHelper(false);
    setBulkRawArticleText('');
    setEditorSession((prev) => prev + 1);
    setViewMode('editor');
  };

  const handleImageFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = typeof reader.result === 'string' ? reader.result : '';
      if (dataUrl) {
        setDraftImages((prev) => [
          ...prev,
          {
            id: `img-${Date.now()}`,
            url: dataUrl,
            caption: file.name.replace(/\.[^/.]+$/, '')
          }
        ]);
        showToast(`Image "${file.name}" attached to topic`);
      }
    };
    reader.readAsDataURL(file);
    e.target.value = '';
  };

  const handleAddImageByUrl = () => {
    const cleanUrl = newImageUrl.trim();
    if (!cleanUrl) return;
    setDraftImages((prev) => [
      ...prev,
      {
        id: `img-${Date.now()}`,
        url: cleanUrl,
        caption: newImageCaption.trim() || 'Illustrative figure attached to topic'
      }
    ]);
    setNewImageUrl('');
    setNewImageCaption('');
    showToast('Image added to topic');
  };

  const handleAddReferenceLink = () => {
    const cleanTitle = newLinkTitle.trim();
    const cleanUrl = newLinkUrl.trim();
    if (!cleanTitle || !cleanUrl) return;
    const normalizedUrl =
      cleanUrl.startsWith('http://') || cleanUrl.startsWith('https://')
        ? cleanUrl
        : `https://${cleanUrl}`;

    setDraftLinks((prev) => [
      ...prev,
      {
        id: `lnk-${Date.now()}`,
        title: cleanTitle,
        url: normalizedUrl,
        description: newLinkDesc.trim() || undefined
      }
    ]);
    setNewLinkTitle('');
    setNewLinkUrl('');
    setNewLinkDesc('');
    showToast('Reference link added to topic');
  };

  const handleAttachmentFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const sizeLabel =
      file.size >= 1024 * 1024
        ? `${(file.size / (1024 * 1024)).toFixed(1)} MB`
        : `${Math.max(1, Math.round(file.size / 1024))} KB`;

    const isTextLike =
      file.type.startsWith('text/') ||
      /\.(txt|md|json|csv|sql|xml|html|js|ts|py)$/i.test(file.name);

    const reader = new FileReader();
    reader.onload = () => {
      const resultStr = typeof reader.result === 'string' ? reader.result : '';
      setDraftAttachments((prev) => [
        ...prev,
        {
          id: `att-${Date.now()}`,
          fileName: file.name,
          fileSizeLabel: sizeLabel,
          fileType: file.type || 'application/octet-stream',
          contentDataUrlOrText: resultStr
        }
      ]);
      showToast(`File "${file.name}" (${sizeLabel}) uploaded and attached to topic`);
    };

    if (isTextLike) {
      reader.readAsText(file);
    } else {
      reader.readAsDataURL(file);
    }
    e.target.value = '';
  };

  const handleSplitBulkTextIntoSections = () => {
    const raw = bulkRawArticleText.trim();
    if (!raw) return;

    const rawBlocks = raw
      .split(/\n{2,}/)
      .map((b) => b.trim())
      .filter(Boolean);

    if (rawBlocks.length === 0) return;

    const generatedSections: TopicSection[] = [];
    let currentHeading = 'Section 1';
    let currentParagraphs: string[] = [];

    for (const block of rawBlocks) {
      const isHeadingLine =
        block.startsWith('#') ||
        (block.length < 95 && !block.endsWith('.') && !block.includes('\n'));

      if (isHeadingLine) {
        if (currentParagraphs.length > 0) {
          generatedSections.push({
            id: `sec-${Date.now()}-${generatedSections.length + 1}`,
            headingEn: currentHeading,
            heading: currentHeading,
            paragraphs: [...currentParagraphs],
            contentBlocks: currentParagraphs.map((p, idx) => ({
              id: `cb-${Date.now()}-${generatedSections.length}-${idx}`,
              type: 'paragraph',
              order: idx + 1,
              text: p
            }))
          });
          currentParagraphs = [];
        }
        currentHeading = block.replace(/^#+\s*/, '').trim();
      } else {
        currentParagraphs.push(block);
      }
    }

    if (currentParagraphs.length > 0) {
      generatedSections.push({
        id: `sec-${Date.now()}-${generatedSections.length + 1}`,
        headingEn: currentHeading,
        heading: currentHeading,
        paragraphs: [...currentParagraphs],
        contentBlocks: currentParagraphs.map((p, idx) => ({
          id: `cb-${Date.now()}-${generatedSections.length}-${idx}`,
          type: 'paragraph',
          order: idx + 1,
          text: p
        }))
      });
    }

    if (generatedSections.length > 0) {
      setDraftSections(generatedSections);
      setShowBulkPasteHelper(false);
      setBulkRawArticleText('');
      showToast(
        `Long text automatically split into ${generatedSections.length} structured sections`
      );
    }
  };

  const handlePublishTopic = (e: React.FormEvent<HTMLFormElement>) => {
    e.preventDefault();
    const cleanTitleEn = (draftTitleEnInputRef.current?.value ?? draftTitleEn).trim();
    const cleanTitleAr = (draftTitleArInputRef.current?.value ?? draftTitleAr).trim();

    if (!cleanTitleEn && !cleanTitleAr) {
      showToast('Please enter a topic title before publishing', 'info');
      return;
    }

    const effectiveTitleEn = cleanTitleEn || cleanTitleAr;
    const effectiveTitleAr = cleanTitleAr || draftSubtitle.trim() || cleanTitleEn;
    const combinedTitle =
      cleanTitleEn && cleanTitleAr
        ? `${cleanTitleEn} — ${cleanTitleAr}`
        : effectiveTitleEn;

    const syncedFields = syncContentBlocksToLegacyTopicFields(
      draftSections,
      draftImages,
      draftLinks,
      draftAttachments
    );

    const totalWords = syncedFields.sections.reduce(
      (acc, s) =>
        acc + (s.paragraphs || []).join(' ').split(/\s+/).filter(Boolean).length,
      0
    );
    const readingTimeMinutes = Math.max(1, Math.ceil(totalWords / 160));

    const finalTopic: TopicArticle = {
      id: editingTopicId || `topic-${Date.now()}`,
      title: combinedTitle,
      titleEn: effectiveTitleEn,
      titleAr: effectiveTitleAr,
      subtitle: draftSubtitle.trim() || effectiveTitleAr,
      category: draftCategory,
      blockId: draftBlockId || undefined,
      subjectId: draftSubjectId || undefined,
      relatedTopicIds: draftRelatedTopicIds,
      author: draftAuthor.trim() || 'Knowledge System Editor',
      publishedAt: editingTopicId ? 'Updated just now' : 'Just now',
      readingTimeMinutes,
      favorite: editingTopicId
        ? Boolean(topics.find((t) => t.id === editingTopicId)?.favorite)
        : false,
      sections: syncedFields.sections,
      images: syncedFields.images,
      links: syncedFields.links,
      attachments: syncedFields.attachments
    };

    if (!editingTopicId) {
      clearDraft('topic_composer_v1');
    }
    onSaveTopic(finalTopic, Boolean(editingTopicId));
    setSelectedTopicId(finalTopic.id);
    setSelectionState(null);
    setViewMode('reader');
  };

  useEffect(() => {
    if (viewMode !== 'editor' || editingTopicId) return;
    const hasContent = Boolean(
      draftTitleEn.trim() ||
        draftTitleAr.trim() ||
        draftSubtitle.trim() ||
        draftSections.some((sec) =>
          (sec.contentBlocks || []).some((cb) => Boolean(cb.text?.trim()))
        )
    );
    if (!hasContent) {
      clearDraft('topic_composer_v1');
      return;
    }
    saveDraft('topic_composer_v1', {
      titleEn: draftTitleEn,
      titleAr: draftTitleAr,
      subtitle: draftSubtitle,
      category: draftCategory,
      blockId: draftBlockId,
      subjectId: draftSubjectId,
      author: draftAuthor,
      sections: draftSections
    });
  }, [
    viewMode,
    editingTopicId,
    draftTitleEn,
    draftTitleAr,
    draftSubtitle,
    draftCategory,
    draftBlockId,
    draftSubjectId,
    draftAuthor,
    draftSections
  ]);

  const handleDownloadAttachment = async (att: TopicAttachmentItem) => {
    try {
      let payload: string | Uint8Array = att.contentDataUrlOrText;
      let mime = att.fileType || 'text/plain;charset=utf-8';
      if (att.contentDataUrlOrText.startsWith('data:')) {
        const commaIdx = att.contentDataUrlOrText.indexOf(',');
        const header =
          commaIdx !== -1 ? att.contentDataUrlOrText.slice(5, commaIdx) : '';
        const dataPart =
          commaIdx !== -1 ? att.contentDataUrlOrText.slice(commaIdx + 1) : '';
        mime = header.split(';')[0] || mime;
        payload = header.includes('base64')
          ? base64ToUint8Array(dataPart)
          : decodeURIComponent(dataPart);
      }
      const res = await prepareAndDownloadFile({
        filename: att.fileName,
        content: payload,
        mime
      });
      if (res.initiated) {
        showToast(res.messageAr);
      } else {
        showToast(res.error || 'Failed to save attachment', 'info');
      }
    } catch {
      showToast('Failed to download attachment', 'info');
    }
  };

  // ============================================================================
  // SHARED POPUP CARDS & MODALS (Clean Centered Popup Cards — Zero Overlap)
  // ============================================================================
  const popupTargetTopic = useMemo(
    () =>
      topics.find((t) => t.id === (termsPopupTopicId || actionMenuTopicId)) ||
      null,
    [topics, termsPopupTopicId, actionMenuTopicId]
  );

  const renderSharedModals = () => (
    <>
      <QuizCenterModal
        isOpen={isQuizModalOpen}
        onClose={() => setIsQuizModalOpen(false)}
        questions={quizQuestions}
        onSaveQuestions={(incomingNew) => {
          const merged = mergeAndDeduplicateQuizQuestions(quizQuestions, incomingNew, {
            conflictPolicy: 'merge',
            blocks,
            subjects,
            topics: rawTopics
          });
          setQuizQuestions(merged.mergedQuestions);
          saveQuizQuestions(merged.mergedQuestions);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-save' } })
            );
          }
          onHierarchyChanged?.(`Updated question bank (${merged.mergedQuestions.length} questions)`);
        }}
        onReplaceAllQuestions={(nextAll) => {
          setQuizQuestions(nextAll);
          saveQuizQuestions(nextAll);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-relink' } })
            );
          }
          onHierarchyChanged?.(`Updated question bank links (${nextAll.length} questions)`);
        }}
        onDeleteQuestion={(qId) => {
          const next = quizQuestions.filter((q) => q.id !== qId);
          setQuizQuestions(next);
          saveQuizQuestions(next);
          if (typeof window !== 'undefined') {
            window.dispatchEvent(
              new CustomEvent('umed:data-mutated', { detail: { source: 'quiz-delete' } })
            );
          }
          onHierarchyChanged?.('Deleted question from quiz bank');
        }}
        attempts={quizAttempts}
        onSaveAttempt={(attempt) => {
          const next = saveQuizAttempt(attempt);
          setQuizAttempts(next);
          recordRecentLearningItem({
            entityType: 'quiz',
            entityId: attempt.id,
            titleEn: attempt.title,
            titleAr: `Quiz Score: ${attempt.scorePercent}% (${attempt.correctCount}/${attempt.totalQuestions})`,
            blockId: attempt.blockId,
            subjectId: attempt.subjectId,
            progressPercent: attempt.scorePercent
          });
          setRecentLearning(loadRecentLearningItems());
        }}
        blocks={blocks}
        subjects={subjects}
        topics={topics}
        terms={terms}
        initialBlockId={quizInitialBlockId}
        initialSubjectId={quizInitialSubjectId}
        initialTopicId={quizInitialTopicId}
        initialExam={quizInitialExam}
        initialTab={quizInitialTab}
        onOpenTermDetail={(termId) => {
          const found = terms.find((t) => t.id === termId);
          if (found) {
            handleOpenTermWithStudyLog(found);
          } else {
            onOpenTermDetail(termId);
          }
        }}
        showToast={showToast}
      />

      <GranularExportModal
        isOpen={isExportModalOpen}
        onClose={() => setIsExportModalOpen(false)}
        terms={terms}
        topics={topics}
        blocks={blocks}
        subjects={subjects}
        questions={quizQuestions}
        attempts={quizAttempts}
        exams={academicExams}
        defaultBlockId={exportInitialBlockId}
        defaultSubjectId={exportInitialSubjectId}
        defaultTopicId={exportInitialTopicId}
        showToast={showToast}
      />

      <MindMapStudioModal
        isOpen={isMindMapStudioOpen}
        onClose={() => setIsMindMapStudioOpen(false)}
        topics={topics}
        initialTopic={mindMapInitialTopic}
        initialMindMapId={mindMapInitialId}
        onEmbedMapInTopic={handleEmbedMindMapInTopic}
        onOpenLinkedTopic={(topicId) => {
          setSelectedTopicId(topicId);
          setViewMode('reader');
          setIsMindMapStudioOpen(false);
        }}
        backLabel={mindMapInitialTopic ? 'Back to Topic' : 'Back to Topics'}
        showToast={showToast}
      />

      {/* POPUP CARD: Create / Edit Medical Block or Subject (z-[70] always above other modals) */}
      {hierarchyModalMode && (
        <div
          onClick={() => setHierarchyModalMode(null)}
          className="fixed inset-0 z-[70] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                {hierarchyModalMode === 'block'
                  ? editingHierarchyId
                    ? 'Edit Block'
                    : 'New Block'
                  : editingHierarchyId
                  ? 'Edit Subject'
                  : 'New Subject'}
              </h3>
              <button
                type="button"
                onClick={() => setHierarchyModalMode(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <form
              key={`${hierarchyModalMode}-${editingHierarchyId || 'new'}-${hierarchyModalSession}`}
              onSubmit={handleSaveHierarchyEntity}
              className="space-y-3"
            >
              <div>
                <label className="text-[11px] font-bold text-slate-500 block mb-1">
                  Name *
                </label>
                <input
                  ref={hTitleEnInputRef}
                  name="hierarchyTitleEn"
                  type="text"
                  dir="auto"
                  required
                  defaultValue={hTitleEn}
                  autoComplete="on"
                  autoCorrect="on"
                  spellCheck={true}
                  placeholder={
                    hierarchyModalMode === 'block'
                      ? 'e.g., Cardiovascular System'
                      : 'e.g., Pathology'
                  }
                  className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-bold text-slate-900 dark:text-white"
                />
              </div>

              <details className="rounded-xl border border-slate-200/80 dark:border-slate-800 px-3 py-2 bg-slate-50/50 dark:bg-slate-950/40">
                <summary className="text-[11px] font-bold text-slate-500 cursor-pointer select-none">
                  Optional: Code &amp; Secondary Name
                </summary>
                <div className="pt-2.5 space-y-2.5">
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">
                      Code (Optional)
                    </label>
                    <input
                      ref={hCodeInputRef}
                      name="hierarchyCode"
                      type="text"
                      dir="ltr"
                      defaultValue={hCode}
                      autoComplete="on"
                      autoCorrect="on"
                      spellCheck={true}
                      placeholder={
                        hierarchyModalMode === 'block' ? 'BLK-HEME' : 'HEME-101'
                      }
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono text-slate-900 dark:text-white text-left"
                    />
                  </div>
                  <div>
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">
                      Secondary / Arabic Name (Optional)
                    </label>
                    <input
                      ref={hTitleArInputRef}
                      name="hierarchyTitleAr"
                      type="text"
                      dir="auto"
                      defaultValue={hTitleAr}
                      autoComplete="on"
                      autoCorrect="on"
                      spellCheck={true}
                      placeholder={
                        hierarchyModalMode === 'block'
                          ? 'Optional secondary block name'
                          : 'Optional secondary subject name'
                      }
                      className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                    />
                  </div>
                </div>
              </details>

              {hierarchyModalMode === 'subject' && (
                <div>
                  <label className="text-[11px] font-bold text-slate-500 block mb-1">
                    Parent Block
                  </label>
                  <select
                    ref={hParentBlockSelectRef}
                    name="hierarchyParentBlockId"
                    dir="auto"
                    defaultValue={hParentBlockId}
                    className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-900 dark:text-white"
                  >
                    <option value="">Standalone Subject</option>
                    {blocks.map((b) => (
                      <option key={b.id} value={b.id}>
                        {b.code} · {getShortBlockNameAr(b)}
                      </option>
                    ))}
                  </select>
                </div>
              )}

              <div className="flex justify-end gap-2 pt-2">
                <button
                  type="button"
                  onClick={() => setHierarchyModalMode(null)}
                  className="min-h-[38px] px-4 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="submit"
                  className="min-h-[38px] px-5 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
                >
                  Save
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* POPUP CARD: Quick Setup Before Creating a New Topic (Compact Pop-up Options) */}
      {activePopup === 'new_topic_setup' && (() => {
        const selectedSetupBlock = blocks.find((b) => b.id === setupBlockId);
        const filteredSetupSubjects = subjects.filter(
          (s) => !setupBlockId || s.blockId === setupBlockId || s.isStandalone
        );
        const selectedSetupSubject = filteredSetupSubjects.find(
          (s) => s.id === setupSubjectId
        );

        return (
          <div
            onClick={() => {
              setSetupPickerMode(null);
              setActivePopup(null);
            }}
            className="fixed inset-0 z-[60] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[90dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  Add New Topic
                </h3>
                <button
                  type="button"
                  onClick={() => {
                    setSetupPickerMode(null);
                    setActivePopup(null);
                  }}
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              {/* Step 1: Compact Pop-up Trigger for Medical Block */}
              <div className="space-y-1.5">
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 block">
                  1. Medical Block
                </span>
                <button
                  type="button"
                  onClick={() => setSetupPickerMode('block')}
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {selectedSetupBlock ? (
                      <>
                        <span
                          dir="ltr"
                          className="px-2 py-0.5 mt-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                        >
                          {selectedSetupBlock.code}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            {getShortBlockNameAr(selectedSetupBlock)}
                          </div>
                          {selectedSetupBlock.titleEn &&
                            selectedSetupBlock.titleEn !== getShortBlockNameAr(selectedSetupBlock) && (
                              <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                {selectedSetupBlock.titleEn}
                              </div>
                            )}
                        </div>
                      </>
                    ) : (
                      <span className="text-xs font-bold text-slate-400">
                        Select medical block...
                      </span>
                    )}
                  </div>
                  <ChevronDown className="w-4 h-4 text-emerald-500 shrink-0" />
                </button>
              </div>

              {/* Step 2: Compact Pop-up Trigger for Medical Subject */}
              <div className="space-y-1.5">
                <span className="text-xs font-extrabold text-slate-700 dark:text-slate-300 block">
                  2. Academic Subject
                </span>
                <button
                  type="button"
                  onClick={() => setSetupPickerMode('subject')}
                  className="w-full min-h-[46px] px-3.5 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/60 flex items-center justify-between gap-2 text-left transition-colors"
                >
                  <div className="flex items-start gap-2 min-w-0 flex-1">
                    {selectedSetupSubject ? (
                      <>
                        <span
                          dir="ltr"
                          className="px-2 py-0.5 mt-0.5 rounded-md bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                        >
                          {selectedSetupSubject.code}
                        </span>
                        <div className="min-w-0 flex-1 space-y-0.5">
                          <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            {getShortSubjectNameAr(selectedSetupSubject)}
                          </div>
                          {selectedSetupSubject.titleEn &&
                            selectedSetupSubject.titleEn !== getShortSubjectNameAr(selectedSetupSubject) && (
                              <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                {selectedSetupSubject.titleEn}
                              </div>
                            )}
                        </div>
                      </>
                    ) : (
                      <span className="text-xs font-bold text-slate-400">
                        Select subject or create a new one...
                      </span>
                    )}
                  </div>
                  <ChevronDown className="w-4 h-4 text-emerald-500 shrink-0" />
                </button>
              </div>

              <div className="flex items-center justify-end gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <button
                  type="button"
                  onClick={() => {
                    setSetupPickerMode(null);
                    setActivePopup(null);
                  }}
                  className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                >
                  Cancel
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setSetupPickerMode(null);
                    openCreateTopicEditor({
                      blockId: setupBlockId,
                      subjectId: setupSubjectId
                    });
                  }}
                  className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <span>Continue to Editor</span>
                  <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* POPUP CARD: Compact Block / Subject Selector Inside New Topic Setup (z-[65] above setup modal, below hierarchyModal z-[70]) */}
      {activePopup === 'new_topic_setup' && setupPickerMode && (
        <div
          onClick={() => setSetupPickerMode(null)}
          className="fixed inset-0 z-[65] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h4 className="text-sm font-extrabold text-slate-900 dark:text-white">
                {setupPickerMode === 'block' ? 'Select Medical Block' : 'Select Academic Subject'}
              </h4>
              <button
                type="button"
                onClick={() => setSetupPickerMode(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-[52dvh] overflow-y-auto pr-0.5">
              {setupPickerMode === 'block'
                ? blocks.map((b) => {
                    const isSelected = setupBlockId === b.id;
                    return (
                      <button
                        key={b.id}
                        type="button"
                        onClick={() => {
                          setSetupBlockId(b.id);
                          const firstSub = subjects.find((s) => s.blockId === b.id);
                          setSetupSubjectId(firstSub ? firstSub.id : '');
                          setSetupPickerMode(null);
                        }}
                        className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                          isSelected
                            ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                        }`}
                      >
                        <div className="flex items-start gap-2 min-w-0 flex-1">
                          <span
                            dir="ltr"
                            className="px-1.5 py-0.5 mt-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                          >
                            {b.code}
                          </span>
                          <div className="min-w-0 flex-1 space-y-0.5">
                            <div dir="auto" className="text-xs font-extrabold leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                              {getShortBlockNameAr(b)}
                            </div>
                            {b.titleEn && b.titleEn !== getShortBlockNameAr(b) && (
                              <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                {b.titleEn}
                              </div>
                            )}
                          </div>
                        </div>
                        {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })
                : subjects
                    .filter((s) => !setupBlockId || s.blockId === setupBlockId || s.isStandalone)
                    .map((s) => {
                      const isSelected = setupSubjectId === s.id;
                      return (
                        <button
                          key={s.id}
                          type="button"
                          onClick={() => {
                            setSetupSubjectId(s.id);
                            setSetupPickerMode(null);
                          }}
                          className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                            isSelected
                              ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                              : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                          }`}
                        >
                          <div className="flex items-start gap-2 min-w-0 flex-1">
                            <span
                              dir="ltr"
                              className="px-1.5 py-0.5 mt-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                            >
                              {s.code}
                            </span>
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div dir="auto" className="text-xs font-extrabold leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                {getShortSubjectNameAr(s)}
                              </div>
                              {s.titleEn && s.titleEn !== getShortSubjectNameAr(s) && (
                                <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                  {s.titleEn}
                                </div>
                              )}
                            </div>
                          </div>
                          {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                        </button>
                      );
                    })}
            </div>

            <button
              type="button"
              onClick={() => {
                const targetMode = setupPickerMode;
                setSetupPickerMode(null);
                if (targetMode === 'subject') {
                  openHierarchyModal('subject', { parentBlockId: setupBlockId });
                } else {
                  openHierarchyModal('block');
                }
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-1.5 text-xs font-extrabold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>{setupPickerMode === 'block' ? 'New Block' : 'New Subject'}</span>
            </button>
          </div>
        </div>
      )}

      {/* POPUP CARD: Medical Block Filter Picker (Compact Pop-up Options) */}
      {activePopup === 'block_picker' && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Select Medical Block
              </h3>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-[55dvh] overflow-y-auto pr-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveBlockFilter('ALL');
                  setActiveSubjectFilter('ALL');
                  setSelectedCategory('All');
                  setShowAllTopicsFlat(false);
                  setActivePopup(null);
                }}
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                  activeBlockFilter === 'ALL'
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0">
                    ALL ({topics.length})
                  </span>
                  <span className="text-xs font-extrabold">
                    All Blocks ({blocks.length})
                  </span>
                </div>
                {activeBlockFilter === 'ALL' && (
                  <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
              </button>

              {blocks.map((block) => {
                const blockSubjIds = new Set(
                  subjects.filter((s) => s.blockId === block.id).map((s) => s.id)
                );
                const bCount = topics.filter(
                  (t) => t.blockId === block.id || (t.subjectId && blockSubjIds.has(t.subjectId))
                ).length;
                const isSelected = activeBlockFilter === block.id;
                return (
                  <button
                    key={block.id}
                    type="button"
                    onClick={() => {
                      setActiveBlockFilter(block.id);
                      setActiveSubjectFilter('ALL');
                      setShowAllTopicsFlat(false);
                      setActivePopup(null);
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        dir="ltr"
                        className="px-1.5 py-0.5 mt-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                      >
                        {block.code} ({bCount})
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div dir="auto" className="text-xs font-extrabold leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                          {getShortBlockNameAr(block)}
                        </div>
                        {block.titleEn && block.titleEn !== getShortBlockNameAr(block) && (
                          <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            {block.titleEn}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                openHierarchyModal('block');
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-1.5 text-xs font-extrabold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Block</span>
            </button>
          </div>
        </div>
      )}

      {/* POPUP CARD: Medical Subject Filter Picker (Compact Pop-up Options) */}
      {activePopup === 'subject_picker' && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-sm rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-2.5">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                Select Academic Subject
              </h3>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-1.5 max-h-[55dvh] overflow-y-auto pr-0.5">
              <button
                type="button"
                onClick={() => {
                  setActiveSubjectFilter('ALL');
                  setShowAllTopicsFlat(false);
                  setActivePopup(null);
                }}
                className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                  activeSubjectFilter === 'ALL'
                    ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                }`}
              >
                <div className="flex items-center gap-2 min-w-0">
                  <span className="px-1.5 py-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0">
                    ALL ({visibleSubjects.length})
                  </span>
                  <span className="text-xs font-extrabold">
                    All Subjects
                  </span>
                </div>
                {activeSubjectFilter === 'ALL' && (
                  <Check className="w-4 h-4 text-emerald-500 shrink-0" />
                )}
              </button>

              {visibleSubjects.map((sub) => {
                const sCount = topics.filter((t) => t.subjectId === sub.id).length;
                const isSelected = activeSubjectFilter === sub.id;
                return (
                  <button
                    key={sub.id}
                    type="button"
                    onClick={() => {
                      if (sub.blockId) {
                        setActiveBlockFilter(sub.blockId);
                      }
                      setActiveSubjectFilter(sub.id);
                      setShowAllTopicsFlat(false);
                      setActivePopup(null);
                    }}
                    className={`w-full min-h-[44px] px-3 py-2 rounded-xl border flex items-center justify-between gap-2 text-left transition-colors ${
                      isSelected
                        ? 'bg-emerald-500/15 border-emerald-500 text-emerald-800 dark:text-emerald-200'
                        : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    <div className="flex items-start gap-2 min-w-0 flex-1">
                      <span
                        dir="ltr"
                        className="px-1.5 py-0.5 mt-0.5 rounded bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 font-mono text-[10px] font-extrabold shrink-0"
                      >
                        {sub.code} ({sCount})
                      </span>
                      <div className="min-w-0 flex-1 space-y-0.5">
                        <div dir="auto" className="text-xs font-extrabold leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                          {getShortSubjectNameAr(sub)}
                        </div>
                        {sub.titleEn && sub.titleEn !== getShortSubjectNameAr(sub) && (
                          <div dir="auto" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            {sub.titleEn}
                          </div>
                        )}
                      </div>
                    </div>
                    {isSelected && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                  </button>
                );
              })}
            </div>

            <button
              type="button"
              onClick={() => {
                openHierarchyModal('subject', {
                  parentBlockId:
                    activeBlockFilter !== 'ALL'
                      ? activeBlockFilter
                      : blocks[0]?.id || ''
                });
              }}
              className="w-full min-h-[40px] px-3 py-2 rounded-xl border border-dashed border-slate-300 dark:border-slate-700 hover:border-emerald-500 text-emerald-600 dark:text-emerald-400 flex items-center justify-center gap-1.5 text-xs font-extrabold"
            >
              <Plus className="w-3.5 h-3.5" />
              <span>New Subject</span>
            </button>
          </div>
        </div>
      )}

      {/* POPUP CARD: Compact Academic Structure & Tools */}
      {activePopup === 'tools_hub' && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-2xl"
          >
            <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                Structure & Tools
              </h3>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => setActivePopup('blocks_manager')}
                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <FolderKanban className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Blocks & Subjects
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {blocks.length} blocks · {subjects.length} subjects
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActivePopup('saved_terms')}
                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <BookmarkCheck className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Topic Terms
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {topicLinkedAndStudiedTerms.length} terms
                </span>
              </button>

              <button
                type="button"
                onClick={() => setActivePopup('recent_activity')}
                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <History className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Learning History
                  </span>
                </div>
                <span className="text-xs font-mono font-bold text-emerald-600 dark:text-emerald-400">
                  {recentLearning.length} entries
                </span>
              </button>

              <button
                type="button"
                onClick={() =>
                  openExportForScope({
                    blockId: activeBlockFilter !== 'ALL' ? activeBlockFilter : undefined,
                    subjectId:
                      activeSubjectFilter !== 'ALL' ? activeSubjectFilter : undefined
                  })
                }
                className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between transition-colors"
              >
                <div className="flex items-center gap-2.5">
                  <Download className="w-4 h-4 text-emerald-500" />
                  <span className="text-xs font-extrabold text-slate-900 dark:text-white">
                    Export Topics & Blocks
                  </span>
                </div>
                <span className="text-xs font-bold text-slate-400">ZIP / JSON</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP CARD 3: Blocks & Subjects Manager */}
      {(activePopup === 'blocks_manager' || activePopup === 'subjects_manager') && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[86dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => setActivePopup('blocks_manager')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors ${
                    activePopup === 'blocks_manager'
                      ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Blocks ({blocks.length})
                </button>
                <button
                  type="button"
                  onClick={() => setActivePopup('subjects_manager')}
                  className={`px-3 py-1.5 rounded-xl text-xs font-extrabold whitespace-nowrap transition-colors ${
                    activePopup === 'subjects_manager'
                      ? 'bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950'
                      : 'bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
                  }`}
                >
                  Subjects ({subjects.length})
                </button>
              </div>

              <div className="flex items-center gap-1.5">
                <button
                  type="button"
                  onClick={() => {
                    openHierarchyModal(
                      activePopup === 'blocks_manager' ? 'block' : 'subject',
                      { parentBlockId: blocks[0]?.id || '' }
                    );
                  }}
                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1 whitespace-nowrap"
                >
                  <Plus className="w-3.5 h-3.5 shrink-0" />
                  <span>
                    {activePopup === 'blocks_manager' ? 'New Block' : 'New Subject'}
                  </span>
                </button>
                <button
                  type="button"
                  onClick={() => setActivePopup(null)}
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {activePopup === 'blocks_manager' ? (
              <div className="space-y-3 max-h-[60dvh] overflow-y-auto pr-1">
                {blocks.length === 0 ? (
                  <div className="p-6 text-center text-xs text-slate-500">
                    No blocks yet. Add a new block using the button above.
                  </div>
                ) : (
                  blocks.map((block) => {
                    const blockSubjects = subjects.filter((s) => s.blockId === block.id);
                    const blockSubjIds = new Set(blockSubjects.map((s) => s.id));
                    const blockTopics = topics.filter(
                      (t) =>
                        t.blockId === block.id ||
                        (t.subjectId && blockSubjIds.has(t.subjectId))
                    );
                    return (
                      <div
                        key={block.id}
                        className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col gap-3"
                      >
                        <div className="w-full space-y-1">
                          <div className="text-[11px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                            <span dir="ltr">{block.code}</span> · {blockSubjects.length} subjects ·{' '}
                            {blockTopics.length} topics
                          </div>
                          <div
                            dir="auto"
                            className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                          >
                            {block.titleEn}
                          </div>
                          <div
                            dir="auto"
                            className="text-xs font-bold text-slate-600 dark:text-slate-300 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                          >
                            {block.titleAr}
                          </div>
                        </div>
                        <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                          <button
                            type="button"
                            onClick={() => openBlockDeleteSafetyModal(block)}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                            title="Delete block safely"
                          >
                            <Trash2 className="w-3.5 h-3.5 shrink-0" />
                            <span>Delete</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              openHierarchyModal('block', {
                                editingId: block.id,
                                titleEn: block.titleEn,
                                titleAr: block.titleAr,
                                code: block.code,
                                descAr: block.descriptionAr
                              });
                            }}
                            className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold whitespace-nowrap"
                          >
                            Edit
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setActiveBlockFilter(block.id);
                              setActiveSubjectFilter('ALL');
                              setShowAllTopicsFlat(false);
                              setActivePopup(null);
                            }}
                            className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold whitespace-nowrap"
                          >
                            View
                          </button>
                        </div>
                      </div>
                    );
                  })
                )}
              </div>
            ) : (
              <div className="space-y-3 max-h-[60dvh] overflow-y-auto pr-1">
                {subjects.map((subj) => {
                  const subjTopics = topics.filter((t) => t.subjectId === subj.id);
                  return (
                    <div
                      key={subj.id}
                      className="p-4 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-col gap-3"
                    >
                      <div className="w-full space-y-1">
                        <div className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                          <span dir="ltr" className="font-mono">
                            {subj.code}
                          </span>{' '}
                          · {subjTopics.length} topics
                        </div>
                        <div
                          dir="auto"
                          className="text-sm font-extrabold text-slate-900 dark:text-white leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                        >
                          {subj.titleEn}
                        </div>
                        <div
                          dir="auto"
                          className="text-xs font-bold text-slate-600 dark:text-slate-300 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                        >
                          {subj.titleAr}
                        </div>
                      </div>
                      <div className="flex flex-wrap items-center justify-end gap-2 pt-2.5 border-t border-slate-200/70 dark:border-slate-800/80">
                        <button
                          type="button"
                          onClick={() => handleDeleteSubjectSafely(subj)}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center gap-1 whitespace-nowrap"
                        >
                          <Trash2 className="w-3.5 h-3.5 shrink-0" />
                          <span>Delete</span>
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            openHierarchyModal('subject', {
                              editingId: subj.id,
                              titleEn: subj.titleEn,
                              titleAr: subj.titleAr,
                              code: subj.code,
                              descAr: subj.descriptionAr,
                              parentBlockId: subj.blockId || ''
                            });
                          }}
                          className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold whitespace-nowrap"
                        >
                          Edit
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            setActiveBlockFilter(subj.blockId || 'ALL');
                            setActiveSubjectFilter(subj.id);
                            setActivePopup(null);
                          }}
                          className="min-h-[36px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold whitespace-nowrap"
                        >
                          View
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      )}

      {/* BLOCK DELETION SAFETY SYSTEM POPUP CARD */}
      {blockDeleteTarget && (
        <div
          onClick={() => setBlockDeleteTarget(null)}
          className="fixed inset-0 z-[60] bg-black/70 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border-2 border-rose-500/50 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <span className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400 block">
                  Safe Medical Block Deletion
                </span>
                <h3 dir="auto" className="text-base font-extrabold text-slate-900 dark:text-white mt-0.5">
                  {blockDeleteTarget.titleEn || blockDeleteTarget.titleAr}
                </h3>
                <p dir="auto" className="text-xs font-mono text-slate-500 text-left">
                  {blockDeleteTarget.code}{blockDeleteTarget.titleAr ? ` · ${blockDeleteTarget.titleAr}` : ''}
                </p>
              </div>
              <button
                type="button"
                onClick={() => setBlockDeleteTarget(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold text-slate-700 dark:text-slate-300 flex items-center justify-between">
              <span>Linked items in this block:</span>
              <span className="text-emerald-600 dark:text-emerald-400 font-extrabold">
                {subjects.filter((s) => s.blockId === blockDeleteTarget.id).length} subjects ·{' '}
                {topics.filter((t) => t.blockId === blockDeleteTarget.id).length} topics
              </span>
            </div>

            <div className="space-y-2">
              <label
                onClick={() => setBlockDeleteMode('unlink_keep')}
                className={`block p-3.5 rounded-2xl border cursor-pointer transition-all ${
                  blockDeleteMode === 'unlink_keep'
                    ? 'bg-emerald-500/10 border-emerald-500 text-slate-900 dark:text-white'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <input
                    type="radio"
                    name="blockDeleteMode"
                    checked={blockDeleteMode === 'unlink_keep'}
                    onChange={() => setBlockDeleteMode('unlink_keep')}
                    className="text-emerald-600"
                  />
                  <span>Delete block only and keep subjects & topics (Safe)</span>
                </div>
              </label>

              <label
                onClick={() => setBlockDeleteMode('cascade_all')}
                className={`block p-3.5 rounded-2xl border cursor-pointer transition-all ${
                  blockDeleteMode === 'cascade_all'
                    ? 'bg-rose-500/10 border-rose-500 text-rose-900 dark:text-rose-200'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-400'
                }`}
              >
                <div className="flex items-center gap-2 text-xs font-extrabold">
                  <input
                    type="radio"
                    name="blockDeleteMode"
                    checked={blockDeleteMode === 'cascade_all'}
                    onChange={() => setBlockDeleteMode('cascade_all')}
                    className="text-rose-600"
                  />
                  <span>Permanently delete block with all its subjects & topics</span>
                </div>
              </label>
            </div>

            <div className="flex items-center justify-between gap-2 pt-1">
              <label className="inline-flex items-center gap-2 text-xs font-extrabold text-slate-800 dark:text-slate-200 cursor-pointer">
                <input
                  type="checkbox"
                  checked={blockDeleteConfirmed}
                  onChange={(e) => setBlockDeleteConfirmed(e.target.checked)}
                  className="w-4 h-4 rounded text-rose-600"
                />
                <span>Confirm safe deletion to proceed</span>
              </label>

              <button
                type="button"
                onClick={() => {
                  const bId = blockDeleteTarget.id;
                  setBlockDeleteTarget(null);
                  openExportForScope({ blockId: bId });
                }}
                className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                Backup block first
              </button>
            </div>

            <div className="flex items-center justify-end gap-2 pt-3 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setBlockDeleteTarget(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                Cancel
              </button>
              <button
                type="button"
                disabled={!blockDeleteConfirmed}
                onClick={handleExecuteSafeBlockDelete}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-rose-600 hover:bg-rose-500 disabled:opacity-40 text-white text-xs font-extrabold flex items-center gap-1.5 transition-all"
              >
                <Trash2 className="w-3.5 h-3.5" />
                <span>Confirm Delete Block</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP CARD 4: Topic-Linked & Studied Terms */}
      {activePopup === 'saved_terms' && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-2xl max-h-[86dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div>
                <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                  Topic-Linked Terms ({topicLinkedAndStudiedTerms.length})
                </h3>
                <p className="text-xs text-slate-500">
                  Tap any term to open its full card or listen to its pronunciation
                </p>
              </div>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center gap-2">
              <button
                type="button"
                onClick={() => setSavedTermsFilterScope('ALL')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  savedTermsFilterScope === 'ALL'
                    ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                All Topic Terms
              </button>
              <button
                type="button"
                onClick={() => setSavedTermsFilterScope('SAVED_ONLY')}
                className={`px-3 py-1.5 rounded-xl text-xs font-bold border ${
                  savedTermsFilterScope === 'SAVED_ONLY'
                    ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:text-slate-950'
                    : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                }`}
              >
                Saved & Studied Only
              </button>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 max-h-[56dvh] overflow-y-auto pr-1">
              {topicLinkedAndStudiedTerms.slice(0, 100).map((item) => (
                <div
                  key={item.term.id}
                  onClick={() => {
                    setActivePopup(null);
                    handleOpenTermWithStudyLog(item.term);
                  }}
                  className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 cursor-pointer flex items-center justify-between gap-3 transition-colors"
                >
                  <div className="min-w-0 space-y-0.5">
                    <div dir="auto" className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 break-words">
                      {item.term.translation}
                    </div>
                    <div dir="auto" className="text-[11px] text-slate-500 line-clamp-1">
                      {item.term.definitionAr}
                    </div>
                  </div>
                  <div className="text-right shrink-0">
                    <div
                      dir="ltr"
                      className="text-xs font-mono font-extrabold text-slate-900 dark:text-white"
                    >
                      {item.term.term}
                    </div>
                    <button
                      type="button"
                      onClick={(e) => {
                        e.stopPropagation();
                        onTriggerTTS(item.term.term, `saved-tts-${item.term.id}`);
                      }}
                      className="mt-1 p-1.5 rounded-lg bg-slate-200/70 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* POPUP CARD 5: Recent Learning Activity */}
      {activePopup === 'recent_activity' && (
        <div
          onClick={() => setActivePopup(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[84dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
              <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                Recent Learning History ({recentLearning.length})
              </h3>
              <button
                type="button"
                onClick={() => setActivePopup(null)}
                className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            {recentLearning.length > 0 ? (
              <div className="space-y-2.5 max-h-[60dvh] overflow-y-auto pr-1">
                {recentLearning.map((item) => (
                  <div
                    key={item.id}
                    className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-3"
                  >
                    <div className="min-w-0 space-y-0.5">
                      <div className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                        {item.entityType === 'topic'
                          ? 'Academic Topic'
                          : item.entityType === 'quiz'
                          ? 'Quiz Attempt'
                          : 'Academic Subject'}{' '}
                        · {new Date(item.accessedAt).toLocaleString('en-US')}
                      </div>
                      <div
                        dir="auto"
                        className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white text-left whitespace-normal break-words [overflow-wrap:anywhere] leading-relaxed"
                      >
                        {item.titleEn}
                      </div>
                      <div dir="auto" className="text-xs text-slate-600 dark:text-slate-300 whitespace-normal break-words [overflow-wrap:anywhere] leading-relaxed">
                        {item.titleAr}
                      </div>
                    </div>

                    {item.entityType === 'topic' && (
                      <button
                        type="button"
                        onClick={() => {
                          const found = topics.find((t) => t.id === item.entityId);
                          if (found) handleOpenTopicInReader(found);
                        }}
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold shrink-0"
                      >
                        Read
                      </button>
                    )}
                    {item.entityType === 'quiz' && (
                      <button
                        type="button"
                        onClick={() =>
                          openQuizForScope({
                            blockId: item.blockId,
                            subjectId: item.subjectId,
                            tab: 'history'
                          })
                        }
                        className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-xs font-bold shrink-0"
                      >
                        Result
                      </button>
                    )}
                  </div>
                ))}
              </div>
            ) : (
              <div className="p-8 text-center text-xs text-slate-500">
                Open any topic or take a quiz to automatically track your learning history here.
              </div>
            )}
          </div>
        </div>
      )}

      {/* POPUP CARD 5b: Quick Subjects & Topics Accordion Popup */}
      {activePopup === 'subjects_topics_browser' && (() => {
        const activeBlock =
          activeBlockFilter !== 'ALL' ? blockMap.get(activeBlockFilter) : undefined;
        const scopedSubjects =
          activeBlockFilter !== 'ALL'
            ? subjects.filter((s) => s.blockId === activeBlockFilter)
            : subjects;
        const unassignedTopics = topics.filter(
          (t) =>
            (activeBlockFilter === 'ALL' || t.blockId === activeBlockFilter) &&
            (!t.subjectId || !subjectMap.has(t.subjectId))
        );
        const allExpanded =
          scopedSubjects.length > 0 &&
          scopedSubjects.every((s) => Boolean(expandedBrowserSubjectIds[s.id]));

        return (
          <div
            onClick={() => setActivePopup(null)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              dir="rtl"
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[85dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden"
            >
              {/* Sticky Header */}
              <div className="px-4 py-3.5 border-b border-slate-100 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                <div className="min-w-0">
                  <div className="flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-emerald-500 shrink-0" />
                    <h3 className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                      {activeBlock ? getShortBlockNameAr(activeBlock) : 'جميع المواد والمواضيع'}
                    </h3>
                  </div>
                  <p className="text-[10px] text-slate-500 dark:text-slate-400 mt-0.5">
                    اضغط على أي مادة لإظهار أو إخفاء مواضيعها ({scopedSubjects.length} مادة)
                  </p>
                </div>
                <div className="flex items-center gap-1.5 shrink-0">
                  {scopedSubjects.length > 1 && (
                    <button
                      type="button"
                      onClick={() => {
                        if (allExpanded) {
                          setExpandedBrowserSubjectIds({});
                        } else {
                          const next: Record<string, boolean> = {};
                          scopedSubjects.forEach((s) => {
                            next[s.id] = true;
                          });
                          setExpandedBrowserSubjectIds(next);
                        }
                      }}
                      className="h-8 px-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[10px] font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
                    >
                      {allExpanded ? 'إخفاء الكل' : 'إظهار الكل'}
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setActivePopup(null)}
                    aria-label="إغلاق"
                    className="h-9 w-9 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center transition-colors"
                  >
                    <X className="w-4 h-4" />
                  </button>
                </div>
              </div>

              {/* Scrollable Subjects Accordion List */}
              <div className="flex-1 overflow-y-auto p-3.5 space-y-2.5">
                {scopedSubjects.length === 0 && unassignedTopics.length === 0 ? (
                  <div className="py-10 text-center text-xs text-slate-500 dark:text-slate-400">
                    لا توجد مواد أو مواضيع في هذا البلوك بعد.
                  </div>
                ) : (
                  <>
                    {scopedSubjects.map((sub) => {
                      const subTopics = topics.filter((t) => t.subjectId === sub.id);
                      const isExpanded = Boolean(expandedBrowserSubjectIds[sub.id]);
                      const parentBlk = !activeBlock && sub.blockId ? blockMap.get(sub.blockId) : undefined;
                      return (
                        <div
                          key={sub.id}
                          className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden transition-colors"
                        >
                          <button
                            type="button"
                            onClick={() =>
                              setExpandedBrowserSubjectIds((prev) => ({
                                ...prev,
                                [sub.id]: !prev[sub.id]
                              }))
                            }
                            className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-right hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors"
                          >
                            <div className="min-w-0 flex-1 space-y-0.5">
                              <div className="flex items-center gap-1.5 flex-wrap">
                                <span dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white break-words">
                                  {getShortSubjectNameAr(sub)}
                                </span>
                                {sub.code && (
                                  <span dir="ltr" className="text-[10px] font-mono font-bold px-1.5 py-0.5 rounded bg-emerald-500/12 text-emerald-700 dark:text-emerald-300">
                                    {sub.code}
                                  </span>
                                )}
                              </div>
                              {parentBlk && (
                                <div className="text-[10px] text-slate-400 truncate">
                                  {getShortBlockNameAr(parentBlk)}
                                </div>
                              )}
                            </div>
                            <div className="flex items-center gap-2 shrink-0">
                              <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-extrabold text-slate-600 dark:text-slate-300">
                                {subTopics.length} {subTopics.length === 1 ? 'موضوع' : 'مواضيع'}
                              </span>
                              <ChevronDown
                                className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 ${
                                  isExpanded ? 'rotate-180' : ''
                                }`}
                              />
                            </div>
                          </button>

                          {isExpanded && (
                            <div className="px-3 pb-3 pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1.5 bg-white/70 dark:bg-slate-900/50">
                              {subTopics.length === 0 ? (
                                <p className="text-[11px] text-slate-400 py-2 text-center">
                                  لا توجد مواضيع داخل هذه المادة بعد.
                                </p>
                              ) : (
                                subTopics.map((topic) => (
                                  <button
                                    key={topic.id}
                                    type="button"
                                    onClick={() => {
                                      setActivePopup(null);
                                      handleOpenTopicInReader(topic);
                                    }}
                                    className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between gap-2 text-right transition-colors"
                                  >
                                    <div className="min-w-0 flex-1 space-y-0.5">
                                      <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white break-words">
                                        {topic.titleEn || topic.title}
                                      </div>
                                      {(topic.titleAr || topic.subtitle) && (
                                        <div dir="auto" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 break-words">
                                          {topic.titleAr || topic.subtitle}
                                        </div>
                                      )}
                                    </div>
                                    <span className="text-[10px] font-bold text-slate-400 shrink-0">
                                      {topic.sections.length} أقسام
                                    </span>
                                  </button>
                                ))
                              )}
                            </div>
                          )}
                        </div>
                      );
                    })}

                    {unassignedTopics.length > 0 && (
                      <div className="rounded-2xl border border-slate-200/90 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 overflow-hidden">
                        <button
                          type="button"
                          onClick={() =>
                            setExpandedBrowserSubjectIds((prev) => ({
                              ...prev,
                              __unassigned__: !prev.__unassigned__
                            }))
                          }
                          className="w-full px-3.5 py-3 flex items-center justify-between gap-2 text-right hover:bg-slate-100/80 dark:hover:bg-slate-800/50 transition-colors"
                        >
                          <span className="text-xs font-extrabold text-slate-700 dark:text-slate-200">
                            مواضيع عامة (غير مصنفة بمادة)
                          </span>
                          <div className="flex items-center gap-2 shrink-0">
                            <span className="px-2 py-0.5 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[10px] font-extrabold text-slate-600 dark:text-slate-300">
                              {unassignedTopics.length}
                            </span>
                            <ChevronDown
                              className={`w-4 h-4 text-emerald-600 dark:text-emerald-400 transition-transform duration-200 ${
                                expandedBrowserSubjectIds.__unassigned__ ? 'rotate-180' : ''
                              }`}
                            />
                          </div>
                        </button>
                        {expandedBrowserSubjectIds.__unassigned__ && (
                          <div className="px-3 pb-3 pt-1.5 border-t border-slate-200/70 dark:border-slate-800/80 space-y-1.5 bg-white/70 dark:bg-slate-900/50">
                            {unassignedTopics.map((topic) => (
                              <button
                                key={topic.id}
                                type="button"
                                onClick={() => {
                                  setActivePopup(null);
                                  handleOpenTopicInReader(topic);
                                }}
                                className="w-full px-3 py-2.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 flex items-center justify-between gap-2 text-right transition-colors"
                              >
                                <div className="min-w-0 flex-1 space-y-0.5">
                                  <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white break-words">
                                    {topic.titleEn || topic.title}
                                  </div>
                                  {(topic.titleAr || topic.subtitle) && (
                                    <div dir="auto" className="text-[11px] font-semibold text-emerald-700 dark:text-emerald-400 break-words">
                                      {topic.titleAr || topic.subtitle}
                                    </div>
                                  )}
                                </div>
                                <span className="text-[10px] font-bold text-slate-400 shrink-0">
                                  {topic.sections.length} أقسام
                                </span>
                              </button>
                            ))}
                          </div>
                        )}
                      </div>
                    )}
                  </>
                )}
              </div>
            </div>
          </div>
        );
      })()}

      {/* POPUP CARD 6: Topic Terms Quick Preview Popup (From Topic Card) */}
      {termsPopupTopicId && popupTargetTopic && (
        <div
          onClick={() => setTermsPopupTopicId(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[84dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                  Topic Medical Terms
                </span>
                <h3
                  dir="auto"
                  className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white text-left break-words mt-0.5"
                >
                  {popupTargetTopic.titleEn || popupTargetTopic.title}
                </h3>
                <p dir="auto" className="text-xs text-slate-500 mt-0.5">
                  {popupTargetTopic.titleAr || popupTargetTopic.subtitle}
                </p>
              </div>
              <div className="flex items-center gap-2 shrink-0">
                {getMergedTopicMedicalTerms(popupTargetTopic.id).length > 0 && (
                  <button
                    type="button"
                    onClick={() =>
                      handleAddAllTopicTermsToDailyTarget(
                        getMergedTopicMedicalTerms(popupTargetTopic.id)
                      )
                    }
                    className="min-h-[36px] px-2.5 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center gap-1 transition-colors whitespace-nowrap"
                  >
                    <BookmarkPlus className="w-3.5 h-3.5 shrink-0" />
                    <span>Add All</span>
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setTermsPopupTopicId(null)}
                  className="min-h-[38px] min-w-[38px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
            </div>

            {getMergedTopicMedicalTerms(popupTargetTopic.id).length > 0 && (() => {
              const allTerms = getMergedTopicMedicalTerms(popupTargetTopic.id);
              const missingTerms = allTerms.filter(isTermMissingClinicalExplanation);
              const effectiveScope: 'missing' | 'all' =
                aiEnrichScope === 'missing' && missingTerms.length > 0 ? 'missing' : 'all';
              const selectedForAi = effectiveScope === 'missing' ? missingTerms : allTerms;
              return (
                <div
                  dir="rtl"
                  className="p-3 rounded-2xl bg-violet-500/8 dark:bg-violet-500/12 border border-violet-500/25 space-y-2.5"
                >
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex items-center gap-1.5 min-w-0">
                      <Sparkles className="w-3.5 h-3.5 text-violet-600 dark:text-violet-400 shrink-0" />
                      <span className="text-[11px] font-extrabold text-slate-800 dark:text-slate-100">
                        توليد الشرح العربي والإنجليزي بالذكاء
                      </span>
                    </div>
                    {missingTerms.length > 0 && missingTerms.length < allTerms.length && (
                      <div className="inline-flex items-center rounded-lg bg-white/80 dark:bg-slate-900/80 border border-slate-200 dark:border-slate-700 p-0.5 text-[10px] font-bold">
                        <button
                          type="button"
                          onClick={() => setAiEnrichScope('missing')}
                          className={`px-2 py-0.5 rounded-md transition-colors ${
                            effectiveScope === 'missing'
                              ? 'bg-violet-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          الناقصة ({missingTerms.length})
                        </button>
                        <button
                          type="button"
                          onClick={() => setAiEnrichScope('all')}
                          className={`px-2 py-0.5 rounded-md transition-colors ${
                            effectiveScope === 'all'
                              ? 'bg-violet-600 text-white'
                              : 'text-slate-600 dark:text-slate-300'
                          }`}
                        >
                          الكل ({allTerms.length})
                        </button>
                      </div>
                    )}
                  </div>
                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const promptText = buildTopicTermsAiEnrichmentPrompt(
                          popupTargetTopic,
                          selectedForAi
                        );
                        try {
                          await navigator.clipboard.writeText(promptText);
                          showToast(
                            `تم نسخ أمر شرح ${selectedForAi.length} مصطلحاً — الصقه في أي نموذج ذكاء اصطناعي ثم استورد الرد`,
                            'success'
                          );
                        } catch {
                          showToast('تعذر النسخ التلقائي — استخدم زر تصدير الملف بدلاً منه', 'info');
                        }
                      }}
                      className="flex-1 min-h-[36px] px-3 py-1.5 rounded-xl bg-violet-600 hover:bg-violet-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors"
                    >
                      <Copy className="w-3.5 h-3.5 shrink-0" />
                      <span>نسخ الأمر ({selectedForAi.length} مصطلح)</span>
                    </button>
                    <button
                      type="button"
                      onClick={async () => {
                        const promptText = buildTopicTermsAiEnrichmentPrompt(
                          popupTargetTopic,
                          selectedForAi
                        );
                        const safeSlug = (popupTargetTopic.titleEn || popupTargetTopic.title || 'topic')
                          .toLowerCase()
                          .replace(/[^a-z0-9]+/g, '-')
                          .replace(/^-+|-+$/g, '')
                          .slice(0, 36) || 'topic';
                        await prepareAndDownloadFile({
                          content: promptText,
                          filename: `umedt-ai-terms-${safeSlug}.txt`,
                          mime: 'text/plain;charset=utf-8'
                        });
                        showToast(
                          `تم تصدير ملف شرح ${selectedForAi.length} مصطلحاً للذكاء الاصطناعي`,
                          'success'
                        );
                      }}
                      className="min-h-[36px] px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-violet-500/30 hover:border-violet-500 text-violet-700 dark:text-violet-300 text-[11px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors shrink-0"
                    >
                      <Download className="w-3.5 h-3.5 shrink-0" />
                      <span>تصدير ملف</span>
                    </button>
                  </div>
                </div>
              );
            })()}

            {getMergedTopicMedicalTerms(popupTargetTopic.id).length > 0 ? (
              <div className="space-y-2 max-h-[55dvh] overflow-y-auto pr-1">
                {(() => {
                  const allList = getMergedTopicMedicalTerms(popupTargetTopic.id);
                  const missingList = allList.filter(isTermMissingClinicalExplanation);
                  const listToRender =
                    aiEnrichScope === 'missing' && missingList.length > 0 ? missingList : allList;
                  return listToRender;
                })().map((dt) => {
                  const inTarget = studyQueueTermIds.includes(dt.id);
                  return (
                    <div
                      key={dt.id}
                      onClick={() => {
                        setTermsPopupTopicId(null);
                        handleOpenTermWithStudyLog(dt);
                      }}
                      className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 cursor-pointer space-y-2 transition-colors"
                    >
                      <div className="flex items-start justify-between gap-2">
                        <div className="min-w-0 space-y-0.5">
                          <div
                            dir="ltr"
                            className="text-xs font-mono font-extrabold text-slate-900 dark:text-white break-words text-left"
                          >
                            {dt.term}
                          </div>
                          <div dir="auto" className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300 break-words">
                            {dt.translation}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            onTriggerTTS(dt.term, `popup-term-tts-${dt.id}`);
                          }}
                          aria-label={`Pronounce ${dt.term}`}
                          className="p-2 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 shrink-0"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                      {dt.definitionAr && (
                        <div dir="auto" className="text-[11px] text-slate-500 line-clamp-2">
                          {dt.definitionAr}
                        </div>
                      )}
                      <div className="flex items-center justify-between gap-2 pt-1 border-t border-slate-200/60 dark:border-slate-800/80">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleToggleTermDailyTarget(dt);
                          }}
                          className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-extrabold inline-flex items-center gap-1.5 transition-colors ${
                            inTarget
                              ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-700 dark:text-emerald-300'
                              : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-700 dark:text-slate-200 hover:border-emerald-500/50'
                          }`}
                        >
                          {inTarget ? (
                            <BookmarkCheck className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          ) : (
                            <BookmarkPlus className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                          )}
                          <span>{inTarget ? 'In Daily Target' : 'Add to Target'}</span>
                        </button>
                        {onToggleAlreadyKnownTerm && (
                          <button
                            type="button"
                            onClick={(e) => {
                              e.stopPropagation();
                              onToggleAlreadyKnownTerm(dt.id, !dt.alreadyKnown);
                            }}
                            className={`min-h-[34px] px-2.5 py-1 rounded-xl border text-[11px] font-bold transition-colors ${
                              dt.alreadyKnown
                                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-700 dark:text-emerald-300'
                                : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-300'
                            }`}
                          >
                            {dt.alreadyKnown ? 'Known (Undo)' : 'Mark Known'}
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            ) : (
              <div className="p-6 text-center text-xs text-slate-500">
                Open the topic and double-click any word to translate and save it immediately.
              </div>
            )}

            <div className="flex items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
              <button
                type="button"
                onClick={() => setTermsPopupTopicId(null)}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
              >
                Close
              </button>
              <button
                type="button"
                onClick={() => handleOpenTopicInReader(popupTargetTopic)}
                className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
              >
                <span>Read Full Topic</span>
                <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
              </button>
            </div>
          </div>
        </div>
      )}

      {/* POPUP CARD 7: Topic Options / Actions Card (From Topic Card '•••' button — No Duplicate Open/Quiz Buttons) */}
      {actionMenuTopicId && popupTargetTopic && (
        <div
          onClick={() => setActionMenuTopicId(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
          >
            <div className="flex items-start justify-between gap-3 border-b border-slate-100 dark:border-slate-800 pb-3">
              <div className="min-w-0">
                <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 block">
                  Manage Topic
                </span>
                <h3
                  dir="auto"
                  className="text-sm font-extrabold text-slate-900 dark:text-white text-left break-words mt-0.5"
                >
                  {popupTargetTopic.titleEn || popupTargetTopic.title}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setActionMenuTopicId(null)}
                className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="grid grid-cols-1 gap-2">
              <button
                type="button"
                onClick={() => openEditTopicEditor(popupTargetTopic)}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
              >
                <span>Edit Topic & Add Content</span>
                <Edit3 className="w-4 h-4 text-emerald-500" />
              </button>

              <button
                type="button"
                onClick={() => openMindMapStudio({ topic: popupTargetTopic })}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
              >
                <span>
                  Interactive Mind Maps for Topic (
                  {getMindMapsForTopic(popupTargetTopic, mindMaps).length})
                </span>
                <Network className="w-4 h-4 text-emerald-500" />
              </button>

              <button
                type="button"
                onClick={() =>
                  openExportForScope({
                    blockId: popupTargetTopic.blockId,
                    subjectId: popupTargetTopic.subjectId,
                    topicId: popupTargetTopic.id
                  })
                }
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 hover:bg-slate-100 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
              >
                <span>Download & Export Standalone Topic</span>
                <Download className="w-4 h-4 text-emerald-500" />
              </button>

              <button
                type="button"
                onClick={() => {
                  const idToDelete = popupTargetTopic.id;
                  setActionMenuTopicId(null);
                  onDeleteTopic(idToDelete);
                }}
                className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-between"
              >
                <span>Delete Topic</span>
                <Trash2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </>
  );

  // ============================================================================
  // VIEW 3: RICH TOPIC PUBLISHER & STRUCTURED CONTENT BLOCKS EDITOR
  // ============================================================================
  if (viewMode === 'editor') {
    return (
      <div className="space-y-6 pb-12">
        {renderSharedModals()}

        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 border-b border-slate-200 dark:border-slate-800 pb-4">
          <div className="flex items-center gap-3">
            <button
              type="button"
              onClick={() => setViewMode(selectedTopicId ? 'reader' : 'list')}
              className="min-h-[42px] px-3.5 py-2 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-2 transition-colors"
            >
              <ArrowLeft className="w-4 h-4" />
              <span>Back</span>
            </button>
            <div>
              <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white">
                {editingTopicId ? 'Edit' : 'New Topic'}
              </h1>
            </div>
          </div>

          <button
            type="button"
            onClick={() => setShowBulkPasteHelper((v) => !v)}
            className="min-h-[42px] px-4 py-2 rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-bold flex items-center gap-2 transition-colors"
          >
            <FileText className="w-4 h-4" />
            <span>Split Text</span>
          </button>
        </div>

        {/* Bulk Paste Helper */}
        {showBulkPasteHelper && (
          <div className="p-5 rounded-3xl bg-emerald-500/5 border border-emerald-500/30 space-y-3">
            <div className="flex items-center justify-between">
              <h3 className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                Auto Split
              </h3>
              <button
                type="button"
                onClick={() => setShowBulkPasteHelper(false)}
                className="text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <MobileSafeTextarea
              rows={7}
              dir="auto"
              value={bulkRawArticleText}
              onValueChange={setBulkRawArticleText}
              placeholder="Paste text here..."
              className="w-full rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-3.5 text-xs leading-relaxed focus:outline-none focus:border-emerald-500"
            />
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={handleSplitBulkTextIntoSections}
                className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold"
              >
                Split
              </button>
            </div>
          </div>
        )}

        <form key={`topic-editor-${editorSession}`} onSubmit={handlePublishTopic} className="space-y-3.5">
          {/* 1. Academic Hierarchy & Bilingual Titles Card */}
          <div className="p-2.5 sm:p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
              1. Topic
            </h2>

            <div className="space-y-2.5">
              <div className="space-y-1.5">
                <label className="text-xs font-bold text-slate-700 dark:text-slate-300 block">
                  Title
                </label>
                <MobileSafeInput
                  ref={draftTitleEnInputRef}
                  type="text"
                  dir="auto"
                  value={draftTitleEn}
                  onValueChange={setDraftTitleEn}
                  placeholder="e.g., Iron Deficiency Anemia & Microcytic Differential"
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-sm font-extrabold focus:outline-none focus:border-emerald-500"
                />
              </div>

              <details className="rounded-xl border border-slate-200/80 dark:border-slate-800 px-3 py-2 bg-slate-50/50 dark:bg-slate-950/40">
                <summary className="text-[11px] font-bold text-slate-500 cursor-pointer select-none">
                  Optional: Secondary / Arabic Title
                </summary>
                <div className="pt-2">
                  <MobileSafeInput
                    ref={draftTitleArInputRef}
                    type="text"
                    dir="auto"
                    value={draftTitleAr}
                    onValueChange={setDraftTitleAr}
                    placeholder="Optional secondary or Arabic title..."
                    className="w-full min-h-[40px] px-3.5 py-2 rounded-xl bg-white dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold focus:outline-none focus:border-emerald-500"
                  />
                </div>
              </details>
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Medical Block
                  </label>
                  <button
                    type="button"
                    onClick={() => openHierarchyModal('block')}
                    className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    + New Block
                  </button>
                </div>
                <select
                  dir="auto"
                  value={draftBlockId}
                  onChange={(e) => {
                    const nextBlockId = e.target.value;
                    setDraftBlockId(nextBlockId);
                    const matchingSubjects = subjects.filter(
                      (s) => !nextBlockId || !s.blockId || s.blockId === nextBlockId
                    );
                    if (
                      matchingSubjects.length > 0 &&
                      !matchingSubjects.some((s) => s.id === draftSubjectId)
                    ) {
                      setDraftSubjectId(matchingSubjects[0].id);
                    }
                  }}
                  className="w-full min-h-[44px] px-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  <option value="">Select medical block...</option>
                  {blocks.map((b) => (
                    <option key={b.id} value={b.id}>
                      {b.titleEn || b.titleAr}{b.titleAr && b.titleEn && b.titleAr !== b.titleEn ? ` — ${b.titleAr}` : ''}
                    </option>
                  ))}
                </select>
              </div>

              <div className="space-y-1.5">
                <div className="flex items-center justify-between">
                  <label className="text-xs font-bold text-slate-700 dark:text-slate-300">
                    Academic Subject
                  </label>
                  <button
                    type="button"
                    onClick={() => openHierarchyModal('subject', { parentBlockId: draftBlockId })}
                    className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400"
                  >
                    + New Subject
                  </button>
                </div>
                <select
                  dir="auto"
                  value={draftSubjectId}
                  onChange={(e) => setDraftSubjectId(e.target.value)}
                  className="w-full min-h-[44px] px-3 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  <option value="">Select academic subject...</option>
                  {(() => {
                    const scopedSubjects = draftBlockId
                      ? subjects.filter(
                          (s) =>
                            s.blockId === draftBlockId ||
                            !s.blockId ||
                            s.id === draftSubjectId
                        )
                      : subjects;
                    const displaySubjects =
                      scopedSubjects.length > 0 ? scopedSubjects : subjects;
                    return displaySubjects.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.titleEn || s.titleAr}{s.titleAr && s.titleEn && s.titleAr !== s.titleEn ? ` — ${s.titleAr}` : ''}
                      </option>
                    ));
                  })()}
                </select>
              </div>
            </div>
          </div>

          {/* 2. Interactive Sections & Content Blocks Builder */}
          <div className="p-2.5 sm:p-3.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 space-y-2.5">
            <div className="flex items-center justify-between gap-2 flex-wrap">
              <div>
                <h2 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  2. Sections
                </h2>
              </div>
              <button
                type="button"
                onClick={() =>
                  setDraftSections((prev) => [
                    ...prev,
                    {
                      id: `sec-${Date.now()}-${prev.length + 1}`,
                      headingEn: `Section ${prev.length + 1}`,
                      headingAr: '',
                      heading: `Section ${prev.length + 1}`,
                      paragraphs: [''],
                      contentBlocks: [
                        {
                          id: `cb-${Date.now()}-1`,
                          type: 'paragraph',
                          order: 1,
                          text: ''
                        }
                      ]
                    }
                  ])
                }
                className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold flex items-center gap-1.5 shrink-0"
              >
                <Plus className="w-4 h-4" />
                <span>Section</span>
              </button>
            </div>

            <div className="space-y-3">
              {draftSections.map((sec, idx) => (
                <div
                  key={sec.id}
                  className="pt-3 border-t border-slate-200/80 dark:border-slate-800 first:pt-0 first:border-t-0 space-y-2.5"
                >
                  <div className="flex items-center gap-2">
                    <div className="flex-1 min-w-0">
                      <MobileSafeInput
                        type="text"
                        dir="auto"
                        value={sec.headingEn || sec.heading || ''}
                        onValueChange={(val) => {
                          setDraftSections((prev) =>
                            prev.map((item, i) =>
                              i === idx
                                ? { ...item, headingEn: val, heading: val, headingAr: '' }
                                : item
                            )
                          );
                        }}
                        placeholder={`Section ${idx + 1} Heading...`}
                        className="w-full px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-extrabold"
                      />
                    </div>
                    <div className="shrink-0 flex justify-end">
                      {draftSections.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setDraftSections((prev) =>
                              prev.filter((_, i) => i !== idx)
                            )
                          }
                          className="p-2 rounded-xl text-rose-500 hover:bg-rose-500/10"
                          title="Delete Section"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>

                  <SectionContentBlocksEditor
                    topicId={editingTopicId || 'draft-topic'}
                    sectionId={sec.id}
                    blocks={
                      sec.contentBlocks ||
                      (sec.paragraphs || ['']).map((p, pIdx) => ({
                        id: `cb-${sec.id}-${pIdx}`,
                        type: 'paragraph',
                        order: pIdx + 1,
                        text: p
                      }))
                    }
                    onChangeBlocks={(nextBlocks) => {
                      setDraftSections((prev) =>
                        prev.map((item, i) =>
                          i === idx
                            ? {
                                ...item,
                                contentBlocks: nextBlocks,
                                paragraphs: nextBlocks
                                  .map((b) => b.text || b.titleEn || '')
                                  .filter(Boolean)
                              }
                            : item
                        )
                      );
                    }}
                    showToast={showToast}
                  />
                </div>
              ))}
            </div>
          </div>

          {/* Publish Action Bar */}
          <div className="flex items-center justify-end gap-3 pt-2">
            <button
              type="button"
              onClick={() => setViewMode(selectedTopicId ? 'reader' : 'list')}
              className="min-h-[44px] px-5 py-2.5 rounded-2xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
            >
              Cancel
            </button>
            <button
              type="submit"
              className="min-h-[44px] px-6 py-2.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold shadow-lg shadow-emerald-600/20"
            >
              {editingTopicId ? 'Save' : 'Publish'}
            </button>
          </div>
        </form>
      </div>
    );
  }

  // ============================================================================
  // VIEW 2: FOCUSED ARTICLE READER + POPUP CARDS (ZERO SIDEBAR CLUTTER)
  // ============================================================================
  if (viewMode === 'reader' && activeTopic) {
    const personalDetected = detectedTermsByTopicId[activeTopic.id] || [];
    const offlineDetected = offlineDetectedTermsByTopicId[activeTopic.id] || [];
    const knownOfflineSet = new Set(knownOfflineTermKeys);
    const isTermKnownOrMastered = (t: DictionaryTerm): boolean =>
      Boolean(
        t.alreadyKnown ||
          (t.srsData && t.srsData.repetitions >= 3) ||
          knownOfflineSet.has(t.term.trim().toLowerCase())
      );
    const mergedDetected =
      offlineDetected.length > 0
        ? [...personalDetected, ...offlineDetected]
        : personalDetected;
    const detectedTerms = [...mergedDetected].sort((a, b) => {
      const aKnown = isTermKnownOrMastered(a) ? 1 : 0;
      const bKnown = isTermKnownOrMastered(b) ? 1 : 0;
      return aKnown - bKnown;
    });
    const activeBlock = activeTopic.blockId
      ? blockMap.get(activeTopic.blockId)
      : undefined;
    const activeSubject = activeTopic.subjectId
      ? subjectMap.get(activeTopic.subjectId)
      : undefined;
    const topicQuizQuestions = quizQuestions.filter(
      (q) =>
        q.topicId === activeTopic.id ||
        (activeTopic.subjectId && q.subjectId === activeTopic.subjectId)
    );
    const relatedTopicsList = topics.filter(
      (t) =>
        t.id !== activeTopic.id &&
        ((activeTopic.relatedTopicIds || []).includes(t.id) ||
          (activeTopic.subjectId && t.subjectId === activeTopic.subjectId))
    );
    const linkedDrugs = resolveLinkedDrugsForTopic(activeTopic, drugs);

    const navPool =
      filteredTopics.some((t) => t.id === activeTopic.id) &&
      filteredTopics.length > 1
        ? filteredTopics
        : topics;
    const currentTopicIdx = navPool.findIndex((t) => t.id === activeTopic.id);
    const prevTopic =
      currentTopicIdx > 0 ? navPool[currentTopicIdx - 1] : null;
    const nextTopic =
      currentTopicIdx >= 0 && currentTopicIdx < navPool.length - 1
        ? navPool[currentTopicIdx + 1]
        : null;

    const primaryTitle = (activeTopic.titleEn || activeTopic.title || '').trim();
    const secondaryTitle = (
      activeTopic.titleAr ||
      activeTopic.subtitle ||
      ''
    ).trim();

    return (
      <div className="max-w-4xl mx-auto space-y-2.5 pb-16">
        {renderSharedModals()}

        {/* Clean Compact Single-Row Reader Toolbar */}
        <div className="px-1.5 py-1 sm:p-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 flex items-center justify-between gap-1">
          <button
            type="button"
            onClick={() => {
              setSelectionState(null);
              setViewMode('list');
            }}
            className="h-8 w-8 sm:w-auto sm:px-2.5 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-xs font-extrabold flex items-center justify-center gap-1 shrink-0 transition-colors"
            title="Back"
            aria-label="Back"
          >
            <ArrowLeft className="w-3.5 h-3.5" />
            <span className="hidden sm:inline">Topics</span>
          </button>

          <div className="flex items-center gap-1">
            <button
              type="button"
              onClick={() => setIsTocSheetOpen(true)}
              className="h-8 px-2 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center gap-1"
              title="Sections"
            >
              <ListFilter className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-mono text-[11px]">{activeTopic.sections.length}</span>
            </button>

            <button
              type="button"
              onClick={() => setIsReaderTermsPopupOpen(true)}
              className="h-8 px-2 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center gap-1"
              title="Terms"
            >
              <BookOpen className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="font-mono text-[11px]">{detectedTerms.length}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                openQuizForScope({
                  blockId: activeTopic.blockId,
                  subjectId: activeTopic.subjectId,
                  topicId: activeTopic.id,
                  tab: 'runner'
                })
              }
              className="h-8 px-2 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1"
              title="Quiz"
            >
              <GraduationCap className="w-3.5 h-3.5 shrink-0" />
              <span className="font-mono text-[11px]">{topicQuizQuestions.length}</span>
            </button>

            <button
              type="button"
              onClick={() => void handleCopyActiveTopicText()}
              className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
              title="Copy"
              aria-label="Copy"
            >
              <Copy className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={handleCycleReaderZoom}
              className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 transition-colors ${
                readerZoom !== 1
                  ? 'bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 border border-emerald-500/40'
                  : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300'
              }`}
              title="Zoom"
              aria-label="Zoom"
            >
              <ZoomIn className="w-3.5 h-3.5" />
            </button>

            <button
              type="button"
              onClick={() => setIsReaderOptionsPopupOpen(true)}
              className="h-8 w-8 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center shrink-0"
              title="Options"
              aria-label="Options"
            >
              <MoreHorizontal className="w-3.5 h-3.5" />
            </button>
          </div>
        </div>

        {/* Focused Reading Canvas (Full Width, Zero Clutter, 2-Finger Manual Pinch-to-Zoom) */}
        <article
          ref={articleProseRef}
          style={readerZoom !== 1 ? ({ zoom: readerZoom } as React.CSSProperties) : undefined}
          onTouchStart={(e) => {
            if (e.touches.length === 2) {
              const dx = e.touches[1].clientX - e.touches[0].clientX;
              const dy = e.touches[1].clientY - e.touches[0].clientY;
              readerPinchStartDistRef.current = Math.hypot(dx, dy);
              readerPinchStartZoomRef.current = readerZoom;
            }
          }}
          onTouchMove={(e) => {
            if (e.touches.length === 2 && readerPinchStartDistRef.current > 0) {
              const dx = e.touches[1].clientX - e.touches[0].clientX;
              const dy = e.touches[1].clientY - e.touches[0].clientY;
              const dist = Math.hypot(dx, dy);
              const nextZoom = Math.min(
                2.5,
                Math.max(0.85, Number((readerPinchStartZoomRef.current * (dist / readerPinchStartDistRef.current)).toFixed(2)))
              );
              setReaderZoom(nextZoom);
            }
          }}
          onDoubleClick={(e) => {
            void handleDoubleTapTranslate(e.clientX, e.clientY);
          }}
          onMouseUp={() => {
            // Double-click / double-tap handles instant word translation cleanly without hijacking drag selection
          }}
          onTouchEnd={(e) => {
            if (e.touches.length < 2) {
              readerPinchStartDistRef.current = 0;
            }
            if (e.touches.length === 0 && e.changedTouches.length === 1) {
              const touch = e.changedTouches[0];
              const now = Date.now();
              const prev = readerLastTapRef.current;
              const dt = now - prev.time;
              const dist = Math.hypot(touch.clientX - prev.x, touch.clientY - prev.y);
              const targetEl = e.target as HTMLElement | null;
              const isInteractiveTarget = Boolean(targetEl?.closest('button, a, input, textarea, select, img, svg, audio, video'));
              if (!isInteractiveTarget && dt > 35 && dt < 400 && dist < 44) {
                readerLastTapRef.current = { time: 0, x: 0, y: 0 };
                void handleDoubleTapTranslate(touch.clientX, touch.clientY);
              } else {
                readerLastTapRef.current = { time: now, x: touch.clientX, y: touch.clientY };
              }
            }
          }}
          onCopy={() => {
            setTimeout(() => inspectUserSelection(), 60);
          }}
          className="rounded-xl sm:rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/70 dark:border-slate-800/80 px-2.5 py-3 sm:p-6 space-y-5 overflow-x-auto"
        >
          {/* Clean Article Header */}
          <header className="space-y-2 border-b border-slate-200/80 dark:border-slate-800 pb-3">
            <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-slate-500 dark:text-slate-400">
              <span className="leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere] min-w-0">
                {activeBlock ? (
                  <strong className="text-slate-700 dark:text-slate-300">
                    <span dir="ltr" className="font-mono">
                      {activeBlock.code}
                    </span>{' '}
                    (<span dir="auto">{getShortBlockNameAr(activeBlock)}</span>) ·{' '}
                  </strong>
                ) : null}
                <strong className="text-emerald-600 dark:text-emerald-400">
                  {activeSubject ? (
                    <>
                      <span dir="ltr" className="font-mono">
                        {activeSubject.code}
                      </span>{' '}
                      · <span dir="auto">{getShortSubjectNameAr(activeSubject)}</span>
                    </>
                  ) : (
                    TOPIC_CATEGORY_META[activeTopic.category].labelEn
                  )}
                </strong>
                {' · '}
                {activeTopic.sections.length} sections ·{' '}
                {activeTopic.readingTimeMinutes} min read
              </span>

              <button
                type="button"
                onClick={(e) => onToggleFavoriteTopic(activeTopic.id, e)}
                className="h-7 w-7 rounded-lg bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800 border border-slate-200/80 dark:border-slate-800 flex items-center justify-center shrink-0 transition-colors"
                title={activeTopic.favorite ? 'Favorited' : 'Favorite'}
                aria-label={activeTopic.favorite ? 'Remove from favorites' : 'Add to favorites'}
              >
                <Star
                  className={`w-3.5 h-3.5 ${
                    activeTopic.favorite
                      ? 'fill-amber-400 text-amber-400'
                      : 'text-slate-400'
                  }`}
                />
              </button>
            </div>

            <h1
              dir="auto"
              className="text-lg sm:text-2xl font-extrabold text-slate-900 dark:text-white leading-snug tracking-tight break-words"
            >
              {primaryTitle}
            </h1>

            {secondaryTitle && secondaryTitle !== primaryTitle && (
              <div dir="auto" className="text-sm sm:text-base font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed">
                {secondaryTitle}
              </div>
            )}
          </header>

          {/* Structured Sections */}
          <div className="space-y-5">
            {activeTopic.sections.map((section, idx) => {
              const cleanedEn = cleanSectionHeading(
                section.headingEn || section.heading
              );
              const cleanedAr = cleanSectionHeading(section.headingAr);
              const sectionSpeakText = [
                cleanedEn,
                ...(section.paragraphs || [])
              ]
                .filter(Boolean)
                .join('. ');

              return (
                <section
                  key={section.id}
                  id={`topic-sec-${section.id}`}
                  className="space-y-3.5 scroll-mt-24"
                >
                  {cleanedEn && (
                    <div className="pb-2 border-b border-slate-100 dark:border-slate-800/80 flex items-start justify-between gap-3">
                      <div className="space-y-0.5 min-w-0">
                        <h2
                          dir="auto"
                          className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white leading-snug"
                        >
                          {idx + 1}. {cleanedEn}
                        </h2>
                        {cleanedAr && cleanedAr !== cleanedEn && (
                          <div dir="auto" className="text-xs sm:text-sm font-bold text-emerald-700 dark:text-emerald-400">
                            {cleanedAr}
                          </div>
                        )}
                      </div>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={() => void handleCopyTopicSection(section)}
                          className="h-7 w-7 rounded-lg bg-slate-50 hover:bg-emerald-500/10 dark:bg-slate-950 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 border border-slate-200/70 dark:border-slate-800 flex items-center justify-center shrink-0 transition-colors"
                          title="Copy section"
                          aria-label="Copy section"
                        >
                          <Copy className="w-3.5 h-3.5" />
                        </button>
                        {sectionSpeakText && (
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerTTS(
                                sectionSpeakText,
                                `sec-tts-${activeTopic.id}-${section.id}`
                              )
                            }
                            className="h-7 w-7 rounded-lg bg-slate-50 hover:bg-emerald-500/10 dark:bg-slate-950 text-slate-500 hover:text-emerald-600 dark:hover:text-emerald-400 border border-slate-200/70 dark:border-slate-800 flex items-center justify-center shrink-0 transition-colors"
                            title="Listen to this section"
                            aria-label="Listen to this section"
                          >
                            <Volume2 className="w-3.5 h-3.5" />
                          </button>
                        )}
                      </div>
                    </div>
                  )}

                  <SectionContentBlocksRenderer
                    topicId={activeTopic.id}
                    sectionId={section.id}
                    blocks={
                      section.contentBlocks ||
                      (section.paragraphs || []).map((p, pIdx) => ({
                        id: `cb-fallback-${section.id}-${pIdx}`,
                        type: 'paragraph',
                        order: pIdx + 1,
                        text: p
                      }))
                    }
                    onOpenExamOrQuiz={(examId, tId) => {
                      const matchedExam = examId
                        ? academicExams.find((ex) => ex.id === examId) || null
                        : null;
                      openQuizForScope({
                        blockId: matchedExam?.blockId || activeTopic.blockId,
                        subjectId: matchedExam?.subjectId || activeTopic.subjectId,
                        topicId: tId || activeTopic.id,
                        exam: matchedExam,
                        tab: 'runner'
                      });
                    }}
                    onOpenMindMapStudio={(mapId) =>
                      openMindMapStudio({
                        topic: activeTopic,
                        mindMapId: mapId || null
                      })
                    }
                    showToast={showToast}
                  />
                </section>
              );
            })}
          </div>

          {/* Linked Media Assets from media-index.json (Auto-discovered & Offline Cached) */}
          {(() => {
            const embeddedUrls = new Set<string>();
            const embeddedMediaIds = new Set<string>();
            for (const sec of activeTopic.sections) {
              for (const cb of sec.contentBlocks || []) {
                if (cb.mediaUrl) embeddedUrls.add(cb.mediaUrl);
                if (cb.externalUrl) embeddedUrls.add(cb.externalUrl);
                if (cb.mediaIdbKey) embeddedMediaIds.add(cb.mediaIdbKey);
                if (cb.id) {
                  embeddedMediaIds.add(cb.id);
                  const stripped = cb.id.replace(/^.*-(?:img|att|lnk)-/, '');
                  if (stripped) embeddedMediaIds.add(stripped);
                }
              }
            }
            for (const img of activeTopic.images || []) {
              if (img.id) embeddedMediaIds.add(img.id);
              if (img.mediaIdbKey) embeddedMediaIds.add(img.mediaIdbKey);
              if (img.url) embeddedUrls.add(img.url);
              if (img.externalUrl) embeddedUrls.add(img.externalUrl);
            }
            for (const lnk of activeTopic.links || []) {
              if (lnk.id) embeddedMediaIds.add(lnk.id);
              if (lnk.mediaIdbKey) embeddedMediaIds.add(lnk.mediaIdbKey);
              if (lnk.url) embeddedUrls.add(lnk.url);
            }
            for (const att of activeTopic.attachments || []) {
              if (att.id) embeddedMediaIds.add(att.id);
              if (att.mediaIdbKey) embeddedMediaIds.add(att.mediaIdbKey);
              if (att.externalUrl) embeddedUrls.add(att.externalUrl);
              if (att.contentDataUrlOrText) embeddedUrls.add(att.contentDataUrlOrText);
            }
            const extraMedia = mediaAssets.filter((ma) => {
              const isForTopic =
                ma.topicId === activeTopic.id ||
                (ma.linkedEntityType === 'topic' && ma.linkedEntityId === activeTopic.id) ||
                (activeTopic.subjectId &&
                  (ma.subjectId === activeTopic.subjectId ||
                    (ma.linkedEntityType === 'subject' &&
                      ma.linkedEntityId === activeTopic.subjectId))) ||
                (activeTopic.blockId &&
                  (ma.blockId === activeTopic.blockId ||
                    (ma.linkedEntityType === 'block' &&
                      ma.linkedEntityId === activeTopic.blockId)));
              if (!isForTopic) return false;
              if (embeddedMediaIds.has(ma.id) || (ma.mediaIdbKey && embeddedMediaIds.has(ma.mediaIdbKey))) {
                return false;
              }
              const href = ma.rawUrl || ma.url || '';
              return !href || !embeddedUrls.has(href);
            });
            const topicExams = academicExams.filter(
              (ex) =>
                (ex.topicIds || []).includes(activeTopic.id) ||
                (activeTopic.subjectId && ex.subjectId === activeTopic.subjectId)
            );
            const topicNotes = userNotes.filter(
              (n) => n.entityType === 'topic' && n.entityId === activeTopic.id
            );
            const embeddedMapIds = new Set<string>();
            for (const sec of activeTopic.sections) {
              for (const cb of sec.contentBlocks || []) {
                if (cb.type === 'mind_map') {
                  if (cb.mindMapId) embeddedMapIds.add(cb.mindMapId);
                  if (cb.mindMapData?.id) embeddedMapIds.add(cb.mindMapData.id);
                }
              }
            }
            const externalTopicMindMaps = getMindMapsForTopic(activeTopic, mindMaps).filter(
              (mm) => !embeddedMapIds.has(mm.id)
            );

            return (
              <div className="space-y-4 pt-4 border-t border-slate-100 dark:border-slate-800">
                {externalTopicMindMaps.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <Network className="w-4 h-4 text-emerald-500" />
                      <span>Maps ({externalTopicMindMaps.length})</span>
                    </h3>
                    <div className="space-y-2.5">
                      {externalTopicMindMaps.map((mm) => (
                        <div
                          key={mm.id}
                          className="rounded-xl border border-slate-200 dark:border-slate-800 overflow-hidden bg-white dark:bg-slate-900"
                        >
                          <div className="px-2.5 py-1.5 bg-slate-50 dark:bg-slate-950 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2">
                            <span dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {mm.title}
                            </span>
                            <span className="text-[11px] font-mono text-slate-500 shrink-0">
                              {mm.nodes.length}
                            </span>
                          </div>
                          <InteractiveMindMapCanvas
                            document={mm}
                            compact={true}
                            editable={false}
                            heightClassName="h-[190px] sm:h-[240px]"
                            showToast={showToast}
                          />
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {extraMedia.length > 0 && (
                  <div className="space-y-2.5">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <ImageIcon className="w-4 h-4 text-emerald-500" />
                      <span>Attached Media & Diagrams ({extraMedia.length})</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                      {extraMedia.map((ma) => {
                        const rawHref = (ma.rawUrl || ma.url || '').trim();
                        const offlineHref = topicOfflineMediaUrls[ma.id];
                        const resolvedSrc = offlineHref || rawHref;
                        const mediaKind = String(
                          ma.kind || ma.mediaType || ma.format || 'attachment'
                        ).toLowerCase();
                        const mimeLower = String(ma.mimeType || '').toLowerCase();
                        const detectedExtra = detectExternalMediaKind(
                          rawHref || resolvedSrc,
                          mimeLower,
                          ma.fileName
                        );
                        const isImageOrSvg =
                          mediaKind === 'image' ||
                          mediaKind === 'svg' ||
                          mediaKind === 'diagram' ||
                          detectedExtra.kind === 'image' ||
                          mimeLower.includes('svg');
                        const isPdf =
                          mediaKind === 'pdf' ||
                          detectedExtra.kind === 'pdf' ||
                          mimeLower === 'application/pdf';
                        const isAudio =
                          mediaKind === 'audio' ||
                          detectedExtra.kind === 'audio';
                        const isEmbedVideo = detectedExtra.kind === 'video_embed' && Boolean(detectedExtra.embedUrl);
                        const isDirectVideo =
                          !isEmbedVideo &&
                          (detectedExtra.kind === 'video_direct' ||
                            resolvedSrc.startsWith('data:video/') ||
                            mediaKind === 'video_file');
                        const displayTitle =
                          ma.titleEn ||
                          ma.captionEn ||
                          ma.titleAr ||
                          ma.captionAr ||
                          ma.fileName ||
                          ma.id;
                        const hasImageError = Boolean(failedMediaIds[ma.id]);
                        const isRemoteDownloadable =
                          !offlineHref &&
                          Boolean(rawHref) &&
                          /^https?:\/\//i.test(rawHref) &&
                          (isDownloadableMediaUrl(rawHref) || isImageOrSvg || isPdf || isAudio || isDirectVideo);
                        const isSavingOffline = Boolean(savingMediaIds[ma.id]);
                        const isPdfOpenInline = Boolean(inlinePdfPreviewIds[ma.id]);

                        return (
                          <div
                            key={ma.id}
                            className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-2.5"
                          >
                            <div className="flex items-center justify-between gap-2 text-xs">
                              <span dir="auto" className="font-extrabold text-slate-900 dark:text-white truncate">
                                {displayTitle}
                              </span>
                              <span
                                className={`text-[10px] font-mono font-extrabold px-1.5 py-0.5 rounded shrink-0 ${
                                  offlineHref
                                    ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300'
                                    : 'bg-slate-200/70 dark:bg-slate-800 text-slate-500 dark:text-slate-400'
                                }`}
                              >
                                {offlineHref ? 'LOCAL' : mediaKind.toUpperCase()}
                              </span>
                            </div>

                            {isImageOrSvg && resolvedSrc && !offlineHref && /^https?:\/\//i.test(resolvedSrc) && topicMediaSettledId !== activeTopic.id ? (
                              <div className="w-full h-36 rounded-xl bg-slate-200/70 dark:bg-slate-800/70 animate-pulse flex items-center justify-center text-[11px] font-bold text-slate-500 dark:text-slate-400">
                                جاري حفظ الصورة محلياً...
                              </div>
                            ) : isImageOrSvg && resolvedSrc && !hasImageError ? (
                              <img
                                src={resolvedSrc}
                                alt={ma.titleEn || ma.captionEn || ma.fileName || ma.id}
                                loading="lazy"
                                decoding="async"
                                referrerPolicy="no-referrer"
                                onError={() =>
                                  setFailedMediaIds((prev) => ({ ...prev, [ma.id]: true }))
                                }
                                className="w-full max-h-56 object-contain rounded-xl bg-white dark:bg-slate-900"
                              />
                            ) : isAudio && resolvedSrc ? (
                              <audio controls src={resolvedSrc} className="w-full" />
                            ) : isEmbedVideo && detectedExtra.embedUrl ? (
                              <div className="w-full aspect-video rounded-xl overflow-hidden bg-black">
                                <iframe
                                  src={detectedExtra.embedUrl}
                                  title={displayTitle}
                                  referrerPolicy="strict-origin-when-cross-origin"
                                  allowFullScreen
                                  className="w-full h-full border-0"
                                />
                              </div>
                            ) : isDirectVideo && resolvedSrc ? (
                              <video
                                controls
                                playsInline
                                src={resolvedSrc}
                                className="w-full max-h-56 rounded-xl bg-black"
                              />
                            ) : isPdf && resolvedSrc && isPdfOpenInline ? (
                              <div className="w-full h-72 rounded-xl overflow-hidden border border-slate-200 dark:border-slate-800 bg-white">
                                <iframe
                                  src={resolvedSrc}
                                  title={displayTitle}
                                  className="w-full h-full border-0"
                                />
                              </div>
                            ) : null}

                            <div className="flex flex-wrap items-center gap-2">
                              {isPdf && resolvedSrc && (
                                <button
                                  type="button"
                                  onClick={() =>
                                    setInlinePdfPreviewIds((prev) => ({
                                      ...prev,
                                      [ma.id]: !prev[ma.id]
                                    }))
                                  }
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
                                >
                                  <Eye className="w-3.5 h-3.5" />
                                  <span>{isPdfOpenInline ? 'Hide PDF' : 'Preview PDF'}</span>
                                </button>
                              )}

                              {isRemoteDownloadable && (
                                <button
                                  type="button"
                                  disabled={isSavingOffline}
                                  onClick={async () => {
                                    setSavingMediaIds((prev) => ({ ...prev, [ma.id]: true }));
                                    try {
                                      const res = await downloadRemoteMediaToOfflineCache({
                                        url: rawHref,
                                        id:
                                          ma.mediaIdbKey ||
                                          `idb-${computeDeterministicFastHashHex(rawHref).slice(0, 16)}`,
                                        topicId: activeTopic.id,
                                        fileName: ma.fileName || ma.titleEn || ma.id,
                                        preferredMimeType: ma.mimeType
                                      });
                                      if (res.success && res.dataUrl) {
                                        setTopicOfflineMediaUrls((prev) => ({
                                          ...prev,
                                          [ma.id]: res.dataUrl
                                        }));
                                        setFailedMediaIds((prev) => ({ ...prev, [ma.id]: false }));
                                        showToast('Attachment saved for offline access', 'success');
                                      } else {
                                        showToast(
                                          res.errorAr || res.messageAr || 'Could not save attachment offline',
                                          'info'
                                        );
                                      }
                                    } finally {
                                      setSavingMediaIds((prev) => ({ ...prev, [ma.id]: false }));
                                    }
                                  }}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-500/15 hover:bg-emerald-500/25 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center gap-1.5 disabled:opacity-50"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{isSavingOffline ? 'Saving...' : 'Save Offline'}</span>
                                </button>
                              )}

                              {(rawHref || resolvedSrc) && (!isImageOrSvg || hasImageError || !isPdf) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    const r = openMediaInExternalApp(
                                      rawHref || resolvedSrc,
                                      ma.fileName || ma.titleEn || ma.id,
                                      /^https?:\/\//i.test(rawHref || resolvedSrc)
                                        ? ''
                                        : ma.mimeType
                                    );
                                    showToast(r.messageAr, r.opened ? 'success' : 'info');
                                  }}
                                  className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-200 dark:bg-slate-800 text-slate-800 dark:text-slate-200 text-xs font-extrabold inline-flex items-center gap-1.5"
                                >
                                  <Download className="w-3.5 h-3.5" />
                                  <span>{hasImageError ? 'Open Source' : 'Open Externally'}</span>
                                </button>
                              )}
                            </div>
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {topicQuizQuestions.length > 0 && (
                  <div className="space-y-2">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                        <GraduationCap className="w-4 h-4 text-emerald-500" />
                        <span>Topic Interactive Questions ({topicQuizQuestions.length})</span>
                      </h3>
                      <button
                        type="button"
                        onClick={() =>
                          openQuizForScope({
                            blockId: activeTopic.blockId,
                            subjectId: activeTopic.subjectId,
                            topicId: activeTopic.id,
                            tab: 'runner'
                          })
                        }
                        className="min-h-[34px] px-3 py-1 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                      >
                        Full Topic Quiz
                      </button>
                    </div>
                    <div className="space-y-2">
                      {topicQuizQuestions.slice(0, 6).map((q, qIdx) => {
                        const qImgSrc =
                          topicOfflineMediaUrls[q.id] ||
                          (q.imageUrl && !q.imageUrl.startsWith('idb://') ? q.imageUrl : '');
                        return (
                          <div
                            key={q.id}
                            className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1.5"
                          >
                            <div className="flex items-start justify-between gap-2">
                              <p
                                dir="auto"
                                className="text-xs font-extrabold text-slate-900 dark:text-white leading-relaxed"
                              >
                                Q{qIdx + 1}. {q.questionEn}
                              </p>
                              <span className="text-[10px] font-mono px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 shrink-0">
                                {q.options?.length || 0} options
                              </span>
                            </div>
                            {q.questionAr && (
                              <p dir="auto" className="text-xs font-bold text-slate-600 dark:text-slate-300 leading-relaxed">
                                {q.questionAr}
                              </p>
                            )}
                            {qImgSrc && (
                              <img
                                src={qImgSrc}
                                alt={q.questionEn}
                                className="max-h-40 rounded-xl border border-slate-200 dark:border-slate-800 object-contain bg-white dark:bg-slate-900 p-1.5"
                              />
                            )}
                          </div>
                        );
                      })}
                    </div>
                  </div>
                )}

                {topicExams.length > 0 && (
                  <div className="space-y-2">
                    <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                      <GraduationCap className="w-4 h-4 text-emerald-500" />
                      <span>Linked Assessment Exams ({topicExams.length})</span>
                    </h3>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {topicExams.map((ex) => (
                        <div
                          key={ex.id}
                          className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2"
                        >
                          <div className="min-w-0">
                            <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                              {ex.titleEn || ex.titleAr}
                            </div>
                            <div className="text-[11px] font-mono tabular-nums text-slate-500">
                              {ex.questions?.length || ex.questionIds?.length || 0} questions
                              {ex.durationMinutes ? ` · ${ex.durationMinutes}m` : ''}
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              openQuizForScope({
                                blockId: ex.blockId || activeTopic.blockId,
                                subjectId: ex.subjectId || activeTopic.subjectId,
                                topicId: activeTopic.id,
                                exam: ex,
                                tab: 'runner'
                              })
                            }
                            className="min-h-[38px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold shrink-0"
                          >
                            Start
                          </button>
                        </div>
                      ))}
                    </div>
                  </div>
                )}

                {/* Linked Clinical Drugs (Bidirectional Integration) */}
                {(linkedDrugs.length > 0 || drugs.length > 0) && (
                  <div className="space-y-2 p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
                    <div className="flex items-center justify-between gap-2">
                      <h3 className="text-xs font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                        <Pill className="w-4 h-4 text-emerald-500 shrink-0" />
                        <span>Drugs ({linkedDrugs.length})</span>
                      </h3>
                      {drugs.length > 0 && (
                        <button
                          type="button"
                          onClick={() => {
                            setDrugLinkSearch('');
                            setIsDrugLinkPopupOpen(true);
                          }}
                          className="min-h-[30px] px-2.5 py-1 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 hover:border-emerald-500/50 text-[11px] font-bold text-emerald-700 dark:text-emerald-300 inline-flex items-center gap-1"
                        >
                          <Link2 className="w-3 h-3" />
                          <span>Link</span>
                        </button>
                      )}
                    </div>
                    {linkedDrugs.length > 0 && (
                      <div className="flex flex-wrap gap-1.5">
                        {linkedDrugs.map((ld) => (
                          <button
                            key={ld.drug.id}
                            type="button"
                            onClick={() => onOpenDrug?.(ld.drug.id)}
                            dir="ltr"
                            className="min-h-[32px] px-2.5 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 hover:border-emerald-500 text-left flex items-center gap-1.5 transition-colors"
                          >
                            <span className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                              {ld.drug.genericName}
                            </span>
                            {ld.drug.drugClass && (
                              <span className="text-[10px] text-slate-500 dark:text-slate-400 truncate max-w-[140px]">
                                · {ld.drug.drugClass}
                              </span>
                            )}
                          </button>
                        ))}
                      </div>
                    )}
                  </div>
                )}

                {/* User Personal Study Notes (Preserved Across All Updates/Sync) */}
                <div className="space-y-2.5">
                  <button
                    type="button"
                    onClick={() => setIsNotesPanelOpen((prev) => !prev)}
                    className="w-full min-h-[42px] px-3.5 py-2 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex items-center justify-between text-xs font-extrabold text-slate-800 dark:text-slate-200"
                  >
                    <span className="flex items-center gap-1.5">
                      <BookmarkCheck className="w-4 h-4 text-emerald-500" />
                      <span>Notes ({topicNotes.length})</span>
                    </span>
                    <ChevronDown
                      className={`w-4 h-4 text-slate-400 transition-transform ${
                        isNotesPanelOpen ? 'rotate-180 text-emerald-500' : ''
                      }`}
                    />
                  </button>

                  {isNotesPanelOpen && (
                    <div className="p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-3">
                      {topicNotes.length > 0 && (
                        <div className="space-y-2">
                          {topicNotes.map((note) => (
                            <div
                              key={note.id}
                              className="p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800 flex items-start justify-between gap-2"
                            >
                              <div className="min-w-0 space-y-1">
                                {note.title && (
                                  <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white">
                                    {note.title}
                                  </div>
                                )}
                                <p dir="auto" className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed whitespace-pre-line">
                                  {note.content}
                                </p>
                              </div>
                              <button
                                type="button"
                                onClick={() => {
                                  const nextNotes = deleteUserStudyNote(note.id);
                                  setUserNotes(nextNotes);
                                  onHierarchyChanged?.('Deleted study note');
                                  showToast('Note deleted', 'info');
                                }}
                                className="min-h-[36px] min-w-[36px] rounded-xl text-rose-500 hover:bg-rose-500/10 flex items-center justify-center shrink-0"
                                title="Delete Note"
                              >
                                <Trash2 className="w-3.5 h-3.5" />
                              </button>
                            </div>
                          ))}
                        </div>
                      )}

                      <div className="space-y-2">
                        <MobileSafeInput
                          type="text"
                          dir="auto"
                          value={newNoteTitle}
                          onValueChange={setNewNoteTitle}
                          placeholder="Note title (optional)..."
                          className="w-full min-h-[40px] px-3 py-2 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                        />
                        <MobileSafeTextarea
                          rows={2}
                          dir="auto"
                          value={newNoteContent}
                          onValueChange={setNewNoteContent}
                          placeholder="Write your clinical study note for this topic..."
                          className="w-full p-3 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-xs leading-relaxed"
                        />
                        <div className="flex justify-end">
                          <button
                            type="button"
                            onClick={() => {
                              const cleanBody = newNoteContent.trim();
                              if (!cleanBody) return;
                              const nextNotes = upsertUserStudyNote({
                                entityType: 'topic',
                                entityId: activeTopic.id,
                                title: newNoteTitle.trim() || undefined,
                                content: cleanBody
                              });
                              setUserNotes(nextNotes);
                              setNewNoteTitle('');
                              setNewNoteContent('');
                              onHierarchyChanged?.('Added study note');
                              showToast('Note saved offline');
                            }}
                            className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                          >
                            Save Note
                          </button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            );
          })()}

          {/* Sequential Topic Navigation Footer (Previous / Next Lecture) */}
          {(prevTopic || nextTopic) && (
            <footer className="pt-6 border-t border-slate-200/80 dark:border-slate-800 grid grid-cols-1 sm:grid-cols-2 gap-3">
              {prevTopic ? (
                <button
                  type="button"
                  onClick={() => handleOpenTopicInReader(prevTopic)}
                  className="p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 text-left transition-colors space-y-1"
                >
                  <span className="text-[11px] font-bold text-slate-400 flex items-center gap-1">
                    <ArrowLeft className="w-3.5 h-3.5" />
                    <span>Previous Topic</span>
                  </span>
                  <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1">
                    {prevTopic.titleEn || prevTopic.titleAr || prevTopic.title}
                  </div>
                </button>
              ) : (
                <div className="hidden sm:block" />
              )}

              {nextTopic ? (
                <button
                  type="button"
                  onClick={() => handleOpenTopicInReader(nextTopic)}
                  className="p-3.5 rounded-2xl bg-slate-50 hover:bg-slate-100 dark:bg-slate-950 dark:hover:bg-slate-800/80 border border-slate-200/80 dark:border-slate-800 text-right transition-colors space-y-1"
                >
                  <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400 flex items-center justify-end gap-1">
                    <span>Next Topic</span>
                    <ArrowLeft className="w-3.5 h-3.5 rotate-180" />
                  </span>
                  <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white line-clamp-1 text-right">
                    {nextTopic.titleEn || nextTopic.titleAr || nextTopic.title}
                  </div>
                </button>
              ) : null}
            </footer>
          )}
        </article>

        {/* READER POPUP CARD 0: Link Drugs Bidirectionally */}
        {isDrugLinkPopupOpen && (
          <div
            onClick={() => setIsDrugLinkPopupOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[82dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-3 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                  <Pill className="w-4 h-4 text-emerald-500" />
                  <span>Drugs</span>
                </h3>
                <button
                  type="button"
                  onClick={() => setIsDrugLinkPopupOpen(false)}
                  className="min-h-[34px] min-w-[34px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>
              <MobileSafeInput
                type="text"
                dir="auto"
                value={drugLinkSearch}
                onValueChange={setDrugLinkSearch}
                placeholder="Search drugs..."
                className="w-full min-h-[38px] px-3 py-1.5 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-emerald-500"
              />
              <div className="space-y-1.5 max-h-[52dvh] overflow-y-auto">
                {drugs
                  .filter((d) => {
                    const q = drugLinkSearch.trim().toLowerCase();
                    if (!q) return true;
                    return (
                      d.genericName.toLowerCase().includes(q) ||
                      (d.drugClass || '').toLowerCase().includes(q) ||
                      d.brandNames.some((b) => b.toLowerCase().includes(q))
                    );
                  })
                  .slice(0, 60)
                  .map((d) => {
                    const isExplicit =
                      (activeTopic.relatedDrugIds || []).includes(d.id) ||
                      (d.relatedTopicIds || []).includes(activeTopic.id);
                    return (
                      <button
                        key={d.id}
                        type="button"
                        onClick={async () => {
                          await toggleBidirectionalDrugTopicLink({
                            drugId: d.id,
                            topicId: activeTopic.id,
                            topics,
                            onSaveTopic
                          });
                          setDrugs(loadDrugs());
                        }}
                        className={`w-full p-2.5 rounded-xl border text-left flex items-center justify-between gap-2 transition-colors ${
                          isExplicit
                            ? 'bg-emerald-500/10 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                            : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-800 dark:text-slate-200'
                        }`}
                      >
                        <div dir="ltr" className="min-w-0 flex-1">
                          <div className="text-xs font-extrabold truncate">{d.genericName}</div>
                          {d.drugClass && (
                            <div className="text-[10px] opacity-75 truncate">{d.drugClass}</div>
                          )}
                        </div>
                        {isExplicit && <Check className="w-4 h-4 text-emerald-500 shrink-0" />}
                      </button>
                    );
                  })}
              </div>
            </div>
          </div>
        )}

        {/* READER POPUP CARD 1: Table of Contents & Related Topics */}
        {isTocSheetOpen && (
          <div
            onClick={() => setIsTocSheetOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-lg max-h-[84dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  Table of Contents ({activeTopic.sections.length})
                </h3>
                <button
                  type="button"
                  onClick={() => setIsTocSheetOpen(false)}
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="space-y-2">
                {activeTopic.sections.map((sec, i) => {
                  const cleanedEn = cleanSectionHeading(
                    sec.headingEn || sec.heading
                  );
                  const cleanedAr = cleanSectionHeading(sec.headingAr);
                  return (
                    <a
                      key={sec.id}
                      href={`#topic-sec-${sec.id}`}
                      onClick={() => setIsTocSheetOpen(false)}
                      className="block p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 text-xs font-bold transition-colors"
                    >
                      <div dir="auto" className="text-slate-900 dark:text-white">
                        {i + 1}. {cleanedEn}
                      </div>
                      {cleanedAr && cleanedAr !== cleanedEn && (
                        <div dir="auto" className="text-[11px] text-emerald-600 dark:text-emerald-400 mt-0.5">
                          {cleanedAr}
                        </div>
                      )}
                    </a>
                  );
                })}
              </div>

              {relatedTopicsList.length > 0 && (
                <div className="space-y-2 pt-3 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-500">
                    Other Topics in This Subject ({relatedTopicsList.length}):
                  </div>
                  {relatedTopicsList.map((tp) => (
                    <button
                      key={tp.id}
                      type="button"
                      onClick={() => {
                        setIsTocSheetOpen(false);
                        handleOpenTopicInReader(tp);
                      }}
                      className="w-full p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 hover:border-emerald-500 text-left space-y-0.5 transition-colors"
                    >
                      <div
                        dir="auto"
                        className="text-xs font-extrabold text-slate-900 dark:text-white"
                      >
                        {tp.titleEn || tp.title}
                      </div>
                      {tp.titleAr && tp.titleAr !== tp.titleEn && (
                        <div dir="auto" className="text-[11px] text-emerald-600 dark:text-emerald-400 font-bold">
                          {tp.titleAr}
                        </div>
                      )}
                    </button>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* READER POPUP CARD 2: Detected Dictionary Terms in Topic */}
        {readerZoom !== 1 && (
          <button
            type="button"
            onClick={() => setReaderZoom(1)}
            className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] left-3 z-30 h-8 px-3 rounded-full bg-slate-900/90 text-white border border-white/15 text-[11px] font-mono font-bold shadow-lg backdrop-blur-xs"
          >
            {Math.round(readerZoom * 100)}% · Reset
          </button>
        )}

        {isReaderTermsPopupOpen && (
          <div
            onClick={() => setIsReaderTermsPopupOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xl max-h-[84dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 sm:p-6 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                <div>
                  <h3 className="text-base font-extrabold text-slate-900 dark:text-white">
                    Terms Linked to This Topic ({detectedTerms.length})
                  </h3>
                  <p className="text-xs text-slate-500">
                    Tap any term to preview its contextual translation or open its full card
                  </p>
                </div>
                <div className="flex items-center gap-1 shrink-0">
                  {detectedTerms.length > 0 && (
                    <button
                      type="button"
                      onClick={() => handleAddAllTopicTermsToDailyTarget(detectedTerms)}
                      className="h-7 w-7 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white inline-flex items-center justify-center transition-colors"
                      title="Add all to daily study target"
                      aria-label="Add all to daily study target"
                    >
                      <BookmarkPlus className="w-3.5 h-3.5" />
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setIsReaderTermsPopupOpen(false)}
                    className="h-7 w-7 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                    title="Close"
                    aria-label="Close"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>

              {detectedTerms.length > 0 ? (
                <div className="space-y-2 max-h-[58dvh] overflow-y-auto pr-1">
                  {detectedTerms.map((dt) => {
                    const inTarget = studyQueueTermIds.includes(dt.id);
                    const isKnown = isTermKnownOrMastered(dt);
                    const isOfflineTerm = dt.id.startsWith('offline-');
                    return (
                      <div
                        key={dt.id}
                        role="button"
                        tabIndex={0}
                        onClick={() => {
                          setIsReaderTermsPopupOpen(false);
                          const updatedLog = recordStudiedTermEvent({
                            termId: dt.id,
                            term: dt.term,
                            translationAr: dt.translation,
                            topicId: activeTopic.id,
                            subjectId: activeTopic.subjectId,
                            blockId: activeTopic.blockId,
                            action: 'viewed'
                          });
                          setStudiedTermsLog(updatedLog);

                          const fullCorpus = activeTopic.sections
                            .map((s) => (s.paragraphs || []).join('\n\n'))
                            .join('\n\n');
                          const sentEn = extractContainingSentence(fullCorpus, dt.term);
                          const sentAr =
                            runHybridGcNmtPipeline(sentEn, terms, sentences)
                              .layer4FinalOutputAr || sentEn;

                          setSelectionState({
                            selectedText: dt.term,
                            quotedSentenceEn: sentEn,
                            quotedSentenceAr: sentAr,
                            matchedTerm: dt,
                            suggestedTranslationAr: dt.translation,
                            suggestedDefinitionAr: dt.definitionAr,
                            suggestedPhonetic: dt.phonetic,
                            suggestedPos: dt.pos
                          });
                        }}
                        onKeyDown={(e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                            e.preventDefault();
                            (e.currentTarget as HTMLDivElement).click();
                          }
                        }}
                        className="w-full px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500 border border-slate-200/80 dark:border-slate-800 text-left transition-colors cursor-pointer space-y-1"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <div
                              dir="ltr"
                              className="text-xs font-extrabold text-slate-900 dark:text-white break-words text-left leading-snug"
                            >
                              {dt.term}
                            </div>
                            <div dir="auto" className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 break-words leading-snug">
                              {dt.translation}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                if (isOfflineTerm) {
                                  toggleKnownOfflineTerm(dt.term);
                                } else if (onToggleAlreadyKnownTerm) {
                                  onToggleAlreadyKnownTerm(dt.id, !dt.alreadyKnown);
                                }
                              }}
                              className={`h-7 w-7 rounded-lg border flex items-center justify-center transition-colors ${
                                isKnown
                                  ? 'bg-emerald-600 border-emerald-600 text-white'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:border-emerald-500'
                              }`}
                              title={isKnown ? 'Known' : 'Mark as known'}
                              aria-label={isKnown ? 'Known' : 'Mark as known'}
                            >
                              <Check className="w-3.5 h-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleToggleTermDailyTarget(dt);
                              }}
                              className={`h-7 w-7 rounded-lg border flex items-center justify-center shrink-0 transition-colors ${
                                inTarget
                                  ? 'bg-emerald-500/15 border-emerald-500/40 text-emerald-600 dark:text-emerald-400'
                                  : 'bg-white dark:bg-slate-900 border-slate-200 dark:border-slate-700 text-slate-400 hover:border-emerald-500'
                              }`}
                              title={inTarget ? 'In daily target' : 'Add to daily target'}
                              aria-label={inTarget ? 'In daily target' : 'Add to daily target'}
                            >
                              {inTarget ? (
                                <BookmarkCheck className="w-3.5 h-3.5" />
                              ) : (
                                <BookmarkPlus className="w-3.5 h-3.5" />
                              )}
                            </button>
                          </div>
                        </div>
                        {dt.definitionAr && (
                          <div dir="auto" className="text-[11px] text-slate-500 break-words line-clamp-1">
                            {dt.definitionAr}
                          </div>
                        )}
                      </div>
                    );
                  })}
                </div>
              ) : (
                <div className="p-6 text-center text-xs text-slate-500">
                  Double-click any word in the topic text to translate and save it to the dictionary.
                </div>
              )}
            </div>
          </div>
        )}

        {/* READER POPUP CARD 3: Export, Attachments & Delete (Zero Duplicate Actions) */}
        {isReaderOptionsPopupOpen && (
          <div
            onClick={() => setIsReaderOptionsPopupOpen(false)}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[84dvh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-5 space-y-4 shadow-2xl"
            >
              <div className="flex items-center justify-between border-b border-slate-100 dark:border-slate-800 pb-3">
                <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                  Topic Options & Attachments
                </h3>
                <button
                  type="button"
                  onClick={() => setIsReaderOptionsPopupOpen(false)}
                  className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="grid grid-cols-1 gap-2">
                <button
                  type="button"
                  onClick={() => openEditTopicEditor(activeTopic)}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
                >
                  <span>Edit Topic & Add Content</span>
                  <Edit3 className="w-4 h-4 text-emerald-500" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsReaderOptionsPopupOpen(false);
                    openMindMapStudio({ topic: activeTopic });
                  }}
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
                >
                  <span>Mind Maps</span>
                  <Network className="w-4 h-4 text-emerald-500" />
                </button>

                {onOpenFlashcards && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsReaderOptionsPopupOpen(false);
                      onOpenFlashcards();
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
                  >
                    <span>Study &amp; Recall</span>
                    <Layers className="w-4 h-4 text-emerald-500" />
                  </button>
                )}

                <button
                  type="button"
                  onClick={() =>
                    openExportForScope({
                      blockId: activeTopic.blockId,
                      subjectId: activeTopic.subjectId,
                      topicId: activeTopic.id
                    })
                  }
                  className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold flex items-center justify-between"
                >
                  <span>Download & Export Standalone Topic</span>
                  <Download className="w-4 h-4 text-emerald-500" />
                </button>

                {onDeleteTopic && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsReaderOptionsPopupOpen(false);
                      onDeleteTopic(activeTopic.id);
                      setViewMode('list');
                    }}
                    className="w-full min-h-[44px] px-4 py-2.5 rounded-2xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-xs font-bold flex items-center justify-between"
                  >
                    <span>Delete This Topic</span>
                    <Trash2 className="w-4 h-4" />
                  </button>
                )}
              </div>

              {activeTopic.attachments.length > 0 && (
                <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                  <div className="text-xs font-bold text-slate-500">
                    Downloadable Attachments ({activeTopic.attachments.length}):
                  </div>
                  {activeTopic.attachments.map((att) => (
                    <div
                      key={att.id}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2"
                    >
                      <div className="min-w-0 flex-1">
                        <div
                          dir="ltr"
                          className="text-xs font-bold truncate text-left"
                        >
                          {att.fileName}
                        </div>
                        <div className="text-[11px] text-slate-400">
                          {att.fileSizeLabel}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => handleDownloadAttachment(att)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-emerald-600 text-white text-xs font-bold shrink-0"
                      >
                        Download
                      </button>
                    </div>
                  ))}
                </div>
              )}
            </div>
          </div>
        )}

        {/* READER POPUP CARD 4: QUICK WORD TRANSLATION MODAL ON DOUBLE-CLICK / DOUBLE-TAP */}
        {selectionState?.matchedTerm && (
          <TermMiniChatPopover
            term={selectionState.matchedTerm.term}
            translationAr={selectionState.matchedTerm.translation}
            open={selectionMiniChatOpen}
            onClose={() => setSelectionMiniChatOpen(false)}
            onTriggerTTS={onTriggerTTS}
            showToast={showToast}
          />
        )}
        {selectionState && (
          <div
            onClick={() => { setSelectionMiniChatOpen(false); setSelectionState(null); }}
            className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-md max-h-[84dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl p-4 space-y-3"
            >
              {selectionState.matchedTerm ? (
                <div className="space-y-3">
                  {/* Compact Header: Term + Arabic Translation + Close */}
                  <div className="flex items-start justify-between gap-2">
                    <div className="min-w-0 flex-1 space-y-0.5">
                      <div className="flex items-baseline gap-2 flex-wrap">
                        <h4
                          dir="ltr"
                          className="text-base font-extrabold text-slate-900 dark:text-white break-words"
                        >
                          {selectionState.matchedTerm.term}
                        </h4>
                        {selectionState.matchedTerm.phonetic && (
                          <span dir="ltr" className="text-[11px] font-mono text-slate-400">
                            {selectionState.matchedTerm.phonetic}
                          </span>
                        )}
                      </div>
                      <div
                        dir="auto"
                        className="text-sm font-bold text-emerald-600 dark:text-emerald-400 leading-snug"
                      >
                        {selectionState.matchedTerm.translation}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        setSelectionMiniChatOpen(false);
                        setSelectionState(null);
                      }}
                      className="h-6 w-6 rounded-lg bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center shrink-0"
                      title="إغلاق"
                      aria-label="Close"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  </div>

                  {/* Clean Explanation Area (Arabic & English) */}
                  {(selectionState.matchedTerm.definitionAr || selectionState.matchedTerm.definitionEn) && (
                    <div className="space-y-2">
                      {selectionState.matchedTerm.definitionAr && (
                        <div className="flex items-start justify-between gap-2">
                          <p
                            dir="auto"
                            className="text-xs sm:text-[13px] text-slate-800 dark:text-slate-100 leading-relaxed flex-1"
                          >
                            {selectionState.matchedTerm.definitionAr}
                          </p>
                          <button
                            type="button"
                            onClick={() =>
                              onTriggerTTS(
                                selectionState.matchedTerm!.definitionAr || '',
                                `topic-sel-def-ar-${selectionState.matchedTerm!.id}`,
                                'ar-SA'
                              )
                            }
                            className="h-6 w-6 rounded-md inline-flex items-center justify-center text-slate-400 hover:text-emerald-600 shrink-0"
                            title="استمع للشرح"
                            aria-label="Listen to explanation"
                          >
                            <Volume2 className="w-3 h-3" />
                          </button>
                        </div>
                      )}
                      {selectionState.matchedTerm.definitionEn && (
                        <p
                          dir="ltr"
                          className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed text-left"
                        >
                          {selectionState.matchedTerm.definitionEn}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Compact Example */}
                  {selectionState.matchedTerm.examples?.[0] && (
                    <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <p dir="ltr" className="text-xs text-slate-800 dark:text-slate-200 text-left leading-relaxed">
                        {selectionState.matchedTerm.examples[0].en}
                      </p>
                      {selectionState.matchedTerm.examples[0].ar && (
                        <p dir="auto" className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
                          {selectionState.matchedTerm.examples[0].ar}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Compact Context Sentence from Topic */}
                  {selectionState.quotedSentenceEn && (
                    <div className="px-2.5 py-2 rounded-xl bg-slate-50 dark:bg-slate-950/70 border border-slate-200/70 dark:border-slate-800 space-y-1">
                      <div className="flex items-start justify-between gap-2">
                        <p
                          dir="ltr"
                          className="text-xs text-slate-800 dark:text-slate-200 text-left leading-relaxed flex-1"
                        >
                          {selectionState.quotedSentenceEn}
                        </p>
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerTTS(
                              selectionState.quotedSentenceEn,
                              `topic-sent-tts-${selectionState.matchedTerm!.id}`
                            )
                          }
                          className="h-6 w-6 rounded-md inline-flex items-center justify-center text-emerald-600 dark:text-emerald-400 hover:bg-emerald-500/10 shrink-0"
                          title="استمع للجملة"
                          aria-label="Pronounce sentence"
                        >
                          <Volume2 className="w-3 h-3" />
                        </button>
                      </div>
                      {selectionState.quotedSentenceAr && (
                        <p dir="auto" className="text-[11px] text-emerald-700 dark:text-emerald-300 leading-relaxed">
                          {selectionState.quotedSentenceAr}
                        </p>
                      )}
                    </div>
                  )}

                  {/* Single Compact Row of Tiny Icon-Only Actions (Zero bulky text buttons) */}
                  <div className="flex items-center gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800 flex-wrap">
                    <button
                      type="button"
                      onClick={() =>
                        onTriggerTTS(
                          selectionState.matchedTerm!.term,
                          `topic-sel-tts-${selectionState.matchedTerm!.id}`
                        )
                      }
                      className="h-7 w-7 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center shrink-0"
                      title="نطق المصطلح"
                      aria-label="Pronounce"
                    >
                      <Volume2 className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        const txt = `${selectionState.matchedTerm!.term} — ${selectionState.matchedTerm!.translation}`;
                        void navigator.clipboard
                          ?.writeText(txt)
                          .then(() => showToast('تم النسخ', 'success'))
                          .catch(() => {});
                      }}
                      className="h-7 w-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-500 dark:text-slate-300 inline-flex items-center justify-center shrink-0"
                      title="نسخ"
                      aria-label="Copy"
                    >
                      <Copy className="w-3.5 h-3.5" />
                    </button>

                    <button
                      type="button"
                      disabled={isFetchingSelectionExplanation}
                      onClick={async () => {
                        const matched = selectionState.matchedTerm;
                        if (!matched || isFetchingSelectionExplanation) return;
                        setIsFetchingSelectionExplanation(true);
                        try {
                          const res = await fetchTermExplanation(matched.term, {
                            translationAr: matched.translation,
                            forceRefresh: Boolean(getCachedTermExplanation(matched.term))
                          });
                          if (res.ok && res.explanation) {
                            const nextExamples = [...(matched.examples || [])];
                            if (
                              res.explanation.exampleEn &&
                              !nextExamples.some(
                                (ex) =>
                                  ex.en.trim().toLowerCase() ===
                                  res.explanation!.exampleEn!.trim().toLowerCase()
                              )
                            ) {
                              nextExamples.unshift({
                                en: res.explanation.exampleEn,
                                ar: res.explanation.exampleAr || ''
                              });
                            }
                            const updatedTerm: DictionaryTerm = {
                              ...matched,
                              definitionEn: res.explanation.definitionEn || matched.definitionEn,
                              definitionAr: res.explanation.definitionAr || matched.definitionAr,
                              examples: nextExamples
                            };
                            setSelectionState((prev) =>
                              prev ? { ...prev, matchedTerm: updatedTerm } : null
                            );
                            showToast(`تم جلب وحفظ الشرح (${res.explanation.sourceLabel})`, 'success');
                          } else {
                            showToast(res.errorMessage || 'تعذر جلب الشرح حالياً', 'warning');
                          }
                        } finally {
                          setIsFetchingSelectionExplanation(false);
                        }
                      }}
                      className="h-7 w-7 rounded-lg bg-violet-500/10 hover:bg-violet-500/20 text-violet-600 dark:text-violet-400 inline-flex items-center justify-center shrink-0 disabled:opacity-50"
                      title="جلب شرح طبي"
                      aria-label="Fetch explanation"
                    >
                      {isFetchingSelectionExplanation ? (
                        <RefreshCw className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Sparkles className="w-3.5 h-3.5" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={() => setSelectionMiniChatOpen(true)}
                      className="h-7 w-7 rounded-lg bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center shrink-0"
                      title="محادثة مصغرة حول المصطلح"
                      aria-label="Ask about term"
                    >
                      <MessageCircle className="w-3.5 h-3.5" />
                    </button>

                    {(() => {
                      const matched = selectionState.matchedTerm!;
                      const inStudyQueue = studyQueueTermIds.includes(matched.id);
                      return (
                        <button
                          type="button"
                          onClick={() => {
                            const added = handleToggleTermDailyTarget(matched);
                            if (added && matched.alreadyKnown) {
                              setSelectionState((prev) =>
                                prev && prev.matchedTerm
                                  ? {
                                      ...prev,
                                      matchedTerm: { ...prev.matchedTerm, alreadyKnown: false }
                                    }
                                  : prev
                              );
                            }
                          }}
                          className={`h-7 w-7 rounded-lg inline-flex items-center justify-center shrink-0 transition-colors ${
                            inStudyQueue
                              ? 'bg-emerald-500/20 text-emerald-600 dark:text-emerald-400'
                              : 'bg-slate-100 dark:bg-slate-800 text-slate-500 dark:text-slate-300 hover:text-emerald-600'
                          }`}
                          title={inStudyQueue ? 'مضاف للهدف اليومي' : 'إضافة للهدف اليومي'}
                          aria-label="Toggle daily target"
                        >
                          {inStudyQueue ? (
                            <BookmarkCheck className="w-3.5 h-3.5" />
                          ) : (
                            <BookmarkPlus className="w-3.5 h-3.5" />
                          )}
                        </button>
                      );
                    })()}

                    {onToggleFavoriteTerm && (
                      <button
                        type="button"
                        onClick={() => {
                          const targetId = selectionState.matchedTerm!.id;
                          onToggleFavoriteTerm(targetId);
                          setSelectionState((prev) =>
                            prev && prev.matchedTerm
                              ? {
                                  ...prev,
                                  matchedTerm: {
                                    ...prev.matchedTerm,
                                    favorite: !prev.matchedTerm.favorite
                                  }
                                }
                              : prev
                          );
                        }}
                        className={`h-7 w-7 rounded-lg inline-flex items-center justify-center shrink-0 transition-colors ${
                          selectionState.matchedTerm.favorite
                            ? 'bg-amber-500/15 text-amber-500'
                            : 'bg-slate-100 dark:bg-slate-800 text-slate-400 hover:text-amber-500'
                        }`}
                        title={selectionState.matchedTerm.favorite ? 'إزالة من المفضلة' : 'حفظ في المفضلة'}
                        aria-label="Toggle favorite"
                      >
                        <Star
                          className={`w-3.5 h-3.5 ${
                            selectionState.matchedTerm.favorite ? 'fill-amber-400 text-amber-400' : ''
                          }`}
                        />
                      </button>
                    )}

                    {selectionState.quotedSentenceEn &&
                      !(Array.isArray(selectionState.matchedTerm.examples)
                        ? selectionState.matchedTerm.examples
                        : []
                      ).some(
                        (e) =>
                          e.en.trim().toLowerCase() ===
                          selectionState.quotedSentenceEn.trim().toLowerCase()
                      ) && (
                        <button
                          type="button"
                          onClick={() => {
                            onAddSentenceToExistingTerm(selectionState.matchedTerm!.id, {
                              en: selectionState.quotedSentenceEn,
                              ar: selectionState.quotedSentenceAr
                            });
                            setSelectionState((prev) =>
                              prev && prev.matchedTerm
                                ? {
                                    ...prev,
                                    matchedTerm: {
                                      ...prev.matchedTerm,
                                      examples: [
                                        {
                                          en: prev.quotedSentenceEn,
                                          ar: prev.quotedSentenceAr
                                        },
                                        ...prev.matchedTerm.examples
                                      ]
                                    }
                                  }
                                : prev
                            );
                          }}
                          className="h-7 w-7 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400 inline-flex items-center justify-center shrink-0"
                          title="ربط الجملة بالمصطلح"
                          aria-label="Link sentence"
                        >
                          <Plus className="w-3.5 h-3.5" />
                        </button>
                      )}

                    <button
                      type="button"
                      onClick={() => handleOpenTermWithStudyLog(selectionState.matchedTerm!)}
                      className="h-7 w-7 rounded-lg bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center shrink-0 ml-auto"
                      title="عرض صفحة المصطلح الكاملة في القاموس"
                      aria-label="Open full term details"
                    >
                      <BookOpen className="w-3.5 h-3.5" />
                    </button>
                  </div>

                </div>
              ) : (
                <form onSubmit={handleInstantSaveUnknownTerm} className="space-y-3.5">
                  <div className="space-y-2 border-b border-slate-100 dark:border-slate-800 pb-3">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-[11px] font-bold text-emerald-600 dark:text-emerald-400">
                        Instant Translation Card · Analyze & Save
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectionState(null)}
                        className="min-h-[36px] min-w-[36px] rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
                        aria-label="Close"
                      >
                        <X className="w-4 h-4" />
                      </button>
                    </div>

                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <h4
                        dir="ltr"
                        className="text-lg sm:text-xl font-mono font-extrabold text-slate-900 dark:text-white break-words"
                      >
                        {selectionState.selectedText}
                      </h4>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            onTriggerTTS(
                              selectionState.selectedText,
                              `topic-unknown-tts-${selectionState.selectedText}`
                            )
                          }
                          className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-500/10 text-emerald-600 dark:text-emerald-400 text-xs font-bold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Volume2 className="w-3.5 h-3.5" />
                          <span>Pronounce</span>
                        </button>
                        <button
                          type="button"
                          onClick={handleRefineUnknownWordWithGemini}
                          disabled={isRefiningWithAI}
                          className="min-h-[34px] px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 text-[11px] font-bold inline-flex items-center gap-1 whitespace-nowrap"
                        >
                          <Sparkles className="w-3.5 h-3.5" />
                          <span>
                            {isRefiningWithAI ? 'Refining...' : 'Refine Translation'}
                          </span>
                        </button>
                      </div>
                    </div>

                    {selectionState.morphologySummary && (
                      <span dir="auto" className="text-[11px] text-emerald-600 dark:text-emerald-400 block">
                        Morphology Analysis: {selectionState.morphologySummary}
                      </span>
                    )}
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        English Term *
                      </label>
                      <MobileSafeInput
                        ref={topicNewTermInputRef}
                        type="text"
                        dir="auto"
                        value={editableNewTerm}
                        onValueChange={setEditableNewTerm}
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                      />
                    </div>
                    <div>
                      <label className="text-[11px] font-bold text-slate-500 block mb-1">
                        Translation (Arabic / Local) *
                      </label>
                      <MobileSafeInput
                        ref={topicTranslationArInputRef}
                        type="text"
                        dir="auto"
                        value={editableTranslationAr}
                        onValueChange={setEditableTranslationAr}
                        placeholder="Enter translation..."
                        className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-emerald-500/50 text-xs font-bold text-emerald-700 dark:text-emerald-300"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="text-[11px] font-bold text-slate-500 block mb-1">
                      Brief Definition (optional):
                    </label>
                    <MobileSafeInput
                      type="text"
                      dir="auto"
                      value={editableDefinitionAr}
                      onValueChange={setEditableDefinitionAr}
                      placeholder="Optional..."
                      className="w-full min-h-[42px] px-3 py-2 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                    <label className="inline-flex items-center gap-2 text-xs font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={saveAlsoAsFavorite}
                        onChange={(e) => setSaveAlsoAsFavorite(e.target.checked)}
                        className="w-4 h-4 rounded text-emerald-600"
                      />
                      <span>Also add to Favorites</span>
                    </label>

                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={() => setSelectionState(null)}
                        className="min-h-[40px] px-3.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold"
                      >
                        Close
                      </button>
                      <button
                        type="submit"
                        className="min-h-[40px] px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                      >
                        <Plus className="w-4 h-4" />
                        <span>
                          {saveAlsoAsFavorite
                            ? 'Save to Dictionary & Favorites'
                            : 'Save to Dictionary'}
                        </span>
                      </button>
                    </div>
                  </div>
                </form>
              )}
            </div>
          </div>
        )}
      </div>
    );
  }

  // ============================================================================
  // VIEW 1: COMPACT HIERARCHICAL TOPICS HUB (SHORT CODES, ZERO LONG SENTENCES)
  // ============================================================================
  return (
    <div className="space-y-3.5 pb-28 relative w-full max-w-full overflow-x-clip">
      {renderSharedModals()}

      {/* Compact Floating Action Button (+) on Right Edge */}
      <button
        type="button"
        onClick={() =>
          openCreateTopicEditor({
            blockId: activeBlockFilter !== 'ALL' ? activeBlockFilter : undefined,
            subjectId: activeSubjectFilter !== 'ALL' ? activeSubjectFilter : undefined
          })
        }
        aria-label="Add New Topic"
        title="Add New Topic"
        className="fixed bottom-[calc(4.75rem+env(safe-area-inset-bottom,0px))] md:bottom-20 right-4 z-20 w-11 h-11 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 shadow-lg shadow-emerald-600/25 flex items-center justify-center transition-transform active:scale-95"
      >
        <Plus className="w-5 h-5 stroke-[2.5]" />
      </button>

      {/* Compact Control Surface: Clean 2-Row Collision-Free Header + Search + Aligned Filter Triggers */}
      <div className="p-3 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 space-y-2.5">
        {/* Row 1: Title + Total/Filtered Count Badge + Compact Quiz & Tools */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2 min-w-0">
            <h1 className="text-base sm:text-lg font-extrabold text-slate-900 dark:text-white tracking-tight truncate">
              Topics
            </h1>
            <span className="px-2 py-0.5 rounded-full bg-emerald-500/12 border border-emerald-500/25 text-[11px] font-mono font-bold text-emerald-700 dark:text-emerald-300 tabular-nums shrink-0">
              {filteredTopics.length}
            </span>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={() =>
                openQuizForScope({
                  blockId:
                    activeBlockFilter !== 'ALL' ? activeBlockFilter : undefined,
                  subjectId:
                    activeSubjectFilter !== 'ALL'
                      ? activeSubjectFilter
                      : undefined,
                  tab: 'runner'
                })
              }
              className="h-8 px-2.5 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors"
              title="Quizzes"
            >
              <GraduationCap className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
              <span className="tabular-nums">{quizQuestions.length} Qs</span>
            </button>

            <button
              type="button"
              onClick={() => setActivePopup('tools_hub')}
              className="h-8 w-8 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300 inline-flex items-center justify-center transition-colors"
              title="More Tools"
              aria-label="More Tools"
            >
              <MoreHorizontal className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Row 2: Dedicated Quick Navigation Row (Subjects & Blocks — Zero Overlap) */}
        <div className="grid grid-cols-2 gap-1.5">
          <button
            type="button"
            onClick={() => setActivePopup('subjects_topics_browser')}
            className="h-9 px-3 rounded-xl bg-emerald-500/12 hover:bg-emerald-500/20 border border-emerald-500/35 text-emerald-700 dark:text-emerald-300 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            title="المواد والمواضيع"
          >
            <BookOpen className="w-3.5 h-3.5 shrink-0" />
            <span className="truncate">Subjects ({visibleSubjects.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setActivePopup('blocks_manager')}
            className="h-9 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 hover:border-emerald-500/50 border border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200 text-xs font-extrabold inline-flex items-center justify-center gap-1.5 whitespace-nowrap transition-colors"
            title="Blocks & Subjects"
          >
            <Layers className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
            <span className="truncate">Blocks ({blocks.length})</span>
          </button>
        </div>

        {/* Row 3: Search Input + Compact Favorites Toggle */}
        <div className="flex items-center gap-2">
          <div className="relative flex-1 min-w-0">
            <Search className="w-4 h-4 text-slate-400 absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <MobileSafeInput
              type="text"
              dir="auto"
              value={searchQuery}
              onValueChange={setSearchQuery}
              placeholder="Search topics or terms..."
              className="w-full h-10 pl-9 pr-9 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs focus:outline-none focus:border-emerald-500"
            />
            {searchQuery && (
              <button
                type="button"
                onClick={() => setSearchQuery('')}
                className="min-h-[34px] min-w-[34px] flex items-center justify-center absolute right-1.5 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-700 dark:hover:text-white"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>

          <button
            type="button"
            onClick={() => setOnlyFavoriteTopics((prev) => !prev)}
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
            onClick={() => setShowFiltersPanel((prev) => !prev)}
            className={`h-10 w-10 rounded-xl border flex items-center justify-center shrink-0 transition-colors ${
              showFiltersPanel || activeBlockFilter !== 'ALL' || activeSubjectFilter !== 'ALL'
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-700 dark:text-emerald-300'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-600 dark:text-slate-300'
            }`}
            title="Filter by Block & Subject"
            aria-label="Filter by Block & Subject"
          >
            <SlidersHorizontal className="w-4 h-4" />
          </button>
        </div>

        {/* Row 4: Collapsible Block/Subject Filter Triggers (saves ~35% mobile viewport by default) */}
        {(showFiltersPanel || activeBlockFilter !== 'ALL' || activeSubjectFilter !== 'ALL') && (
        <div className="grid grid-cols-2 gap-1.5 pt-2 border-t border-slate-100 dark:border-slate-800/80">
          <button
            type="button"
            onClick={() => setActivePopup('block_picker')}
            className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-1.5 text-left transition-colors min-w-0 ${
              activeBlockFilter !== 'ALL'
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span className="min-w-0 flex-1 truncate">
              {activeBlockFilter === 'ALL'
                ? `Block: All (${blocks.length})`
                : (() => {
                    const blk = blockMap.get(activeBlockFilter);
                    return blk ? (
                      <span dir="auto">{getShortBlockNameAr(blk)}</span>
                    ) : (
                      'Selected Block'
                    );
                  })()}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          </button>

          <button
            type="button"
            onClick={() => setActivePopup('subject_picker')}
            className={`h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between gap-1.5 text-left transition-colors min-w-0 ${
              activeSubjectFilter !== 'ALL'
                ? 'bg-emerald-500/15 border-emerald-500/50 text-emerald-800 dark:text-emerald-200'
                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
            }`}
          >
            <span className="min-w-0 flex-1 truncate">
              {activeSubjectFilter === 'ALL'
                ? `Subject: All (${visibleSubjects.length})`
                : (() => {
                    const sub = subjectMap.get(activeSubjectFilter);
                    return sub ? (
                      <span dir="auto">{getShortSubjectNameAr(sub)}</span>
                    ) : (
                      'Selected Subject'
                    );
                  })()}
            </span>
            <ChevronDown className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
          </button>
        </div>
        )}
      </div>



      {/* Compact 1-Line Recent Topic Resume Bar */}
      {lastReadTopic && !searchQuery && activeBlockFilter === 'ALL' && activeSubjectFilter === 'ALL' && !onlyFavoriteTopics && (
        <button
          type="button"
          onClick={() => handleOpenTopicInReader(lastReadTopic)}
          className="w-full px-3.5 py-2 rounded-2xl bg-emerald-500/10 hover:bg-emerald-500/15 border border-emerald-500/25 flex items-center justify-between gap-2 text-xs transition-colors"
        >
          <div className="flex items-center gap-2 min-w-0">
            <History className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
            <span className="text-[11px] font-bold text-emerald-700 dark:text-emerald-300 shrink-0">
              Continue:
            </span>
            <span dir="auto" className="font-extrabold text-slate-900 dark:text-white leading-snug break-words text-left">
              {lastReadTopic.titleEn || lastReadTopic.titleAr || lastReadTopic.title}
            </span>
          </div>
          <ArrowLeft className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 rotate-180 shrink-0" />
        </button>
      )}

      {(() => {
        const isDefaultBrowse =
          !searchQuery.trim() &&
          !onlyFavoriteTopics &&
          selectedCategory === 'All' &&
          !showAllTopicsFlat;

        // Level 1: Show Blocks when ALL is selected & multiple blocks or subjects exist
        if (
          isDefaultBrowse &&
          activeBlockFilter === 'ALL' &&
          activeSubjectFilter === 'ALL' &&
          blocks.length > 0
        ) {
          const orphanTopics = filteredTopics.filter((t) => {
            const linkedSubject = t.subjectId ? subjectMap.get(t.subjectId) : undefined;
            return (
              !t.blockId ||
              !blockMap.has(t.blockId) ||
              !t.subjectId ||
              !linkedSubject ||
              linkedSubject.blockId !== t.blockId
            );
          });
          return (
            <div className="space-y-4">
              {orphanTopics.length > 0 && (
                <div className="space-y-2.5">
                  <h3 className="text-xs sm:text-sm font-extrabold text-amber-700 dark:text-amber-300 px-1 flex items-center gap-1.5">
                    <Sparkles className="w-4 h-4 text-amber-500" />
                    <span>Standalone & Recently Imported Topics ({orphanTopics.length})</span>
                  </h3>
                  <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                    {orphanTopics.map((topic) => {
                      const detected = getMergedTopicMedicalTerms(topic.id);
                      const tQuestions = quizQuestions.filter((q) => q.topicId === topic.id);
                      const primaryTitle = (topic.titleEn || topic.title || '').trim();
                      const secondaryTitle = (topic.titleAr || topic.subtitle || '').trim();
                      return (
                        <article
                          key={topic.id}
                          onClick={() => handleOpenTopicInReader(topic)}
                          className="umed-virtual-card group w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2 cursor-pointer"
                        >
                          <div className="space-y-1.5">
                            <h2 dir="auto" className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2 break-words">
                              {primaryTitle}
                            </h2>
                            {secondaryTitle && secondaryTitle !== primaryTitle && (
                              <div dir="auto" className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-snug line-clamp-2 break-words">
                                {secondaryTitle}
                              </div>
                            )}
                          </div>
                          <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
                            <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                              <span>{detected.length} terms · {tQuestions.length} quizzes</span>
                              <button
                                type="button"
                                onClick={(e) => openEditTopicEditor(topic, e)}
                                className="min-h-[28px] px-2 py-0.5 rounded-lg bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold inline-flex items-center gap-1"
                                title="Link topic to a block & subject or create a new structure"
                              >
                                <FolderKanban className="w-3 h-3" />
                                <span>Assign Block & Subject</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => openMindMapStudio({ topic })}
                                className="min-h-[28px] px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 font-bold inline-flex items-center gap-1"
                              >
                                <Network className="w-3 h-3 text-emerald-500" />
                                <span>Map</span>
                              </button>
                            </div>
                            <span>{topic.sections.length} sections</span>
                          </div>
                        </article>
                      );
                    })}
                  </div>
                </div>
              )}

              <div className="flex items-center justify-between gap-2 px-1">
                <h2 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                  <FolderKanban className="w-4 h-4 text-emerald-500" />
                  <span>Academic Blocks ({blocks.length})</span>
                </h2>
                {filteredTopics.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setShowAllTopicsFlat(true)}
                    className="px-2.5 py-1 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
                  >
                    Show All Topics ({filteredTopics.length})
                  </button>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                {blocks.map((blk, blkIdx) => {
                  const blkSubjects = subjects.filter((s) => s.blockId === blk.id);
                  const blkSubjIds = new Set(blkSubjects.map((s) => s.id));
                  const blkTopics = topics.filter(
                    (t) =>
                      t.blockId === blk.id ||
                      (t.subjectId && blkSubjIds.has(t.subjectId))
                  );
                  const blkTopicsCount = blkTopics.length;
                  const blkTopicIds = new Set(blkTopics.map((t) => t.id));
                  const blkQuizCount = quizQuestions.filter(
                    (q) =>
                      q.blockId === blk.id ||
                      (q.topicId && blkTopicIds.has(q.topicId))
                  ).length;
                  const duplicateCodeCount = blocks.filter((b) => b.code === blk.code).length;
                  const displayBadgeCode =
                    duplicateCodeCount > 1 && blk.code === 'BLK-MED'
                      ? (() => {
                          const words = (blk.titleEn || '')
                            .replace(/[^A-Za-z0-9\s]/g, ' ')
                            .trim()
                            .split(/\s+/)
                            .filter(Boolean);
                          if (words.length >= 2) {
                            return `BLK-${words.slice(0, 3).map((w) => w[0]).join('').toUpperCase()}`;
                          }
                          if (words.length === 1 && words[0].length >= 2) {
                            return `BLK-${words[0].slice(0, 4).toUpperCase()}`;
                          }
                          return `BLK-${String(blkIdx + 1).padStart(2, '0')}`;
                        })()
                      : blk.code;
                  const badgePalette = [
                    'bg-emerald-500/12 text-emerald-700 dark:text-emerald-300',
                    'bg-sky-500/12 text-sky-700 dark:text-sky-300',
                    'bg-amber-500/12 text-amber-700 dark:text-amber-300',
                    'bg-violet-500/12 text-violet-700 dark:text-violet-300'
                  ][blkIdx % 4];

                  return (
                    <button
                      key={blk.id}
                      type="button"
                      onClick={() => {
                        setActiveBlockFilter(blk.id);
                        setActiveSubjectFilter('ALL');
                        setShowAllTopicsFlat(false);
                      }}
                      className="umed-virtual-card group w-full text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2.5"
                    >
                      <div className="flex items-center justify-between gap-2 w-full">
                        <span
                          dir="ltr"
                          className={`px-2.5 py-0.5 rounded-lg font-mono text-[11px] font-extrabold ${badgePalette}`}
                        >
                          {displayBadgeCode}
                        </span>
                        <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                          {blkSubjects.length} {blkSubjects.length === 1 ? 'subject' : 'subjects'} · {blkTopicsCount} {blkTopicsCount === 1 ? 'topic' : 'topics'}
                        </span>
                      </div>

                      <div className="space-y-1 w-full min-w-0">
                        <div
                          dir="auto"
                          className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                        >
                          {blk.titleEn}
                        </div>
                        {blk.titleAr && blk.titleAr !== blk.titleEn && (
                          <div
                            dir="auto"
                            className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                          >
                            {blk.titleAr}
                          </div>
                        )}
                      </div>

                      <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-extrabold text-slate-500 dark:text-slate-400 w-full">
                        <span className="inline-flex items-center gap-1.5">
                          <GraduationCap className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                          <span>
                            {blkQuizCount > 0 ? `${blkQuizCount} Qs` : 'Browse Subjects'}
                          </span>
                        </span>
                        <ArrowLeft className="w-4 h-4 rotate-180 text-emerald-500 shrink-0" />
                      </div>
                    </button>
                  );
                })}
              </div>

            </div>
          );
        }

        // Level 2: Block selected -> Show Subjects inside that Block
        if (
          isDefaultBrowse &&
          activeBlockFilter !== 'ALL' &&
          activeSubjectFilter === 'ALL'
        ) {
          const blkSubjects = visibleSubjects;
          const blkSubjIds = new Set(blkSubjects.map((s) => s.id));
          const directBlockTopics = filteredTopics.filter(
            (t) => !t.subjectId || !blkSubjIds.has(t.subjectId)
          );

          if (blkSubjects.length > 0) {
            return (
              <div className="space-y-4">
                <div className="flex items-center justify-between gap-2 px-1">
                  <h2 className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200 flex items-center gap-1.5">
                    <BookOpen className="w-4 h-4 text-emerald-500" />
                    <span>Subjects in Block ({blkSubjects.length})</span>
                  </h2>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                  {blkSubjects.map((sub) => {
                    const subTopicsCount = topics.filter(
                      (t) => t.subjectId === sub.id
                    ).length;
                    return (
                      <button
                        key={sub.id}
                        type="button"
                        onClick={() => {
                          setActiveSubjectFilter(sub.id);
                          setShowAllTopicsFlat(false);
                        }}
                        className="group w-full text-left rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2"
                      >
                        <div className="flex items-center justify-between gap-2 w-full">
                          <span
                            dir="ltr"
                            className="px-2.5 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-mono text-[11px] font-extrabold"
                          >
                            {sub.code}
                          </span>
                          <span className="text-[11px] font-mono font-bold text-slate-500 dark:text-slate-400">
                            {subTopicsCount} topics
                          </span>
                        </div>

                        <div className="space-y-1 w-full min-w-0">
                          <div
                            dir="auto"
                            className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug whitespace-normal break-words [overflow-wrap:anywhere]"
                          >
                            {sub.titleEn}
                          </div>
                          {sub.titleAr && sub.titleAr !== sub.titleEn && (
                            <div
                              dir="auto"
                              className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-relaxed whitespace-normal break-words [overflow-wrap:anywhere]"
                            >
                              {sub.titleAr}
                            </div>
                          )}
                        </div>

                        <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between text-[11px] font-extrabold text-slate-500 dark:text-slate-400 w-full">
                          <span>View Subject Topics</span>
                          <ArrowLeft className="w-4 h-4 rotate-180 text-emerald-500" />
                        </div>
                      </button>
                    );
                  })}
                </div>

                {directBlockTopics.length > 0 && (
                  <div className="space-y-2.5 pt-2">
                    <h3 className="text-xs font-extrabold text-slate-500 px-1">
                      General Block Topics ({directBlockTopics.length})
                    </h3>
                    <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
                      {directBlockTopics.map((topic) => {
                        const detected = getMergedTopicMedicalTerms(topic.id);
                        const tBlock = topic.blockId ? blockMap.get(topic.blockId) : undefined;
                        const tSubject = topic.subjectId ? subjectMap.get(topic.subjectId) : undefined;
                        const tQuestions = quizQuestions.filter((q) => q.topicId === topic.id);
                        const primaryTitle = (topic.titleEn || topic.title || '').trim();
                        const secondaryTitle = (topic.titleAr || topic.subtitle || '').trim();

                        return (
                          <article
                            key={topic.id}
                            onClick={() => handleOpenTopicInReader(topic)}
                            className="umed-virtual-card group w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2 cursor-pointer"
                          >
                            <div className="space-y-1.5">
                              <div className="flex flex-wrap items-center gap-1.5 text-[11px]">
                                {tBlock && (
                                  <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-extrabold text-[10px] leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                    <span dir="ltr" className="font-mono">
                                      {tBlock.code}
                                    </span>{' '}
                                    · <span dir="auto">{getShortBlockNameAr(tBlock)}</span>
                                  </span>
                                )}
                                {tSubject && (
                                  <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-extrabold text-[10px] leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                                    <span dir="ltr" className="font-mono">
                                      {tSubject.code}
                                    </span>{' '}
                                    · <span dir="auto">{getShortSubjectNameAr(tSubject)}</span>
                                  </span>
                                )}
                              </div>
                              <h2 dir="auto" className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white leading-snug line-clamp-2 break-words">
                                {primaryTitle}
                              </h2>
                              {secondaryTitle && secondaryTitle !== primaryTitle && (
                                <div dir="auto" className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-snug line-clamp-2 break-words">
                                  {secondaryTitle}
                                </div>
                              )}
                            </div>
                            <div className="pt-2 border-t border-slate-100 dark:border-slate-800/80 flex items-center justify-between gap-2 text-[11px] font-bold text-slate-400">
                              <div className="flex items-center gap-2" onClick={(e) => e.stopPropagation()}>
                                <span>{detected.length} terms · {tQuestions.length} quizzes</span>
                                <button
                                  type="button"
                                  onClick={() => openMindMapStudio({ topic })}
                                  className="min-h-[28px] px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-slate-700 dark:text-slate-200 hover:text-emerald-700 dark:hover:text-emerald-300 font-bold inline-flex items-center gap-1"
                                >
                                  <Network className="w-3 h-3 text-emerald-500" />
                                  <span>Map</span>
                                </button>
                              </div>
                              <span>{topic.sections.length} sections</span>
                            </div>
                          </article>
                        );
                      })}
                    </div>
                  </div>
                )}
              </div>
            );
          }
        }

        // Level 3: Subject selected OR Search/Favorites/Flat View -> Topics Grid
        return filteredTopics.length > 0 ? (
          <>
          <div className="grid grid-cols-1 md:grid-cols-2 gap-3.5">
            {filteredTopics.slice(0, visibleTopicsLimit).map((topic) => {
              const detected = getMergedTopicMedicalTerms(topic.id);
              const tSubject = topic.subjectId
                ? subjectMap.get(topic.subjectId)
                : undefined;
              const resolvedBlockId = topic.blockId || tSubject?.blockId || '';
              const tBlock = resolvedBlockId
                ? blockMap.get(resolvedBlockId)
                : undefined;
              const tQuestions = quizQuestions.filter(
                (q) => q.topicId === topic.id
              );

              const primaryTitle = (topic.titleEn || topic.title || '').trim();
              const secondaryTitle = (
                topic.titleAr ||
                topic.subtitle ||
                ''
              ).trim();

              return (
                <article
                  key={topic.id}
                  onClick={() => handleOpenTopicInReader(topic)}
                  className="umed-virtual-card group w-full rounded-xl bg-white dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/70 transition-all p-3 flex flex-col justify-between gap-2 cursor-pointer"
                >
                  <div className="space-y-1.5">
                    {/* Top Row: Full Block Name + Full Subject Name + Favorite & Menu */}
                    <div className="flex items-start justify-between gap-2 text-[11px] text-slate-500 dark:text-slate-400">
                      <div className="flex flex-wrap items-center gap-1.5 min-w-0">
                        {tBlock && (
                          <span className="px-2 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 font-extrabold text-[10px] text-slate-700 dark:text-slate-300 leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            <span dir="ltr" className="font-mono">
                              {tBlock.code}
                            </span>{' '}
                            · <span dir="auto">{getShortBlockNameAr(tBlock)}</span>
                          </span>
                        )}
                        {tSubject && (
                          <span className="px-2 py-0.5 rounded-md bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 font-extrabold text-[10px] leading-snug whitespace-normal break-words [overflow-wrap:anywhere]">
                            <span dir="ltr" className="font-mono">
                              {tSubject.code}
                            </span>{' '}
                            · <span dir="auto">{getShortSubjectNameAr(tSubject)}</span>
                          </span>
                        )}
                        <span className="text-[10px] text-slate-400 shrink-0">
                          · {topic.readingTimeMinutes} min
                        </span>
                      </div>

                      <div
                        className="flex items-center gap-0.5 shrink-0"
                        onClick={(e) => e.stopPropagation()}
                      >
                        <button
                          type="button"
                          onClick={(e) => onToggleFavoriteTopic(topic.id, e)}
                          className="min-h-[32px] min-w-[32px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-amber-400 flex items-center justify-center"
                          title="Favorites"
                        >
                          <Star
                            className={`w-3.5 h-3.5 ${
                              topic.favorite
                                ? 'fill-amber-400 text-amber-400'
                                : ''
                            }`}
                          />
                        </button>

                        <button
                          type="button"
                          onClick={() => setActionMenuTopicId(topic.id)}
                          className="min-h-[32px] min-w-[32px] rounded-xl hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 hover:text-slate-700 dark:hover:text-white flex items-center justify-center"
                          title="Options"
                        >
                          <MoreHorizontal className="w-4 h-4" />
                        </button>
                      </div>
                    </div>

                    {/* Topic Titles (up to 2 clean lines without mid-word clipping) */}
                    <h2
                      dir="auto"
                      className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors leading-snug line-clamp-2 break-words"
                    >
                      {primaryTitle}
                    </h2>

                    {secondaryTitle && secondaryTitle !== primaryTitle && (
                      <div dir="auto" className="text-xs font-bold text-emerald-700 dark:text-emerald-300 leading-snug line-clamp-2 break-words">
                        {secondaryTitle}
                      </div>
                    )}
                  </div>

                  {/* Compact Bottom Row */}
                  <div className="pt-2.5 border-t border-slate-100 dark:border-slate-800/80 flex flex-wrap items-center justify-between gap-2 text-[11px] min-w-0">
                    <div
                      className="flex flex-wrap items-center gap-1.5 min-w-0 max-w-full"
                      onClick={(e) => e.stopPropagation()}
                    >
                      {(!topic.blockId || !subjectMap.has(topic.subjectId || '')) && (
                        <button
                          type="button"
                          onClick={(e) => openEditTopicEditor(topic, e)}
                          className="min-h-[30px] px-2.5 py-1 rounded-xl bg-amber-500/10 hover:bg-amber-500/20 text-amber-700 dark:text-amber-300 font-bold whitespace-nowrap"
                          title="Assign a block & subject or create a new structure"
                        >
                          Assign Block & Subject
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => setTermsPopupTopicId(topic.id)}
                        className="min-h-[30px] px-2.5 py-1 rounded-xl bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200 font-bold whitespace-nowrap"
                      >
                        Terms ({detected.length})
                      </button>

                      {tQuestions.length > 0 && (
                        <button
                          type="button"
                          onClick={() =>
                            openQuizForScope({
                              blockId: resolvedBlockId || topic.blockId,
                              subjectId: topic.subjectId,
                              topicId: topic.id,
                              tab: 'runner'
                            })
                          }
                          className="min-h-[30px] px-2.5 py-1 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 font-bold whitespace-nowrap"
                        >
                          Quiz ({tQuestions.length})
                        </button>
                      )}

                      {(() => {
                        const topicMapsCount = getMindMapsForTopic(topic, mindMaps).length;
                        return (
                          <button
                            type="button"
                            onClick={() => openMindMapStudio({ topic })}
                            className={`min-h-[30px] px-2.5 py-1 rounded-xl font-bold whitespace-nowrap inline-flex items-center gap-1 transition-colors ${
                              topicMapsCount > 0
                                ? 'bg-sky-500/10 hover:bg-sky-500/20 text-sky-700 dark:text-sky-300'
                                : 'bg-slate-100 hover:bg-slate-200 dark:bg-slate-800 dark:hover:bg-slate-700 text-slate-700 dark:text-slate-200'
                            }`}
                            title="Interactive Mind Map for Topic"
                          >
                            <Network className="w-3 h-3 shrink-0" />
                            <span>Map{topicMapsCount > 0 ? ` (${topicMapsCount})` : ''}</span>
                          </button>
                        );
                      })()}
                    </div>

                    <span className="text-slate-400 dark:text-slate-500 font-bold text-[11px] inline-flex items-center gap-1">
                      <span>{topic.sections.length} sections</span>
                      <ArrowLeft className="w-3.5 h-3.5 rotate-180 text-emerald-500" />
                    </span>
                  </div>
                </article>
              );
            })}
          </div>
          {filteredTopics.length > visibleTopicsLimit && (
            <div className="pt-3 flex justify-center">
              <button
                type="button"
                onClick={() => setVisibleTopicsLimit((prev) => prev + 40)}
                className="h-10 px-5 rounded-xl bg-slate-100 hover:bg-emerald-500/15 dark:bg-slate-800 text-xs font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
              >
                عرض المزيد ({filteredTopics.length - visibleTopicsLimit} متبقي)
              </button>
            </div>
          )}
          </>
        ) : (
          <div className="p-8 rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-3">
            <BookOpen className="w-6 h-6 text-slate-400 mx-auto" />
            <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
              {topics.length === 0 ? 'No Topics Yet' : 'No Matching Topics Found'}
            </h3>
            {topics.length === 0 ? (
              <button
                type="button"
                onClick={() =>
                  openCreateTopicEditor({
                    blockId: activeBlockFilter !== 'ALL' ? activeBlockFilter : undefined,
                    subjectId: activeSubjectFilter !== 'ALL' ? activeSubjectFilter : undefined
                  })
                }
                className="min-h-[38px] px-4 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-1.5"
              >
                <Plus className="w-3.5 h-3.5" />
                <span>New Topic</span>
              </button>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setActiveBlockFilter('ALL');
                  setActiveSubjectFilter('ALL');
                  setSelectedCategory('All');
                  setOnlyFavoriteTopics(false);
                  setShowAllTopicsFlat(false);
                  setSearchQuery('');
                }}
                className="min-h-[36px] px-4 py-1.5 rounded-xl bg-emerald-600 text-white text-xs font-extrabold"
              >
                Show All
              </button>
            )}
          </div>
        );
      })()}
    </div>
  );
});
