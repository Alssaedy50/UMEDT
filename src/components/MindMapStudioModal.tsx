import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import {
  X,
  Plus,
  Sparkles,
  Upload,
  Network,
  Copy,
  Check,
  AlertCircle,
  ArrowRight,
  Clock3,
  CalendarClock,
  Trash2,
  Edit3,
  ExternalLink,
  Save,
  Box
} from 'lucide-react';
import { DictionaryTerm, TopicArticle } from '../types/lexicon';
import { MindMapColorMode, MindMapDocument, MindMapStyle } from '../types/mindMap';
import {
  loadMindMaps,
  upsertMindMap,
  deleteMindMap,
  createBlankMindMap,
  MIND_MAPS_UPDATED_EVENT
} from '../services/mindMapStorageService';
import {
  parseMindMapInput,
  buildMindMapGenerationPrompt
} from '../services/mindMapImportService';
import { MIND_MAP_COLOR_MODES } from '../services/mindMapColorEngine';
import { InteractiveMindMapCanvas } from './InteractiveMindMapCanvas';
import { MindMapFullScreenViewer } from './MindMapFullScreenViewer';
import { MindMapSimulationsSection } from './MindMapSimulationsSection';
import { parseUploadedFile } from '../services/fileParserService';
import { MobileSafeNumericInput } from './MobileSafeInput';
import { isLatinLeadText, formatMindMapCountsAr } from '../utils/bidiHelper';
import { loadDraft, saveDraft, clearDraft } from '../utils/draftStorage';

interface MindMapStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  topics: TopicArticle[];
  terms?: DictionaryTerm[];
  initialTopic?: TopicArticle | null;
  initialMindMapId?: string | null;
  isStandalonePage?: boolean;
  onEmbedMapInTopic?: (topic: TopicArticle, mindMap: MindMapDocument) => void;
  onOpenLinkedTopic?: (topicId: string) => void;
  onOpenTermDetail?: (term: DictionaryTerm) => void;
  backLabel?: string;
  showToast: (msg: string, type?: string) => void;
}

const CREATE_DRAFT_KEY = 'mindmap_create_v1';
const IMPORT_DRAFT_KEY = 'mindmap_import_v1';

