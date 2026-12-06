import React, { useState, useMemo, useEffect, useRef, useCallback } from 'react';
import {
  Search,
  Star,
  Volume2,
  Check,
  ArrowRight,
  Layers,
  Cpu,
  Stethoscope,
  Code2,
  Globe,
  X,
  CheckCircle2,
  Info,
  BookOpen,
  Menu,
  Settings,
  GitFork,
  Copy,
  Sparkles,
  Pill,
  Moon,
  Sun,
  Download,
  Archive,
  Send,
  Upload,
  Minus,
  Plus,
  Brain
} from 'lucide-react';
import {
  EXTRA_LINKABLE_ALIASES,
  DictionaryTerm,
  LinkedSentence
} from './data/medicalLexiconData';
import {
  AppColorTheme,
  AppFontFamily,
  AppFontSizeScale,
  ClinicalAbbreviation,
  DataBackupRecord,
  MorphologicalAffix,
  OnlineUpdateConfig,
  OnlineUpdateStatus,
  SpacedRepetitionData,
  StudyStats,
  TermExample,
  TopicArticle,
  VersionMetadata,
  VocabularyStudyPlanState
} from './types/lexicon';
import {
  computeTermConcordanceAndRelations,
  autoEnrichTermRelations,
  autoEnrichAllTermsRelations,
  isLinkableSpecializedTerm
} from './engine/knowledgeLinker';
import {
  normalizeMedicalTermKey,
  getCanonicalTermKey,
  createTermLookupIndex,
  registerTermInIndex,
  resolveIncomingTermMatch,
  mergeMatchedTermRecord
} from './utils/termIdentity';
import {
  loadAppState,
  saveTerms,
  saveSentences,
  saveTopics,
  saveCustomAffixes,
  saveCustomAbbreviations,
  saveStudyStats,
  loadVocabularyPlan,
  saveVocabularyPlan,
  normalizeVocabularyPlanState,
  mergeVocabularyPlanState,
  saveSettings,
  saveVersionMetadata,
  loadOnlineUpdateConfig,
  saveOnlineUpdateConfig,
  normalizeManifestUrl,
  createInitialOnlineUpdateStatus,
  runOnlineUpdateCycle,
  loadBackupHistory,
  createDataBackupSnapshot,
  deleteBackupRecord,
  restoreDataBackupById,
  rollbackToPreviousDataVersion,
  syncTermExamplesToSentences,
  exportFullDatabaseJson,
  exportFullDatabaseZipBytes,
  executeAtomicPackageImport,
  buildAiLinguisticAuditPack,
  importFullDatabaseJson,
  resetToDefaults,
  calculateActualDatabaseSizeKb
} from './services/storageService';
import {
  syncWeeklyCycleForDate,
  recordVocabularyPlanActivity,
  resolveTermVocabCategory
} from './utils/studyStudioEngine';
import { SearchHub } from './components/SearchHub';
import { TopicsHub } from './components/TopicsHub';
import { MindMapStudioModal } from './components/MindMapStudioModal';
import { TermDetailSheet } from './components/TermDetailSheet';
import { LibraryView, LibrarySubMode, StagedTermItem } from './components/LibraryView';
import { SettingsView } from './components/SettingsView';
import { registerImportGroup, ImportGroupDomain } from './services/importGroupService';
import { PWAInstallBanner } from './components/PWAInstallBanner';
import { prepareAndDownloadFile, shareFileWithVerification } from './utils/downloadHelper';
import {
  loadMedicalDrawings,
  mergeMedicalDrawings,
  saveMedicalDrawings
} from './services/medicalDrawingService';
import {
  deleteLocalMediaRecordsByTopicId,
  deleteLocalMediaRecordsByKeys
} from './services/mediaStorageService';
import { runSafeIndexedDbMigration, putAllInStore, IDB_STORES } from './services/indexedDbService';
import {
  TelegramBackupConfig,
  TelegramChangeAction,
  ConciseDataSummary,
  loadTelegramBackupConfig,
  saveTelegramBackupConfig,
  sendBackupToTelegram,
  isTelegramScheduledBackupDue,
  buildConciseDataSummary,
  createUnifiedBackupPackage,
  scheduleDebouncedTelegramAutoSync,
  scheduleDebouncedTelegramChangeNote,
  fetchLatestBackupPayloadFromTelegram,
  isTelegramBackupUploadInFlight
} from './services/telegramBackupService';
import {
  loadMindMaps,
  saveMindMaps,
  normalizeMindMapDocument,
  MIND_MAPS_UPDATED_EVENT
} from './services/mindMapStorageService';
import { loadDrugs, hydrateDrugsFromIndexedDb, DRUGS_UPDATED_EVENT } from './services/drugStorageService';
import { toggleBidirectionalDrugTopicLink } from './services/pharmacologyLinkService';
import {
  saveMedicalBlocks,
  saveMedicalSubjects,
  loadMedicalBlocks,
  loadMedicalSubjects,
  loadAcademicBooks,
  saveAcademicBooks,
  loadAcademicExams,
  saveAcademicExams,
  loadMediaAssetsIndex,
  saveMediaAssetsIndex,
  loadUserStudyNotes,
  saveUserStudyNotes,
  normalizeAcademicBookResource
} from './services/learningHierarchyService';
import { saveQuizQuestions, saveQuizAttempts, loadQuizQuestions } from './services/quizEngineService';
import {
  importUniversalAiOrLocalContent,
  importUniversalZipArchiveBytes,
  UniversalImportReport
} from './services/aiUniversalImportService';
import { parseUploadedFile } from './services/fileParserService';
import {
  enqueueEntitiesForCloudSync,
  processCloudSyncQueue,
  setCloudSyncSimulatedOffline,
  clearLocallyRemovedRegistry
} from './services/cloudLibrarySyncService';

type MainTab = 'home' | 'topics' | 'mindmaps' | 'library' | 'settings';

const ROUTE_TO_TAB: Record<string, MainTab> = {
  '/': 'home',
  '/home': 'home',
  '/search': 'home',
  '/topics': 'topics',
  '/translator': 'topics',
  '/mindmaps': 'mindmaps',
  '/mindmap': 'mindmaps',
  '/datacenter': 'library',
  '/medical-data-center': 'library',
  '/ingest': 'library',
  '/library': 'library',
  '/settings': 'settings'
};

const TAB_TO_HASH: Record<MainTab, string> = {
  home: '#home',
  topics: '#topics',
  mindmaps: '#mindmaps',
  library: '#library',
  settings: '#settings'
};

const PAGE_LABELS: Record<MainTab, string> = {
  home: 'القاموس',
  topics: 'المواضيع',
  mindmaps: 'الخرائط الذهنية',
  library: 'مكتبتي',
  settings: 'الإعدادات'
};

const LAST_ACTIVE_TAB_KEY = 'umed_last_active_tab_v1';

function isValidMainTab(val: string | null): val is MainTab {
  return (
    val === 'home' ||
    val === 'topics' ||
    val === 'mindmaps' ||
    val === 'library' ||
    val === 'settings'
  );
}

function resolveInitialTabFromLocation(): MainTab {
  if (typeof window === 'undefined') return 'home';
  const hashClean = window.location.hash.replace(/^#\/?/, '').toLowerCase();
  if (hashClean === 'translator') return 'topics';
  if (hashClean === 'mindmaps' || hashClean === 'mindmap') return 'mindmaps';
  if (
    hashClean === 'datacenter' ||
    hashClean === 'medical-data-center' ||
    hashClean === 'ingest'
  ) {
    return 'library';
  }
  if (isValidMainTab(hashClean)) {
    return hashClean;
  }
  const pathClean = window.location.pathname.replace(/\/+$/, '') || '/';
  const fromRoute = ROUTE_TO_TAB[pathClean.toLowerCase()];
  if (fromRoute && pathClean !== '/') return fromRoute;
  try {
    const savedTab = window.localStorage.getItem(LAST_ACTIVE_TAB_KEY);
    if (isValidMainTab(savedTab)) return savedTab;
  } catch {
    // ignore storage read error
  }
  return fromRoute || 'home';
}

const CATEGORY_META: Record<
  string,
  { label: string; icon: React.ComponentType<{ className?: string }> }
> = {
  All: { label: 'All', icon: Layers },
  Medical: { label: 'Medical', icon: Stethoscope },
  General: { label: 'General', icon: Globe },
  Academic: { label: 'Academic', icon: BookOpen },
  Scientific: { label: 'Scientific', icon: Cpu }
};

const SCOPE_LABELS: Record<'all' | 'terms' | 'definitions' | 'examples', string> = {
  all: 'All',
  terms: 'Terms',
  definitions: 'Definitions',
  examples: 'Examples'
};

export default function App() {
  const initialPersisted = useMemo(() => loadAppState(), []);

  const [isDark, setIsDark] = useState<boolean>(initialPersisted.settings.isDark);
  const [fontFamily, setFontFamily] = useState<AppFontFamily>(
    initialPersisted.settings.fontFamily || 'cairo'
  );
  const [fontSizeScale, setFontSizeScale] = useState<AppFontSizeScale>(
    initialPersisted.settings.fontSizeScale || 'auto'
  );
  const [fontScalePercent, setFontScalePercent] = useState<number>(() => {
    try {
      const saved = window.localStorage.getItem('umed_font_scale_percent_v1');
      if (saved) {
        const parsed = Number(saved);
        if (Number.isFinite(parsed)) {
          return Math.max(75, Math.min(100, parsed));
        }
      }
    } catch {
      // ignore
    }
    const scaleMap: Record<AppFontSizeScale, number> = {
      auto: 85,
      sm: 75,
      md: 85,
      lg: 95,
      xl: 100
    };
    return scaleMap[initialPersisted.settings.fontSizeScale || 'auto'] || 85;
  });
  const [colorTheme, setColorTheme] = useState<AppColorTheme>(
    initialPersisted.settings.colorTheme || 'emerald'
  );
  const [activeTab, setActiveTab] = useState<MainTab>(() => resolveInitialTabFromLocation());
  const mindMapReturnTabRef = useRef<MainTab>('home');
  const [mindMapContext, setMindMapContext] = useState<{
    blockId?: string;
    subjectId?: string;
    topicId?: string;
  }>({});
  const [terms, setTerms] = useState<DictionaryTerm[]>(initialPersisted.terms);
  const [sentences, setSentences] = useState<LinkedSentence[]>(initialPersisted.sentences);
  const [topics, setTopics] = useState<TopicArticle[]>(initialPersisted.topics);
  const [customAffixes, setCustomAffixes] = useState<MorphologicalAffix[]>(
    initialPersisted.customAffixes || []
  );
  const [customAbbreviations, setCustomAbbreviations] = useState<ClinicalAbbreviation[]>(
    initialPersisted.customAbbreviations
  );

  // Instant Copied-Word Floating Translation Card State (works in Web/PWA and mirrors Android native overlay)
  const [floatingCopiedCard, setFloatingCopiedCard] = useState<{
    id?: string;
    term: string;
    translation: string;
    phonetic?: string;
    pos?: string;
    category?: string;
    definitionAr?: string;
    definitionEn?: string;
    exampleEn?: string;
    exampleAr?: string;
    matchedInput?: string;
  } | null>(null);
  const [webCopyLookupEnabled, setWebCopyLookupEnabled] = useState<boolean>(() => {
    try {
      return window.localStorage.getItem('umed_instant_copy_popup_v1') !== 'false';
    } catch {
      return true;
    }
  });
  const [nativeOverlayStatus, setNativeOverlayStatus] = useState<{
    isAndroidBridgeAvailable: boolean;
    canDrawOverlays: boolean;
    isAccessibilityEnabled: boolean;
    autoTranslateOnSelectEnabled: boolean;
    clipboardMonitorEnabled: boolean;
    syncedCount: number;
  }>({
    isAndroidBridgeAvailable: false,
    canDrawOverlays: false,
    isAccessibilityEnabled: false,
    autoTranslateOnSelectEnabled: false,
    clipboardMonitorEnabled: true,
    syncedCount: 0
  });
  const ignoreCopiedTextRef = useRef<string>('');
  const floatingCardTimerRef = useRef<number | null>(null);

  const refreshNativeOverlayStatus = useCallback(() => {
    try {
      const bridge = (window as unknown as {
        UMEDAndroidBridge?: {
          canUmedtDrawOverlays?: () => boolean;
          isUmedtAccessibilityEnabled?: () => boolean;
          isAutoTranslateOnSelectEnabled?: () => boolean;
          isClipboardMonitorEnabled?: () => boolean;
          getSyncedDictionaryCount?: () => number;
        };
      }).UMEDAndroidBridge;
      if (!bridge) return;
      setNativeOverlayStatus({
        isAndroidBridgeAvailable: true,
        canDrawOverlays: Boolean(bridge.canUmedtDrawOverlays?.()),
        isAccessibilityEnabled: Boolean(bridge.isUmedtAccessibilityEnabled?.()),
        autoTranslateOnSelectEnabled: Boolean(bridge.isAutoTranslateOnSelectEnabled?.()),
        clipboardMonitorEnabled:
          typeof bridge.isClipboardMonitorEnabled === 'function'
            ? Boolean(bridge.isClipboardMonitorEnabled())
            : true,
        syncedCount:
          typeof bridge.getSyncedDictionaryCount === 'function'
            ? Number(bridge.getSyncedDictionaryCount()) || 0
            : terms.length + customAbbreviations.length
      });
    } catch {
      // ignore
    }
  }, [terms.length, customAbbreviations.length]);

  // Mirror the active local dictionary + clinical abbreviations into Android's native engine.
  // Debounced and keyed by structural signature (excluding SM-2 srsData) so flashcard reviews never trigger JNI serialization.
  const androidDictSyncSigRef = useRef<string>('');
  const androidDictSyncInitializedRef = useRef<boolean>(false);

  useEffect(() => {
    const bridge = (window as unknown as {
      UMEDAndroidBridge?: {
        updateDictionaryTerms?: (json: string) => boolean;
      };
    }).UMEDAndroidBridge;
    if (!bridge?.updateDictionaryTerms) return;

    // Fast structural signature excluding srsData/lastStudiedAt so SM-2 reviews are skipped in O(N) without JSON.stringify
    let sigHash = `${terms.length}|${customAbbreviations.length}`;
    for (let i = 0; i < terms.length; i += 1) {
      const t = terms[i];
      sigHash += `;${t.id}:${t.term.length}:${t.translation.length}:${(t.definitionAr || '').length}`;
    }
    if (androidDictSyncSigRef.current === sigHash) {
      return;
    }

    const delayMs = androidDictSyncInitializedRef.current ? 1500 : 2500;
    const timer = window.setTimeout(() => {
      try {
        androidDictSyncSigRef.current = sigHash;
        androidDictSyncInitializedRef.current = true;
        const termRecords = terms.map((term) => ({
          term: term.term,
          translation: term.translation,
          phonetic: term.phonetic || '',
          pos: term.pos || '',
          category: term.category || 'Medical',
          umdCode: term.umdCode || '',
          definitionAr: term.definitionAr || '',
          definitionEn: term.definitionEn || '',
          exampleEn: term.examples?.[0]?.en || '',
          exampleAr: term.examples?.[0]?.ar || '',
          relations: term.relations,
          aliases: term.relations?.synonyms || []
        }));

        const existingTermKeys = new Set(
          terms.map((t) => (t.term || '').trim().toLowerCase()).filter(Boolean)
        );
        const abbrRecords = customAbbreviations
          .filter((a) => a && a.abbr && !existingTermKeys.has(a.abbr.trim().toLowerCase()))
          .map((a) => ({
            term: a.abbr,
            translation: a.defaultTranslationAr || a.candidates?.[0]?.translationAr || a.abbr,
            phonetic: a.defaultExpansionEn || a.candidates?.[0]?.expansionEn || '',
            pos: 'Abbr',
            category: a.category || 'Medical',
            umdCode: '',
            definitionAr: `${a.defaultTranslationAr || ''} (${a.defaultExpansionEn || ''})`.trim(),
            definitionEn: a.defaultExpansionEn || a.candidates?.[0]?.expansionEn || '',
            exampleEn: '',
            exampleAr: '',
            aliases: [
              ...(a.defaultExpansionEn ? [a.defaultExpansionEn] : []),
              ...(a.candidates || []).flatMap((c) =>
                [c.expansionEn, c.translationAr].filter(Boolean)
              )
            ]
          }));

        bridge.updateDictionaryTerms?.(JSON.stringify([...termRecords, ...abbrRecords]));
        refreshNativeOverlayStatus();
      } catch {
        // Native dictionary sync must never interrupt the main app.
      }
    }, delayMs);

    return () => window.clearTimeout(timer);
  }, [terms, customAbbreviations, refreshNativeOverlayStatus]);

  useEffect(() => {
    refreshNativeOverlayStatus();
    const onFocus = () => refreshNativeOverlayStatus();
    window.addEventListener('focus', onFocus);
    document.addEventListener('visibilitychange', onFocus);
    return () => {
      window.removeEventListener('focus', onFocus);
      document.removeEventListener('visibilitychange', onFocus);
    };
  }, [refreshNativeOverlayStatus]);

  const [versionMetadata, setVersionMetadata] = useState<VersionMetadata>(
    initialPersisted.versionMetadata
  );
  const initialUpdateConfig = useMemo(() => loadOnlineUpdateConfig(), []);
  const [onlineUpdateConfig, setOnlineUpdateConfig] =
    useState<OnlineUpdateConfig>(initialUpdateConfig);
  const [onlineUpdateStatus, setOnlineUpdateStatus] = useState<OnlineUpdateStatus>(() =>
    createInitialOnlineUpdateStatus(
      initialPersisted.versionMetadata.dataVersion,
      initialUpdateConfig
    )
  );
  const [backupHistory, setBackupHistory] = useState<DataBackupRecord[]>(() =>
    loadBackupHistory()
  );
  const [simulatedOffline, setSimulatedOffline] = useState<boolean>(false);

  // Contextual Full-Card Sheet State (opens over any screen when a term is tapped)
  const [detailTermId, setDetailTermId] = useState<string | null>(null);
  const [detailHistory, setDetailHistory] = useState<string[]>([]);
  const [selectedDesktopTermId, setSelectedDesktopTermId] = useState<string>('m1');

  const [toast, setToast] = useState<{ message: string; type: string } | null>(null);

  // Unified Popover & Side Menu States
  const [openMenu, setOpenMenu] = useState<null | 'searchFilters' | 'collections'>(null);
  const [isSystemDrawerOpen, setIsSystemDrawerOpen] = useState<boolean>(false);
  const [drugsTotalCount, setDrugsTotalCount] = useState<number>(() => loadDrugs().length);

  useEffect(() => {
    const syncDrugsCount = () => setDrugsTotalCount(loadDrugs().length);
    window.addEventListener(DRUGS_UPDATED_EVENT, syncDrugsCount);
    void hydrateDrugsFromIndexedDb().then((drugs) => setDrugsTotalCount(drugs.length));
    return () => window.removeEventListener(DRUGS_UPDATED_EVENT, syncDrugsCount);
  }, []);

  useEffect(() => {
    if (!isSystemDrawerOpen && !openMenu) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setIsSystemDrawerOpen(false);
        setOpenMenu(null);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isSystemDrawerOpen, openMenu]);

  useEffect(() => {
    const root = document.documentElement;
    if (isDark) {
      root.classList.add('dark');
    } else {
      root.classList.remove('dark');
    }
  }, [isDark]);

  // A short, quiet click tone for interactive controls across the app.
  useEffect(() => {
    let audioContext: AudioContext | null = null;
    const playClick = () => {
      try {
        const AudioContextCtor = window.AudioContext ||
          (window as Window & { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
        if (!AudioContextCtor) return;
        audioContext ||= new AudioContextCtor();
        if (audioContext.state === 'suspended') void audioContext.resume();
        const oscillator = audioContext.createOscillator();
        const gain = audioContext.createGain();
        const startAt = audioContext.currentTime;
        oscillator.type = 'sine';
        oscillator.frequency.setValueAtTime(760, startAt);
        oscillator.frequency.exponentialRampToValueAtTime(560, startAt + 0.025);
        gain.gain.setValueAtTime(0.0001, startAt);
        gain.gain.exponentialRampToValueAtTime(0.018, startAt + 0.004);
        gain.gain.exponentialRampToValueAtTime(0.0001, startAt + 0.045);
        oscillator.connect(gain);
        gain.connect(audioContext.destination);
        oscillator.start(startAt);
        oscillator.stop(startAt + 0.05);
      } catch {
        // Audio is optional; never block an interaction if the device disallows it.
      }
    };
    const handleControlPointerDown = (event: PointerEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const control = target.closest('button,[role="button"]') as HTMLElement | null;
      if (!control || control.hasAttribute('disabled') || control.getAttribute('aria-disabled') === 'true') return;
      playClick();
    };
    document.addEventListener('pointerdown', handleControlPointerDown, true);
    return () => {
      document.removeEventListener('pointerdown', handleControlPointerDown, true);
      if (audioContext) void audioContext.close();
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    const fontMap: Record<AppFontFamily, string> = {
      cairo: "'Cairo', 'Inter', system-ui, -apple-system, sans-serif",
      tajawal: "'Tajawal', 'Inter', system-ui, -apple-system, sans-serif",
      ibm: "'IBM Plex Sans Arabic', 'Inter', system-ui, -apple-system, sans-serif",
      almarai: "'Almarai', 'Cairo', system-ui, -apple-system, sans-serif",
      readex: "'Readex Pro', 'Inter', system-ui, -apple-system, sans-serif",
      kufi: "'Noto Kufi Arabic', 'Inter', system-ui, -apple-system, sans-serif",
      changa: "'Changa', 'Cairo', system-ui, -apple-system, sans-serif",
      amiri: "'Amiri', Georgia, serif",
      system: "system-ui, -apple-system, 'Segoe UI', Tahoma, sans-serif"
    };
    const clampedPercent = Math.max(75, Math.min(100, fontScalePercent));
    const isAutoSystemFont = fontSizeScale === 'auto';

    try {
      const bridge = (window as unknown as {
        UMEDAndroidBridge?: {
          setUseSystemFontScale?: (useSystem: boolean) => void;
          getSystemFontScale?: () => number;
        };
      }).UMEDAndroidBridge;
      bridge?.setUseSystemFontScale?.(isAutoSystemFont);
    } catch {
      // ignore
    }

    root.style.setProperty('--app-font-family', fontMap[fontFamily] || fontMap.cairo);
    if (isAutoSystemFont) {
      root.style.setProperty('--app-font-scale', '0.85');
      root.style.fontSize = '13.5px';
      root.style.setProperty('-webkit-text-size-adjust', 'auto');
      root.style.setProperty('text-size-adjust', 'auto');
    } else {
      const scaleRatio = Number((clampedPercent / 100).toFixed(3));
      root.style.setProperty('--app-font-scale', String(scaleRatio));
      root.style.fontSize = `${Number((16 * scaleRatio).toFixed(2))}px`;
      root.style.setProperty('-webkit-text-size-adjust', '100%');
      root.style.setProperty('text-size-adjust', '100%');
    }
    try {
      window.localStorage.setItem('umed_font_scale_percent_v1', String(clampedPercent));
    } catch {
      // ignore
    }
    root.setAttribute('data-theme', colorTheme || 'emerald');
  }, [fontFamily, fontSizeScale, fontScalePercent, colorTheme]);

  // Screen 1: Search & Home State
  const [searchQuery, setSearchQuery] = useState('');
  const [searchScope, setSearchScope] = useState<'all' | 'terms' | 'definitions' | 'examples'>('all');
  const [selectedCategory, setSelectedCategory] = useState<string>('All');
  const [termOfDayId, setTermOfDayId] = useState<string>('m5');
  const [recentTermIds, setRecentTermIds] = useState<string[]>(() => {
    try {
      const raw = window.localStorage.getItem('umed2_recent_searched_terms_v1');
      if (raw !== null) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed.filter((id): id is string => typeof id === 'string');
        }
      }
    } catch {
      // ignore storage read error
    }
    return initialPersisted.terms.slice(0, 6).map((t) => t.id);
  });

  // Contextual Term Detail & Quick Preview State
  const [speakingKey, setSpeakingKey] = useState<string | null>(null);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [previewTerm, setPreviewTerm] = useState<(DictionaryTerm & { aliasName?: string }) | null>(null);

  // Navigation handoff states for Library, Topics & Dictionary Drugs
  const [libraryInitialMode, setLibraryInitialMode] = useState<LibrarySubMode | undefined>(
    undefined
  );
  const [libraryDraftTerm, setLibraryDraftTerm] = useState<string>('');
  const [libraryOpenDrugImport, setLibraryOpenDrugImport] = useState<boolean>(false);
  const [dictionaryCategory, setDictionaryCategory] = useState<'terms' | 'drugs'>('terms');
  const [topicsInitialTopicId, setTopicsInitialTopicId] = useState<string | null>(null);
  const [initialSelectedDrugId, setInitialSelectedDrugId] = useState<string | null>(null);

  // Conflict Policy State
  const [conflictPolicy, setConflictPolicy] = useState<'ignore' | 'overwrite' | 'merge'>(
    initialPersisted.settings.conflictPolicy
  );

  // Screen 4: Library, Flashcards & Database State
  const [activeCollection, setActiveCollection] = useState<string>('الكل');
  const [studyStats, setStudyStats] = useState<StudyStats>(
    initialPersisted.studyStats
  );
  const [vocabularyPlan, setVocabularyPlan] = useState<VocabularyStudyPlanState>(() =>
    syncWeeklyCycleForDate(initialPersisted.vocabularyPlan ?? loadVocabularyPlan())
  );
  const recordedNewTermIdsRef = useRef<Set<string>>(new Set());
  const [sharedStoragePath] = useState<string>(
    initialPersisted.settings.sharedStoragePath || '/storage/emulated/0/DictEngine/ingest/'
  );
  const [lastBackupTime, setLastBackupTime] = useState<string>(
    initialPersisted.settings.lastBackupTime
  );
  const [telegramConfig, setTelegramConfig] = useState<TelegramBackupConfig>(() =>
    loadTelegramBackupConfig()
  );
  const [lastImportedOrCopiedSummary, setLastImportedOrCopiedSummary] =
    useState<ConciseDataSummary | null>(null);
  const [dataRevision, setDataRevision] = useState<number>(0);

  useEffect(() => {
    const handleDataMutated = (ev: Event) => {
      const detail = (ev as CustomEvent<{ source?: string }>)?.detail;
      if (detail?.source === 'import-group-delete') {
        const refreshed = loadAppState();
        setTerms(refreshed.terms);
        setSentences(refreshed.sentences);
        setTopics(refreshed.topics);
        setCustomAffixes(refreshed.customAffixes);
        setCustomAbbreviations(refreshed.customAbbreviations);
        setStudyStats(refreshed.studyStats);
        setVocabularyPlan(
          syncWeeklyCycleForDate(refreshed.vocabularyPlan ?? loadVocabularyPlan())
        );
        setLastImportedOrCopiedSummary(null);
      }
      setDataRevision((prev) => prev + 1);
    };
    window.addEventListener('umed:data-mutated', handleDataMutated);
    return () => window.removeEventListener('umed:data-mutated', handleDataMutated);
  }, []);

  // Automatic Hybrid Persistence Hooks (localStorage) — skip redundant initial-mount writes
  const persistenceMountedRef = useRef({
    terms: false,
    sentences: false,
    topics: false,
    affixes: false,
    abbrs: false,
    stats: false,
    vocabularyPlan: false,
    settings: false,
    idbTerms: false,
    idbSentences: false
  });

  useEffect(() => {
    if (!persistenceMountedRef.current.terms) {
      persistenceMountedRef.current.terms = true;
      return;
    }
    const timer = window.setTimeout(() => {
      saveTerms(terms);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [terms]);

  useEffect(() => {
    if (!persistenceMountedRef.current.sentences) {
      persistenceMountedRef.current.sentences = true;
      return;
    }
    const timer = window.setTimeout(() => {
      saveSentences(sentences);
    }, 350);
    return () => window.clearTimeout(timer);
  }, [sentences]);

  useEffect(() => {
    if (!persistenceMountedRef.current.topics) {
      persistenceMountedRef.current.topics = true;
      return;
    }
    saveTopics(topics);
  }, [topics]);

  useEffect(() => {
    if (!persistenceMountedRef.current.affixes) {
      persistenceMountedRef.current.affixes = true;
      return;
    }
    saveCustomAffixes(customAffixes);
  }, [customAffixes]);

  useEffect(() => {
    if (!persistenceMountedRef.current.abbrs) {
      persistenceMountedRef.current.abbrs = true;
      return;
    }
    saveCustomAbbreviations(customAbbreviations);
  }, [customAbbreviations]);

  useEffect(() => {
    if (!persistenceMountedRef.current.stats) {
      persistenceMountedRef.current.stats = true;
      return;
    }
    saveStudyStats(studyStats);
  }, [studyStats]);

  useEffect(() => {
    if (!persistenceMountedRef.current.vocabularyPlan) {
      persistenceMountedRef.current.vocabularyPlan = true;
      return;
    }
    saveVocabularyPlan(vocabularyPlan);
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('umed:vocabulary-plan-updated', { detail: vocabularyPlan }));
    }
  }, [vocabularyPlan]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const onExternalPlanUpdate = (ev: Event) => {
      const detail = (ev as CustomEvent<VocabularyStudyPlanState>).detail;
      if (!detail || typeof detail !== 'object') return;
      setVocabularyPlan((prev) =>
        prev.updatedAt === detail.updatedAt
          ? prev
          : syncWeeklyCycleForDate(normalizeVocabularyPlanState(detail))
      );
    };
    window.addEventListener('umed:vocabulary-plan-updated', onExternalPlanUpdate);
    return () => window.removeEventListener('umed:vocabulary-plan-updated', onExternalPlanUpdate);
  }, []);

  useEffect(() => {
    if (!persistenceMountedRef.current.settings) {
      persistenceMountedRef.current.settings = true;
      return;
    }
    saveSettings({
      isDark,
      conflictPolicy,
      sharedStoragePath,
      lastBackupTime,
      fontFamily,
      fontSizeScale,
      colorTheme
    });
  }, [isDark, conflictPolicy, sharedStoragePath, lastBackupTime, fontFamily, fontSizeScale, colorTheme]);

  // Synchronize URL hash, localStorage last-tab, & history state for SPA route refresh and Android hardware Back navigation
  useEffect(() => {
    if (typeof window === 'undefined') return;
    try {
      window.localStorage.setItem(LAST_ACTIVE_TAB_KEY, activeTab);
    } catch {
      // ignore storage write error
    }
    const targetHash = TAB_TO_HASH[activeTab] || '#home';
    if (window.location.hash !== targetHash) {
      window.history.pushState({ tab: activeTab, detailTermId }, '', targetHash);
    }
  }, [activeTab, detailTermId]);

  useEffect(() => {
    if (typeof window !== 'undefined') {
      window.scrollTo({ top: 0, behavior: 'instant' as ScrollBehavior });
    }
  }, [activeTab]);

  useEffect(() => {
    if (typeof window === 'undefined') return;
    const handlePopState = () => {
      const overlayWindow = window as Window & { __umedtMindMapStudioOpen?: boolean; __umedtMindMapViewerOpen?: boolean };
      if (overlayWindow.__umedtMindMapStudioOpen || overlayWindow.__umedtMindMapViewerOpen) return;
      if (isSystemDrawerOpen) {
        setIsSystemDrawerOpen(false);
        return;
      }
      if (openMenu) {
        setOpenMenu(null);
        return;
      }
      if (previewTerm) {
        setPreviewTerm(null);
        return;
      }
      if (detailTermId) {
        if (detailHistory.length > 1) {
          const nextHistory = detailHistory.slice(0, -1);
          setDetailHistory(nextHistory);
          setDetailTermId(nextHistory[nextHistory.length - 1]);
        } else {
          setDetailTermId(null);
          setDetailHistory([]);
        }
        return;
      }
      const hashClean = window.location.hash.replace(/^#\/?/, '').toLowerCase();
      if (hashClean) {
        const nextTab = resolveInitialTabFromLocation();
        if (nextTab !== activeTab) {
          setActiveTab(nextTab);
        }
      }
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isSystemDrawerOpen, openMenu, previewTerm, detailTermId, detailHistory, activeTab]);

  const showToast = (message: string, type = 'success') => {
    setToast({ message, type });
    setTimeout(() => {
      setToast((prev) => (prev?.message === message ? null : prev));
    }, 2600);
  };

  const handleUpdateOnlineConfig = (nextConfig: OnlineUpdateConfig) => {
    const cleanUrl = normalizeManifestUrl(nextConfig.manifestUrl);
    const normalized: OnlineUpdateConfig = {
      ...nextConfig,
      manifestUrl: cleanUrl
    };
    setOnlineUpdateConfig(normalized);
    saveOnlineUpdateConfig(normalized);
    setVersionMetadata((prev) => {
      const updated: VersionMetadata = {
        ...prev,
        remoteManifestUrl: cleanUrl || undefined,
        remoteChannel: normalized.channel
      };
      saveVersionMetadata(updated);
      return updated;
    });
  };

  const handleCheckForUpdates = async (options?: {
    isStartup?: boolean;
    forceInstall?: boolean;
  }) => {
    if (simulatedOffline) {
      const offlineStatus: OnlineUpdateStatus = {
        ...onlineUpdateStatus,
        phase: 'offline',
        progressPercent: null,
        message:
          'وضع عدم الاتصال (Offline Mode) نشط: يعمل التطبيق بكامل قدراته محلياً 100% دون الحاجة للإنترنت.'
      };
      setOnlineUpdateStatus(offlineStatus);
      if (!options?.isStartup) {
        showToast(offlineStatus.message, 'info');
      }
      return;
    }

    const mode =
      conflictPolicy === 'overwrite'
        ? 'replace'
        : conflictPolicy === 'ignore'
        ? 'ignore'
        : 'merge';

    const { status, updatedState, importResult } = await runOnlineUpdateCycle({
      config: onlineUpdateConfig,
      isStartup: options?.isStartup,
      forceInstall: options?.forceInstall,
      mode,
      onStatusChange: (liveStatus) => {
        setOnlineUpdateStatus(liveStatus);
      }
    });

    if (updatedState && importResult?.success) {
      setTerms(updatedState.terms);
      setSentences(updatedState.sentences);
      setTopics(updatedState.topics);
      setCustomAffixes(updatedState.customAffixes);
      setCustomAbbreviations(updatedState.customAbbreviations);
      setStudyStats(updatedState.studyStats);
      setVocabularyPlan(
        syncWeeklyCycleForDate(updatedState.vocabularyPlan ?? loadVocabularyPlan())
      );
      setVersionMetadata(updatedState.versionMetadata);
      setBackupHistory(loadBackupHistory());
      setLastBackupTime('نسخ تلقائي قبل التحديث السحابي');
      triggerTelegramAutoSync(`تحديث سحابي OTA (${updatedState.versionMetadata.dataVersion})`, {
        terms: updatedState.terms,
        sentences: updatedState.sentences,
        topics: updatedState.topics,
        studyStats: updatedState.studyStats,
        versionMetadata: updatedState.versionMetadata
      });
      showToast(
        `تم تثبيت التحديث الطبي السحابي بنجاح (${updatedState.versionMetadata.dataVersion}) مع حفظ النسخة السابقة`
      );
    } else if (!options?.isStartup) {
      if (status.phase === 'up-to-date') {
        showToast(`البيانات الطبية محدّثة إلى آخر إصدار (${status.installedDataVersion})`);
      } else if (status.phase === 'update-available') {
        showToast(
          `يتوفر تحديث جديد (${status.availableDataVersion}) جاهز للتثبيت`,
          'info'
        );
      } else if (
        status.phase === 'error' ||
        status.phase === 'incompatible' ||
        status.phase === 'unconfigured'
      ) {
        showToast(status.message, 'info');
      }
    }
  };

  const handleRunLiveServerOtaTest = async () => {
    try {
      const infoRes = await fetch('/api/ota-test/info', { cache: 'no-store' });
      if (!infoRes.ok) {
        showToast('تعذر الاتصال بخادم التحديث المحلي لاختبار OTA', 'info');
        return;
      }
      const info = (await infoRes.json()) as {
        manifestUrl: string;
        publicKeyPem: string;
        dataVersion: string;
      };

      const liveConfig: OnlineUpdateConfig = {
        ...onlineUpdateConfig,
        manifestUrl: info.manifestUrl,
        publicKeyPem: info.publicKeyPem,
        requireSignature: true,
        signatureAlgorithm: 'ECDSA-P256-SHA256',
        autoUpdatePolicy: 'notify-only'
      };
      handleUpdateOnlineConfig(liveConfig);

      const mode =
        conflictPolicy === 'overwrite'
          ? 'replace'
          : conflictPolicy === 'ignore'
          ? 'ignore'
          : 'merge';

      const { status, updatedState, importResult } = await runOnlineUpdateCycle({
        config: liveConfig,
        forceInstall: true,
        mode,
        onStatusChange: (liveStatus) => {
          setOnlineUpdateStatus(liveStatus);
        }
      });

      if (updatedState && importResult?.success) {
        setTerms(updatedState.terms);
        setSentences(updatedState.sentences);
        setTopics(updatedState.topics);
        setCustomAffixes(updatedState.customAffixes);
        setCustomAbbreviations(updatedState.customAbbreviations);
        setStudyStats(updatedState.studyStats);
        setVocabularyPlan(
          syncWeeklyCycleForDate(updatedState.vocabularyPlan ?? loadVocabularyPlan())
        );
        setVersionMetadata(updatedState.versionMetadata);
        setBackupHistory(loadBackupHistory());
        setLastBackupTime(`نسخ تلقائي قبل التحديث الحي (${info.dataVersion})`);
        triggerTelegramAutoSync(`تحديث خادم OTA (${updatedState.versionMetadata.dataVersion})`, {
          terms: updatedState.terms,
          sentences: updatedState.sentences,
          topics: updatedState.topics,
          studyStats: updatedState.studyStats,
          versionMetadata: updatedState.versionMetadata
        });
        showToast(
          `نجح اختبار التحديث الفعلي من الخادم إلى التطبيق (${updatedState.versionMetadata.dataVersion}) مع التحقق من التوقيع الرقمي ECDSA-P256-SHA256`
        );
      } else {
        showToast(status.message, 'info');
      }
    } catch (err) {
      showToast(
        err instanceof Error
          ? `فشل اختبار التحديث الحي: ${err.message}`
          : 'تعذر إكمال اختبار التحديث الحي من الخادم',
        'info'
      );
    }
  };

  const handleCreateManualBackup = async () => {
    const record = await createDataBackupSnapshot({
      trigger: 'manual'
    });
    setBackupHistory(loadBackupHistory());
    setLastBackupTime(`نقطة استعادة (${record.versionMetadata.dataVersion})`);
    showToast(
      `تم إنشاء نقطة استعادة موثقة ببصمة SHA-256 للإصدار ${record.versionMetadata.dataVersion}`
    );
  };

  const handleRestoreBackupById = async (backupId: string) => {
    const { result, state } = await restoreDataBackupById(backupId);
    if (!result.success) {
      showToast(
        `تعذر استرجاع النسخة الاحتياطية: ${result.errors[0] || 'فشل التحقق من السلامة'}`,
        'info'
      );
      return;
    }

    setTerms(state.terms);
    setSentences(state.sentences);
    setTopics(state.topics);
    setCustomAffixes(state.customAffixes);
    setCustomAbbreviations(state.customAbbreviations);
    setStudyStats(state.studyStats);
    setVocabularyPlan(
      syncWeeklyCycleForDate(state.vocabularyPlan ?? loadVocabularyPlan())
    );
    setVersionMetadata(state.versionMetadata);
    setOnlineUpdateStatus((prev) => ({
      ...prev,
      installedDataVersion: state.versionMetadata.dataVersion,
      message: `تم الاسترجاع الذري بنجاح إلى الإصدار ${state.versionMetadata.dataVersion}.`
    }));
    setLastBackupTime(`استرجاع ذري (${state.versionMetadata.dataVersion})`);
    showToast(
      `تم الاسترجاع الذري للإصدار ${result.restoredDataVersion} مع الحفاظ على المفضلة وتقدم الدراسة`
    );
  };

  const handleRollbackToPreviousVersion = async () => {
    const { result, state } = await rollbackToPreviousDataVersion();
    if (!result.success) {
      showToast(`تعذر التراجع للإصدار السابق: ${result.errors[0] || ''}`, 'info');
      return;
    }

    setTerms(state.terms);
    setSentences(state.sentences);
    setTopics(state.topics);
    setCustomAffixes(state.customAffixes);
    setCustomAbbreviations(state.customAbbreviations);
    setStudyStats(state.studyStats);
    setVocabularyPlan(
      syncWeeklyCycleForDate(state.vocabularyPlan ?? loadVocabularyPlan())
    );
    setVersionMetadata(state.versionMetadata);
    setOnlineUpdateStatus((prev) => ({
      ...prev,
      installedDataVersion: state.versionMetadata.dataVersion,
      message: `تم التراجع بنجاح إلى الإصدار السابق (${state.versionMetadata.dataVersion}).`
    }));
    setLastBackupTime(`تراجع للإصدار ${state.versionMetadata.dataVersion}`);
    showToast(
      `تم التراجع بنجاح من ${result.previousDataVersion} إلى ${result.restoredDataVersion} (بصمة SHA-256 موثقة)`
    );
  };

  const handleDeleteBackupById = (backupId: string) => {
    const next = deleteBackupRecord(backupId);
    setBackupHistory(next);
    showToast('تم حذف النسخة الاحتياطية من السجل المحلي', 'info');
  };

  const handleToggleSimulatedOffline = () => {
    setSimulatedOffline((prev) => {
      const next = !prev;
      if (next) {
        setOnlineUpdateStatus((st) => ({
          ...st,
          phase: 'offline',
          progressPercent: null,
          message:
            'تم تفعيل محاكاة انقطاع الشبكة (Offline Mode): البحث والمترجم السريري والنسخ الاحتياطي يعملون محلياً 100%.'
        }));
        showToast(
          'تم تفعيل وضع عدم الاتصال (Offline Mode): جميع المحركات المحلية تعمل بكفاءة 100%',
          'info'
        );
      } else {
        setOnlineUpdateStatus((st) => ({
          ...st,
          phase: 'idle',
          message: 'تمت استعادة الاتصال بالشبكة: جاهز لفحص التحديثات السحابية.'
        }));
        showToast('تمت استعادة وضع الاتصال بالشبكة (Online Mode)');
      }
      return next;
    });
  };

  // Deferred Safe IndexedDB Migration after initial paint to keep startup instantaneous
  useEffect(() => {
    const timer = window.setTimeout(() => {
      void runSafeIndexedDbMigration().then((report) => {
        if (report.migrated) {
          console.log('[IndexedDB] Safe migration completed:', report.counts);
        }
      });
    }, 2000);
    return () => window.clearTimeout(timer);
  }, []);

  // Sync terms and sentences into IndexedDB stores in background (skip initial mount + debounced)
  useEffect(() => {
    if (!persistenceMountedRef.current.idbTerms) {
      persistenceMountedRef.current.idbTerms = true;
      return;
    }
    const timer = window.setTimeout(() => {
      void putAllInStore(IDB_STORES.TERMS, terms);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [terms]);

  useEffect(() => {
    if (!persistenceMountedRef.current.idbSentences) {
      persistenceMountedRef.current.idbSentences = true;
      return;
    }
    const timer = window.setTimeout(() => {
      void putAllInStore(IDB_STORES.SENTENCES, sentences);
    }, 800);
    return () => window.clearTimeout(timer);
  }, [sentences]);

  // Sync simulatedOffline flag with Unified Cloud Library Sync Engine (NEVER auto-download remote data)
  useEffect(() => {
    setCloudSyncSimulatedOffline(simulatedOffline);
    if (!simulatedOffline) {
      void processCloudSyncQueue();
    }
  }, [simulatedOffline]);

  // Flush outgoing user upload queue on connectivity restoration (no automatic cloud data download)
  useEffect(() => {
    const flushUploadQueueIfOnline = () => {
      if (simulatedOffline) return;
      void processCloudSyncQueue();
    };

    if (typeof window !== 'undefined') {
      window.addEventListener('online', flushUploadQueueIfOnline);
    }

    const retryInterval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      if (simulatedOffline) return;
      void processCloudSyncQueue();
    }, 30 * 1000);

    return () => {
      if (typeof window !== 'undefined') {
        window.removeEventListener('online', flushUploadQueueIfOnline);
      }
      clearInterval(retryInterval);
    };
  }, [simulatedOffline]);

  const latestDataRef = useRef({
    terms,
    sentences,
    topics,
    studyStats,
    versionMetadata,
    simulatedOffline
  });

  useEffect(() => {
    latestDataRef.current = {
      terms,
      sentences,
      topics,
      studyStats,
      versionMetadata,
      simulatedOffline
    };
  }, [terms, sentences, topics, studyStats, versionMetadata, simulatedOffline]);

  // Periodic Telegram Auto-Backup Check (Runs on startup and every minute without resetting on every card review)
  useEffect(() => {
    const checkScheduledBackup = async () => {
      if (isTelegramBackupUploadInFlight()) return;
      const cfg = loadTelegramBackupConfig();
      const snapshot = latestDataRef.current;
      if (!snapshot.simulatedOffline && isTelegramScheduledBackupDue(cfg)) {
        const res = await sendBackupToTelegram(
          cfg,
          snapshot.terms,
          snapshot.sentences,
          snapshot.topics,
          `نسخ دوري تلقائي (${cfg.schedule})`,
          snapshot.studyStats,
          snapshot.versionMetadata
        );
        if (res.ok && res.summary) {
          const fresh = loadTelegramBackupConfig();
          setTelegramConfig((prev) => ({
            ...prev,
            ...fresh,
            botToken: fresh.botToken || prev.botToken || cfg.botToken,
            chatId: fresh.chatId || prev.chatId || cfg.chatId
          }));
          setLastImportedOrCopiedSummary(res.summary);
          setLastBackupTime('تلقائي إلى تليجرام');
        }
      }
    };
    const initTimer = setTimeout(() => {
      void checkScheduledBackup();
    }, 5000);
    const interval = setInterval(() => {
      if (typeof document !== 'undefined' && document.hidden) return;
      void checkScheduledBackup();
    }, 60 * 1000);
    return () => {
      clearTimeout(initTimer);
      clearInterval(interval);
    };
  }, [simulatedOffline]);

  const inferTelegramChangeAction = (reason: string): TelegramChangeAction => {
    if (reason.includes('حذف')) return 'delete';
    if (reason.includes('إضافة') || reason.includes('إنشاء') || reason.includes('جديد')) {
      return 'add';
    }
    if (reason.includes('استيراد') || reason.includes('دمج')) return 'import';
    return 'update';
  };

  const triggerTelegramAutoSync = (
    reason: string,
    overrides?: {
      terms?: DictionaryTerm[];
      sentences?: LinkedSentence[];
      topics?: TopicArticle[];
      studyStats?: StudyStats;
      versionMetadata?: VersionMetadata;
      action?: TelegramChangeAction;
      skipChangeNote?: boolean;
    }
  ) => {
    const cfg = loadTelegramBackupConfig();
    if (latestDataRef.current.simulatedOffline) return;
    if (!cfg.botToken.trim() || !cfg.chatId.trim()) return;

    // 1. Always publish debounced instant change notes when enabled (even in scheduled mode)
    if (cfg.sendInstantChangeNotes !== false && !overrides?.skipChangeNote) {
      scheduleDebouncedTelegramChangeNote({
        action: overrides?.action || inferTelegramChangeAction(reason),
        label: reason,
        getTerms: () => overrides?.terms ?? latestDataRef.current.terms,
        getSentences: () => overrides?.sentences ?? latestDataRef.current.sentences,
        getTopics: () => overrides?.topics ?? latestDataRef.current.topics,
        debounceMs: 2200
      });
    }

    // 2. Full backup upload on change ONLY when schedule is 'on_change' and mode isn't scheduled-only
    if (
      !cfg.enabled ||
      cfg.schedule !== 'on_change' ||
      cfg.backupMode === 'notes_and_scheduled_full'
    ) {
      return;
    }

    scheduleDebouncedTelegramAutoSync({
      getTerms: () => overrides?.terms ?? latestDataRef.current.terms,
      getSentences: () => overrides?.sentences ?? latestDataRef.current.sentences,
      getTopics: () => overrides?.topics ?? latestDataRef.current.topics,
      getStudyStats: () => overrides?.studyStats ?? latestDataRef.current.studyStats,
      getVersionMetadata: () => overrides?.versionMetadata ?? latestDataRef.current.versionMetadata,
      triggerReason: reason,
      debounceMs: 3500,
      onSyncCompleted: (res) => {
        if (res.ok && res.summary) {
          const fresh = loadTelegramBackupConfig();
          setTelegramConfig((prev) => ({
            ...prev,
            ...fresh,
            botToken: fresh.botToken || prev.botToken || cfg.botToken,
            chatId: fresh.chatId || prev.chatId || cfg.chatId
          }));
          setLastImportedOrCopiedSummary(res.summary);
          setLastBackupTime('مزامنة تلقائية لتليجرام');
        }
      }
    });
  };

  const ttsUtteranceRef = useRef<SpeechSynthesisUtterance | null>(null);
  const ttsTimeoutRef = useRef<number | null>(null);
  const ttsSpeakDelayRef = useRef<number | null>(null);
  const ttsKeepAliveRef = useRef<number | null>(null);
  const ttsVoicesRef = useRef<SpeechSynthesisVoice[]>([]);
  const speakingKeyRef = useRef<string | null>(null);

  useEffect(() => {
    speakingKeyRef.current = speakingKey;
  }, [speakingKey]);

  useEffect(() => {
    if (typeof window === 'undefined') return;

    const loadVoices = () => {
      try {
        if ('speechSynthesis' in window) {
          const available = window.speechSynthesis.getVoices();
          if (available && available.length > 0) {
            ttsVoicesRef.current = available;
          }
        }
      } catch {
        // ignore
      }
    };

    loadVoices();
    const synth = 'speechSynthesis' in window ? window.speechSynthesis : null;
    if (synth) {
      if (typeof synth.addEventListener === 'function') {
        synth.addEventListener('voiceschanged', loadVoices);
      } else {
        synth.onvoiceschanged = loadVoices;
      }
    }

    const handleNativeTtsEnd = (event: Event) => {
      const custom = event as CustomEvent<{ key?: string }>;
      const endedKey = custom?.detail?.key;
      if (ttsTimeoutRef.current !== null) {
        window.clearTimeout(ttsTimeoutRef.current);
        ttsTimeoutRef.current = null;
      }
      setSpeakingKey((current) => {
        if (!endedKey || current === endedKey) return null;
        return current;
      });
    };

    window.addEventListener('umed-native-tts-end', handleNativeTtsEnd);

    return () => {
      window.removeEventListener('umed-native-tts-end', handleNativeTtsEnd);
      if (synth) {
        if (typeof synth.removeEventListener === 'function') {
          synth.removeEventListener('voiceschanged', loadVoices);
        } else if (synth.onvoiceschanged === loadVoices) {
          synth.onvoiceschanged = null;
        }
        try {
          synth.cancel();
        } catch {
          // ignore
        }
      }
      if (ttsTimeoutRef.current !== null) window.clearTimeout(ttsTimeoutRef.current);
      if (ttsSpeakDelayRef.current !== null) window.clearTimeout(ttsSpeakDelayRef.current);
      if (ttsKeepAliveRef.current !== null) window.clearInterval(ttsKeepAliveRef.current);
    };
  }, []);

  const stopActiveTTS = () => {
    if (ttsTimeoutRef.current !== null) {
      window.clearTimeout(ttsTimeoutRef.current);
      ttsTimeoutRef.current = null;
    }
    if (ttsSpeakDelayRef.current !== null) {
      window.clearTimeout(ttsSpeakDelayRef.current);
      ttsSpeakDelayRef.current = null;
    }
    if (ttsKeepAliveRef.current !== null) {
      window.clearInterval(ttsKeepAliveRef.current);
      ttsKeepAliveRef.current = null;
    }
    ttsUtteranceRef.current = null;
    try {
      const nativeBridge = (
        window as unknown as {
          UMEDAndroidBridge?: { stopSpeaking?: () => void };
          UMEDNativeDownloader?: { stopSpeaking?: () => void };
        }
      ).UMEDAndroidBridge || (
        window as unknown as {
          UMEDNativeDownloader?: { stopSpeaking?: () => void };
        }
      ).UMEDNativeDownloader;
      nativeBridge?.stopSpeaking?.();
    } catch {
      // ignore
    }
    try {
      if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
        window.speechSynthesis.cancel();
      }
    } catch {
      // ignore
    }
    setSpeakingKey(null);
  };

  const triggerTTS = (text: string, key: string, lang?: string) => {
    const cleanText = (text || '').replace(/\s+/g, ' ').trim();
    if (!cleanText || typeof window === 'undefined') {
      setSpeakingKey(null);
      return;
    }

    // Tap the currently speaking button again to stop playback
    if (speakingKeyRef.current === key) {
      stopActiveTTS();
      return;
    }

    // Resolve language automatically when not explicitly specified
    const arabicChars = (cleanText.match(/[\u0600-\u06FF]/g) || []).length;
    const latinChars = (cleanText.match(/[A-Za-z]/g) || []).length;
    const resolvedLang = lang || (arabicChars > latinChars ? 'ar-SA' : 'en-US');

    // Clear pending timers from any prior utterance
    if (ttsTimeoutRef.current !== null) {
      window.clearTimeout(ttsTimeoutRef.current);
      ttsTimeoutRef.current = null;
    }
    if (ttsSpeakDelayRef.current !== null) {
      window.clearTimeout(ttsSpeakDelayRef.current);
      ttsSpeakDelayRef.current = null;
    }
    if (ttsKeepAliveRef.current !== null) {
      window.clearInterval(ttsKeepAliveRef.current);
      ttsKeepAliveRef.current = null;
    }

    const maxDurationMs = Math.max(8000, Math.min(60000, cleanText.length * 180));

    // 1. Native Android TTS bridge (guaranteed reliable audio on Android APK WebView)
    const win = window as unknown as {
      UMEDAndroidBridge?: {
        speakText?: (t: string, l: string, k: string) => string;
        stopSpeaking?: () => void;
      };
      UMEDNativeDownloader?: {
        speakText?: (t: string, l: string, k: string) => string;
        stopSpeaking?: () => void;
      };
    };
    const nativeBridge = win.UMEDAndroidBridge || win.UMEDNativeDownloader;
    if (nativeBridge && typeof nativeBridge.speakText === 'function') {
      try {
        const rawRes = nativeBridge.speakText(cleanText, resolvedLang, key);
        const parsed = rawRes ? JSON.parse(rawRes) : { ok: false };
        if (parsed?.ok) {
          setSpeakingKey(key);
          ttsTimeoutRef.current = window.setTimeout(() => {
            setSpeakingKey((current) => (current === key ? null : current));
            ttsTimeoutRef.current = null;
          }, maxDurationMs);
          return;
        }
        setSpeakingKey(null);
        showToast(
          parsed?.error ||
            'تعذر تشغيل محرك النطق الصوتي على الجهاز. تأكد من تفعيل Google Text-to-Speech في إعدادات الهاتف.'
        );
        return;
      } catch {
        setSpeakingKey(null);
        showToast('تعذر الاتصال بمحرك النطق الصوتي في الجهاز. حاول مرة أخرى.');
        return;
      }
    }

    // 2. Web Speech API (Chrome / Edge / Safari / Firefox / Mobile Browsers)
    if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
      setSpeakingKey(null);
      showToast('ميزة القراءة الصوتية غير مدعومة في هذا المتصفح.');
      return;
    }

    const synth = window.speechSynthesis;
    try {
      const wasBusy = synth.speaking || synth.pending;

      const utterance = new SpeechSynthesisUtterance(cleanText);
      utterance.lang = resolvedLang;
      utterance.rate = 0.94;
      utterance.pitch = 1;
      utterance.volume = 1;

      const loadedVoices = synth.getVoices();
      const voices = loadedVoices.length > 0 ? loadedVoices : ttsVoicesRef.current;
      if (loadedVoices.length > 0) {
        ttsVoicesRef.current = loadedVoices;
      }

      const normalizedLang = resolvedLang.toLowerCase();
      const baseLang = normalizedLang.split('-')[0];
      const preferredVoice =
        voices.find((v) => v.lang.toLowerCase() === normalizedLang && v.localService) ||
        voices.find((v) => v.lang.toLowerCase() === normalizedLang) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(baseLang) && v.localService) ||
        voices.find((v) => v.lang.toLowerCase().startsWith(baseLang));
      if (preferredVoice) {
        utterance.voice = preferredVoice;
      }

      let finished = false;
      const finish = () => {
        if (finished) return;
        finished = true;
        if (ttsTimeoutRef.current !== null) {
          window.clearTimeout(ttsTimeoutRef.current);
          ttsTimeoutRef.current = null;
        }
        if (ttsKeepAliveRef.current !== null) {
          window.clearInterval(ttsKeepAliveRef.current);
          ttsKeepAliveRef.current = null;
        }
        if (ttsUtteranceRef.current === utterance) {
          ttsUtteranceRef.current = null;
        }
        setSpeakingKey((current) => (current === key ? null : current));
      };

      utterance.onstart = () => {
        setSpeakingKey(key);
      };
      utterance.onend = finish;
      utterance.onerror = (event) => {
        finish();
        if (event.error !== 'canceled' && event.error !== 'interrupted') {
          showToast('تعذر تشغيل النطق الصوتي. تأكد من عدم كتم الصوت وتوفر محرك النطق في جهازك.');
        }
      };

      // Retain strong reference to prevent browser garbage collection mid-speech
      ttsUtteranceRef.current = utterance;
      setSpeakingKey(key);

      const startSpeaking = () => {
        try {
          if (synth.paused) {
            synth.resume();
          }
          synth.speak(utterance);
          // Workaround for Chromium stalling long utterances after ~15s
          if (cleanText.length > 90) {
            ttsKeepAliveRef.current = window.setInterval(() => {
              if (!synth.speaking) {
                if (ttsKeepAliveRef.current !== null) {
                  window.clearInterval(ttsKeepAliveRef.current);
                  ttsKeepAliveRef.current = null;
                }
                return;
              }
              try {
                synth.pause();
                synth.resume();
              } catch {
                // ignore
              }
            }, 10000);
          }
        } catch {
          finish();
          showToast('تعذر تشغيل القراءة الصوتية.');
        }
      };

      if (wasBusy) {
        // Avoid Chromium bug where calling cancel() and speak() synchronously in the same tick silently drops the new utterance
        synth.cancel();
        ttsSpeakDelayRef.current = window.setTimeout(() => {
          ttsSpeakDelayRef.current = null;
          startSpeaking();
        }, 60);
      } else {
        startSpeaking();
      }

      ttsTimeoutRef.current = window.setTimeout(finish, maxDurationMs);
    } catch {
      setSpeakingKey(null);
      showToast('تعذر الوصول إلى خدمة القراءة الصوتية في المتصفح الحالي.');
    }
  };

  const copyToClipboard = (text: string, key: string, label = 'تم النسخ إلى الحافظة') => {
    ignoreCopiedTextRef.current = (text || '').trim();
    try {
      if (navigator.clipboard && navigator.clipboard.writeText) {
        navigator.clipboard.writeText(text);
      } else {
        const area = document.createElement('textarea');
        area.value = text;
        document.body.appendChild(area);
        area.select();
        document.execCommand('copy');
        document.body.removeChild(area);
      }
    } catch {
      // Fallback
    }
    setCopiedId(key);
    showToast(label, 'info');
    setTimeout(() => {
      setCopiedId((prev) => (prev === key ? null : prev));
    }, 1800);
  };

  // Multi-strategy fast lookup for copied words/phrases (exact, Arabic reverse, synonyms, medical plurals/inflections, abbreviations, and short phrase n-grams)
  const findCopiedDictionaryMatch = useCallback(
    (rawInput: string) => {
      const trimmed = (rawInput || '').trim();
      if (!trimmed || trimmed.length > 180 || /^https?:\/\//i.test(trimmed)) return null;

      const cleanLookupKey = (val: string) =>
        (val || '')
          .replace(/[\u200B-\u200F\uFEFF]/g, '')
          .replace(/[\u0640\u064B-\u065F\u0670]/g, '')
          .toLowerCase()
          .replace(/[أإآٱ]/g, 'ا')
          .replace(/ة/g, 'ه')
          .replace(/ى/g, 'ي')
          .replace(/^[^\p{L}\p{N}]+/gu, '')
          .replace(/[^\p{L}\p{N}]+$/gu, '')
          .replace(/\s+/g, ' ')
          .trim();

      const buildVariants = (norm: string): string[] => {
        const list = [norm];
        for (const pref of ['وال', 'بال', 'كال', 'فال', 'ال', 'لل']) {
          if (norm.startsWith(pref) && norm.length - pref.length >= 2) {
            list.push(norm.slice(pref.length));
          }
        }
        if (norm.length >= 4) {
          if (norm.endsWith('ies') && norm.length > 4) list.push(`${norm.slice(0, -3)}y`);
          if (norm.endsWith('ae') && norm.length > 4) list.push(`${norm.slice(0, -2)}a`);
          if (norm.endsWith('ices') && norm.length > 5) {
            list.push(`${norm.slice(0, -4)}ix`, `${norm.slice(0, -4)}ex`);
          }
          if (norm.endsWith('itides') && norm.length > 7) list.push(`${norm.slice(0, -6)}itis`);
          if (norm.endsWith('ata') && norm.length > 5) list.push(`${norm.slice(0, -3)}a`);
          if (norm.endsWith('i') && norm.length > 4) list.push(`${norm.slice(0, -1)}us`);
          if (norm.endsWith('a') && norm.length > 4) {
            list.push(`${norm.slice(0, -1)}um`, `${norm.slice(0, -1)}on`);
          }
          if (norm.endsWith('es') && norm.length > 4) {
            list.push(norm.slice(0, -2), norm.slice(0, -1));
          }
          if (
            norm.endsWith('s') &&
            !norm.endsWith('ss') &&
            !norm.endsWith('is') &&
            !norm.endsWith('us')
          ) {
            list.push(norm.slice(0, -1));
          }
          if (norm.endsWith('ed') && norm.length > 4) {
            list.push(norm.slice(0, -2), norm.slice(0, -1));
          }
          if (norm.endsWith('ing') && norm.length > 5) {
            list.push(norm.slice(0, -3), `${norm.slice(0, -3)}e`);
          }
        }
        return list;
      };

      const lookupMap = new Map<
        string,
        {
          id?: string;
          term: string;
          translation: string;
          phonetic?: string;
          pos?: string;
          category?: string;
          definitionAr?: string;
          definitionEn?: string;
          exampleEn?: string;
          exampleAr?: string;
        }
      >();

      for (const t of terms) {
        const cardObj = {
          id: t.id,
          term: t.term,
          translation: t.translation,
          phonetic: t.phonetic,
          pos: t.pos,
          category: t.category,
          definitionAr: t.definitionAr,
          definitionEn: t.definitionEn,
          exampleEn: t.examples?.[0]?.en,
          exampleAr: t.examples?.[0]?.ar
        };
        const keys = [
          t.term,
          t.termNormalized,
          t.umdCode || '',
          t.translation,
          ...(t.translation ? t.translation.split(/[/،,;|-]/) : []),
          ...(t.relations?.synonyms || [])
        ];
        for (const k of keys) {
          const nk = cleanLookupKey(k);
          if (nk && !lookupMap.has(nk)) {
            lookupMap.set(nk, cardObj);
          }
        }
      }

      for (const a of customAbbreviations) {
        if (!a || !a.abbr) continue;
        const expEn = a.defaultExpansionEn || a.candidates?.[0]?.expansionEn || '';
        const transAr = a.defaultTranslationAr || a.candidates?.[0]?.translationAr || a.abbr;
        const cardObj = {
          term: a.abbr,
          translation: transAr,
          phonetic: expEn,
          pos: 'Abbr',
          category: a.category || 'Medical',
          definitionAr: `${transAr}${expEn ? ` (${expEn})` : ''}`,
          definitionEn: expEn
        };
        for (const k of [
          a.abbr,
          expEn,
          transAr,
          ...(a.candidates || []).flatMap((c) => [c.expansionEn, c.translationAr])
        ]) {
          const nk = cleanLookupKey(k);
          if (nk && !lookupMap.has(nk)) {
            lookupMap.set(nk, cardObj);
          }
        }
      }

      const tryMatchSingle = (candidateRaw: string) => {
        const norm = cleanLookupKey(candidateRaw);
        if (!norm) return null;
        for (const variant of buildVariants(norm)) {
          const hit = lookupMap.get(variant);
          if (hit) {
            return { ...hit, matchedInput: candidateRaw.trim() };
          }
        }
        return null;
      };

      const direct = tryMatchSingle(trimmed);
      if (direct) return direct;

      // Parenthetical or dash-separated segments
      const segments = trimmed.split(/[()[\]/،,;|–—:-]/);
      if (segments.length > 1) {
        for (const seg of segments) {
          if (cleanLookupKey(seg).length >= 2) {
            const segHit = tryMatchSingle(seg);
            if (segHit) return segHit;
          }
        }
      }

      // Short phrase n-gram scan (2 to 10 words)
      const words = cleanLookupKey(trimmed).split(/\s+/);
      if (words.length >= 2 && words.length <= 10) {
        const maxN = Math.min(4, words.length);
        for (let n = maxN; n >= 1; n -= 1) {
          for (let start = 0; start <= words.length - n; start += 1) {
            const sub = words.slice(start, start + n).join(' ');
            if (n === 1 && sub.length < 3) continue;
            const ngramHit = tryMatchSingle(sub);
            if (ngramHit) return ngramHit;
          }
        }
      }

      return null;
    },
    [terms, customAbbreviations]
  );

  const showFloatingCopiedTranslationCard = useCallback(
    (cardData: NonNullable<typeof floatingCopiedCard>) => {
      setFloatingCopiedCard(cardData);
      if (floatingCardTimerRef.current !== null) {
        window.clearTimeout(floatingCardTimerRef.current);
      }
      floatingCardTimerRef.current = window.setTimeout(() => {
        setFloatingCopiedCard(null);
        floatingCardTimerRef.current = null;
      }, 9500);
    },
    []
  );

  // Global copy event listener: immediately shows the floating translation card when a copied word is found in the dictionary
  useEffect(() => {
    if (!webCopyLookupEnabled) return;
    const handleGlobalCopy = () => {
      window.setTimeout(() => {
        try {
          const selected = window.getSelection()?.toString()?.trim() || '';
          if (!selected || selected === ignoreCopiedTextRef.current) return;
          const match = findCopiedDictionaryMatch(selected);
          if (match) {
            showFloatingCopiedTranslationCard(match);
          }
        } catch {
          // ignore
        }
      }, 30);
    };
    document.addEventListener('copy', handleGlobalCopy);
    return () => document.removeEventListener('copy', handleGlobalCopy);
  }, [webCopyLookupEnabled, findCopiedDictionaryMatch, showFloatingCopiedTranslationCard]);

  // Open Contextual Full Term Sheet & Record in Recent Searches
  const openTermDetail = (termId: string) => {
    setSelectedDesktopTermId(termId);
    setDetailTermId(termId);
    setDetailHistory((prev) => [...prev, termId]);
    setPreviewTerm(null);
    setRecentTermIds((prev) => {
      const next = [termId, ...prev.filter((id) => id !== termId)].slice(0, 15);
      try {
        window.localStorage.setItem('umed2_recent_searched_terms_v1', JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleRemoveRecentTerm = (termId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setRecentTermIds((prev) => {
      const next = prev.filter((id) => id !== termId);
      try {
        window.localStorage.setItem('umed2_recent_searched_terms_v1', JSON.stringify(next));
      } catch {
        // ignore storage error
      }
      return next;
    });
  };

  const handleClearRecentTerms = () => {
    setRecentTermIds([]);
    try {
      window.localStorage.setItem('umed2_recent_searched_terms_v1', JSON.stringify([]));
    } catch {
      // ignore storage error
    }
    showToast('تم مسح سجل المصطلحات المبحوث عنها مؤخراً', 'info');
  };

  const handleBackInDetailSheet = () => {
    if (detailHistory.length > 1) {
      const nextHistory = detailHistory.slice(0, -1);
      setDetailHistory(nextHistory);
      setDetailTermId(nextHistory[nextHistory.length - 1]);
    } else {
      setDetailTermId(null);
      setDetailHistory([]);
    }
  };

  const closeDetailSheet = () => {
    setDetailTermId(null);
    setDetailHistory([]);
  };

  const toggleFavoriteTerm = (termId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTerms((prev) => {
      const next = prev.map((item) => {
        if (item.id === termId) {
          const nextFav = !item.favorite;
          showToast(
            nextFav
              ? `تم حفظ "${item.term}" في المفضلة`
              : `تمت إزالة "${item.term}" من المفضلة`,
            'info'
          );
          return { ...item, favorite: nextFav };
        }
        return item;
      });
      triggerTelegramAutoSync('تحديث المفضلة (مصطلح)', { terms: next });
      return next;
    });
  };

  const toggleFavoriteSentence = (sentenceId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSentences((prev) => {
      const next = prev.map((s) => {
        if (s.id === sentenceId) {
          const nextFav = !s.favorite;
          showToast(
            nextFav
              ? 'تم حفظ الجملة السياقية في المفضلة والمراجعة'
              : 'تمت إزالة الجملة السياقية من المفضلة',
            'info'
          );
          return { ...s, favorite: nextFav };
        }
        return s;
      });
      triggerTelegramAutoSync('تحديث المفضلة (جملة)', { sentences: next });
      return next;
    });
  };

  const handleUpdateVocabularyPlan = (
    updater:
      | Partial<VocabularyStudyPlanState>
      | ((prev: VocabularyStudyPlanState) => VocabularyStudyPlanState)
  ) => {
    setVocabularyPlan((prev) => {
      const base = syncWeeklyCycleForDate(prev);
      const nextRaw =
        typeof updater === 'function'
          ? updater(base)
          : {
              ...base,
              ...updater,
              categoryWeights: updater.categoryWeights
                ? { ...base.categoryWeights, ...updater.categoryWeights }
                : base.categoryWeights,
              updatedAt: new Date().toISOString()
            };
      return syncWeeklyCycleForDate(normalizeVocabularyPlanState(nextRaw));
    });
  };

  const handleToggleAlreadyKnownTerm = (termId: string, explicitValue?: boolean) => {
    const existing =
      terms.find((t) => t.id === termId) ||
      latestDataRef.current.terms.find((t) => t.id === termId);
    if (!existing) return;
    const nextVal =
      typeof explicitValue === 'boolean' ? explicitValue : !Boolean(existing.alreadyKnown);
    const updatedTerm: DictionaryTerm = {
      ...existing,
      alreadyKnown: nextVal
    };
    setTerms((prev) => prev.map((item) => (item.id === termId ? updatedTerm : item)));
    void enqueueEntitiesForCloudSync({
      terms: [updatedTerm],
      triggerImmediateSync: !latestDataRef.current.simulatedOffline
    });
    triggerTelegramAutoSync('تحديث حالة معرفة المصطلح', {
      terms: terms.map((item) => (item.id === termId ? updatedTerm : item)),
      skipChangeNote: true
    });
    showToast(
      nextVal
        ? `Marked "${existing.term}" as already known`
        : `Returned "${existing.term}" to new learning queue`,
      'info'
    );
  };

  const handleSaveTopic = (topic: TopicArticle, isEdit: boolean) => {
    if (isEdit) {
      const previousTopic = topics.find((t) => t.id === topic.id);
      if (previousTopic) {
        const nextMediaKeys = new Set<string>();
        for (const sec of topic.sections) {
          for (const blk of sec.contentBlocks || []) {
            if (blk.mediaIdbKey) nextMediaKeys.add(blk.mediaIdbKey);
          }
        }
        const removedKeys: string[] = [];
        for (const sec of previousTopic.sections) {
          for (const blk of sec.contentBlocks || []) {
            if (blk.mediaIdbKey && !nextMediaKeys.has(blk.mediaIdbKey)) {
              removedKeys.push(blk.mediaIdbKey);
            }
          }
        }
        if (removedKeys.length > 0) {
          void deleteLocalMediaRecordsByKeys(removedKeys);
        }
      }
    }

    const nextTopicsSnapshot = isEdit
      ? topics.map((t) => (t.id === topic.id ? topic : t))
      : [topic, ...topics];

    setTopics(nextTopicsSnapshot);
    void enqueueEntitiesForCloudSync({ topics: [topic] });
    triggerTelegramAutoSync(
      isEdit ? `تعديل موضوع: ${topic.title}` : `إضافة موضوع: ${topic.title}`,
      { topics: nextTopicsSnapshot }
    );
    showToast(
      isEdit
        ? `تم حفظ التعديلات على الموضوع "${topic.title}"`
        : `تم نشر الموضوع الجديد "${topic.title}" بنجاح`
    );
  };

  const handleDeleteTopic = (topicId: string) => {
    const target = topics.find((t) => t.id === topicId);
    if (target) {
      const keysToDelete: string[] = [];
      for (const sec of target.sections) {
        for (const blk of sec.contentBlocks || []) {
          if (blk.mediaIdbKey) {
            keysToDelete.push(blk.mediaIdbKey);
          }
        }
      }
      if (keysToDelete.length > 0) {
        void deleteLocalMediaRecordsByKeys(keysToDelete);
      }
      void deleteLocalMediaRecordsByTopicId(topicId);
    }
    const nextTopicsSnapshot = topics.filter((t) => t.id !== topicId);
    setTopics(nextTopicsSnapshot);
    if (target) {
      triggerTelegramAutoSync(`حذف موضوع: ${target.title}`, { topics: nextTopicsSnapshot });
      showToast(`تم حذف الموضوع "${target.title}" ووسائطه المحلية`);
    }
  };

  const toggleFavoriteTopic = (topicId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setTopics((prev) => {
      const next = prev.map((tp) => {
        if (tp.id === topicId) {
          const nextFav = !tp.favorite;
          showToast(
            nextFav
              ? `تم حفظ الموضوع "${tp.title}" في المفضلة`
              : `تمت إزالة الموضوع من المفضلة`,
            'info'
          );
          return { ...tp, favorite: nextFav };
        }
        return tp;
      });
      triggerTelegramAutoSync('تحديث المفضلة (موضوع)', { topics: next });
      return next;
    });
  };

  const categoryCounts = useMemo(() => {
    const counts: Record<string, number> = {
      All: terms.length,
      Medical: 0,
      General: 0,
      Academic: 0,
      Scientific: 0
    };
    terms.forEach((term) => {
      const category = resolveTermVocabCategory(term);
      counts[category] += 1;
    });
    return counts;
  }, [terms]);

  // Active term for the contextual detail modal or desktop side inspector
  const activeDetailTerm = useMemo(
    () => terms.find((t) => t.id === (detailTermId || selectedDesktopTermId)) || terms[0],
    [terms, detailTermId, selectedDesktopTermId]
  );

  const termOfDay = useMemo(
    () => terms.find((t) => t.id === termOfDayId) || terms[0],
    [terms, termOfDayId]
  );

  const shuffleTermOfDay = () => {
    if (!termOfDay) return;
    const specializedPool = terms.filter(
      (t) => t.id !== termOfDay.id && isLinkableSpecializedTerm(t)
    );
    const pool =
      specializedPool.length > 0
        ? specializedPool
        : terms.filter((t) => t.id !== termOfDay.id);
    if (pool.length > 0) {
      const randomPick = pool[Math.floor(Math.random() * pool.length)];
      setTermOfDayId(randomPick.id);
    }
  };

  const termLookupIndex = useMemo(() => {
    const exactMap = new Map<string, DictionaryTerm & { aliasName?: string }>();
    const multiWordFirstWords = new Set<string>();
    const byId = new Map<string, DictionaryTerm>();

    for (let i = 0; i < terms.length; i += 1) {
      const t = terms[i];
      byId.set(t.id, t);
      if (!isLinkableSpecializedTerm(t)) continue;
      const lower = (t.term || '').trim().toLowerCase();
      if (lower.length < 4) continue;
      exactMap.set(lower, t);
      const firstSpace = lower.indexOf(' ');
      if (firstSpace > 0) {
        multiWordFirstWords.add(lower.slice(0, firstSpace));
      }
    }

    Object.entries(EXTRA_LINKABLE_ALIASES).forEach(([alias, targetId]) => {
      const found = byId.get(targetId);
      if (found && isLinkableSpecializedTerm(found)) {
        const lower = alias.trim().toLowerCase();
        if (lower.length < 4) return;
        exactMap.set(lower, {
          ...found,
          aliasName: alias
        });
        const firstSpace = lower.indexOf(' ');
        if (firstSpace > 0) {
          multiWordFirstWords.add(lower.slice(0, firstSpace));
        }
      }
    });

    return { exactMap, multiWordFirstWords };
  }, [terms]);

  const renderAutoLinkedText = (text: string, currentTermId?: string) => {
    const { exactMap, multiWordFirstWords } = termLookupIndex;
    if (!text || exactMap.size === 0) return text;

    const tokens = text.match(/[A-Za-z][A-Za-z0-9'-]*|\s+|[^A-Za-z\s]+/g);
    if (!tokens || tokens.length === 0) return text;

    const nodes: React.ReactNode[] = [];
    let plainBuffer = '';
    let keyCounter = 0;

    const flushPlain = () => {
      if (plainBuffer) {
        nodes.push(<span key={`p-${keyCounter++}`}>{plainBuffer}</span>);
        plainBuffer = '';
      }
    };

    for (let i = 0; i < tokens.length; i += 1) {
      const tok = tokens[i];
      const firstCode = tok.charCodeAt(0);
      const isAsciiWord =
        (firstCode >= 65 && firstCode <= 90) || (firstCode >= 97 && firstCode <= 122);

      if (isAsciiWord) {
        const lower = tok.toLowerCase();
        let matched: (DictionaryTerm & { aliasName?: string }) | undefined;
        let matchedText = tok;
        let advance = 0;

        if (multiWordFirstWords.has(lower)) {
          if (
            i + 4 < tokens.length &&
            /^\s+$/.test(tokens[i + 1]) &&
            /^[A-Za-z]/.test(tokens[i + 2]) &&
            /^\s+$/.test(tokens[i + 3]) &&
            /^[A-Za-z]/.test(tokens[i + 4])
          ) {
            const phrase3 = `${lower} ${tokens[i + 2].toLowerCase()} ${tokens[i + 4].toLowerCase()}`;
            const hit3 = exactMap.get(phrase3);
            if (hit3 && hit3.id !== currentTermId) {
              matched = hit3;
              matchedText = `${tok}${tokens[i + 1]}${tokens[i + 2]}${tokens[i + 3]}${tokens[i + 4]}`;
              advance = 4;
            }
          }
          if (
            !matched &&
            i + 2 < tokens.length &&
            /^\s+$/.test(tokens[i + 1]) &&
            /^[A-Za-z]/.test(tokens[i + 2])
          ) {
            const phrase2 = `${lower} ${tokens[i + 2].toLowerCase()}`;
            const hit2 = exactMap.get(phrase2);
            if (hit2 && hit2.id !== currentTermId) {
              matched = hit2;
              matchedText = `${tok}${tokens[i + 1]}${tokens[i + 2]}`;
              advance = 2;
            }
          }
        }

        if (!matched && lower.length >= 4) {
          const hit1 = exactMap.get(lower);
          if (hit1 && hit1.id !== currentTermId) {
            matched = hit1;
          }
        }

        if (matched) {
          flushPlain();
          const targetMatch = matched;
          nodes.push(
            <span
              key={`l-${keyCounter++}`}
              role="button"
              tabIndex={0}
              onClick={(e) => {
                e.stopPropagation();
                setPreviewTerm(targetMatch);
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' || e.key === ' ') {
                  e.stopPropagation();
                  setPreviewTerm(targetMatch);
                }
              }}
              className="inline text-emerald-600 dark:text-emerald-400 underline decoration-dotted decoration-emerald-500/70 underline-offset-4 hover:text-emerald-500 transition-colors cursor-pointer"
            >
              {matchedText}
            </span>
          );
          i += advance;
          continue;
        }
      }

      plainBuffer += tok;
    }

    flushPlain();
    return nodes;
  };

  // On-demand single-term Concordance & Co-occurrence lookup (0ms startup cost!)
  const activeTermConcordanceData = useMemo(() => {
    if (!detailTermId || !activeDetailTerm) {
      return { occurrences: [], suggestedRelations: [] };
    }
    return computeTermConcordanceAndRelations(activeDetailTerm, terms, sentences);
  }, [detailTermId, activeDetailTerm, terms, sentences]);

  const concordanceMatches = useMemo(() => {
    if (!detailTermId || !activeDetailTerm) return [];
    const directExampleSet = new Set(
      (Array.isArray(activeDetailTerm.examples) ? activeDetailTerm.examples : []).map((e) =>
        e.en.trim().toLowerCase()
      )
    );

    return activeTermConcordanceData.occurrences
      .filter((occ) => !directExampleSet.has(occ.en.trim().toLowerCase()))
      .map((occ) => ({
        sourceTermId: occ.sourceTermId || activeDetailTerm.id,
        sourceTerm: occ.sourceLabel,
        sourceTranslation: occ.specialty || 'سياق مترابط',
        en: occ.en,
        ar: occ.ar
      }));
  }, [detailTermId, activeTermConcordanceData, activeDetailTerm]);

  const activeTermSuggestedRelations = useMemo(() => {
    if (!detailTermId || !activeDetailTerm) return [];
    const existingSet = new Set(
      [
        ...(activeDetailTerm.relations.synonyms || []),
        ...(activeDetailTerm.relations.broader || []),
        ...(activeDetailTerm.relations.related || [])
      ].map((r) => r.toLowerCase())
    );
    return activeTermConcordanceData.suggestedRelations.filter(
      (s) => !existingSet.has(s.relatedTerm.toLowerCase())
    );
  }, [detailTermId, activeTermConcordanceData, activeDetailTerm]);

  const handleGraphChipClick = (label: string) => {
    const direct = terms.find((t) => t.term.toLowerCase() === label.toLowerCase());
    if (direct) {
      openTermDetail(direct.id);
      return;
    }
    const aliasTargetId = EXTRA_LINKABLE_ALIASES[label];
    if (aliasTargetId) {
      const target = terms.find((t) => t.id === aliasTargetId);
      if (target) {
        openTermDetail(target.id);
        return;
      }
    }
    closeDetailSheet();
    setSearchQuery(label);
    setSelectedCategory('All');
    setSearchScope('all');
    setActiveTab('home');
  };

  const handleUpdateTerm = (updatedTerm: DictionaryTerm) => {
    setTerms((prevTerms) => {
      const replaced = prevTerms.map((item) =>
        item.id === updatedTerm.id ? updatedTerm : item
      );
      const nextTerms = autoEnrichTermRelations(updatedTerm, replaced);
      const syncedSentences = syncTermExamplesToSentences(nextTerms, sentences);
      setSentences(syncedSentences);
      triggerTelegramAutoSync(`تعديل مصطلح: ${updatedTerm.term}`, {
        terms: nextTerms,
        sentences: syncedSentences
      });
      return nextTerms;
    });
    void enqueueEntitiesForCloudSync({ terms: [updatedTerm] });
  };

  const handleDeleteTerm = (termId: string) => {
    const deleted = terms.find((t) => t.id === termId);
    setTerms((prev) => {
      const remaining = prev.filter((t) => t.id !== termId);
      if (selectedDesktopTermId === termId && remaining[0]) {
        setSelectedDesktopTermId(remaining[0].id);
      }
      if (deleted) {
        triggerTelegramAutoSync(`حذف مصطلح: ${deleted.term}`, { terms: remaining });
      }
      return remaining;
    });
    closeDetailSheet();
    if (deleted) {
      showToast(`تم حذف المصطلح "${deleted.term}" من قاعدة البيانات`);
    }
  };

  const handleAddSentenceToTerm = (termId: string, example: TermExample) => {
    let updatedTargetTerm: DictionaryTerm | null = null;
    setTerms((prevTerms) => {
      let targetTerm: DictionaryTerm | null = null;
      const replaced = prevTerms.map((t) => {
        if (t.id === termId) {
          targetTerm = {
            ...t,
            examples: [example, ...t.examples]
          };
          updatedTargetTerm = targetTerm;
          return targetTerm;
        }
        return t;
      });
      const nextTerms = targetTerm
        ? autoEnrichTermRelations(targetTerm, replaced)
        : replaced;
      const synced = syncTermExamplesToSentences(nextTerms, sentences);
      setSentences(synced);
      triggerTelegramAutoSync('إضافة جملة سياقية', { terms: nextTerms, sentences: synced });
      return nextTerms;
    });
    if (updatedTargetTerm) {
      void enqueueEntitiesForCloudSync({ terms: [updatedTargetTerm] });
    }
    showToast('تمت إضافة الجملة السياقية للمصطلح وربطها بقاعدة الجمل');
  };

  const handleSaveManualTerm = (
    newTerm: DictionaryTerm,
    newLinkedSentences: LinkedSentence[]
  ) => {
    let savedTargetTerm: DictionaryTerm = newTerm;
    setTerms((prevTerms) => {
      const rawNextTerms = [...prevTerms];
      const termIndex = createTermLookupIndex(rawNextTerms);
      const resolution = resolveIncomingTermMatch(termIndex, rawNextTerms, newTerm);
      let targetTerm: DictionaryTerm;
      if (resolution.matchIndex !== -1) {
        const existing = rawNextTerms[resolution.matchIndex];
        targetTerm = mergeMatchedTermRecord(existing, newTerm, 'merge', {
          preferIncomingContent: true
        });
        rawNextTerms[resolution.matchIndex] = targetTerm;
      } else {
        targetTerm = {
          ...newTerm,
          id: resolution.safeId,
          termNormalized: resolution.normKey || normalizeMedicalTermKey(newTerm.term)
        };
        rawNextTerms.unshift(targetTerm);
      }
      savedTargetTerm = targetTerm;
      const nextTerms = autoEnrichTermRelations(targetTerm, rawNextTerms);
      const combinedSentences = [...newLinkedSentences, ...sentences];
      const synced = syncTermExamplesToSentences(nextTerms, combinedSentences);
      setSentences(synced);
      triggerTelegramAutoSync(`حفظ مصطلح: ${newTerm.term}`, {
        terms: nextTerms,
        sentences: synced
      });
      return nextTerms;
    });
    void enqueueEntitiesForCloudSync({
      terms: [savedTargetTerm],
      sentences: newLinkedSentences
    });
    showToast(`تم حفظ المصطلح "${newTerm.term}" وربطه بشبكة المعرفة`);
  };

  const handleImportTopicsBatch = (incomingTopics: TopicArticle[]): number => {
    if (!Array.isArray(incomingTopics) || incomingTopics.length === 0) return 0;
    const addedTopics = incomingTopics.filter(tp => tp && tp.title && !topics.some(existing =>
      existing.id === tp.id || existing.title.toLowerCase() === tp.title.toLowerCase()
    ));
    const changedExisting = conflictPolicy !== 'ignore' && incomingTopics.some(tp => topics.some(existing =>
      existing.id === tp.id || existing.title.toLowerCase() === tp.title.toLowerCase()
    ));
    const topicIds = addedTopics.map(tp => tp.id);
    const topicHasMediaOrBlocks = addedTopics.some(tp =>
      Boolean(tp.images?.length || tp.attachments?.length || tp.sections?.some(section => Boolean(section.contentBlocks?.length)))
    );
    const hasExistingTopicReferences = terms.some(term => term.linkedTopicIds?.some(id => topicIds.includes(id)));
    if (addedTopics.length || changedExisting) {
      registerImportGroup({
        id: `topics-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: addedTopics[0]?.title || 'مواضيع طبية',
        sourceName: 'استيراد مواضيع',
        sourceType: 'manual-topics',
        createdAt: new Date().toISOString(),
        ids: { topics: topicIds },
        fingerprints: { topics: Object.fromEntries(addedTopics.map(tp => [tp.id, JSON.stringify(tp)])) },
        counts: { topics: addedTopics.length },
        ignoredDuplicates: Math.max(0, incomingTopics.length - addedTopics.length),
        requiresReview: changedExisting || topicHasMediaOrBlocks || hasExistingTopicReferences,
        reviewReason: changedExisting
          ? 'تم تحديث موضوع موجود مسبقاً؛ الحذف الانتقائي معطّل لحماية المحتوى السابق.'
          : topicHasMediaOrBlocks
            ? 'تحتوي المواضيع على وسائط أو كتل محتوى مرتبطة؛ يلزم تنظيف اعتمادياتها قبل الحذف.'
            : hasExistingTopicReferences
              ? 'توجد سجلات سابقة مرتبطة بالمواضيع الجديدة؛ أُوقف الحذف لحماية الروابط.'
              : undefined
      });
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('umed:import-groups-updated'));
    }
    let importedCount = 0;
    setTopics((prev) => {
      const next = [...prev];
      for (const tp of incomingTopics) {
        if (!tp || !tp.title) continue;
        const idx = next.findIndex(
          (existing) =>
            existing.id === tp.id ||
            existing.title.toLowerCase() === tp.title.toLowerCase()
        );
        if (idx !== -1) {
          if (conflictPolicy !== 'ignore') {
            next[idx] = { ...next[idx], ...tp };
            importedCount += 1;
          }
        } else {
          next.unshift(tp);
          importedCount += 1;
        }
      }
      triggerTelegramAutoSync(`استيراد مواضيع (${importedCount})`, { topics: next });
      return next;
    });
    void enqueueEntitiesForCloudSync({ topics: incomingTopics });
    return importedCount;
  };

  const registerUniversalImportGroup = (report: UniversalImportReport, sourceName?: string) => {
    const collect = <T extends { id: string }>(incoming: T[], existing: T[]) => {
      const oldById = new Map(existing.map(item => [item.id, item]));
      const added = incoming.filter(item => !oldById.has(item.id));
      const changedExisting = incoming.some(item => {
        const old = oldById.get(item.id);
        return Boolean(old && JSON.stringify(old) !== JSON.stringify(item));
      });
      return {
        ids: added.map(item => item.id),
        fingerprints: Object.fromEntries(added.map(item => [item.id, JSON.stringify(item)])),
        changedExisting
      };
    };
    const termsGroup = collect(report.updatedTerms, terms);
    const sentencesGroup = collect(report.updatedSentences, sentences);
    const topicsGroup = collect(report.updatedTopics, topics);
    const affixesGroup = collect(report.updatedAffixes, customAffixes);
    const abbreviationsGroup = collect(report.updatedAbbreviations, customAbbreviations);

    const addedQuestionIdSet = new Set(report.addedIds?.questions || []);
    const addedQuestions = (report.updatedState.questions || []).filter((q) =>
      addedQuestionIdSet.has(q.id)
    );
    const questionsGroup = {
      ids: addedQuestions.map((q) => q.id),
      fingerprints: Object.fromEntries(
        addedQuestions.map((q) => [q.id, JSON.stringify(q)])
      ),
      changedExisting: report.counts.questions > addedQuestions.length
    };

    const hasExistingChanges = [
      termsGroup,
      sentencesGroup,
      topicsGroup,
      affixesGroup,
      abbreviationsGroup,
      questionsGroup
    ].some((group) => group.changedExisting);

    const ids: Partial<Record<ImportGroupDomain, string[]>> = {
      terms: termsGroup.ids,
      sentences: sentencesGroup.ids,
      topics: topicsGroup.ids,
      affixes: affixesGroup.ids,
      abbreviations: abbreviationsGroup.ids,
      questions: questionsGroup.ids
    };
    const fingerprints: Partial<Record<ImportGroupDomain, Record<string, string>>> = {
      terms: termsGroup.fingerprints,
      sentences: sentencesGroup.fingerprints,
      topics: topicsGroup.fingerprints,
      affixes: affixesGroup.fingerprints,
      abbreviations: abbreviationsGroup.fingerprints,
      questions: questionsGroup.fingerprints
    };
    const extendedCounts = report.counts;
    const hasUnsupportedExtendedContent = Boolean(
      extendedCounts.blocks ||
        extendedCounts.subjects ||
        extendedCounts.books ||
        extendedCounts.exams ||
        extendedCounts.mediaAssets
    );

    const totalAddedNew =
      termsGroup.ids.length +
      sentencesGroup.ids.length +
      topicsGroup.ids.length +
      affixesGroup.ids.length +
      abbreviationsGroup.ids.length +
      questionsGroup.ids.length +
      extendedCounts.blocks +
      extendedCounts.subjects +
      extendedCounts.books +
      extendedCounts.exams +
      extendedCounts.mediaAssets;

    // Do not pollute the import history with phantom 0-item duplicate groups
    if (totalAddedNew === 0 && !hasExistingChanges) {
      return;
    }

    const groupId = `universal-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
    registerImportGroup({
      id: groupId,
      name: sourceName || report.summaryText || 'استيراد محتوى طبي',
      sourceName: sourceName || report.sourceFormat || 'استيراد محتوى طبي',
      sourceType: report.sourceFormat,
      createdAt: new Date().toISOString(),
      ids,
      fingerprints,
      counts: {
        terms: termsGroup.ids.length,
        sentences: sentencesGroup.ids.length,
        topics: topicsGroup.ids.length,
        affixes: affixesGroup.ids.length,
        abbreviations: abbreviationsGroup.ids.length,
        questions: questionsGroup.ids.length,
        blocks: extendedCounts.blocks,
        subjects: extendedCounts.subjects,
        books: extendedCounts.books,
        exams: extendedCounts.exams,
        mediaAssets: extendedCounts.mediaAssets
      },
      ignoredDuplicates: extendedCounts.skippedDuplicates,
      requiresReview: hasExistingChanges || hasUnsupportedExtendedContent,
      reviewReason: hasExistingChanges
        ? 'تضمنت عملية الاستيراد دمجاً أو تحديثاً لسجلات سابقة؛ الحذف الانتقائي معطّل لحماية البيانات الأصلية.'
        : hasUnsupportedExtendedContent
          ? 'تتضمن الدفعة بلوكات أو مواد أو كتباً أو اختبارات أو وسائط؛ يلزم دعم إزالة هذه العناصر واعتمادياتها قبل تفعيل الحذف.'
          : undefined
    });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('umed:import-groups-updated'));
  };

  const handleUniversalImportComplete = (report: UniversalImportReport, sourceName?: string) => {
    if (!report.success) {
      if (report.errors[0]) showToast(report.errors[0], 'info');
      return;
    }
    registerUniversalImportGroup(report, sourceName);
    setTerms(report.updatedTerms);
    setSentences(report.updatedSentences);
    setTopics(report.updatedTopics);
    setCustomAffixes(report.updatedAffixes);
    setCustomAbbreviations(report.updatedAbbreviations);
    setBackupHistory(loadBackupHistory());
    setDataRevision((prev) => prev + 1);
    setLastImportedOrCopiedSummary(
      buildConciseDataSummary({
        terms: report.updatedTerms,
        sentences: report.updatedSentences,
        topics: report.updatedTopics,
        questions: report.updatedState.questions,
        sourceLabel: report.summaryText
      })
    );
    if (typeof window !== 'undefined') {
      window.dispatchEvent(
        new CustomEvent('umed:data-mutated', { detail: { source: 'universal-import' } })
      );
      window.dispatchEvent(new CustomEvent(MIND_MAPS_UPDATED_EVENT));
    }
    triggerTelegramAutoSync(`استيراد شامل: ${report.summaryText}`, {
      terms: report.updatedTerms,
      sentences: report.updatedSentences,
      topics: report.updatedTopics
    });
  };

  const registerFullBackupReviewGroup = (sourceName: string, sourceType: string, counts: Record<string, number>) => {
    registerImportGroup({
      id: `backup-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      name: sourceName || 'نسخة احتياطية كاملة',
      sourceName: sourceName || 'استيراد نسخة احتياطية',
      sourceType,
      createdAt: new Date().toISOString(),
      ids: {},
      counts,
      ignoredDuplicates: 0,
      requiresReview: true,
      reviewReason: 'هذه عملية استعادة/استيراد كاملة قد تستبدل أو تدمج نطاقات متعددة؛ لا يمكن حذف مساهمتها انتقائياً بأمان.'
    });
    if (typeof window !== 'undefined') window.dispatchEvent(new Event('umed:import-groups-updated'));
  };

  const handleImportFullBackupJson = (
    rawJson: string,
    options?: { skipTelegramSync?: boolean; sourceName?: string }
  ): boolean => {
    const mode =
      conflictPolicy === 'overwrite'
        ? 'replace'
        : conflictPolicy === 'ignore'
        ? 'ignore'
        : 'merge';

    // Support Unified Backup v2.3 & Granular Export v1
    try {
      const parsed = JSON.parse(rawJson);
      if (
        parsed &&
        typeof parsed === 'object' &&
        (parsed.format === 'umed-unified-backup-v2.3' ||
          parsed.format === 'umed-granular-export-v1')
      ) {
        const inner = parsed.data || {};
        createDataBackupSnapshot({
          trigger: 'manual',
          label: 'نسخ تلقائي قبل الاستيراد أوفلاين'
        });

        if (Array.isArray(inner.blocks) && inner.blocks.length > 0) {
          saveMedicalBlocks(inner.blocks);
        }
        if (Array.isArray(inner.subjects) && inner.subjects.length > 0) {
          saveMedicalSubjects(inner.subjects);
        }
        if (Array.isArray(inner.books) && inner.books.length > 0) {
          const existingBookById = new Map(loadAcademicBooks().map((b) => [b.id, b]));
          const normalizedBooks = inner.books.map((rawBk: Record<string, unknown>) => {
            const nb = normalizeAcademicBookResource(rawBk);
            const prevBk = existingBookById.get(nb.id);
            if (!prevBk) return nb;
            return {
              ...nb,
              favorite: prevBk.favorite ?? nb.favorite,
              bookmarks: prevBk.bookmarks?.length ? prevBk.bookmarks : nb.bookmarks,
              lastReadPage: prevBk.lastReadPage ?? nb.lastReadPage,
              readingProgressPercent:
                prevBk.readingProgressPercent ?? nb.readingProgressPercent,
              notes: prevBk.notes ?? nb.notes,
              mediaIdbKey: prevBk.mediaIdbKey || nb.mediaIdbKey,
              coverIdbKey: prevBk.coverIdbKey || nb.coverIdbKey
            };
          });
          saveAcademicBooks(normalizedBooks);
        }
        if (Array.isArray(inner.exams) && inner.exams.length > 0) {
          saveAcademicExams(inner.exams);
        }
        if (Array.isArray(inner.mediaAssets) && inner.mediaAssets.length > 0) {
          saveMediaAssetsIndex(inner.mediaAssets);
        }
        if (Array.isArray(inner.userNotes) && inner.userNotes.length > 0) {
          const notesMap = new Map(loadUserStudyNotes().map((n) => [n.id, n]));
          for (const incomingNote of inner.userNotes) {
            if (!incomingNote || !incomingNote.id) continue;
            const prevNote = notesMap.get(incomingNote.id);
            if (!prevNote || (incomingNote.updatedAt || '') > (prevNote.updatedAt || '')) {
              notesMap.set(incomingNote.id, incomingNote);
            }
          }
          saveUserStudyNotes(Array.from(notesMap.values()));
        }
        if (Array.isArray(inner.customAffixes) && inner.customAffixes.length > 0) {
          setCustomAffixes((prev) => {
            if (mode === 'replace') return inner.customAffixes;
            const map = new Map(prev.map((a) => [a.id || a.cleanKey, a]));
            for (const item of inner.customAffixes) {
              if (!item) continue;
              const k = item.id || item.cleanKey;
              if (mode === 'ignore' && map.has(k)) continue;
              map.set(k, item);
            }
            return Array.from(map.values());
          });
        }
        if (Array.isArray(inner.customAbbreviations) && inner.customAbbreviations.length > 0) {
          setCustomAbbreviations((prev) => {
            if (mode === 'replace') return inner.customAbbreviations;
            const map = new Map(prev.map((a) => [a.id || a.abbr.toLowerCase(), a]));
            for (const item of inner.customAbbreviations) {
              if (!item || !item.abbr) continue;
              const k = item.id || item.abbr.toLowerCase();
              if (mode === 'ignore' && map.has(k)) continue;
              map.set(k, item);
            }
            return Array.from(map.values());
          });
        }
        if (Array.isArray(inner.quizQuestions || inner.questions)) {
          const qArr = inner.quizQuestions || inner.questions;
          if (qArr.length > 0) saveQuizQuestions(qArr);
        }
        if (Array.isArray(inner.quizAttempts) && inner.quizAttempts.length > 0) {
          saveQuizAttempts(inner.quizAttempts);
        }
        if (Array.isArray(inner.mindMaps) && inner.mindMaps.length > 0) {
          const normalizedIncomingMaps = inner.mindMaps
            .map((rawMap: unknown) => normalizeMindMapDocument(rawMap))
            .filter((item): item is NonNullable<typeof item> => Boolean(item));
          if (normalizedIncomingMaps.length > 0) {
            if (mode === 'replace') {
              saveMindMaps(normalizedIncomingMaps);
            } else {
              const existingMapById = new Map(loadMindMaps().map((m) => [m.id, m]));
              for (const incMap of normalizedIncomingMaps) {
                if (mode === 'ignore' && existingMapById.has(incMap.id)) continue;
                existingMapById.set(incMap.id, incMap);
              }
              saveMindMaps(Array.from(existingMapById.values()));
            }
          }
        }
        if (Array.isArray(inner.medicalDrawings) && inner.medicalDrawings.length > 0) {
          const mergedDrawings = mergeMedicalDrawings(
            loadMedicalDrawings(),
            inner.medicalDrawings,
            mode
          );
          if (mergedDrawings.importedCount > 0 || mode === 'replace') {
            saveMedicalDrawings(mergedDrawings.merged);
          }
        }
        if (inner.studyStats && typeof inner.studyStats === 'object') {
          setStudyStats((prev) => ({
            gotIt: Math.max(prev.gotIt, Number(inner.studyStats.gotIt) || 0),
            needsReview: Math.max(prev.needsReview, Number(inner.studyStats.needsReview) || 0),
            ...(typeof inner.studyStats.lastStudiedAt === 'string' && inner.studyStats.lastStudiedAt
              ? { lastStudiedAt: inner.studyStats.lastStudiedAt }
              : prev.lastStudiedAt
                ? { lastStudiedAt: prev.lastStudiedAt }
                : {})
          }));
        }
        if (inner.vocabularyPlan && typeof inner.vocabularyPlan === 'object') {
          setVocabularyPlan((prev) =>
            syncWeeklyCycleForDate(
              mergeVocabularyPlanState(prev, inner.vocabularyPlan, mode !== 'replace')
            )
          );
        }
        if (Array.isArray(inner.terms) && inner.terms.length > 0) {
          setTerms((prev) => {
            if (mode === 'replace') return inner.terms;
            const nextTerms = [...prev];
            const termIndex = createTermLookupIndex(nextTerms);
            for (const t of inner.terms) {
              if (!t || !t.term) continue;
              const resolution = resolveIncomingTermMatch(termIndex, nextTerms, t);
              if (resolution.matchIndex !== -1) {
                if (mode === 'ignore') continue;
                nextTerms[resolution.matchIndex] = mergeMatchedTermRecord(
                  nextTerms[resolution.matchIndex],
                  t,
                  'merge',
                  { preferIncomingContent: true }
                );
              } else {
                const newRecord: DictionaryTerm = {
                  ...t,
                  id: resolution.safeId,
                  termNormalized: resolution.normKey || normalizeMedicalTermKey(t.term)
                };
                const nextIdx = nextTerms.length;
                nextTerms.push(newRecord);
                registerTermInIndex(termIndex, newRecord, nextIdx);
              }
            }
            return nextTerms;
          });
        }
        if (Array.isArray(inner.sentences) && inner.sentences.length > 0) {
          setSentences((prev) => {
            if (mode === 'replace') return inner.sentences;
            const map = new Map(prev.map((s) => [s.en.trim().toLowerCase(), s]));
            for (const s of inner.sentences) {
              if (s && s.en) {
                const key = s.en.trim().toLowerCase();
                if (mode === 'ignore' && map.has(key)) continue;
                map.set(key, s);
              }
            }
            return Array.from(map.values());
          });
        }
        if (Array.isArray(inner.topics) && inner.topics.length > 0) {
          handleImportTopicsBatch(inner.topics);
        } else if (
          (Array.isArray(inner.blocks) && inner.blocks.length > 0) ||
          (Array.isArray(inner.subjects) && inner.subjects.length > 0) ||
          (Array.isArray(inner.books) && inner.books.length > 0)
        ) {
          // Trigger TopicsHub hierarchy sync from localStorage
          setTopics((prev) => [...prev]);
        }

        const summary = buildConciseDataSummary({
          terms: Array.isArray(inner.terms) ? inner.terms : terms,
          sentences: Array.isArray(inner.sentences) ? inner.sentences : sentences,
          topics: Array.isArray(inner.topics) ? inner.topics : topics,
          blocks: Array.isArray(inner.blocks) ? inner.blocks : undefined,
          subjects: Array.isArray(inner.subjects) ? inner.subjects : undefined,
          books: Array.isArray(inner.books) ? inner.books : undefined,
          exams: Array.isArray(inner.exams) ? inner.exams : undefined,
          sourceLabel: 'استيراد نسخة احتياطية أوفلاين',
          rawSizeBytes: new Blob([rawJson]).size
        });
        setLastImportedOrCopiedSummary(summary);
        setBackupHistory(loadBackupHistory());
        if (!options?.skipTelegramSync) {
          triggerTelegramAutoSync('استيراد نسخة احتياطية', {
            terms: Array.isArray(inner.terms) ? inner.terms : undefined,
            sentences: Array.isArray(inner.sentences) ? inner.sentences : undefined,
            topics: Array.isArray(inner.topics) ? inner.topics : undefined
          });
        }
        showToast(`تم استيراد النسخة أوفلاين بنجاح (${summary.shortText})`);
        registerFullBackupReviewGroup(options?.sourceName || 'نسخة احتياطية أوفلاين', parsed.format, {
          terms: Array.isArray(inner.terms) ? inner.terms.length : 0,
          sentences: Array.isArray(inner.sentences) ? inner.sentences.length : 0,
          topics: Array.isArray(inner.topics) ? inner.topics.length : 0,
          blocks: Array.isArray(inner.blocks) ? inner.blocks.length : 0,
          subjects: Array.isArray(inner.subjects) ? inner.subjects.length : 0,
          books: Array.isArray(inner.books) ? inner.books.length : 0,
          exams: Array.isArray(inner.exams) ? inner.exams.length : 0,
          mediaAssets: Array.isArray(inner.mediaAssets) ? inner.mediaAssets.length : 0,
          questions: Array.isArray(inner.quizQuestions || inner.questions) ? (inner.quizQuestions || inner.questions).length : 0
        });
        return true;
      }
    } catch {
      // Continue to standard importFullDatabaseJson
    }

    const importResult = importFullDatabaseJson(rawJson, mode);
    if (importResult.success && importResult.state) {
      setTerms(importResult.state.terms);
      setSentences(importResult.state.sentences);
      setTopics(importResult.state.topics);
      setCustomAffixes(importResult.state.customAffixes);
      setCustomAbbreviations(importResult.state.customAbbreviations);
      setStudyStats(importResult.state.studyStats);
      setVocabularyPlan(
        syncWeeklyCycleForDate(importResult.state.vocabularyPlan ?? loadVocabularyPlan())
      );
      setVersionMetadata(importResult.state.versionMetadata);
      const summary = buildConciseDataSummary({
        terms: importResult.state.terms,
        sentences: importResult.state.sentences,
        topics: importResult.state.topics,
        sourceLabel: 'استيراد قاعدة بيانات كاملة',
        rawSizeBytes: new Blob([rawJson]).size
      });
      setLastImportedOrCopiedSummary(summary);
      setBackupHistory(loadBackupHistory());
      if (!options?.skipTelegramSync) {
        triggerTelegramAutoSync('استيراد قاعدة بيانات كاملة', {
          terms: importResult.state.terms,
          sentences: importResult.state.sentences,
          topics: importResult.state.topics,
          studyStats: importResult.state.studyStats,
          versionMetadata: importResult.state.versionMetadata
        });
      }
      showToast(`تم استيراد البيانات بنجاح (${summary.shortText})`);
      registerFullBackupReviewGroup(options?.sourceName || 'قاعدة بيانات كاملة', 'full-database-json', {
        terms: importResult.state.terms.length,
        sentences: importResult.state.sentences.length,
        topics: importResult.state.topics.length,
        affixes: importResult.state.customAffixes.length,
        abbreviations: importResult.state.customAbbreviations.length
      });
      return true;
    }
    if (importResult.error) {
      showToast(`تعذر الاستيراد: ${importResult.error}`, 'info');
    }
    return false;
  };

  const handleImportPackageFile = async (
    file: File,
    options?: { importTargetType?: 'all' | 'terms' | 'topics' }
  ) => {
    const lowerName = file.name.toLowerCase();
    const importTargetType = options?.importTargetType || 'all';

    if (!lowerName.endsWith('.json') && !lowerName.endsWith('.zip')) {
      showToast('صيغة الملف غير مدعومة. الصيغ المقبولة فقط هي JSON (.json) و ZIP (.zip).', 'info');
      return;
    }

    // Yield one UI frame so the browser/Android WebView paints feedback before parsing large files
    showToast(`جاري قراءة واستيراد الملف (${file.name})...`, 'info');
    await new Promise((resolve) => setTimeout(resolve, 24));

    // If JSON, try universal AI/UMEDT-DATA parser (honoring importTargetType) and legacy unified parser when target is 'all'
    if (lowerName.endsWith('.json')) {
      try {
        const parsedFile = await parseUploadedFile(file);
        const text = parsedFile.extractedText.trim();
        if (text) {
          const universalReport = importUniversalAiOrLocalContent({
            rawText: text,
            conflictPolicy,
            sourceLabel: file.name,
            importTargetType
          });
          if (universalReport.success) {
            handleUniversalImportComplete(universalReport, file.name);
            showToast(`تم استيراد الملف (${file.name}): ${universalReport.summaryText}`);
            return;
          }
          if (importTargetType !== 'all') {
            showToast(universalReport.messageAr, 'info');
            return;
          }
          if (text.startsWith('{') || text.startsWith('[')) {
            const ok = handleImportFullBackupJson(text, { sourceName: file.name });
            if (ok) return;
          }
        }
      } catch {
        // Fallback to executeAtomicPackageImport below when targetType is 'all'
      }
    }

    // If user explicitly targeted 'terms' or 'topics' in a .zip file, import via universal ZIP importer with target filtering
    if (lowerName.endsWith('.zip') && importTargetType !== 'all') {
      try {
        const zipBytes = new Uint8Array(await file.arrayBuffer());
        const zipReport = importUniversalZipArchiveBytes(zipBytes, {
          conflictPolicy,
          sourceLabel: file.name,
          syncToCloud: false,
          importTargetType
        });
        if (zipReport.success) {
          handleUniversalImportComplete(zipReport, file.name);
          showToast(`تم استيراد الأرشيف (${file.name}): ${zipReport.summaryText}`);
          return;
        }
        showToast(zipReport.messageAr, 'info');
        return;
      } catch (err) {
        showToast(
          err instanceof Error ? `تعذر قراءة ملف ZIP: ${err.message}` : 'تعذر قراءة ملف ZIP.',
          'info'
        );
        return;
      }
    }

    const mode =
      conflictPolicy === 'overwrite'
        ? 'replace'
        : conflictPolicy === 'ignore'
        ? 'ignore'
        : 'merge';
    const { result, state } = await executeAtomicPackageImport(file, {
      mode,
      fileNameHint: file.name
    });

    if (!result.success) {
      const combinedErrText = (result.errors || []).join(' ');
      const isSecurityOrRollbackFailure =
        result.rolledBack ||
        /حماية|Zip Bomb|Zip Slip|تنفيذي|SQLite|CRC-32|SHA-256|برمجي|محظور/i.test(
          combinedErrText
        );

      // Fallback: if this is an AI-generated .zip without manifest.json (and NOT a security/rollback rejection), parse via importUniversalZipArchiveBytes
      if (!isSecurityOrRollbackFailure && lowerName.endsWith('.zip')) {
        try {
          const zipBytes = new Uint8Array(await file.arrayBuffer());
          const zipReport = importUniversalZipArchiveBytes(zipBytes, {
            conflictPolicy,
            sourceLabel: file.name,
            importTargetType
          });
          if (zipReport.success) {
            handleUniversalImportComplete(zipReport, file.name);
            showToast(`تم استيراد الأرشيف (${file.name}): ${zipReport.summaryText}`);
            return;
          }
        } catch {
          // Ignore and show original error below
        }
      }
      const firstErr = result.errors[0] || 'حزمة البيانات غير صالحة.';
      showToast(`تعذر استيراد الحزمة: ${firstErr}`, 'info');
      return;
    }

    setTerms(state.terms);
    setSentences(state.sentences);
    setTopics(state.topics);
    setCustomAffixes(state.customAffixes);
    setCustomAbbreviations(state.customAbbreviations);
    setStudyStats(state.studyStats);
    setVocabularyPlan(
      syncWeeklyCycleForDate(state.vocabularyPlan ?? loadVocabularyPlan())
    );
    setVersionMetadata(state.versionMetadata);
    setBackupHistory(loadBackupHistory());
    setLastBackupTime('نسخ تلقائي قبل الاستيراد');

    const summary = buildConciseDataSummary({
      terms: state.terms,
      sentences: state.sentences,
      topics: state.topics,
      sourceLabel: `مستورد من ${file.name}`,
      rawSizeBytes: file.size
    });
    setLastImportedOrCopiedSummary(summary);
    triggerTelegramAutoSync(`استيراد حزمة (${file.name})`, {
      terms: state.terms,
      sentences: state.sentences,
      topics: state.topics,
      studyStats: state.studyStats,
      versionMetadata: state.versionMetadata
    });

    const mediaSummarySuffix =
      result.summary.mediaFilesImported || result.summary.mediaFilesSkipped
        ? ` · الوسائط: ${result.summary.mediaFilesImported || 0} مستوردة، ${result.summary.mediaFilesSkipped || 0} متجاهلة`
        : '';
    showToast(`تم استيراد الحزمة بنجاح (${summary.shortText}${mediaSummarySuffix})`);
  };

  const handleCommitBatch = ({
    stagedTerms,
    stagedSentences: incomingSentences,
    termExampleEnhancements = [],
    incomingAffixes = [],
    incomingAbbreviations = [],
    stayOnCurrentTab = false
  }: {
    stagedTerms: StagedTermItem[];
    stagedSentences: LinkedSentence[];
    termExampleEnhancements?: Array<{
      termId: string;
      example: { en: string; ar: string };
    }>;
    incomingAffixes?: MorphologicalAffix[];
    incomingAbbreviations?: ClinicalAbbreviation[];
    stayOnCurrentTab?: boolean;
  }) => {
    const existingCanonicalKeys = new Set(terms.map((existing) => getCanonicalTermKey(existing)).filter(Boolean));
    const createdTermsByKey = new Map<string, DictionaryTerm>();
    for (const staged of stagedTerms) {
      const key = normalizeMedicalTermKey(staged.term);
      if (!key || existingCanonicalKeys.has(key) || createdTermsByKey.has(key)) continue;
      createdTermsByKey.set(key, {
        id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        term: staged.term,
        termNormalized: key,
        translation: staged.translation,
        phonetic: staged.phonetic,
        pos: staged.pos,
        category: staged.category,
        umdCode: staged.umdCode,
        keepEnglish: true,
        favorite: false,
        collections: ['مستورد حديثاً'],
        ingestedAt: 'الآن · الذكاء الاصطناعي المباشر',
        definitionAr: staged.definitionAr,
        definitionEn: staged.definitionEn,
        examples: Array.isArray(staged.examples) ? staged.examples : [],
        relations: staged.relations
      });
    }
    const incomingNewSentences = incomingSentences.filter(item => !sentences.some(existing => existing.id === item.id));
    const incomingNewAffixes = incomingAffixes.filter(item => !customAffixes.some(existing => existing.cleanKey.toLowerCase() === item.cleanKey.toLowerCase()));
    const incomingNewAbbreviations = incomingAbbreviations.filter(item => !customAbbreviations.some(existing => existing.abbr.toLowerCase() === item.abbr.toLowerCase()));
    const hasExistingChanges = termExampleEnhancements.length > 0 ||
      (conflictPolicy !== 'ignore' && stagedTerms.some(staged => existingCanonicalKeys.has(normalizeMedicalTermKey(staged.term))));

    let addedCount = 0;
    let updatedCount = 0;

    if (incomingAffixes.length > 0) {
      setCustomAffixes((prev) => {
        const next = [...prev];
        incomingAffixes.forEach((aff) => {
          if (!next.some((a) => a.cleanKey.toLowerCase() === aff.cleanKey.toLowerCase())) {
            next.unshift(aff);
          }
        });
        return next;
      });
    }

    if (incomingAbbreviations.length > 0) {
      setCustomAbbreviations((prev) => {
        const next = [...prev];
        incomingAbbreviations.forEach((abbr) => {
          if (!next.some((a) => a.abbr.toLowerCase() === abbr.abbr.toLowerCase())) {
            next.unshift(abbr);
          }
        });
        return next;
      });
    }

    setTerms((prevTerms) => {
      const nextTerms = [...prevTerms];

      termExampleEnhancements.forEach((enh) => {
        const idx = nextTerms.findIndex((t) => t.id === enh.termId);
        if (idx !== -1) {
          const current = nextTerms[idx];
          const curExamples = Array.isArray(current.examples) ? current.examples : [];
          if (
            !curExamples.some(
              (e) => e.en.toLowerCase() === enh.example.en.toLowerCase()
            )
          ) {
            nextTerms[idx] = {
              ...current,
              examples: [...curExamples, enh.example]
            };
            updatedCount += 1;
          }
        }
      });

      const termIndex = createTermLookupIndex(nextTerms);
      stagedTerms.forEach((staged) => {
        const stagedExamples = Array.isArray(staged.examples) ? staged.examples : [];
        const normKey = normalizeMedicalTermKey(staged.term);
        if (!normKey) return;
        const incomingCandidate: DictionaryTerm = {
          id: `u-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
          term: staged.term,
          termNormalized: normKey,
          translation: staged.translation,
          phonetic: staged.phonetic,
          pos: staged.pos,
          category: staged.category,
          umdCode: staged.umdCode,
          keepEnglish: true,
          favorite: false,
          collections: ['مستورد حديثاً'],
          ingestedAt: 'الآن · تحديث مباشر',
          definitionAr: staged.definitionAr,
          definitionEn: staged.definitionEn,
          examples: stagedExamples,
          relations: staged.relations
        };
        const resolution = resolveIncomingTermMatch(termIndex, nextTerms, incomingCandidate);

        if (resolution.matchIndex !== -1) {
          if (conflictPolicy === 'ignore') return;
          const existing = nextTerms[resolution.matchIndex];
          nextTerms[resolution.matchIndex] = mergeMatchedTermRecord(
            existing,
            incomingCandidate,
            conflictPolicy,
            {
              preferIncomingContent: conflictPolicy === 'overwrite' || conflictPolicy === 'merge',
              ingestedAtLabel: conflictPolicy === 'overwrite' ? 'الآن · تحديث مباشر' : 'الآن · دمج ذكي'
            }
          );
          updatedCount += 1;
        } else {
          const created = createdTermsByKey.get(normKey) || {
            ...incomingCandidate,
            id: resolution.safeId
          };
          const nextIdx = nextTerms.length;
          nextTerms.push(created);
          registerTermInIndex(termIndex, created, nextIdx);
          addedCount += 1;
        }
      });

      const enrichedTerms = autoEnrichAllTermsRelations(nextTerms);
      const combinedSentences = [...incomingSentences, ...sentences];
      const syncedSentences = syncTermExamplesToSentences(
        enrichedTerms,
        combinedSentences
      );
      setSentences(syncedSentences);
      void enqueueEntitiesForCloudSync({
        terms: enrichedTerms.slice(0, Math.max(stagedTerms.length, 1)),
        sentences: incomingSentences
      });
      triggerTelegramAutoSync(`دفعة مستوردة (${addedCount + updatedCount})`, {
        terms: enrichedTerms,
        sentences: syncedSentences
      });
      return enrichedTerms;
    });

    const createdTerms = Array.from(createdTermsByKey.values());
    const ids: Partial<Record<ImportGroupDomain, string[]>> = {
      terms: createdTerms.map(item => item.id),
      sentences: incomingNewSentences.map(item => item.id),
      affixes: incomingNewAffixes.map(item => item.id),
      abbreviations: incomingNewAbbreviations.map(item => item.id)
    };
    const fingerprints: Partial<Record<ImportGroupDomain, Record<string, string>>> = {
      terms: Object.fromEntries(createdTerms.map(item => [item.id, JSON.stringify(item)])),
      sentences: Object.fromEntries(incomingNewSentences.map(item => [item.id, JSON.stringify(item)])),
      affixes: Object.fromEntries(incomingNewAffixes.map(item => [item.id, JSON.stringify(item)])),
      abbreviations: Object.fromEntries(incomingNewAbbreviations.map(item => [item.id, JSON.stringify(item)]))
    };
    if (Object.values(ids).some(list => Boolean(list?.length)) || hasExistingChanges) {
      registerImportGroup({
        id: `manual-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
        name: stagedTerms[0]?.category || incomingAffixes[0]?.type || 'مصطلحات طبية',
        sourceName: 'إضافة مصطلحات من المحرر',
        sourceType: 'manual-batch',
        createdAt: new Date().toISOString(),
        ids, fingerprints,
        counts: {
          terms: createdTerms.length, sentences: incomingNewSentences.length,
          affixes: incomingNewAffixes.length, abbreviations: incomingNewAbbreviations.length
        },
        ignoredDuplicates: Math.max(0, stagedTerms.length - createdTerms.length),
        requiresReview: hasExistingChanges,
        reviewReason: hasExistingChanges ? 'تضمنت الدفعة تحديثات أو دمج أمثلة في سجلات موجودة؛ الحذف الانتقائي معطّل لحماية المحتوى السابق.' : undefined
      });
      if (typeof window !== 'undefined') window.dispatchEvent(new Event('umed:import-groups-updated'));
    }

    if (!stayOnCurrentTab) {
      setActiveTab('home');
    }
    const translatorExtras =
      incomingAffixes.length > 0 || incomingAbbreviations.length > 0
        ? ` + ${incomingAffixes.length} جذور صرفية + ${incomingAbbreviations.length} اختصارات للمترجم`
        : '';
    showToast(
      `تم حفظ ${addedCount} مصطلح جديد، وتحديث ${updatedCount}، وإضافة ${incomingSentences.length} جملة${translatorExtras}`
    );
  };

  const favoriteTerms = useMemo(() => terms.filter((t) => t.favorite), [terms]);

  const availableCollections = useMemo(() => {
    const set = new Set<string>(['الكل']);
    favoriteTerms.forEach((t) => {
      (t.collections || []).forEach((c) => set.add(c));
    });
    return Array.from(set);
  }, [favoriteTerms]);

  const handleRecordSm2Review = (
    kind: 'term' | 'sentence',
    id: string,
    updatedSrs: SpacedRepetitionData,
    knewIt: boolean
  ) => {
    const nowIso = new Date().toISOString();
    if (kind === 'term') {
      const existingTerm =
        terms.find((t) => t.id === id) ||
        latestDataRef.current.terms.find((t) => t.id === id);
      const wasNew = Boolean(
        existingTerm && !existingTerm.srsData && !recordedNewTermIdsRef.current.has(id)
      );
      if (wasNew) {
        recordedNewTermIdsRef.current.add(id);
      }
      const termCategory = existingTerm ? resolveTermVocabCategory(existingTerm) : undefined;
      setTerms((prev) =>
        prev.map((t) =>
          t.id === id
            ? {
                ...t,
                srsData: updatedSrs,
                lastStudiedAt: nowIso,
                studyCount: (t.studyCount ?? 0) + 1
              }
            : t
        )
      );
      setVocabularyPlan((prev) =>
        recordVocabularyPlanActivity(prev, {
          kind: wasNew ? 'new' : 'review',
          category: termCategory
        })
      );
    } else {
      setSentences((prev) =>
        prev.map((s) => (s.id === id ? { ...s, srsData: updatedSrs } : s))
      );
    }
    setStudyStats((prev) => ({
      gotIt: knewIt ? prev.gotIt + 1 : prev.gotIt,
      needsReview: !knewIt ? prev.needsReview + 1 : prev.needsReview,
      lastStudiedAt: nowIso
    }));
  };

  const dbMetrics = useMemo(() => {
    const termGraphEdges = terms.reduce(
      (acc, t) =>
        acc +
        (t.relations.synonyms?.length || 0) +
        (t.relations.broader?.length || 0) +
        (t.relations.related?.length || 0),
      0
    );
    const sentenceTermLinks = sentences.reduce(
      (acc, s) => acc + (s.linkedTermIds?.length || 0),
      0
    );
    const actualSizeKb =
      activeTab === 'settings'
        ? calculateActualDatabaseSizeKb(
            terms,
            sentences,
            [],
            customAbbreviations,
            topics
          )
        : Math.max(
            1,
            Math.round(terms.length * 0.42 + sentences.length * 0.22 + topics.length * 4)
          );

    return {
      totalTerms: terms.length,
      localLoadedTerms: terms.length,
      totalSentences: sentences.length,
      totalTopics: topics.length,
      totalGraphEdges: termGraphEdges + sentenceTermLinks,
      actualSizeKb
    };
  }, [activeTab, terms, sentences, customAbbreviations, topics]);

  const currentDataSummary = useMemo(() => {
    if (activeTab !== 'settings') {
      return {
        termsCount: terms.length,
        topicsCount: topics.length,
        blocksCount: 0,
        subjectsCount: 0,
        sentencesCount: sentences.length,
        questionsCount: 0,
        booksCount: 0,
        examsCount: 0,
        mindMapsCount: 0,
        favoritesCount: 0,
        sizeKB: dbMetrics.actualSizeKb,
        timestamp: '',
        sourceLabel: 'بيانات التطبيق الحالية',
        shortText: `${terms.length} مصطلح · ${topics.length} موضوع · ${sentences.length} جملة`
      };
    }
    return buildConciseDataSummary({
      terms,
      sentences,
      topics,
      sourceLabel: 'بيانات التطبيق الحالية',
      rawSizeBytes: dbMetrics.actualSizeKb * 1024
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeTab, terms, sentences, topics, dbMetrics.actualSizeKb, dataRevision]);

  const handleUpdateTelegramConfig = (nextConfig: TelegramBackupConfig) => {
    const saved = saveTelegramBackupConfig(nextConfig);
    setTelegramConfig((prev) => ({
      ...prev,
      ...saved,
      botToken: nextConfig.botToken ?? saved.botToken,
      chatId: nextConfig.chatId ?? saved.chatId
    }));
  };

  const handleTriggerTelegramBackupNow = async (
    overrideConfig?: TelegramBackupConfig,
    onProgress?: (progress: { percent: number; stage: string }) => void
  ) => {
    const activeCfg = overrideConfig
      ? saveTelegramBackupConfig(overrideConfig)
      : saveTelegramBackupConfig(telegramConfig);
    setTelegramConfig(activeCfg);

    const res = await sendBackupToTelegram(
      activeCfg,
      terms,
      sentences,
      topics,
      'نسخة احتياطية فورية',
      studyStats,
      versionMetadata,
      { simulatedOffline, onProgress }
    );
    if (res.ok && res.summary) {
      onProgress?.({ percent: 100, stage: 'اكتمل النسخ الاحتياطي بنجاح' });
      const fresh = loadTelegramBackupConfig();
      setTelegramConfig((prev) => ({
        ...prev,
        ...fresh,
        botToken: activeCfg.botToken || fresh.botToken || prev.botToken,
        chatId: activeCfg.chatId || fresh.chatId || prev.chatId
      }));
      setLastImportedOrCopiedSummary(res.summary);
      setLastBackupTime('إلى تليجرام الآن');
      showToast(`تم النسخ الاحتياطي إلى تليجرام (${res.summary.shortText})`);
    }
    return res;
  };

  const handleRestoreFromTelegramNow = async (
    overrideConfig?: TelegramBackupConfig,
    onProgress?: (progress: { percent: number; stage: string }) => void
  ): Promise<{ ok: boolean; message: string }> => {
    const activeCfg = overrideConfig
      ? saveTelegramBackupConfig(overrideConfig)
      : saveTelegramBackupConfig(telegramConfig);
    setTelegramConfig(activeCfg);

    const fetchRes = await fetchLatestBackupPayloadFromTelegram(activeCfg, {
      simulatedOffline,
      onProgress
    });
    if (!fetchRes.ok || !fetchRes.bytes) {
      showToast(fetchRes.message, 'info');
      return { ok: false, message: fetchRes.message };
    }

    onProgress?.({ percent: 88, stage: 'جاري استيراد ودمج البيانات محلياً...' });

    const mode =
      conflictPolicy === 'overwrite'
        ? 'replace'
        : conflictPolicy === 'ignore'
          ? 'ignore'
          : 'merge';

    const { result, state } = await executeAtomicPackageImport(fetchRes.bytes, {
      mode,
      fileNameHint: fetchRes.fileName || 'UMEDT-Backup.json'
    });

    if (!result.success) {
      const baseErr = result.errors[0] || 'تعذر قراءة ملف النسخة المستلمة من تليجرام.';
      const errMsg = fetchRes.fileName ? `[${fetchRes.fileName}] ${baseErr}` : baseErr;
      showToast(errMsg, 'info');
      return { ok: false, message: errMsg };
    }

    onProgress?.({ percent: 100, stage: 'اكتملت الاستعادة بنجاح' });

    setTerms(state.terms);
    setSentences(state.sentences);
    setTopics(state.topics);
    setCustomAffixes(state.customAffixes);
    setCustomAbbreviations(state.customAbbreviations);
    setStudyStats(state.studyStats);
    setVocabularyPlan(
      syncWeeklyCycleForDate(state.vocabularyPlan ?? loadVocabularyPlan())
    );
    setVersionMetadata(state.versionMetadata);
    setBackupHistory(loadBackupHistory());
    setLastBackupTime('استيراد من تليجرام');

    const sourceAr =
      fetchRes.source === 'pinned'
        ? 'النسخة المثبتة'
        : fetchRes.source === 'updates'
          ? 'أحدث تحديث بالقناة'
          : 'المرجع المحفوظ';

    const summary = buildConciseDataSummary({
      terms: state.terms,
      sentences: state.sentences,
      topics: state.topics,
      medicalDrawings: loadMedicalDrawings(),
      sourceLabel: `مستورد من تليجرام (${fetchRes.fileName || 'Backup'} · ${sourceAr})`,
      rawSizeBytes: fetchRes.bytes.byteLength
    });
    setLastImportedOrCopiedSummary(summary);
    const successMsg = `تم استيراد ودمج النسخة (${fetchRes.fileName || 'Backup'}) من تليجرام بنجاح (${summary.shortText})`;
    showToast(successMsg);
    return { ok: true, message: successMsg };
  };

  const downloadFile = async (filename: string, content: string, mime = 'application/json') => {
    const res = await prepareAndDownloadFile({
      filename,
      content,
      mime
    });
    if (res.initiated) {
      showToast(res.messageAr);
    } else {
      showToast(res.error || 'تعذر تجهيز أو حفظ الملف', 'info');
    }
    return res;
  };

  const handleExportFullBackup = () => {
    const { jsonString, summary } = createUnifiedBackupPackage(
      terms,
      sentences,
      topics,
      'نسخة احتياطية شاملة (JSON)',
      studyStats,
      versionMetadata
    );
    void downloadFile(
      `UMEDT-Backup-${new Date().toISOString().slice(0, 10)}.json`,
      jsonString,
      'application/json;charset=utf-8'
    ).then((res) => {
      if (res.initiated) {
        setLastImportedOrCopiedSummary(summary);
        setLastBackupTime(
          res.verifiedOnDisk ? `محفوظ (${res.savedPath})` : `تنزيل المتصفح (${res.filename})`
        );
      }
    });
  };

  const handleExportZipPackage = () => {
    const zipBytes = exportFullDatabaseZipBytes({
      terms,
      sentences,
      topics,
      customAffixes,
      customAbbreviations,
      studyStats,
      vocabularyPlan,
      versionMetadata
    });
    const filename = `umed2-data-package-${versionMetadata.dataVersion}.zip`;
    const summary = buildConciseDataSummary({
      terms,
      sentences,
      topics,
      sourceLabel: 'حزمة احتياطية مضغوطة (ZIP)',
      rawSizeBytes: zipBytes.byteLength
    });
    void prepareAndDownloadFile({
      filename,
      content: zipBytes,
      mime: 'application/zip'
    }).then((res) => {
      if (res.initiated) {
        setLastImportedOrCopiedSummary(summary);
        setLastBackupTime(
          res.verifiedOnDisk ? `محفوظ (${res.savedPath})` : `تنزيل المتصفح (${res.filename})`
        );
        showToast(res.messageAr);
      } else {
        showToast(res.error || 'تعذر حفظ حزمة ZIP', 'info');
      }
    });
  };

  const handleShareDataFile = async () => {
    const fullJson = exportFullDatabaseJson({
      terms,
      sentences,
      topics,
      customAffixes,
      customAbbreviations,
      studyStats,
      vocabularyPlan
    });

    const shareRes = await shareFileWithVerification({
      filename: 'dictengine-umd-full-data.json',
      content: fullJson,
      mime: 'application/json;charset=utf-8',
      title: 'بيانات المعجم الطبي UMEDT',
      text: `نسخة بيانات القاموس الطبي (${terms.length} مصطلح و ${sentences.length} جملة سياقية)`
    });

    if (shareRes.initiated) {
      showToast(shareRes.messageAr);
      return;
    }

    try {
      if (typeof navigator !== 'undefined' && navigator.share) {
        await navigator.share({
          title: 'بيانات المعجم الطبي UMEDT',
          text: buildAiLinguisticAuditPack(terms.slice(0, 15), sentences.slice(0, 15))
        });
        showToast('تمت مشاركة حزمة المراجعة بنجاح');
        return;
      }
    } catch {
      // Fallback to download
    }
    handleExportFullBackup();
  };

  const handleToggleDrugTopicLink = async (drugId: string, topicId: string) => {
    await toggleBidirectionalDrugTopicLink({
      drugId,
      topicId,
      topics,
      onSaveTopic: handleSaveTopic
    });
  };

  const activeFilterSummary =
    selectedCategory === 'All' && searchScope === 'all'
      ? 'Filter'
      : `${CATEGORY_META[selectedCategory]?.label} · ${SCOPE_LABELS[searchScope]}`;

  return (
    <div
      dir="rtl"
      className="min-h-screen w-full max-w-full box-border bg-slate-50 text-slate-900 dark:bg-slate-950 dark:text-slate-100 flex flex-col pb-0"
    >
      {/* Service Worker & Offline Mode Portal Notices */}
      <PWAInstallBanner
        hideHeaderButtons
        simulatedOffline={simulatedOffline}
        onToggleSimulatedOffline={handleToggleSimulatedOffline}
        onExportZipPackage={handleExportZipPackage}
        onExportJsonBackup={handleExportFullBackup}
      />

      {/* Toast Notification — z-[400] ensures visibility above Drawing (z-[260]) and Note Hub (z-[290]) */}
      {toast && (
        <div
          className={`fixed bottom-[calc(1rem+env(safe-area-inset-bottom,0px))] md:bottom-6 inset-x-4 max-w-md mx-auto z-[400] flex items-center justify-between gap-3 px-4 py-3 rounded-2xl bg-slate-900 dark:bg-slate-800 border text-white shadow-2xl ${
            toast.type === 'success'
              ? 'border-emerald-500/45'
              : 'border-amber-500/45'
          }`}
        >
          <div className="flex items-center gap-2.5 text-xs font-medium min-w-0">
            {toast.type === 'success' ? (
              <CheckCircle2 className="w-4 h-4 text-emerald-400 shrink-0" />
            ) : (
              <Info className="w-4 h-4 text-amber-400 shrink-0" />
            )}
            <span className="break-words">{toast.message}</span>
          </div>
          <button
            type="button"
            onClick={() => setToast(null)}
            className="text-slate-400 hover:text-white p-1 min-h-[36px] min-w-[36px] flex items-center justify-center shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* ====================================================================
          TOP HEADER BAR (Clean: Unified System Drawer Trigger + Brand)
         ==================================================================== */}
      <header className="sticky top-0 z-30 min-h-12 pt-0 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border-b border-slate-200 dark:border-slate-800 px-3 sm:px-6 lg:px-8 py-1.5 flex items-center justify-between gap-3 w-full box-border">
        <button
          type="button"
          onClick={() => setIsSystemDrawerOpen(true)}
          aria-label="Menu"
          title="Menu"
          className="min-h-[36px] min-w-[36px] px-2 rounded-xl border border-slate-200/80 dark:border-slate-800 bg-slate-50 dark:bg-slate-800/70 text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors shrink-0"
        >
          <Menu className="w-4 h-4" />
        </button>

        <a
          href="#home"
          onClick={(e) => {
            e.preventDefault();
            setActiveTab('home');
          }}
          className="text-sm sm:text-base font-extrabold tracking-tight text-slate-900 dark:text-white whitespace-nowrap shrink-0"
        >
          UMEDT
        </a>
      </header>

      {/* ====================================================================
          MAIN APPLICATION WORKSPACE
         ==================================================================== */}
      <main className="flex-1 w-full max-w-7xl mx-auto px-3 sm:px-4 lg:px-8 pt-3 pb-[calc(1.25rem+env(safe-area-inset-bottom,0px))] md:pt-4 md:pb-8 box-border">

        {activeTab === 'home' && (
          <SearchHub
            terms={terms}
            sentences={sentences}
            recentTermIds={recentTermIds}
            onRemoveRecentTerm={handleRemoveRecentTerm}
            onClearRecentTerms={handleClearRecentTerms}
            searchQuery={searchQuery}
            onSearchQueryChange={setSearchQuery}
            searchScope={searchScope}
            selectedCategory={selectedCategory}
            onResetFilters={() => {
              setSearchQuery('');
              setSelectedCategory('All');
              setSearchScope('all');
            }}
            onOpenFilterMenu={() =>
              setOpenMenu(openMenu === 'searchFilters' ? null : 'searchFilters')
            }
            activeFilterSummary={activeFilterSummary}
            categoryMeta={CATEGORY_META}
            termOfDay={termOfDay}
            onShuffleTermOfDay={shuffleTermOfDay}
            selectedDesktopTermId={selectedDesktopTermId}
            activeDetailTerm={activeDetailTerm}
            onOpenTermDetail={openTermDetail}
            onToggleFavoriteTerm={toggleFavoriteTerm}
            onToggleFavoriteSentence={toggleFavoriteSentence}
            onTriggerTTS={triggerTTS}
            speakingKey={speakingKey}
            onCopyToClipboard={copyToClipboard}
            copiedId={copiedId}
            renderAutoLinkedText={renderAutoLinkedText}
            onGraphChipClick={handleGraphChipClick}
            onInspectMorphologyForQuery={(word) => {
              setLibraryDraftTerm(word);
              setLibraryInitialMode('add_offline');
              setActiveTab('library');
            }}
            onAddNewTermFromQuery={() => {
              setLibraryDraftTerm(searchQuery);
              setLibraryInitialMode('add_offline');
              setActiveTab('library');
            }}
            dictionaryCategory={dictionaryCategory}
            onDictionaryCategoryChange={setDictionaryCategory}
            topics={topics}
            initialSelectedDrugId={initialSelectedDrugId}
            onInitialDrugConsumed={() => setInitialSelectedDrugId(null)}
            onOpenTopic={(topicId) => {
              setTopicsInitialTopicId(topicId);
              setActiveTab('topics');
            }}
            onToggleDrugTopicLink={handleToggleDrugTopicLink}
            onOpenDrugImport={() => {
              setLibraryInitialMode('add_offline');
              setLibraryOpenDrugImport(true);
              setActiveTab('library');
            }}
            showToast={showToast}
          />
        )}

        {activeTab === 'topics' && (
          <TopicsHub
            topics={topics}
            terms={terms}
            sentences={sentences}
            initialTopicId={topicsInitialTopicId}
            onInitialTopicConsumed={() => setTopicsInitialTopicId(null)}
            onSaveTopic={handleSaveTopic}
            onDeleteTopic={handleDeleteTopic}
            onToggleFavoriteTopic={toggleFavoriteTopic}
            onToggleFavoriteTerm={toggleFavoriteTerm}
            onToggleAlreadyKnownTerm={handleToggleAlreadyKnownTerm}
            onOpenTermDetail={openTermDetail}
            onSaveNewTermFromTopic={handleSaveManualTerm}
            onAddSentenceToExistingTerm={handleAddSentenceToTerm}
            onTriggerTTS={triggerTTS}
            onHierarchyChanged={(reason) => {
              triggerTelegramAutoSync(reason);
            }}
            onOpenFullScreenMindMapStudio={(ctx) => {
              mindMapReturnTabRef.current = 'topics';
              setMindMapContext(ctx || {});
              if (ctx?.topicId) setTopicsInitialTopicId(ctx.topicId);
              setActiveTab('mindmaps');
            }}
            onOpenDrug={(drugId) => {
              setDictionaryCategory('drugs');
              setInitialSelectedDrugId(drugId);
              setActiveTab('home');
            }}
            onOpenFlashcards={() => {
              setLibraryInitialMode('flashcards');
              setActiveTab('library');
            }}
            showToast={showToast}
          />
        )}

        {activeTab === 'mindmaps' && (
          <MindMapStudioModal
            isOpen={true}
            isStandalonePage={true}
            onClose={() => setActiveTab(mindMapReturnTabRef.current || 'home')}
            topics={topics}
            terms={terms}
            initialTopic={
              mindMapContext.topicId
                ? topics.find((t) => t.id === mindMapContext.topicId) || null
                : null
            }
            onOpenTermDetail={(term) => openTermDetail(term.id)}
            onEmbedMapInTopic={(targetTopic, mindMap) => {
              const firstSec = targetTopic.sections[0] || {
                id: `sec-${Date.now()}`,
                heading: 'الخريطة الذهنية للموضوع',
                paragraphs: [],
                contentBlocks: []
              };
              const existingBlocks = firstSec.contentBlocks || [];
              const blockIdx = existingBlocks.findIndex(
                (b) => b.type === 'mind_map' && b.mindMapData?.id === mindMap.id
              );
              const nextBlock = {
                id:
                  blockIdx >= 0
                    ? existingBlocks[blockIdx].id
                    : `blk-mm-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
                type: 'mind_map' as const,
                order: blockIdx >= 0 ? existingBlocks[blockIdx].order : existingBlocks.length,
                title: mindMap.title,
                mindMapData: mindMap
              };
              const nextBlocks =
                blockIdx >= 0
                  ? existingBlocks.map((b, i) => (i === blockIdx ? nextBlock : b))
                  : [...existingBlocks, nextBlock];
              const nextSections =
                targetTopic.sections.length > 0
                  ? targetTopic.sections.map((s, idx) =>
                      idx === 0 ? { ...s, contentBlocks: nextBlocks } : s
                    )
                  : [{ ...firstSec, contentBlocks: nextBlocks }];
              handleSaveTopic({ ...targetTopic, sections: nextSections }, true);
            }}
            onOpenLinkedTopic={(topicId) => {
              setTopicsInitialTopicId(topicId);
              setActiveTab('topics');
            }}
            showToast={showToast}
          />
        )}

        {activeTab === 'library' && (
          <LibraryView
            terms={terms}
            sentences={sentences}
            topics={topics}
            studyStats={studyStats}
            activeCollection={activeCollection}
            initialMode={libraryInitialMode}
            initialDraftTerm={libraryDraftTerm}
            initialOpenDrugImport={libraryOpenDrugImport}
            onInitialModeConsumed={() => {
              setLibraryInitialMode(undefined);
              setLibraryDraftTerm('');
              setLibraryOpenDrugImport(false);
            }}
            onOpenDrugsDictionary={() => {
              setDictionaryCategory('drugs');
              setActiveTab('home');
            }}
            onOpenCollectionsMenu={() =>
              setOpenMenu(openMenu === 'collections' ? null : 'collections')
            }
            onRecordSm2Review={handleRecordSm2Review}
            onToggleAlreadyKnownTerm={handleToggleAlreadyKnownTerm}
            onOpenTermDetail={openTermDetail}
            onToggleFavoriteTerm={toggleFavoriteTerm}
            onToggleFavoriteSentence={toggleFavoriteSentence}
            onToggleFavoriteTopic={toggleFavoriteTopic}
            onOpenTopicFromLibrary={(topicId) => {
              setTopicsInitialTopicId(topicId);
              setActiveTab('topics');
            }}
            onTriggerTTS={triggerTTS}
            onSaveManualTerm={handleSaveManualTerm}
            onCommitBatch={handleCommitBatch}
            onImportFullBackupJson={handleImportFullBackupJson}
            onImportPackageFile={handleImportPackageFile}
            onImportTopicsBatch={handleImportTopicsBatch}
            onSyncStateUpdated={({
              topics: nextTopics,
              terms: nextTerms,
              sentences: nextSentences,
              customAffixes: nextAffixes,
              customAbbreviations: nextAbbreviations
            }) => {
              setTopics(nextTopics);
              setTerms(nextTerms);
              setSentences(nextSentences);
              if (nextAffixes !== undefined) {
                setCustomAffixes(nextAffixes);
              }
              if (nextAbbreviations !== undefined) {
                setCustomAbbreviations(nextAbbreviations);
              }
              triggerTelegramAutoSync('تحديث المكتبة السحابية', {
                topics: nextTopics,
                terms: nextTerms,
                sentences: nextSentences
              });
            }}
            onUniversalImportComplete={handleUniversalImportComplete}
            onBackupNowTriggered={(reason) => triggerTelegramAutoSync(reason)}
            showToast={showToast}
          />
        )}

        {activeTab === 'settings' && (
          <div className="mb-4 rounded-3xl border border-emerald-500/30 bg-gradient-to-br from-emerald-500/10 via-slate-900/5 to-teal-500/5 dark:from-emerald-950/35 dark:via-slate-900/80 dark:to-teal-950/25 p-4 sm:p-5 space-y-3.5 shadow-sm">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
                الترجمة التلقائية العائمة
              </h3>
              <span className="px-2.5 py-1 rounded-xl bg-white/80 dark:bg-slate-800/90 border border-emerald-500/30 text-xs font-mono font-extrabold text-emerald-700 dark:text-emerald-300">
                {nativeOverlayStatus.isAndroidBridgeAvailable
                  ? `${nativeOverlayStatus.syncedCount || terms.length + customAbbreviations.length} مصطلح متزامن`
                  : `${terms.length + customAbbreviations.length} مصطلح جاهز`}
              </span>
            </div>

            {/* Live Status Indicators */}
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-2.5">
              <div className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-emerald-500/30 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    خدمة التسهيل (Accessibility)
                  </span>
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {nativeOverlayStatus.isAndroidBridgeAvailable
                      ? nativeOverlayStatus.isAccessibilityEnabled
                        ? 'مفعّلة ✓'
                        : 'غير مفعّلة'
                      : 'مفعّلة ✓'}
                  </span>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    !nativeOverlayStatus.isAndroidBridgeAvailable || nativeOverlayStatus.isAccessibilityEnabled
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                  }`}
                />
              </div>

              <div className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    البطاقة العائمة (Overlay)
                  </span>
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {nativeOverlayStatus.isAndroidBridgeAvailable
                      ? nativeOverlayStatus.canDrawOverlays
                        ? 'مسموح ✓'
                        : 'تحتاج السماح'
                      : 'مسموح ✓'}
                  </span>
                </div>
                <span
                  className={`w-2.5 h-2.5 rounded-full ${
                    !nativeOverlayStatus.isAndroidBridgeAvailable || nativeOverlayStatus.canDrawOverlays
                      ? 'bg-emerald-500'
                      : 'bg-amber-500'
                  }`}
                />
              </div>

              <div className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    الترجمة عند التحديد
                  </span>
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {nativeOverlayStatus.autoTranslateOnSelectEnabled
                      ? 'عند التحديد ✓'
                      : 'عند النسخ فقط'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const bridge = (window as unknown as {
                      UMEDAndroidBridge?: {
                        setAutoTranslateOnSelectEnabled?: (enabled: boolean) => boolean;
                      };
                    }).UMEDAndroidBridge;
                    if (bridge?.setAutoTranslateOnSelectEnabled) {
                      const next = !nativeOverlayStatus.autoTranslateOnSelectEnabled;
                      bridge.setAutoTranslateOnSelectEnabled(next);
                      refreshNativeOverlayStatus();
                      showToast(
                        next
                          ? 'تم تفعيل الترجمة فور التحديد'
                          : 'تم ضبط الترجمة عند النسخ فقط'
                      );
                    } else {
                      showToast('متاحة في تطبيق الأندرويد بعد تفعيل خدمة التسهيل', 'info');
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors ${
                    nativeOverlayStatus.autoTranslateOnSelectEnabled
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {nativeOverlayStatus.autoTranslateOnSelectEnabled ? 'مفعّل' : 'تفعيل'}
                </button>
              </div>

              <div className="p-3 rounded-2xl bg-white/80 dark:bg-slate-900/80 border border-slate-200/80 dark:border-slate-800 flex items-center justify-between gap-2">
                <div>
                  <span className="text-[11px] text-slate-500 dark:text-slate-400 block">
                    مراقب النسخ التلقائي
                  </span>
                  <span className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                    {(nativeOverlayStatus.isAndroidBridgeAvailable
                      ? nativeOverlayStatus.clipboardMonitorEnabled
                      : webCopyLookupEnabled)
                      ? 'نشط ✓'
                      : 'متوقف'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    const bridge = (window as unknown as {
                      UMEDAndroidBridge?: {
                        setClipboardMonitorEnabled?: (enabled: boolean) => boolean;
                      };
                    }).UMEDAndroidBridge;
                    if (bridge?.setClipboardMonitorEnabled) {
                      const next = !nativeOverlayStatus.clipboardMonitorEnabled;
                      bridge.setClipboardMonitorEnabled(next);
                      refreshNativeOverlayStatus();
                      showToast(
                        next
                          ? 'تم تفعيل مراقب النسخ التلقائي'
                          : 'تم إيقاف مراقب النسخ التلقائي'
                      );
                    } else {
                      const next = !webCopyLookupEnabled;
                      setWebCopyLookupEnabled(next);
                      try {
                        window.localStorage.setItem('umed_instant_copy_popup_v1', String(next));
                      } catch {
                        // ignore
                      }
                      showToast(
                        next
                          ? 'تم تفعيل الترجمة الفورية عند النسخ'
                          : 'تم إيقاف الترجمة الفورية عند النسخ'
                      );
                    }
                  }}
                  className={`px-2.5 py-1 rounded-lg text-[11px] font-extrabold transition-colors ${
                    (nativeOverlayStatus.isAndroidBridgeAvailable
                      ? nativeOverlayStatus.clipboardMonitorEnabled
                      : webCopyLookupEnabled)
                      ? 'bg-emerald-600 text-white'
                      : 'bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-300'
                  }`}
                >
                  {(nativeOverlayStatus.isAndroidBridgeAvailable
                    ? nativeOverlayStatus.clipboardMonitorEnabled
                    : webCopyLookupEnabled)
                    ? 'مفعّل'
                    : 'تفعيل'}
                </button>
              </div>
            </div>

            {/* Action Buttons */}
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                onClick={() => {
                  const bridge = (window as unknown as {
                    UMEDAndroidBridge?: { openUmedtAccessibilitySettings?: () => void };
                  }).UMEDAndroidBridge;
                  if (bridge?.openUmedtAccessibilitySettings) {
                    bridge.openUmedtAccessibilitySettings();
                  } else {
                    showToast('تعمل داخل تطبيق الأندرويد (APK)', 'info');
                  }
                }}
                className="min-h-[40px] rounded-xl bg-emerald-600 hover:bg-emerald-500 px-3.5 text-xs font-extrabold text-white transition-colors shadow-sm"
              >
                1. تفعيل خدمة التسهيل
              </button>

              <button
                type="button"
                onClick={() => {
                  const bridge = (window as unknown as {
                    UMEDAndroidBridge?: { openUmedtOverlaySettings?: () => void };
                  }).UMEDAndroidBridge;
                  if (bridge?.openUmedtOverlaySettings) {
                    bridge.openUmedtOverlaySettings();
                  } else {
                    showToast('مفعّلة تلقائيًا في هذه البيئة', 'info');
                  }
                }}
                className="min-h-[40px] rounded-xl bg-teal-700 hover:bg-teal-600 px-3.5 text-xs font-extrabold text-white transition-colors"
              >
                2. السماح بالبطاقة العائمة
              </button>

              <button
                type="button"
                onClick={async () => {
                  const bridge = (window as unknown as {
                    UMEDAndroidBridge?: { checkClipboardAndShowCardNow?: () => boolean };
                  }).UMEDAndroidBridge;
                  if (bridge?.checkClipboardAndShowCardNow) {
                    const found = bridge.checkClipboardAndShowCardNow();
                    if (!found) {
                      showToast('الكلمة المنسوخة غير موجودة في القاموس المحلي', 'info');
                    }
                    return;
                  }
                  try {
                    const nativeBridge = (window as unknown as {
                      UMEDAndroidBridge?: { readClipboardText?: () => string };
                    }).UMEDAndroidBridge;
                    let clipText = '';
                    if (typeof nativeBridge?.readClipboardText === 'function') {
                      clipText = (nativeBridge.readClipboardText() || '').trim();
                    } else if (navigator.clipboard && navigator.clipboard.readText) {
                      clipText = (await navigator.clipboard.readText()).trim();
                    }
                    if (!clipText) {
                      showToast('الحافظة فارغة حاليًا', 'info');
                      return;
                    }
                    const match = findCopiedDictionaryMatch(clipText);
                    if (match) {
                      showFloatingCopiedTranslationCard(match);
                    } else {
                      showToast(`لم يتم العثور على "${clipText.slice(0, 28)}" في القاموس المحلي`, 'info');
                    }
                    return;
                  } catch {
                    // Fallback below
                  }
                  showToast('انسخ أي مصطلح طبي لعرض بطاقته العائمة', 'info');
                }}
                className="min-h-[40px] rounded-xl border border-emerald-500/40 bg-emerald-500/10 hover:bg-emerald-500/20 px-3.5 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 transition-colors"
              >
                ترجمة المنسوخ الآن
              </button>

              <button
                type="button"
                onClick={() => {
                  const sampleTerm = terms[0] || {
                    id: 'sample-popup-term',
                    term: 'Thrombocytopenia',
                    translation: 'نقص الصفيحات الدموية',
                    phonetic: '/ˌθrɒmboʊˌsaɪtoʊˈpiːniə/',
                    pos: 'Noun',
                    category: 'Medical',
                    definitionAr:
                      'انخفاض غير طبيعي في عدد الصفيحات الدموية في الدم مما يزيد قابلية النزف.',
                    definitionEn: 'Abnormally low level of platelets in the circulating blood.',
                    examples: [
                      {
                        en: 'Heparin-induced thrombocytopenia requires immediate discontinuation of heparin.',
                        ar: 'يتطلب نقص الصفيحات المحدث بالهيبارين إيقاف الهيبارين فورًا.'
                      }
                    ]
                  };
                  const samplePayload = {
                    id: sampleTerm.id,
                    term: sampleTerm.term,
                    translation: sampleTerm.translation,
                    phonetic: sampleTerm.phonetic || '/ˈmɛdɪkəl/',
                    pos: sampleTerm.pos || 'Noun',
                    category: sampleTerm.category || 'Medical',
                    definitionAr: sampleTerm.definitionAr,
                    definitionEn: sampleTerm.definitionEn,
                    exampleEn: sampleTerm.examples?.[0]?.en || '',
                    exampleAr: sampleTerm.examples?.[0]?.ar || ''
                  };
                  const bridge = (window as unknown as {
                    UMEDAndroidBridge?: {
                      testFloatingTranslationCard?: (json: string) => boolean;
                    };
                  }).UMEDAndroidBridge;
                  if (bridge?.testFloatingTranslationCard) {
                    bridge.testFloatingTranslationCard(JSON.stringify(samplePayload));
                  }
                  showFloatingCopiedTranslationCard(samplePayload);
                }}
                className="min-h-[40px] rounded-xl border border-teal-500/40 bg-teal-500/10 hover:bg-teal-500/20 px-3.5 text-xs font-extrabold text-teal-700 dark:text-teal-300 transition-colors"
              >
                معاينة البطاقة
              </button>
            </div>
          </div>
        )}

        {activeTab === 'settings' && (
          <SettingsView
            isDark={isDark}
            onToggleDark={setIsDark}
            fontFamily={fontFamily}
            onChangeFontFamily={(nextFont) => {
              setFontFamily(nextFont);
            }}
            fontSizeScale={fontSizeScale}
            onChangeFontSizeScale={(nextScale) => {
              setFontSizeScale(nextScale);
              const pctMap: Record<AppFontSizeScale, number> = {
                auto: 85,
                sm: 75,
                md: 85,
                lg: 95,
                xl: 100
              };
              if (nextScale !== 'auto' && Math.abs(fontScalePercent - pctMap[nextScale]) > 3) {
                setFontScalePercent(pctMap[nextScale]);
              }
            }}
            fontScalePercent={fontScalePercent}
            onChangeFontScalePercent={(nextPct) => {
              setFontScalePercent(Math.max(75, Math.min(100, nextPct)));
            }}
            colorTheme={colorTheme}
            onChangeColorTheme={(nextTheme) => {
              setColorTheme(nextTheme);
              showToast('تم تطبيق الثيم المختار');
            }}
            conflictPolicy={conflictPolicy}
            onChangeConflictPolicy={(nextPolicy) => {
              setConflictPolicy(nextPolicy);
              showToast('تم تحديث سياسة معالجة المصطلحات المكررة');
            }}
            simulatedOffline={simulatedOffline}
            onToggleSimulatedOffline={handleToggleSimulatedOffline}
            recentTermsCount={recentTermIds.length}
            onClearRecentTerms={handleClearRecentTerms}
            dbMetrics={dbMetrics}
            versionMetadata={versionMetadata}
            onlineUpdateConfig={onlineUpdateConfig}
            onlineUpdateStatus={onlineUpdateStatus}
            onUpdateOnlineConfig={handleUpdateOnlineConfig}
            onCheckForUpdates={handleCheckForUpdates}
            onRunLiveServerOtaTest={handleRunLiveServerOtaTest}
            onRollbackToPreviousVersion={handleRollbackToPreviousVersion}
            backupHistory={backupHistory}
            onCreateManualBackup={handleCreateManualBackup}
            onRestoreBackupById={handleRestoreBackupById}
            onDeleteBackupById={handleDeleteBackupById}
            onExportBackup={handleExportFullBackup}
            onExportZipPackage={handleExportZipPackage}
            onImportPackageFile={handleImportPackageFile}
            onShareDataFile={handleShareDataFile}
            telegramConfig={telegramConfig}
            onUpdateTelegramConfig={handleUpdateTelegramConfig}
            onTriggerTelegramBackupNow={handleTriggerTelegramBackupNow}
            onRestoreFromTelegramNow={handleRestoreFromTelegramNow}
            currentDataSummary={currentDataSummary}
            lastImportedOrCopiedSummary={lastImportedOrCopiedSummary}
            onResetDefaults={() => {
              clearLocallyRemovedRegistry();
              const defaults = resetToDefaults();
              setTerms(defaults.terms);
              setSentences(defaults.sentences);
              setTopics(defaults.topics);
              setCustomAffixes(defaults.customAffixes);
              setCustomAbbreviations(defaults.customAbbreviations);
              setStudyStats(defaults.studyStats);
              setVocabularyPlan(
                syncWeeklyCycleForDate(defaults.vocabularyPlan ?? loadVocabularyPlan())
              );
              setVersionMetadata(defaults.versionMetadata);
              setBackupHistory(loadBackupHistory());
              setInitialSelectedDrugId(null);
              setTopicsInitialTopicId(null);
              setDataRevision((prev) => prev + 1);
              showToast('تمت استعادة البيانات الافتراضية الكاملة');
            }}
            lastBackupTime={lastBackupTime}
          />
        )}
      </main>

      {/* ====================================================================
          INSTANT FLOATING COPIED-TERM TRANSLATION CARD
         ==================================================================== */}
      {floatingCopiedCard && (
        <div
          dir="rtl"
          className="fixed top-[calc(env(safe-area-inset-top,0px)+0.75rem)] inset-x-3 sm:inset-x-auto sm:left-1/2 sm:-translate-x-1/2 sm:w-full sm:max-w-md z-[95] rounded-3xl bg-slate-900 text-white border-2 border-emerald-500 shadow-2xl p-4 space-y-2.5 animate-in fade-in slide-in-from-top-3 duration-200"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-[11px] font-extrabold text-emerald-400 flex items-center gap-1.5">
              <span>⚡ قاموس UMEDT الفوري</span>
              {floatingCopiedCard.category && (
                <span className="px-2 py-0.5 rounded-md bg-slate-800 border border-slate-700 text-slate-300 text-[10px]">
                  {floatingCopiedCard.category}
                  {floatingCopiedCard.pos ? ` · ${floatingCopiedCard.pos}` : ''}
                </span>
              )}
            </span>
            <button
              type="button"
              onClick={() => setFloatingCopiedCard(null)}
              className="w-7 h-7 rounded-lg bg-slate-800 hover:bg-slate-700 text-slate-300 flex items-center justify-center"
              aria-label="إغلاق البطاقة العائمة"
            >
              <X className="w-3.5 h-3.5" />
            </button>
          </div>

          {floatingCopiedCard.matchedInput &&
            floatingCopiedCard.matchedInput.toLowerCase() !== floatingCopiedCard.term.toLowerCase() &&
            floatingCopiedCard.matchedInput.toLowerCase() !==
              floatingCopiedCard.translation.toLowerCase() && (
              <div className="text-[11px] text-sky-400 font-bold">
                تطابق مع المنسوخ: &ldquo;{floatingCopiedCard.matchedInput}&rdquo;
              </div>
            )}

          <div dir="ltr" className="flex items-baseline justify-between gap-2">
            <h4 className="text-lg font-extrabold text-white tracking-tight">
              {floatingCopiedCard.term}
            </h4>
            {floatingCopiedCard.phonetic && (
              <span className="text-xs font-mono text-slate-400">
                {floatingCopiedCard.phonetic}
              </span>
            )}
          </div>

          <div className="p-2.5 rounded-2xl bg-emerald-950/90 border border-emerald-500/60 text-emerald-200 font-extrabold text-sm">
            {floatingCopiedCard.translation}
          </div>

          {floatingCopiedCard.definitionAr && (
            <p className="text-xs text-slate-200 leading-relaxed line-clamp-3">
              {floatingCopiedCard.definitionAr}
            </p>
          )}
          {floatingCopiedCard.definitionEn && (
            <p dir="ltr" className="text-[11px] text-slate-400 leading-relaxed line-clamp-2 text-left">
              {floatingCopiedCard.definitionEn}
            </p>
          )}

          <div className="flex items-center gap-2 pt-1">
            <button
              type="button"
              onClick={() =>
                triggerTTS(floatingCopiedCard.term, `floating-copy-tts-${floatingCopiedCard.term}`)
              }
              className="flex-1 min-h-[36px] rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Volume2 className="w-3.5 h-3.5" />
              <span>نطق المصطلح</span>
            </button>
            <button
              type="button"
              onClick={() =>
                copyToClipboard(
                  floatingCopiedCard.translation,
                  `floating-copy-tr-${floatingCopiedCard.term}`,
                  'تم نسخ الترجمة العربية'
                )
              }
              className="flex-1 min-h-[36px] rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-slate-200 text-xs font-extrabold flex items-center justify-center gap-1.5"
            >
              <Copy className="w-3.5 h-3.5" />
              <span>نسخ الترجمة</span>
            </button>
            {floatingCopiedCard.id &&
              terms.some((t) => t.id === floatingCopiedCard.id) && (
                <button
                  type="button"
                  onClick={() => {
                    const targetId = floatingCopiedCard.id!;
                    setFloatingCopiedCard(null);
                    openTermDetail(targetId);
                  }}
                  className="min-h-[36px] px-3 rounded-xl bg-slate-800 hover:bg-slate-700 border border-slate-700 text-emerald-400 text-xs font-extrabold"
                >
                  التفاصيل
                </button>
              )}
          </div>
        </div>
      )}

      {/* ====================================================================
          CONTEXTUAL FULL TERM DETAIL SHEET
         ==================================================================== */}
      {detailTermId && activeDetailTerm && (
        <TermDetailSheet
          activeDetailTerm={activeDetailTerm}
          terms={terms}
          sentences={sentences}
          detailHistory={detailHistory}
          categoryMeta={CATEGORY_META}
          speakingKey={speakingKey}
          copiedId={copiedId}
          concordanceMatches={concordanceMatches}
          suggestedRelations={activeTermSuggestedRelations}
          onBack={handleBackInDetailSheet}
          onClose={closeDetailSheet}
          onOpenTermDetail={openTermDetail}
          onToggleFavorite={toggleFavoriteTerm}
          onToggleAlreadyKnownTerm={handleToggleAlreadyKnownTerm}
          onTriggerTTS={triggerTTS}
          onCopyToClipboard={copyToClipboard}
          renderAutoLinkedText={renderAutoLinkedText}
          onGraphChipClick={handleGraphChipClick}
          onUpdateTerm={handleUpdateTerm}
          onDeleteTerm={handleDeleteTerm}
          onAddSentenceToTerm={handleAddSentenceToTerm}
          showToast={showToast}
        />
      )}

      {/* ====================================================================
          GLOBAL SYSTEM SLIDE-OVER SIDE DRAWER
         ==================================================================== */}
      {isSystemDrawerOpen && (
        <div
          onClick={() => setIsSystemDrawerOpen(false)}
          className="fixed inset-0 z-[110] bg-black/50 backdrop-blur-xs flex justify-start"
        >
          <aside
            onClick={(e) => e.stopPropagation()}
            aria-label="القائمة الجانبية للنظام"
            className="h-[100dvh] max-h-[100dvh] w-[min(84vw,310px)] bg-white dark:bg-slate-900 border-l border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="min-w-0">
                <div className="text-sm font-black tracking-tight text-slate-900 dark:text-white">
                  UMEDT
                </div>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate mt-0.5 tabular-nums">
                  {terms.length.toLocaleString()} مصطلح · {drugsTotalCount.toLocaleString()} دواء · {topics.length.toLocaleString()} موضوع
                </p>
              </div>
              <button
                type="button"
                onClick={() => setIsSystemDrawerOpen(false)}
                aria-label="إغلاق القائمة الجانبية"
                className="min-h-[34px] min-w-[34px] rounded-lg border border-slate-200 dark:border-slate-700 text-slate-500 hover:text-slate-900 dark:hover:text-white flex items-center justify-center shrink-0"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto overscroll-contain px-3 pt-3 pb-[calc(2rem+env(safe-area-inset-bottom,12px))] space-y-4">
              {/* Main Navigation */}
              <div className="space-y-1">
                <div className="px-2 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  Navigation
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setDictionaryCategory('terms');
                    setActiveTab('home');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'home' && dictionaryCategory === 'terms'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Search className="w-4 h-4 shrink-0" />
                    <span>Terms</span>
                  </span>
                  <span className="font-mono text-[10px] opacity-80">
                    {terms.length.toLocaleString()}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setDictionaryCategory('drugs');
                    setActiveTab('home');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'home' && dictionaryCategory === 'drugs'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Pill className="w-4 h-4 shrink-0" />
                    <span>Drugs</span>
                  </span>
                  <span className="font-mono text-[10px] opacity-80">
                    {drugsTotalCount.toLocaleString()}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setActiveTab('topics');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'topics'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <BookOpen className="w-4 h-4 shrink-0" />
                    <span>Topics</span>
                  </span>
                  <span className="font-mono text-[10px] opacity-80">
                    {topics.length.toLocaleString()}
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    mindMapReturnTabRef.current = activeTab;
                    setActiveTab('mindmaps');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'mindmaps'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <GitFork className="w-4 h-4 shrink-0" />
                    <span>Maps</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setLibraryInitialMode('hub');
                    setActiveTab('library');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'library'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Star className="w-4 h-4 shrink-0" />
                    <span>Library</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setActiveTab('settings');
                    setIsSystemDrawerOpen(false);
                  }}
                  className={`w-full min-h-[40px] px-3 py-2 rounded-xl text-xs font-bold flex items-center justify-between transition-colors ${
                    activeTab === 'settings'
                      ? 'bg-emerald-600 text-white'
                      : 'text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80'
                  }`}
                >
                  <span className="flex items-center gap-2.5">
                    <Settings className="w-4 h-4 shrink-0" />
                    <span>Settings</span>
                  </span>
                </button>
              </div>

              {/* Hidden Study & Import Shortcuts */}
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1">
                <div className="px-2 pb-1 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  Study
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setLibraryInitialMode('favorites');
                    setActiveTab('library');
                    setIsSystemDrawerOpen(false);
                  }}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center gap-2.5 transition-colors"
                >
                  <Star className="w-3.5 h-3.5 text-amber-500 shrink-0" />
                  <span>Favorites</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setLibraryInitialMode('flashcards');
                    setActiveTab('library');
                    setIsSystemDrawerOpen(false);
                  }}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center gap-2.5 transition-colors"
                >
                  <Brain className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Flashcards</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setDetailTermId(null);
                    setLibraryInitialMode('add_offline');
                    setLibraryOpenDrugImport(true);
                    setActiveTab('library');
                    setIsSystemDrawerOpen(false);
                  }}
                  className="w-full min-h-[38px] px-3 py-1.5 rounded-xl text-xs font-bold text-slate-700 dark:text-slate-200 hover:bg-slate-100 dark:hover:bg-slate-800/80 flex items-center gap-2.5 transition-colors"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400 shrink-0" />
                  <span>Import</span>
                </button>
              </div>

              {/* Appearance Controls */}
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-2">
                <div className="px-2 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  Display
                </div>
                <button
                  type="button"
                  onClick={() => setIsDark((prev) => !prev)}
                  className="w-full min-h-[38px] px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 flex items-center justify-between transition-colors hover:border-emerald-400"
                >
                  <span className="flex items-center gap-2">
                    {isDark ? (
                      <Sun className="w-4 h-4 text-amber-400" />
                    ) : (
                      <Moon className="w-4 h-4 text-slate-600" />
                    )}
                    <span>Theme</span>
                  </span>
                  <span className="text-[10px] text-slate-400">
                    {isDark ? 'Dark' : 'Light'}
                  </span>
                </button>

                <div className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 flex items-center justify-between gap-2">
                  <span className="text-xs font-bold text-slate-700 dark:text-slate-200">
                    Size
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      aria-label="Decrease font size"
                      onClick={() =>
                        setFontScalePercent((prev) => Math.max(75, prev - 5))
                      }
                      className="min-h-[30px] min-w-[30px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300"
                    >
                      <Minus className="w-3.5 h-3.5" />
                    </button>
                    <span dir="ltr" className="text-xs font-mono font-bold w-10 text-center">
                      {fontScalePercent}%
                    </span>
                    <button
                      type="button"
                      aria-label="Increase font size"
                      onClick={() =>
                        setFontScalePercent((prev) => Math.min(100, prev + 5))
                      }
                      className="min-h-[30px] min-w-[30px] rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 flex items-center justify-center text-slate-600 dark:text-slate-300"
                    >
                      <Plus className="w-3.5 h-3.5" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Quick Backups */}
              <div className="pt-3 border-t border-slate-200/80 dark:border-slate-800 space-y-1.5">
                <div className="px-2 pb-0.5 text-[11px] font-bold text-slate-400 dark:text-slate-500">
                  Backup
                </div>
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      handleExportFullBackup();
                      setIsSystemDrawerOpen(false);
                    }}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    <Download className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>JSON</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      handleExportZipPackage();
                      setIsSystemDrawerOpen(false);
                    }}
                    className="min-h-[36px] px-2.5 py-1.5 rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50 dark:bg-slate-950 hover:border-emerald-400 text-[11px] font-bold text-slate-700 dark:text-slate-200 flex items-center justify-center gap-1.5"
                  >
                    <Archive className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                    <span>ZIP</span>
                  </button>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    setIsSystemDrawerOpen(false);
                    if (!telegramConfig.botToken || !telegramConfig.chatId) {
                      setActiveTab('settings');
                      showToast('يرجى ضبط إعدادات بوت تليجرام أولاً من الإعدادات', 'info');
                      return;
                    }
                    void handleTriggerTelegramBackupNow();
                  }}
                  className="w-full min-h-[36px] px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold flex items-center justify-center gap-1.5 transition-colors"
                >
                  <Send className="w-3.5 h-3.5" />
                  <span>Telegram</span>
                </button>
              </div>
            </div>
          </aside>
        </div>
      )}

      {/* ====================================================================
          IN-PAGE COMPACT POPUP CARDS (SEARCH FILTERS & COLLECTIONS)
         ==================================================================== */}
      {openMenu && (
        <div
          onClick={() => setOpenMenu(null)}
          className="fixed inset-0 z-50 bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-sm max-h-[80dvh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            {/* 1. Search Filters & Scope Popup Card */}
            {openMenu === 'searchFilters' && (
              <>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    نطاق البحث والتخصصات
                  </h3>
                  <button
                    type="button"
                    onClick={() => setOpenMenu(null)}
                    aria-label="إغلاق"
                    className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-3.5">
                  <div className="space-y-1.5">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      نطاق البحث:
                    </span>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(['all', 'terms', 'definitions', 'examples'] as const).map((sc) => (
                        <button
                          key={sc}
                          type="button"
                          onClick={() => setSearchScope(sc)}
                          className={`h-8 px-2.5 rounded-lg text-[11px] font-bold border transition-colors ${
                            searchScope === sc
                              ? 'bg-emerald-600 text-white border-emerald-600 dark:bg-emerald-500 dark:text-slate-950'
                              : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                          }`}
                        >
                          {SCOPE_LABELS[sc]}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="space-y-1.5 pt-2.5 border-t border-slate-200/80 dark:border-slate-800">
                    <span className="text-[11px] font-bold text-slate-500 block">
                      التخصص المعجمي:
                    </span>
                    <div className="space-y-1">
                      {Object.entries(CATEGORY_META).map(([catKey, meta]) => {
                        const IconComp = meta.icon;
                        const active = selectedCategory === catKey;
                        return (
                          <button
                            key={catKey}
                            type="button"
                            onClick={() => {
                              setSelectedCategory(catKey);
                              setOpenMenu(null);
                            }}
                            className={`w-full h-9 px-3 rounded-lg text-xs font-bold flex items-center justify-between border transition-colors ${
                              active
                                ? 'bg-emerald-500/15 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                                : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                            }`}
                          >
                            <span className="flex items-center gap-2">
                              <IconComp className="w-3.5 h-3.5 shrink-0" />
                              <span>{meta.label}</span>
                            </span>
                            <span className="font-mono text-[11px] tabular-nums">
                              {categoryCounts[catKey]}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </div>
                </div>
              </>
            )}

            {/* 2. Collections Picker Popup Card */}
            {openMenu === 'collections' && (
              <>
                <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
                  <h3 className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white">
                    اختر مجموعة المفضلة
                  </h3>
                  <button
                    type="button"
                    onClick={() => setOpenMenu(null)}
                    aria-label="إغلاق"
                    className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 text-slate-400 hover:text-slate-900 dark:hover:text-white flex items-center justify-center"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </div>

                <div className="flex-1 overflow-y-auto p-3.5 space-y-1.5">
                  {availableCollections.map((col) => (
                    <button
                      key={col}
                      type="button"
                      onClick={() => {
                        setActiveCollection(col);
                        setOpenMenu(null);
                      }}
                      className={`w-full h-9 px-3 rounded-lg border text-right text-xs font-bold flex items-center justify-between transition-colors ${
                        activeCollection === col
                          ? 'bg-emerald-500/10 border-emerald-500 text-emerald-700 dark:text-emerald-300'
                          : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800'
                      }`}
                    >
                      <span>{col}</span>
                      {activeCollection === col && (
                        <Check className="w-3.5 h-3.5 text-emerald-500" />
                      )}
                    </button>
                  ))}
                </div>
              </>
            )}
          </div>
        </div>
      )}

      {/* ====================================================================
          MINI BOTTOM-SHEET PREVIEW FOR DOTTED AUTO-LINKED TERMS
         ==================================================================== */}
      {previewTerm && (
        <div
          onClick={() => setPreviewTerm(null)}
          className="fixed inset-0 z-50 bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-xl max-h-[85vh] overflow-y-auto rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 p-5 sm:p-6 space-y-4 shadow-2xl"
          >

            <div className="flex items-start justify-between gap-2">
              <div>
                <span className="text-xs text-emerald-600 dark:text-emerald-400 font-semibold block">
                  {CATEGORY_META[resolveTermVocabCategory(previewTerm)]?.label}
                  {previewTerm.umdCode ? ` · ${previewTerm.umdCode}` : ''}
                </span>
                <h3 dir="ltr" className="text-xl font-extrabold text-left mt-0.5">
                  {previewTerm.aliasName
                    ? `${previewTerm.aliasName} → ${previewTerm.term}`
                    : previewTerm.term}
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setPreviewTerm(null)}
                className="min-h-[40px] min-w-[40px] flex items-center justify-center rounded-xl bg-slate-100 dark:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="flex items-center justify-between gap-2 p-3.5 rounded-2xl bg-emerald-500/10 border border-emerald-500/30">
              <span className="text-base font-bold text-emerald-700 dark:text-emerald-300">
                {previewTerm.translation}
              </span>
              <span dir="ltr" className="text-xs font-mono text-slate-500">
                {previewTerm.phonetic}
              </span>
            </div>

            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                الشرح والتعريف:
              </span>
              <p className="text-xs text-slate-600 dark:text-slate-300 leading-relaxed">
                {previewTerm.definitionAr}
              </p>
            </div>

            {previewTerm.examples && previewTerm.examples.length > 0 && (
              <div className="space-y-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                <span className="text-xs font-bold text-slate-800 dark:text-slate-200 block">
                  الجمل السياقية الخاصة بالمصطلح ({previewTerm.examples.length}):
                </span>
                <div className="space-y-2">
                  {previewTerm.examples.map((ex, idx) => (
                    <div
                      key={idx}
                      className="p-3 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 space-y-1"
                    >
                      <p
                        dir="ltr"
                        className="text-xs text-slate-800 dark:text-slate-200 font-medium text-left"
                      >
                        {ex.en}
                      </p>
                      <p className="text-xs text-emerald-800 dark:text-emerald-300">
                        {ex.ar}
                      </p>
                    </div>
                  ))}
                </div>
              </div>
            )}

            <div className="flex items-center gap-2 pt-2">
              <button
                type="button"
                onClick={() => openTermDetail(previewTerm.id)}
                className="flex-1 min-h-[44px] py-3 px-4 rounded-2xl bg-emerald-600 text-white dark:bg-emerald-500 dark:text-slate-950 font-extrabold text-xs flex items-center justify-center gap-2"
              >
                <span>فتح بطاقة المصطلح الكاملة</span>
                <ArrowRight className="w-4 h-4 rotate-180" />
              </button>
              <button
                type="button"
                onClick={() =>
                  triggerTTS(previewTerm.term, `preview-tts-${previewTerm.id}`)
                }
                className="min-h-[44px] min-w-[44px] flex items-center justify-center rounded-2xl bg-slate-100 dark:bg-slate-800 text-emerald-600 dark:text-emerald-400"
              >
                <Volume2 className="w-4 h-4" />
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