export const MindMapStudioModal: React.FC<MindMapStudioModalProps> = ({
  isOpen,
  onClose,
  topics,
  terms = [],
  initialTopic = null,
  initialMindMapId = null,
  isStandalonePage = false,
  onEmbedMapInTopic,
  onOpenLinkedTopic,
  onOpenTermDetail,
  backLabel,
  showToast
}) => {
  const initialCreateDraft = useMemo(
    () =>
      loadDraft(CREATE_DRAFT_KEY, {
        title: '',
        topicId: '',
        style: 'hierarchical' as MindMapStyle,
        colorMode: 'branch' as MindMapColorMode
      }),
    []
  );
  const initialImportDraft = useMemo(
    () =>
      loadDraft(IMPORT_DRAFT_KEY, {
        importText: '',
        importFileName: '',
        linkedTopicId: '',
        preferredStyle: 'auto' as MindMapStyle | 'auto',
        importColorMode: 'branch' as MindMapColorMode,
        promptTopic: '',
        promptNodeCount: '',
        promptStyle: 'hierarchical' as MindMapStyle,
        promptOutputFormat: 'text' as 'text' | 'file',
        promptIncludeArabic: false
      }),
    []
  );

  const [allMaps, setAllMaps] = useState<MindMapDocument[]>(() => loadMindMaps());
  const [scopeTopicId, setScopeTopicId] = useState<string>(initialTopic?.id || 'ALL');
  const [activeMapId, setActiveMapId] = useState<string | null>(initialMindMapId || null);
  const [studioMode, setStudioMode] = useState<'list' | 'create' | 'import' | 'canvas' | 'viewer'>('list');
  const [contentTypeTab, setContentTypeTab] = useState<'mindmaps' | 'simulations'>('mindmaps');
  const [confirmDeleteMapId, setConfirmDeleteMapId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<'updated' | 'created' | 'name'>('updated');
  const [creationTitle, setCreationTitle] = useState(
    initialTopic?.titleEn || initialTopic?.title || initialCreateDraft.title
  );
  const [creationTopicId, setCreationTopicId] = useState(
    initialTopic?.id || initialCreateDraft.topicId
  );
  const [creationStyle, setCreationStyle] = useState<MindMapStyle>(initialCreateDraft.style);
  const [creationColorMode, setCreationColorMode] = useState<MindMapColorMode>(
    initialCreateDraft.colorMode
  );
  const [importLinkedTopicId, setImportLinkedTopicId] = useState(
    initialTopic?.id || initialImportDraft.linkedTopicId
  );

  // Importer state
  const [importText, setImportText] = useState<string>(initialImportDraft.importText);
  const [importFileName, setImportFileName] = useState<string>(initialImportDraft.importFileName);
  const [preferredStyle, setPreferredStyle] = useState<MindMapStyle | 'auto'>(
    initialImportDraft.preferredStyle
  );
  const [importColorMode, setImportColorMode] = useState<MindMapColorMode>(
    initialImportDraft.importColorMode
  );
  const [copiedPromptKey, setCopiedPromptKey] = useState<string | null>(null);
  const [promptTopic, setPromptTopic] = useState(
    initialTopic?.titleEn || initialTopic?.title || initialImportDraft.promptTopic
  );
  const [promptNodeCount, setPromptNodeCount] = useState('');
  const [promptStyle, setPromptStyle] = useState<MindMapStyle>(initialImportDraft.promptStyle);
  const [promptOutputFormat, setPromptOutputFormat] = useState<'text' | 'file'>(
    initialImportDraft.promptOutputFormat
  );
  const [promptIncludeArabic, setPromptIncludeArabic] = useState(
    initialImportDraft.promptIncludeArabic
  );
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  const historyEntryRef = useRef(false);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (initialImportDraft.promptNodeCount) {
      setPromptNodeCount(initialImportDraft.promptNodeCount);
    }
  }, [initialImportDraft.promptNodeCount]);

  // Persist manual creation draft
  useEffect(() => {
    if (!creationTitle.trim() && !creationTopicId) {
      clearDraft(CREATE_DRAFT_KEY);
      return;
    }
    saveDraft(CREATE_DRAFT_KEY, {
      title: creationTitle,
      topicId: creationTopicId,
      style: creationStyle,
      colorMode: creationColorMode
    });
  }, [creationTitle, creationTopicId, creationStyle, creationColorMode]);

  // Persist import & prompt draft
  useEffect(() => {
    const hasImportDraft = Boolean(
      importText.trim() ||
        importFileName.trim() ||
        promptTopic.trim() ||
        promptNodeCount.trim()
    );
    if (!hasImportDraft) {
      clearDraft(IMPORT_DRAFT_KEY);
      return;
    }
    saveDraft(IMPORT_DRAFT_KEY, {
      importText,
      importFileName,
      linkedTopicId: importLinkedTopicId,
      preferredStyle,
      importColorMode,
      promptTopic,
      promptNodeCount,
      promptStyle,
      promptOutputFormat,
      promptIncludeArabic
    });
  }, [
    importText,
    importFileName,
    importLinkedTopicId,
    preferredStyle,
    importColorMode,
    promptTopic,
    promptNodeCount,
    promptStyle,
    promptOutputFormat,
    promptIncludeArabic
  ]);

  const hasUnsavedDraft =
    (studioMode === 'create' && Boolean(creationTitle.trim())) ||
    (studioMode === 'import' && Boolean(importText.trim() || promptTopic.trim())) ||
    studioMode === 'canvas';

  const requestClose = useCallback(() => {
    if (isStandalonePage) {
      if (studioMode !== 'list') {
        setStudioMode('list');
      }
      return;
    }
    if (historyEntryRef.current) {
      historyEntryRef.current = false;
      window.history.back();
    } else {
      onCloseRef.current();
    }
  }, [isStandalonePage, studioMode]);

  // Only push/pop modal history when opened as an overlay modal (NOT when rendered as the stable Mind Maps page)
  useEffect(() => {
    if (!isOpen || isStandalonePage || typeof window === 'undefined') return;
    const overlayWindow = window as Window & {
      __umedtMindMapStudioOpen?: boolean;
      __umedtMindMapViewerOpen?: boolean;
    };
    overlayWindow.__umedtMindMapStudioOpen = true;
    window.history.pushState(
      { ...(window.history.state || {}), umedtMindMapStudio: true },
      '',
      window.location.href
    );
    historyEntryRef.current = true;
    const handlePopState = () => {
      if (overlayWindow.__umedtMindMapViewerOpen) return;
      historyEntryRef.current = false;
      overlayWindow.__umedtMindMapStudioOpen = false;
      onCloseRef.current();
    };
    const handleKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape' && !overlayWindow.__umedtMindMapViewerOpen) requestClose();
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      overlayWindow.__umedtMindMapStudioOpen = false;
    };
  }, [isOpen, isStandalonePage, requestClose]);

  // Sync with storage changes on open or initial topic/map change
  useEffect(() => {
    if (!isOpen) return;
    const loaded = loadMindMaps();
    setAllMaps(loaded);
    setConfirmDeleteMapId(null);

    const nextScope = initialTopic?.id || 'ALL';
    setScopeTopicId(nextScope);
    if (initialTopic) {
      setCreationTopicId(initialTopic.id);
      setImportLinkedTopicId(initialTopic.id);
      setCreationTitle(initialTopic.titleEn || initialTopic.title || '');
    }
    if (initialMindMapId && loaded.some((m) => m.id === initialMindMapId)) {
      setActiveMapId(initialMindMapId);
      setStudioMode('viewer');
    } else if (initialTopic) {
      const inlineBlockMap = initialTopic.sections
        ?.flatMap((s) => s.contentBlocks || [])
        .find((b) => b.type === 'mind_map' && b.mindMapData)?.mindMapData;
      let currentLoaded = loaded;
      if (inlineBlockMap && !loaded.some((m) => m.id === inlineBlockMap.id)) {
        currentLoaded = upsertMindMap({
          ...inlineBlockMap,
          linkedTopicId: inlineBlockMap.linkedTopicId || initialTopic.id
        });
        setAllMaps(currentLoaded);
      }
      const forTopic = currentLoaded.filter((m) => m.linkedTopicId === initialTopic.id);
      setActiveMapId(forTopic[0]?.id || currentLoaded[0]?.id || null);
      setStudioMode('list');
    } else {
      setActiveMapId(null);
      setStudioMode('list');
    }
  }, [isOpen, initialTopic, initialMindMapId]);

  useEffect(() => {
    const onUpdated = () => setAllMaps(loadMindMaps());
    window.addEventListener(MIND_MAPS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(MIND_MAPS_UPDATED_EVENT, onUpdated);
  }, []);

  const scopedTopic = useMemo(
    () =>
      scopeTopicId !== 'ALL'
        ? topics.find((t) => t.id === scopeTopicId) || initialTopic || null
        : null,
    [scopeTopicId, topics, initialTopic]
  );

  const visibleMaps = useMemo(() => {
    const filtered =
      scopeTopicId === 'ALL'
        ? [...allMaps]
        : allMaps.filter((m) => m.linkedTopicId === scopeTopicId);
    return filtered.sort((a, b) => {
      if (sortMode === 'name') {
        return a.title.localeCompare(b.title, 'ar', { sensitivity: 'base' });
      }
      const aTime = Date.parse(sortMode === 'created' ? a.createdAt : a.updatedAt) || 0;
      const bTime = Date.parse(sortMode === 'created' ? b.createdAt : b.updatedAt) || 0;
      return bTime - aTime;
    });
  }, [allMaps, scopeTopicId, sortMode]);

  const activeMap = useMemo(
    () =>
      activeMapId
        ? visibleMaps.find((m) => m.id === activeMapId) ||
          allMaps.find((m) => m.id === activeMapId) ||
          null
        : null,
    [visibleMaps, allMaps, activeMapId]
  );

  const importPreview = useMemo(() => {
    if (!importText.trim()) return null;
    return parseMindMapInput(importText, {
      fileName: importFileName || undefined,
      preferredStyle: preferredStyle === 'auto' ? undefined : preferredStyle,
      linkedTopicId: importLinkedTopicId || undefined
    });
  }, [importText, importFileName, preferredStyle, importLinkedTopicId]);

  if (!isOpen) return null;

  const resetCreationAndImportForms = () => {
    setCreationTitle('');
    setCreationTopicId('');
    setCreationStyle('hierarchical');
    setCreationColorMode('branch');
    setImportText('');
    setImportFileName('');
    setImportLinkedTopicId('');
    setPreferredStyle('auto');
    setImportColorMode('branch');
    setPromptTopic('');
    setPromptNodeCount('');
    clearDraft(CREATE_DRAFT_KEY);
    clearDraft(IMPORT_DRAFT_KEY);
  };

  const handleSaveMapUpdate = (nextDoc: MindMapDocument) => {
    const updated = upsertMindMap(nextDoc);
    setAllMaps(updated);
  };

  // Saving from the Create/Edit page commits the map, clears the setup workspace, and returns cleanly to the Mind Maps list.
  const handleSaveActiveMap = () => {
    if (!activeMap) return;
    const savedMap = { ...activeMap, updatedAt: new Date().toISOString() };
    const updated = upsertMindMap(savedMap);
    setAllMaps(updated);
    resetCreationAndImportForms();
    setActiveMapId(null);
    setStudioMode('list');
    showToast('تم حفظ الخريطة وتفريغ صفحة التعديل بنجاح');
  };

  const handleCreateBlank = () => {
    const selectedTopic = topics.find((topic) => topic.id === creationTopicId) || null;
    const created: MindMapDocument = {
      ...createBlankMindMap({
        topic: selectedTopic,
        title: creationTitle.trim() || undefined,
        style: creationStyle
      }),
      colorMode: creationColorMode
    };
    const updated = upsertMindMap(created);
    setAllMaps(updated);
    setActiveMapId(created.id);
    setScopeTopicId(created.linkedTopicId || 'ALL');
    setCreationTitle('');
    clearDraft(CREATE_DRAFT_KEY);
    setStudioMode('canvas');
    showToast('تم إنشاء خريطة ذهنية جديدة قابلة للتعديل');
  };

  const handleUnlinkActiveMapFromTopic = () => {
    if (!activeMap) return;
    const unlinked: MindMapDocument = {
      ...activeMap,
      linkedTopicId: undefined,
      updatedAt: new Date().toISOString()
    };
    const updated = upsertMindMap(unlinked);
    setAllMaps(updated);
    showToast('تم فك ربط الخريطة من الموضوع مع الاحتفاظ بها في النظام');
  };

  // Map deletion is available exclusively on the Mind Maps list page.
  const handleDeleteMapFromList = (mapId: string) => {
    const updated = deleteMindMap(mapId);
    setAllMaps(updated);
    setConfirmDeleteMapId(null);
    if (activeMapId === mapId) {
      setActiveMapId(null);
    }
    showToast('تم حذف الخريطة الذهنية من القائمة بنجاح');
  };

  const handleConfirmImport = () => {
    if (!importPreview?.success || !importPreview.document) return;
    const docToSave: MindMapDocument = {
      ...importPreview.document,
      colorMode: importColorMode,
      linkedTopicId: importLinkedTopicId || importPreview.document.linkedTopicId
    };
    const updated = upsertMindMap(docToSave);
    setAllMaps(updated);
    resetCreationAndImportForms();
    setActiveMapId(docToSave.id);
    setScopeTopicId('ALL');
    setStudioMode('canvas');
    showToast(`تم استيراد الخريطة بنجاح (${docToSave.nodes.length} عقدة)`);
  };

  const handleUploadFile = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    try {
      const ext = file.name.split('.').pop()?.toLowerCase() || '';
      let content = '';
      if (['pdf', 'docx'].includes(ext)) {
        const parsed = await parseUploadedFile(file);
        content = parsed.extractedText || '';
        if (!content.trim()) {
          throw new Error(
            parsed.parseWarnings?.join(' ') || 'لم يتم العثور على نص قابل للاستخراج'
          );
        }
        if (parsed.parseWarnings?.length) showToast(parsed.parseWarnings.join(' · '), 'info');
      } else {
        content = await file.text();
        if (['html', 'htm'].includes(ext)) {
          content = content
            .replace(/<\/(?:p|div|li|h[1-6]|tr)>/gi, '\n')
            .replace(/<[^>]*>/g, ' ')
            .replace(/&nbsp;/g, ' ')
            .replace(/&amp;/g, '&')
            .replace(/\s+/g, ' ')
            .trim();
        }
      }
      setImportFileName(file.name);
      setImportText(content);
    } catch {
      showToast('تعذر قراءة الملف المرفوع أو لا يحتوي على نص قابل للاستخراج', 'info');
    } finally {
      e.target.value = '';
    }
  };

  const buildConfiguredPrompt = () =>
    buildMindMapGenerationPrompt({
      topic:
        promptTopic.trim() ||
        scopedTopic?.titleEn ||
        scopedTopic?.title ||
        initialTopic?.titleEn ||
        initialTopic?.title ||
        '',
      ...(promptNodeCount.trim() && Number.isFinite(Number(promptNodeCount))
        ? { nodeCount: Number(promptNodeCount) }
        : {}),
      style: promptStyle,
      outputFormat: promptOutputFormat,
      includeArabicTranslation: promptIncludeArabic
    });

  const handleCopyPrompt = async (key: 'json') => {
    try {
      await navigator.clipboard.writeText(buildConfiguredPrompt());
      setCopiedPromptKey(key);
      window.setTimeout(() => setCopiedPromptKey(null), 1800);
      showToast('تم نسخ قالب الذكاء الاصطناعي');
    } catch {
      showToast('تعذر النسخ إلى الحافظة', 'info');
    }
  };

  if (studioMode === 'viewer' && activeMap) {
    return (
      <MindMapFullScreenViewer
        mapDocument={activeMap}
        showToast={showToast}
        onClose={() => setStudioMode('list')}
        onEdit={() => setStudioMode('canvas')}
      />
    );
  }

  const studioContent = (
    <div
      onClick={(e) => e.stopPropagation()}
      className={
        isStandalonePage
          ? 'w-full flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-sm overflow-hidden'
          : 'w-full max-w-6xl max-h-[94dvh] flex flex-col rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl overflow-hidden'
      }
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,.md,.markdown,.txt,.pdf,.docx,.html,.htm"
        onChange={handleUploadFile}
        className="hidden"
      />

      {/* Studio Header */}
      <div className="px-4 sm:px-6 py-3.5 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-3 bg-slate-50/70 dark:bg-slate-950/60">
        <div className="flex items-center gap-2.5 min-w-0">
          <div className="w-9 h-9 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
            <Network className="w-5 h-5" />
          </div>
          <div className="min-w-0">
            <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
              {studioMode === 'canvas'
                ? 'صفحة إنشاء وتعديل الخريطة'
                : studioMode === 'create'
                  ? 'إنشاء خريطة ذهنية جديدة'
                  : studioMode === 'import'
                    ? 'استيراد خريطة ذهنية'
                    : 'الخرائط الذهنية التفاعلية'}
            </h2>
            <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate">
              {scopedTopic
                ? `الموضوع: ${scopedTopic.titleEn || scopedTopic.title}`
                : `المحفوظة (${allMaps.length})`}
            </p>
          </div>
        </div>

        {studioMode === 'list' ? (
          <div className="flex flex-wrap items-center gap-1.5">
            {contentTypeTab === 'mindmaps' && (
              <>
                <button
                  type="button"
                  onClick={() => {
                    setCreationTopicId(scopeTopicId === 'ALL' ? creationTopicId : scopeTopicId);
                    if (!creationTitle.trim() && scopedTopic) {
                      setCreationTitle(scopedTopic.titleEn || scopedTopic.title || '');
                    }
                    setStudioMode('create');
                  }}
                  className="min-h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
                >
                  <Plus className="w-4 h-4" />
                  <span>إنشاء يدوي</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    setImportLinkedTopicId(scopeTopicId === 'ALL' ? importLinkedTopicId : scopeTopicId);
                    setStudioMode('import');
                  }}
                  className="min-h-10 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-500" />
                  <span>استيراد خريطة</span>
                </button>
              </>
            )}
            {!isStandalonePage && (
              <button
                type="button"
                onClick={requestClose}
                className="min-h-10 min-w-10 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                aria-label={backLabel || 'العودة'}
                title={backLabel || 'العودة'}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        ) : (
          <div className="flex flex-wrap items-center gap-1.5">
            {studioMode === 'canvas' && activeMap && (
              <button
                type="button"
                onClick={handleSaveActiveMap}
                className="min-h-10 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
              >
                <Save className="w-3.5 h-3.5" />
                <span>حفظ الخريطة</span>
              </button>
            )}
            <button
              type="button"
              onClick={() => setStudioMode('list')}
              className="min-h-10 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1"
            >
              <ArrowRight className="w-3.5 h-3.5" />
              <span>العودة للخرائط</span>
            </button>
            {!isStandalonePage && (
              <button
                type="button"
                onClick={requestClose}
                className="min-h-10 min-w-10 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                aria-label={backLabel || 'العودة'}
              >
                <X className="w-4 h-4" />
              </button>
            )}
          </div>
        )}
      </div>

      {/* Body */}
      <div className={isStandalonePage ? 'p-3.5 sm:p-5 space-y-4' : 'flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-4'}>
        {/* Unified Content Type Switcher inside the Mind Maps Page */}
        {studioMode === 'list' && (
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-2xl bg-slate-100 dark:bg-slate-950 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setContentTypeTab('mindmaps')}
              className={`min-h-10 rounded-xl px-3 py-2 text-xs font-black flex items-center justify-center gap-2 transition-colors ${
                contentTypeTab === 'mindmaps'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
              }`}
            >
              <Network className="w-4 h-4" />
              <span>الخرائط الذهنية</span>
            </button>
            <button
              type="button"
              onClick={() => setContentTypeTab('simulations')}
              className={`min-h-10 rounded-xl px-3 py-2 text-xs font-black flex items-center justify-center gap-2 transition-colors ${
                contentTypeTab === 'simulations'
                  ? 'bg-emerald-600 text-white shadow-xs'
                  : 'text-slate-600 dark:text-slate-300 hover:bg-white/60 dark:hover:bg-slate-800/70'
              }`}
            >
              <Box className="w-4 h-4" />
              <span>المحاكاة التفاعلية 3D</span>
            </button>
          </div>
        )}

        {studioMode === 'list' && contentTypeTab === 'simulations' ? (
          <MindMapSimulationsSection
            topics={topics}
            terms={terms}
            initialTopic={initialTopic}
            onOpenTermDetail={onOpenTermDetail}
            onOpenLinkedTopic={onOpenLinkedTopic}
            showToast={(msg) => showToast(msg)}
          />
        ) : studioMode === 'list' ? (
          <section className="space-y-4">
            <div className="flex flex-wrap items-end justify-between gap-3">
              <div>
                <h3 className="text-base font-black">خرائطي ({allMaps.length})</h3>
              </div>
              <div className="flex flex-wrap gap-2">
                <label className="text-[10px] font-bold text-slate-500">
                  ترتيب حسب
                  <select
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                    className="mt-1 block min-h-9 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-bold"
                  >
                    <option value="updated">آخر تحديث</option>
                    <option value="created">تاريخ الإنشاء</option>
                    <option value="name">الاسم</option>
                  </select>
                </label>
                <label className="text-[10px] font-bold text-slate-500">
                  الموضوع
                  <select
                    value={scopeTopicId}
                    onChange={(e) => setScopeTopicId(e.target.value)}
                    className="mt-1 block min-h-9 max-w-[190px] rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 px-3 text-xs font-bold"
                  >
                    <option value="ALL">كل المواضيع ({allMaps.length})</option>
                    {topics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.titleAr || topic.titleEn || topic.title}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
            </div>

            {visibleMaps.length === 0 ? (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-8 text-center">
                <Network className="mx-auto mb-3 h-10 w-10 text-emerald-500/60" />
                <h4 className="text-sm font-black">
                  {scopeTopicId === 'ALL'
                    ? 'لا توجد خرائط محفوظة بعد'
                    : 'لا توجد خرائط مرتبطة بهذا الموضوع'}
                </h4>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleMaps.map((map) => {
                  const linkedTopic = topics.find((topic) => topic.id === map.linkedTopicId);
                  const mapTitleIsLatin = isLatinLeadText(map.title || '');
                  const isConfirmingDelete = confirmDeleteMapId === map.id;
                  return (
                    <div
                      key={map.id}
                      className="group flex flex-col justify-between rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 text-right shadow-sm transition hover:border-emerald-500/70"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMapId(map.id);
                          setStudioMode('viewer');
                        }}
                        className="w-full text-right"
                      >
                        <div className="flex items-start justify-between gap-2">
                          <div className="min-w-0 flex-1">
                            <h4
                              dir="auto"
                              style={{ unicodeBidi: 'isolate' }}
                              className={`truncate text-sm font-black group-hover:text-emerald-600 ${
                                mapTitleIsLatin ? 'text-left' : 'text-right'
                              }`}
                            >
                              {map.title}
                            </h4>
                            <p
                              dir="rtl"
                              style={{ unicodeBidi: 'isolate' }}
                              className="mt-0.5 text-[11px] font-semibold text-slate-500 dark:text-slate-400"
                            >
                              {formatMindMapCountsAr(map.nodes.length, map.edges.length)}
                            </p>
                          </div>
                          <Network className="h-4 w-4 shrink-0 text-emerald-500 mt-0.5" />
                        </div>

                        <div className="mt-2.5 flex flex-wrap items-center justify-between gap-x-3 gap-y-1 text-[10px] text-slate-500 dark:text-slate-400">
                          {linkedTopic ? (
                            <span dir="auto" style={{ unicodeBidi: 'isolate' }} className="truncate max-w-full font-bold text-emerald-700 dark:text-emerald-400">
                              {linkedTopic.titleAr || linkedTopic.titleEn || linkedTopic.title}
                            </span>
                          ) : null}
                          <span className="inline-flex items-center gap-1">
                            <CalendarClock className="h-3 w-3 shrink-0" />
                            <span>{new Date(map.createdAt).toLocaleDateString('ar')}</span>
                          </span>
                          <span className="inline-flex items-center gap-1">
                            <Clock3 className="h-3 w-3 shrink-0" />
                            <span>{new Date(map.updatedAt).toLocaleDateString('ar')}</span>
                          </span>
                        </div>
                      </button>

                      {/* Actions: Open Viewer, Edit Setup, and Exclusive Delete */}
                      <div className="mt-3 pt-2.5 border-t border-slate-100 dark:border-slate-800">
                        {isConfirmingDelete ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400">
                              تأكيد حذف الخريطة؟
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMapId(null)}
                                className="min-h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold"
                              >
                                إلغاء
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMapFromList(map.id)}
                                className="min-h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold"
                              >
                                حذف نهائي
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMapId(map.id);
                                setStudioMode('viewer');
                              }}
                              className="flex-1 min-h-9 px-2.5 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold flex items-center justify-center gap-1"
                            >
                              <ExternalLink className="w-3.5 h-3.5" />
                              <span>فتح</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setActiveMapId(map.id);
                                setStudioMode('canvas');
                              }}
                              className="flex-1 min-h-9 px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-800 dark:text-slate-200 text-[11px] font-extrabold flex items-center justify-center gap-1"
                            >
                              <Edit3 className="w-3.5 h-3.5" />
                              <span>تعديل</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteMapId(map.id)}
                              className="min-h-9 px-2.5 py-1.5 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-rose-600 dark:text-rose-400 text-[11px] font-extrabold flex items-center justify-center gap-1"
                              aria-label="حذف الخريطة"
                              title="حذف الخريطة"
                            >
                              <Trash2 className="w-3.5 h-3.5" />
                              <span>حذف</span>
                            </button>
                          </div>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        ) : studioMode === 'create' ? (
          <section className="mx-auto w-full max-w-2xl space-y-5">
            <div>
              <h3 className="text-base font-black">إنشاء خريطة يدوياً</h3>
            </div>
            <label className="block text-xs font-extrabold">
              اسم الخريطة
              <input
                dir="auto"
                style={{ unicodeBidi: 'isolate' }}
                value={creationTitle}
                onChange={(e) => setCreationTitle(e.target.value)}
                placeholder="مثال: Atherosclerosis"
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </label>
            <label className="block text-xs font-extrabold">
              ربط الخريطة بموضوع
              <select
                value={creationTopicId}
                onChange={(e) => {
                  setCreationTopicId(e.target.value);
                  if (!creationTitle.trim()) {
                    setCreationTitle(
                      topics.find((topic) => topic.id === e.target.value)?.titleEn ||
                        topics.find((topic) => topic.id === e.target.value)?.title ||
                        ''
                    );
                  }
                }}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs"
              >
                <option value="">غير مرتبطة بموضوع</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.titleAr || topic.titleEn || topic.title}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-extrabold">
              نمط التخطيط (اتجاه العرض)
              <select
                value={creationStyle === 'radial' ? 'radial' : 'hierarchical'}
                onChange={(e) => setCreationStyle(e.target.value as MindMapStyle)}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold"
              >
                <option value="hierarchical">عرض أفقي (يسار ← يمين)</option>
                <option value="radial">عرض عمودي (أعلى ↓ أسفل)</option>
              </select>
            </label>
            <label className="block text-xs font-extrabold">
              طريقة تلوين الخريطة
              <select
                value={creationColorMode}
                onChange={(e) => setCreationColorMode(e.target.value as MindMapColorMode)}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold"
              >
                {MIND_MAP_COLOR_MODES.map((cm) => (
                  <option key={cm.id} value={cm.id}>
                    {cm.labelAr}
                  </option>
                ))}
              </select>
            </label>
            <div className="flex justify-end gap-2">
              <button
                type="button"
                onClick={() => setStudioMode('list')}
                className="min-h-10 rounded-xl px-4 text-xs font-bold bg-slate-100 dark:bg-slate-800"
              >
                إلغاء
              </button>
              <button
                type="button"
                disabled={!creationTitle.trim()}
                onClick={handleCreateBlank}
                className="min-h-10 rounded-xl bg-emerald-600 px-5 text-xs font-extrabold text-white disabled:opacity-40"
              >
                إنشاء وفتح المحرر
              </button>
            </div>
          </section>
        ) : studioMode === 'import' ? (
          <div className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-extrabold text-slate-900 dark:text-white">
                  استيراد خريطة ذهنية
                </h3>
              </div>
              <button
                type="button"
                onClick={() => setStudioMode('list')}
                className="min-h-[36px] px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 text-xs font-bold flex items-center gap-1"
              >
                <ArrowRight className="w-3.5 h-3.5" />
                <span>العودة للخرائط</span>
              </button>
            </div>

            <label className="block text-xs font-extrabold">
              ربط الخريطة بموضوع محدد
              <select
                value={importLinkedTopicId}
                onChange={(e) => setImportLinkedTopicId(e.target.value)}
                className="mt-1 min-h-10 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              >
                <option value="">غير مرتبطة بموضوع</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.titleAr || topic.titleEn || topic.title}
                  </option>
                ))}
              </select>
            </label>

            <div className="grid grid-cols-1 gap-2 rounded-2xl border border-slate-200 bg-slate-50 p-3 dark:border-slate-700 dark:bg-slate-950 sm:grid-cols-2">
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                Map topic (English)
                <input
                  type="text"
                  value={promptTopic}
                  onChange={(e) => setPromptTopic(e.target.value)}
                  placeholder={scopedTopic?.titleEn || scopedTopic?.title || 'e.g. Atherosclerosis'}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                عدد العقد المستهدف (اختياري)
                <MobileSafeNumericInput
                  value={promptNodeCount}
                  onRawChange={setPromptNodeCount}
                  min={3}
                  max={80}
                  aria-label="العدد المستهدف للعقد"
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-sm font-semibold text-slate-900 outline-none focus:border-emerald-500 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                />
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                اتجاه عرض الخريطة
                <select
                  value={promptStyle === 'radial' ? 'radial' : 'hierarchical'}
                  onChange={(e) => setPromptStyle(e.target.value as MindMapStyle)}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="hierarchical">عرض أفقي (يسار ← يمين)</option>
                  <option value="radial">عرض عمودي (أعلى ↓ أسفل)</option>
                </select>
              </label>
              <label className="flex flex-col gap-1 text-[11px] font-bold text-slate-600 dark:text-slate-300">
                صيغة النتيجة
                <select
                  value={promptOutputFormat}
                  onChange={(e) => setPromptOutputFormat(e.target.value as 'text' | 'file')}
                  className="min-h-10 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold text-slate-900 dark:border-slate-700 dark:bg-slate-900 dark:text-white"
                >
                  <option value="text">نص JSON قابل للنسخ واللصق</option>
                  <option value="file">ملف JSON قابل للتنزيل</option>
                </select>
              </label>
              <label className="sm:col-span-2 flex min-h-10 items-center gap-2 rounded-xl border border-slate-200 bg-white px-3 text-xs font-bold dark:border-slate-700 dark:bg-slate-900">
                <input
                  type="checkbox"
                  checked={promptIncludeArabic}
                  onChange={(event) => setPromptIncludeArabic(event.target.checked)}
                />
                Include concise Arabic translations (optional)
              </label>
            </div>

            {/* Copyable AI Prompt Templates */}
            <div className="p-3 rounded-2xl bg-emerald-500/5 border border-emerald-500/25">
              <div className="flex items-center justify-between flex-wrap gap-2">
                <span className="text-xs font-extrabold text-emerald-800 dark:text-emerald-300 flex items-center gap-1.5">
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>برمبت توليد الخريطة:</span>
                </span>
                <button
                  type="button"
                  onClick={() => void handleCopyPrompt('json')}
                  className="min-h-[32px] px-3 py-1 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 text-[11px] font-bold flex items-center gap-1"
                >
                  {copiedPromptKey === 'json' ? (
                    <Check className="w-3 h-3 text-emerald-500" />
                  ) : (
                    <Copy className="w-3 h-3 text-emerald-500" />
                  )}
                  <span>{copiedPromptKey === 'json' ? 'تم النسخ' : 'نسخ برمبت JSON'}</span>
                </button>
              </div>
            </div>

            {/* Input Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-500" />
                  <span>رفع ملف (.json / .md / .txt)</span>
                </button>
                {importFileName && (
                  <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                    {importFileName}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">اتجاه العرض:</span>
                <select
                  value={preferredStyle === 'medical_flow' ? 'hierarchical' : preferredStyle}
                  onChange={(e) => setPreferredStyle(e.target.value as MindMapStyle | 'auto')}
                  className="min-h-[36px] px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  <option value="auto">عرض أفقي افتراضي (يسار ← يمين)</option>
                  <option value="hierarchical">عرض أفقي تسلسلي (يسار ← يمين)</option>
                  <option value="radial">عرض عمودي تسلسلي (أعلى ↓ أسفل)</option>
                </select>
              </div>
            </div>

            <textarea
              rows={8}
              dir="auto"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="الصق JSON أو Markdown هنا..."
              className="w-full p-3.5 rounded-2xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-mono leading-relaxed focus:outline-none focus:border-emerald-500"
            />

            {/* Live Parse Preview */}
            {importPreview && (
              <div
                className={`p-4 rounded-2xl border space-y-3 ${
                  importPreview.success
                    ? 'bg-emerald-500/5 border-emerald-500/40'
                    : 'bg-rose-500/5 border-rose-500/40'
                }`}
              >
                {importPreview.success && importPreview.document ? (
                  <>
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="space-y-0.5">
                        <div className="text-xs font-extrabold text-emerald-700 dark:text-emerald-300">
                          تم التعرف على الصيغة: {importPreview.detectedFormatLabelAr}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          {formatMindMapCountsAr(
                            importPreview.stats.nodeCount,
                            importPreview.stats.edgeCount
                          )}{' '}
                          · عمق {importPreview.stats.maxDepth}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
                          role="group"
                          aria-label="نمط تلوين الخريطة"
                        >
                          {MIND_MAP_COLOR_MODES.map((cm) => (
                            <button
                              key={cm.id}
                              type="button"
                              onClick={() => setImportColorMode(cm.id)}
                              className={`rounded-lg px-2.5 py-1.5 text-[11px] font-extrabold ${
                                importColorMode === cm.id
                                  ? 'bg-emerald-500 text-slate-950'
                                  : 'text-slate-500'
                              }`}
                            >
                              {cm.shortLabelAr}
                            </button>
                          ))}
                        </div>
                        <button
                          type="button"
                          onClick={handleConfirmImport}
                          className="min-h-[40px] px-5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white dark:bg-emerald-500 dark:text-slate-950 text-xs font-extrabold flex items-center gap-1.5"
                        >
                          <Check className="w-4 h-4" />
                          <span>اعتماد وحفظ الخريطة</span>
                        </button>
                      </div>
                    </div>

                    {importPreview.warnings.length > 0 && (
                      <div className="text-[11px] text-amber-700 dark:text-amber-300 space-y-0.5">
                        {importPreview.warnings.map((w, i) => (
                          <div key={i}>• {w}</div>
                        ))}
                      </div>
                    )}
                  </>
                ) : (
                  <div className="flex items-center gap-2 text-xs font-bold text-rose-600 dark:text-rose-400">
                    <AlertCircle className="w-4 h-4 shrink-0" />
                    <span>{importPreview.error}</span>
                  </div>
                )}
              </div>
            )}
          </div>
        ) : (
          <>
            {/* Active Canvas with Single Unified Control Popup Button (Delete map removed from editor) */}
            {activeMap ? (
              <div className="space-y-2.5">
                <InteractiveMindMapCanvas
                  document={activeMap}
                  onChangeDocument={handleSaveMapUpdate}
                  editable={true}
                  heightClassName="h-[68dvh] min-h-[420px]"
                  onRequestFullscreen={() => setStudioMode('viewer')}
                  showToast={showToast}
                  topics={topics}
                  allMaps={allMaps}
                  onSelectMapId={setActiveMapId}
                  onSaveMap={handleSaveActiveMap}
                  onUnlinkTopic={activeMap.linkedTopicId ? handleUnlinkActiveMapFromTopic : undefined}
                  onEmbedInTopic={
                    scopedTopic && onEmbedMapInTopic
                      ? () => onEmbedMapInTopic(scopedTopic, activeMap)
                      : undefined
                  }
                  onCreateNewMap={() => {
                    setCreationTopicId(
                      scopeTopicId === 'ALL' ? activeMap?.linkedTopicId || '' : scopeTopicId
                    );
                    setCreationTitle('');
                    setStudioMode('create');
                  }}
                  onImportNewMap={() => {
                    setImportLinkedTopicId(
                      scopeTopicId === 'ALL' ? activeMap?.linkedTopicId || '' : scopeTopicId
                    );
                    setImportColorMode('branch');
                    setStudioMode('import');
                  }}
                />
              </div>
            ) : (
              <div className="rounded-3xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 p-8 text-center">
                <Network className="mx-auto mb-3 h-10 w-10 text-slate-400" />
                <p className="text-sm font-bold">اختر خريطة للتعديل أو أنشئ خريطة جديدة.</p>
                <button
                  type="button"
                  onClick={() => setStudioMode('list')}
                  className="mt-3 min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white"
                >
                  العودة إلى قائمة الخرائط
                </button>
              </div>
            )}
          </>
        )}
      </div>
    </div>
  );

  if (isStandalonePage) {
    return <div className="w-full">{studioContent}</div>;
  }

  return (
    <div
      onClick={() => {
        if (!hasUnsavedDraft) {
          requestClose();
        }
      }}
      className="fixed inset-0 z-[65] bg-black/70 backdrop-blur-xs flex items-center justify-center p-2 sm:p-4"
    >
      {studioContent}
    </div>
  );
};
