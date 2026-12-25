import React, { useState, useMemo, useRef, useEffect, useCallback } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  X,
  Plus,
  Sparkles,
  Upload,
  Network,
  Check,
  AlertCircle,
  ArrowLeft,
  Clock3,
  CalendarClock,
  Trash2,
  Edit3,
  ExternalLink,
  Save,
  PenTool,
  Search,
  MoreVertical,
  Copy,
  SlidersHorizontal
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
  importAndSaveMindMap
} from '../services/mindMapImportService';
import { MIND_MAP_COLOR_MODES } from '../services/mindMapColorEngine';
import { InteractiveMindMapCanvas } from './InteractiveMindMapCanvas';
import { MindMapFullScreenViewer } from './MindMapFullScreenViewer';
import { MedicalDrawingSection } from './MedicalDrawingSection';
import { MobileSafeInput } from './MobileSafeInput';
import {
  loadMedicalDrawings,
  MEDICAL_DRAWINGS_UPDATED_EVENT
} from '../services/medicalDrawingService';
import { AiContentGuideModal } from './AiContentGuideModal';
import { parseUploadedFile } from '../services/fileParserService';
import { isLatinLeadText } from '../utils/bidiHelper';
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
  onSubPageOpenChange?: (isOpen: boolean) => void;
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
  onSubPageOpenChange,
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
        importColorMode: 'branch' as MindMapColorMode
      }),
    []
  );

  const [allMaps, setAllMaps] = useState<MindMapDocument[]>(() => loadMindMaps());
  const [scopeTopicId, setScopeTopicId] = useState<string>(initialTopic?.id || 'ALL');
  const [activeMapId, setActiveMapId] = useState<string | null>(initialMindMapId || null);
  const [studioMode, setStudioMode] = useState<'list' | 'create' | 'import' | 'canvas' | 'viewer'>('list');
  const [contentTypeTab, setContentTypeTab] = useState<'mindmaps' | 'drawing'>('mindmaps');
  const [confirmDeleteMapId, setConfirmDeleteMapId] = useState<string | null>(null);
  const [sortMode, setSortMode] = useState<'updated' | 'created' | 'name'>('updated');
  const [searchQuery, setSearchQuery] = useState('');
  const [showMapFilters, setShowMapFilters] = useState(false);
  const [notebooksCount, setNotebooksCount] = useState<number>(() => {
    try {
      return loadMedicalDrawings().length;
    } catch {
      return 0;
    }
  });

  useEffect(() => {
    const syncNotebooksCount = () => {
      try {
        setNotebooksCount(loadMedicalDrawings().length);
      } catch {
        setNotebooksCount(0);
      }
    };
    window.addEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, syncNotebooksCount);
    return () => window.removeEventListener(MEDICAL_DRAWINGS_UPDATED_EVENT, syncNotebooksCount);
  }, []);
  const [openMenuMapId, setOpenMenuMapId] = useState<string | null>(null);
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
  const [importFileName, setImportFileName] = useState('');
  const [preferredStyle, setPreferredStyle] = useState<MindMapStyle | 'auto'>(
    initialImportDraft.preferredStyle
  );
  const [importColorMode, setImportColorMode] = useState<MindMapColorMode>(
    initialImportDraft.importColorMode
  );
  const [isAiGuideOpen, setIsAiGuideOpen] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const onCloseRef = useRef(onClose);
  const historyEntryRef = useRef(false);
  useEffect(() => {
    onCloseRef.current = onClose;
  }, [onClose]);

  useEffect(() => {
    if (!isStandalonePage) return;
    const isOpenedPage =
      studioMode !== 'list' ||
      contentTypeTab === 'drawing' ||
      isAiGuideOpen;
    onSubPageOpenChange?.(isOpenedPage);
    return () => onSubPageOpenChange?.(false);
  }, [
    isStandalonePage,
    studioMode,
    contentTypeTab,
    isAiGuideOpen,
    onSubPageOpenChange
  ]);

  useEffect(() => {
    if (initialImportDraft.importFileName) {
      setImportFileName(initialImportDraft.importFileName);
    }
  }, [initialImportDraft.importFileName]);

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

  // Persist import draft
  useEffect(() => {
    const hasImportDraft = Boolean(importText.trim() || importFileName.trim());
    if (!hasImportDraft) {
      clearDraft(IMPORT_DRAFT_KEY);
      return;
    }
    saveDraft(IMPORT_DRAFT_KEY, {
      importText,
      importFileName,
      linkedTopicId: importLinkedTopicId,
      preferredStyle,
      importColorMode
    });
  }, [importText, importFileName, importLinkedTopicId, preferredStyle, importColorMode]);

  const hasUnsavedDraft =
    (studioMode === 'create' && Boolean(creationTitle.trim())) ||
    (studioMode === 'import' && Boolean(importText.trim())) ||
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
      if (event.key === 'Escape' && !overlayWindow.__umedtMindMapViewerOpen) {
        onCloseRef.current();
      }
    };
    window.addEventListener('popstate', handlePopState);
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      window.removeEventListener('popstate', handlePopState);
      window.removeEventListener('keydown', handleKeyDown);
      overlayWindow.__umedtMindMapStudioOpen = false;
    };
  }, [isOpen, isStandalonePage]);

  useAndroidBackHandler(
    Boolean(isOpen && (isAiGuideOpen || confirmDeleteMapId)),
    () => {
      if (isAiGuideOpen) {
        setIsAiGuideOpen(false);
        return true;
      }
      if (openMenuMapId) {
        setOpenMenuMapId(null);
        return true;
      }
      if (confirmDeleteMapId) {
        setConfirmDeleteMapId(null);
        return true;
      }
      return false;
    },
    BACK_PRIORITY.POPUP
  );

  useAndroidBackHandler(
    Boolean(isOpen && !isStandalonePage),
    () => {
      onCloseRef.current();
      return true;
    },
    BACK_PRIORITY.MODAL
  );

  useAndroidBackHandler(
    Boolean(isOpen && isStandalonePage && studioMode !== 'list'),
    () => {
      setStudioMode('list');
      return true;
    },
    BACK_PRIORITY.SUBPAGE
  );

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
    const q = searchQuery.trim().toLowerCase();
    const filtered = allMaps.filter((m) => {
      if (scopeTopicId !== 'ALL' && m.linkedTopicId !== scopeTopicId) return false;
      if (!q) return true;
      if ((m.title || '').toLowerCase().includes(q)) return true;
      const linked = topics.find((t) => t.id === m.linkedTopicId);
      const topicText = `${linked?.titleEn || ''} ${linked?.title || ''} ${linked?.titleAr || ''}`.toLowerCase();
      return topicText.includes(q);
    });
    return filtered.sort((a, b) => {
      if (sortMode === 'name') {
        return a.title.localeCompare(b.title, undefined, { sensitivity: 'base' });
      }
      const aTime = Date.parse(sortMode === 'created' ? a.createdAt : a.updatedAt) || 0;
      const bTime = Date.parse(sortMode === 'created' ? b.createdAt : b.updatedAt) || 0;
      return bTime - aTime;
    });
  }, [allMaps, scopeTopicId, sortMode, searchQuery, topics]);

  const handleDuplicateMapFromList = (map: MindMapDocument) => {
    const nowIso = new Date().toISOString();
    const copy: MindMapDocument = {
      ...map,
      id: `mm-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      title: `${map.title} (Copy)`,
      createdAt: nowIso,
      updatedAt: nowIso
    };
    const updated = upsertMindMap(copy);
    setAllMaps(updated);
    setOpenMenuMapId(null);
    showToast('Mind map duplicated.');
  };

  const formatCompactDate = (iso?: string) => {
    if (!iso) return '';
    const d = new Date(iso);
    if (Number.isNaN(d.getTime())) return '';
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' });
  };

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
    showToast('Mind map saved and editor cleared successfully');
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
    showToast('Created a new editable mind map');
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
    showToast('Unlinked mind map from topic while keeping it saved');
  };

  // Map deletion is available exclusively on the Mind Maps list page.
  const handleDeleteMapFromList = (mapId: string) => {
    const updated = deleteMindMap(mapId);
    setAllMaps(updated);
    setConfirmDeleteMapId(null);
    if (activeMapId === mapId) {
      setActiveMapId(null);
    }
    showToast('Mind map deleted successfully');
  };

  const handleConfirmImport = () => {
    const result = importAndSaveMindMap(importText, {
      fileName: importFileName || undefined,
      preferredStyle: preferredStyle === 'auto' ? undefined : preferredStyle,
      linkedTopicId: importLinkedTopicId || undefined,
      colorMode: importColorMode
    });
    if (!result.success || !result.document) return;
    setAllMaps(loadMindMaps());
    resetCreationAndImportForms();
    setActiveMapId(result.document.id);
    setScopeTopicId('ALL');
    setStudioMode('canvas');
    showToast(`Mind map imported successfully (${result.document.nodes.length} nodes)`);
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
            parsed.parseWarnings?.join(' ') || 'No extractable text found in file'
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
      showToast('Failed to read uploaded file or no extractable text found', 'info');
    } finally {
      e.target.value = '';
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
      onClick={(e) => {
        e.stopPropagation();
        if (openMenuMapId) setOpenMenuMapId(null);
      }}
      className={
        isStandalonePage
          ? 'w-full flex flex-col'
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

      {/* Studio Header — compact when on standalone list view, full header on sub-modes or modal */}
      {(!isStandalonePage || studioMode !== 'list') && (
        <div className="px-4 sm:px-6 py-3 border-b border-slate-200 dark:border-slate-800 flex flex-wrap items-center justify-between gap-2.5 bg-slate-50/70 dark:bg-slate-950/60 rounded-t-2xl">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="w-8 h-8 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
              <Network className="w-4 h-4" />
            </div>
            <div className="min-w-0">
              <h2 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white truncate">
                {studioMode === 'canvas'
                  ? 'Mind Map Editor'
                  : studioMode === 'create'
                    ? 'Create New Mind Map'
                    : studioMode === 'import'
                      ? 'Import Mind Map'
                      : 'Interactive Mind Maps'}
              </h2>
              {scopedTopic && (
                <p className="text-[11px] text-slate-500 dark:text-slate-400 truncate" dir="auto">
                  {`Topic: ${scopedTopic.titleEn || scopedTopic.title}`}
                </p>
              )}
            </div>
          </div>

          {studioMode === 'list' ? (
            <div className="flex items-center gap-1.5">
              {!isStandalonePage && (
                <button
                  type="button"
                  onClick={requestClose}
                  className="min-h-9 min-w-9 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                  aria-label={backLabel || 'Back'}
                  title={backLabel || 'Back'}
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
                  className="min-h-9 px-3.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 shadow-xs"
                >
                  <Save className="w-3.5 h-3.5" />
                  <span>Save Map</span>
                </button>
              )}
              <button
                type="button"
                onClick={() => setStudioMode('list')}
                className="min-h-9 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 dark:hover:bg-slate-700 text-xs font-bold flex items-center gap-1"
              >
                <ArrowLeft className="w-3.5 h-3.5" />
                <span>Back to Maps</span>
              </button>
              {!isStandalonePage && (
                <button
                  type="button"
                  onClick={requestClose}
                  className="min-h-9 min-w-9 rounded-xl bg-slate-200/80 dark:bg-slate-800 text-slate-600 dark:text-slate-300 flex items-center justify-center"
                  aria-label={backLabel || 'Back'}
                >
                  <X className="w-4 h-4" />
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* Body */}
      <div className={isStandalonePage ? 'space-y-3.5' : 'flex-1 overflow-y-auto p-3.5 sm:p-5 space-y-3.5'}>
        {/* Unified Lightweight Content Type Pill Strip */}
        {studioMode === 'list' && (
          <div className="flex items-center gap-2 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setContentTypeTab('mindmaps')}
              className={`h-9 px-3.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors border ${
                contentTypeTab === 'mindmaps'
                  ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-emerald-500/40'
              }`}
            >
              <Network className="w-3.5 h-3.5 shrink-0" />
              <span>Maps</span>
              <span className="font-mono text-[11px] tabular-nums opacity-85">{allMaps.length}</span>
            </button>
            <button
              type="button"
              onClick={() => setContentTypeTab('drawing')}
              className={`h-9 px-3.5 rounded-full text-xs font-extrabold inline-flex items-center gap-1.5 whitespace-nowrap transition-colors border ${
                contentTypeTab === 'drawing'
                  ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                  : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300 hover:border-emerald-500/40'
              }`}
            >
              <PenTool className="w-3.5 h-3.5 shrink-0" />
              <span>Notebooks</span>
              <span className="font-mono text-[11px] tabular-nums opacity-85">{notebooksCount}</span>
            </button>
          </div>
        )}

        {studioMode === 'list' && contentTypeTab === 'drawing' ? (
          <MedicalDrawingSection
            topics={topics}
            initialTopic={initialTopic}
            onCloseDrawing={() => setContentTypeTab('mindmaps')}
            showToast={(msg) => showToast(msg)}
          />
        ) : studioMode === 'list' ? (
          <section className="space-y-3.5">
            {/* Compact Primary Actions Row (Single-word labels) */}
            <div className="grid grid-cols-2 gap-2">
              <button
                type="button"
                aria-label="Create Map"
                onClick={() => {
                  setCreationTopicId(scopeTopicId === 'ALL' ? creationTopicId : scopeTopicId);
                  if (!creationTitle.trim() && scopedTopic) {
                    setCreationTitle(scopedTopic.titleEn || scopedTopic.title || '');
                  }
                  setStudioMode('create');
                }}
                className="min-h-10 px-3.5 rounded-2xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 shadow-xs transition-colors"
              >
                <Plus className="w-4 h-4 shrink-0" />
                <span>Create</span>
              </button>
              <button
                type="button"
                aria-label="Import Map"
                onClick={() => {
                  setImportLinkedTopicId(scopeTopicId === 'ALL' ? importLinkedTopicId : scopeTopicId);
                  setStudioMode('import');
                }}
                className="min-h-10 px-3.5 rounded-2xl bg-white dark:bg-slate-900/90 border border-slate-200/80 dark:border-slate-800/80 hover:border-emerald-500/50 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
              >
                <Upload className="w-3.5 h-3.5 text-emerald-500 shrink-0" />
                <span>Import</span>
              </button>
            </div>

            {/* Instant Search (MobileSafeInput) + Collapsible Sort & Topic Filters */}
            <div className="space-y-2">
              <div className="flex items-center gap-2">
                <div className="relative flex-1 min-w-0">
                  <Search className="w-4 h-4 text-slate-400 pointer-events-none absolute left-3.5 top-1/2 -translate-y-1/2" />
                  <MobileSafeInput
                    type="text"
                    dir="auto"
                    value={searchQuery}
                    onValueChange={setSearchQuery}
                    placeholder="Search mind maps or topics..."
                    className="w-full h-11 pl-10 pr-9 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/90 text-xs sm:text-sm font-semibold text-slate-900 dark:text-white placeholder:text-slate-400 focus:outline-none focus:border-emerald-500/70"
                  />
                  {searchQuery && (
                    <button
                      type="button"
                      onClick={() => setSearchQuery('')}
                      aria-label="Clear search"
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-7 h-7 rounded-lg flex items-center justify-center text-slate-400 hover:text-slate-700 dark:hover:text-slate-200"
                    >
                      <X className="w-3.5 h-3.5" />
                    </button>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => setShowMapFilters((prev) => !prev)}
                  className={`h-11 w-11 rounded-2xl border flex items-center justify-center shrink-0 transition-colors ${
                    showMapFilters || sortMode !== 'updated' || scopeTopicId !== 'ALL'
                      ? 'bg-emerald-500/14 border-emerald-500/45 text-emerald-700 dark:text-emerald-300'
                      : 'bg-white dark:bg-slate-900/90 border-slate-200/80 dark:border-slate-800/80 text-slate-600 dark:text-slate-300'
                  }`}
                  title="Sort & Filter"
                  aria-label="Sort & Filter"
                >
                  <SlidersHorizontal className="w-4 h-4" />
                </button>
              </div>

              {(showMapFilters || sortMode !== 'updated' || scopeTopicId !== 'ALL') && (
                <div className="grid grid-cols-2 gap-2">
                  <select
                    aria-label="Sort mind maps"
                    value={sortMode}
                    onChange={(e) => setSortMode(e.target.value as typeof sortMode)}
                    className="w-full min-h-10 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/90 px-2.5 text-xs font-bold text-slate-700 dark:text-slate-200"
                  >
                    <option value="updated">Sort: Updated</option>
                    <option value="created">Sort: Created</option>
                    <option value="name">Sort: Name</option>
                  </select>
                  <select
                    aria-label="Filter by topic"
                    value={scopeTopicId}
                    onChange={(e) => setScopeTopicId(e.target.value)}
                    className="w-full min-h-10 rounded-xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/90 px-2.5 text-xs font-bold text-slate-700 dark:text-slate-200 truncate"
                  >
                    <option value="ALL">Topic: All</option>
                    {topics.map((topic) => (
                      <option key={topic.id} value={topic.id}>
                        {topic.titleEn || topic.title || topic.titleAr}
                      </option>
                    ))}
                  </select>
                </div>
              )}
            </div>

            {visibleMaps.length === 0 ? (
              <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900/60 p-8 text-center">
                <Network className="mx-auto mb-2.5 h-9 w-9 text-emerald-500/60" />
                <h4 className="text-sm font-black text-slate-800 dark:text-slate-100">
                  {searchQuery.trim()
                    ? 'No matching mind maps'
                    : scopeTopicId === 'ALL'
                      ? 'No saved mind maps yet'
                      : 'No mind maps linked to this topic'}
                </h4>
              </div>
            ) : (
              <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 xl:grid-cols-3">
                {visibleMaps.map((map) => {
                  const linkedTopic = topics.find((topic) => topic.id === map.linkedTopicId);
                  const mapTitleIsLatin = isLatinLeadText(map.title || '');
                  const isConfirmingDelete = confirmDeleteMapId === map.id;
                  const createdDate = formatCompactDate(map.createdAt);
                  const updatedDate = formatCompactDate(map.updatedAt || map.createdAt);

                  return (
                    <div
                      key={map.id}
                      className="umed-virtual-card group relative flex flex-col justify-between gap-3 rounded-2xl border border-slate-200/80 dark:border-slate-800/80 bg-white dark:bg-slate-900/95 p-4 shadow-xs hover:shadow-md transition hover:border-emerald-500/55"
                    >
                      <button
                        type="button"
                        onClick={() => {
                          setActiveMapId(map.id);
                          setStudioMode('viewer');
                        }}
                        dir={mapTitleIsLatin ? 'ltr' : 'rtl'}
                        className={`w-full ${mapTitleIsLatin ? 'text-left' : 'text-right'}`}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="min-w-0 flex-1 space-y-1.5">
                            <h4
                              dir="auto"
                              style={{ unicodeBidi: 'isolate' }}
                              className="line-clamp-2 text-sm sm:text-base font-black leading-snug text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-300 transition-colors"
                            >
                              {map.title}
                            </h4>
                            <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 text-[11px] font-semibold text-slate-500 dark:text-slate-400">
                              <span dir="ltr" className="tabular-nums">
                                {`${map.nodes.length} ${map.nodes.length === 1 ? 'node' : 'nodes'} · ${map.edges.length} ${map.edges.length === 1 ? 'link' : 'links'}`}
                              </span>
                              {updatedDate && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400"
                                >
                                  <Clock3 className="h-3 w-3 shrink-0 text-emerald-500/80" />
                                  <span>{updatedDate}</span>
                                </span>
                              )}
                              {createdDate && createdDate !== updatedDate && (
                                <span
                                  dir="ltr"
                                  className="inline-flex items-center gap-1 text-[11px] text-slate-500 dark:text-slate-400"
                                >
                                  <CalendarClock className="h-3 w-3 shrink-0 text-slate-400" />
                                  <span>{createdDate}</span>
                                </span>
                              )}
                            </div>
                          </div>
                          <div className="w-8 h-8 rounded-xl bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            <Network className="h-4 w-4" />
                          </div>
                        </div>
                      </button>

                      {/* Clean Footer: Linked Topic Context + Compact Overflow Menu (Tap card to open) */}
                      <div className="pt-2.5 border-t border-slate-100/80 dark:border-slate-800/60">
                        {isConfirmingDelete ? (
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-[11px] font-extrabold text-rose-600 dark:text-rose-400">
                              Delete map?
                            </span>
                            <div className="flex items-center gap-1.5">
                              <button
                                type="button"
                                onClick={() => setConfirmDeleteMapId(null)}
                                className="min-h-8 px-2.5 rounded-lg bg-slate-100 dark:bg-slate-800 text-[11px] font-bold"
                              >
                                Cancel
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteMapFromList(map.id)}
                                className="min-h-8 px-2.5 rounded-lg bg-rose-600 hover:bg-rose-500 text-white text-[11px] font-extrabold"
                              >
                                Delete
                              </button>
                            </div>
                          </div>
                        ) : (
                          <div className="flex items-center justify-between gap-2">
                            <div className="min-w-0 flex-1">
                              {linkedTopic ? (
                                <span
                                  dir="auto"
                                  style={{ unicodeBidi: 'isolate' }}
                                  className="inline-flex items-center max-w-full truncate rounded-lg bg-emerald-500/10 px-2 py-1 text-[10px] font-bold text-emerald-700 dark:text-emerald-300"
                                >
                                  {linkedTopic.titleEn || linkedTopic.title || linkedTopic.titleAr}
                                </span>
                              ) : null}
                            </div>

                            <div className="flex items-center gap-1 shrink-0">
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setActiveMapId(map.id);
                                  setStudioMode('canvas');
                                }}
                                className="min-h-8 min-w-8 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 hover:bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center transition-colors"
                                aria-label="Edit map"
                                title="Edit"
                              >
                                <Edit3 className="w-3.5 h-3.5" />
                              </button>
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setOpenMenuMapId(map.id);
                                }}
                                className="min-h-8 min-w-8 rounded-xl bg-slate-100/80 dark:bg-slate-800/80 hover:bg-slate-200 dark:hover:bg-slate-700 text-slate-600 dark:text-slate-300 flex items-center justify-center transition-colors"
                                aria-label="More map actions"
                                title="Actions"
                              >
                                <MoreVertical className="w-4 h-4" />
                              </button>
                            </div>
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
              <h3 className="text-base font-black">Create Mind Map Manually</h3>
            </div>
            <label className="block text-xs font-extrabold">
              Mind Map Title
              <input
                dir="auto"
                style={{ unicodeBidi: 'isolate' }}
                value={creationTitle}
                onChange={(e) => setCreationTitle(e.target.value)}
                placeholder="e.g., Atherosclerosis"
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-sm"
              />
            </label>
            <label className="block text-xs font-extrabold">
              Link to Topic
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
                <option value="">Unlinked</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.titleEn || topic.title || topic.titleAr}
                  </option>
                ))}
              </select>
            </label>
            <label className="block text-xs font-extrabold">
              Layout Style
              <select
                value={creationStyle}
                onChange={(e) => setCreationStyle(e.target.value as MindMapStyle)}
                className="mt-1 min-h-11 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-950 px-3 text-xs font-bold"
              >
                <option value="hierarchical">Horizontal</option>
                <option value="radial">Vertical</option>
                <option value="medical_flow">Clinical Flow</option>
              </select>
            </label>
            <label className="block text-xs font-extrabold">
              Color Mode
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
                Cancel
              </button>
              <button
                type="button"
                disabled={!creationTitle.trim()}
                onClick={handleCreateBlank}
                className="min-h-10 rounded-xl bg-emerald-600 px-5 text-xs font-extrabold text-white disabled:opacity-40"
              >
                Create & Open Editor
              </button>
            </div>
          </section>
        ) : studioMode === 'import' ? (
          <div className="space-y-4">
            <label className="block text-xs font-extrabold">
              Link to Topic
              <select
                value={importLinkedTopicId}
                onChange={(e) => setImportLinkedTopicId(e.target.value)}
                className="mt-1 min-h-10 w-full rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-xs"
              >
                <option value="">Unlinked</option>
                {topics.map((topic) => (
                  <option key={topic.id} value={topic.id}>
                    {topic.titleEn || topic.title || topic.titleAr}
                  </option>
                ))}
              </select>
            </label>

            {/* Input Controls */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={() => fileInputRef.current?.click()}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-slate-200 text-xs font-bold flex items-center gap-1.5"
                >
                  <Upload className="w-3.5 h-3.5 text-emerald-500" />
                  <span>Upload File (.json / .md / .txt)</span>
                </button>
                <button
                  type="button"
                  onClick={() => setIsAiGuideOpen(true)}
                  className="min-h-[38px] px-3.5 py-1.5 rounded-xl bg-emerald-500/10 hover:bg-emerald-500/20 text-emerald-700 dark:text-emerald-300 border border-emerald-500/30 text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Sparkles className="w-3.5 h-3.5" />
                  <span>Generate AI Prompt</span>
                </button>
                {importFileName && (
                  <span className="text-xs font-mono text-emerald-600 dark:text-emerald-400">
                    {importFileName}
                  </span>
                )}
              </div>

              <div className="flex items-center gap-2">
                <span className="text-xs font-bold text-slate-500">Layout:</span>
                <select
                  value={preferredStyle}
                  onChange={(e) => setPreferredStyle(e.target.value as MindMapStyle | 'auto')}
                  className="min-h-[36px] px-2.5 py-1 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs font-bold"
                >
                  <option value="auto">Auto</option>
                  <option value="hierarchical">Horizontal</option>
                  <option value="radial">Vertical</option>
                  <option value="medical_flow">Clinical Flow</option>
                </select>
              </div>
            </div>

            <textarea
              rows={8}
              dir="auto"
              value={importText}
              onChange={(e) => setImportText(e.target.value)}
              placeholder="Paste JSON or Markdown here..."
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
                          Detected Format: {importPreview.detectedFormatLabelAr}
                        </div>
                        <div className="text-xs text-slate-600 dark:text-slate-300 font-mono tabular-nums">
                          {`${importPreview.stats.nodeCount} nodes · ${importPreview.stats.edgeCount} links · depth ${importPreview.stats.maxDepth}`}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2">
                        <div
                          className="inline-flex flex-wrap rounded-xl border border-slate-200 bg-white p-1 dark:border-slate-700 dark:bg-slate-900"
                          role="group"
                          aria-label="Mind map color mode"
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
                          <span>Confirm & Save Map</span>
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
                <p className="text-sm font-bold">Select a mind map to edit or create a new one.</p>
                <button
                  type="button"
                  onClick={() => setStudioMode('list')}
                  className="mt-3 min-h-10 rounded-xl bg-emerald-600 px-4 text-xs font-extrabold text-white"
                >
                  Back to Mind Maps
                </button>
              </div>
            )}
          </>
        )}
      </div>
      <AiContentGuideModal
        isOpen={isAiGuideOpen}
        initialMode="mindmap"
        onClose={() => setIsAiGuideOpen(false)}
        showToast={showToast}
      />

      {openMenuMapId && (() => {
        const menuMap = allMaps.find((m) => m.id === openMenuMapId);
        if (!menuMap) return null;
        return (
          <div
            onClick={() => setOpenMenuMapId(null)}
            className="fixed inset-0 z-50 bg-black/55 backdrop-blur-xs flex items-center justify-center p-4"
          >
            <div
              onClick={(e) => e.stopPropagation()}
              className="w-full max-w-xs rounded-3xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 space-y-2 shadow-2xl"
            >
              <div className="flex items-center justify-between gap-2 border-b border-slate-100 dark:border-slate-800 pb-2.5">
                <h4
                  dir="auto"
                  className="text-xs font-extrabold text-slate-900 dark:text-white truncate"
                >
                  {menuMap.title}
                </h4>
                <button
                  type="button"
                  onClick={() => setOpenMenuMapId(null)}
                  className="h-8 w-8 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-500 flex items-center justify-center shrink-0"
                  aria-label="Close"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuMapId(null);
                  setActiveMapId(menuMap.id);
                  setStudioMode('viewer');
                }}
                className="w-full min-h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5"
              >
                <ExternalLink className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Open</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuMapId(null);
                  setActiveMapId(menuMap.id);
                  setStudioMode('canvas');
                }}
                className="w-full min-h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5"
              >
                <Edit3 className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Edit</span>
              </button>

              <button
                type="button"
                onClick={() => handleDuplicateMapFromList(menuMap)}
                className="w-full min-h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 hover:bg-emerald-500/10 text-xs font-bold text-slate-800 dark:text-slate-100 flex items-center gap-2.5"
              >
                <Copy className="w-4 h-4 text-emerald-500 shrink-0" />
                <span>Duplicate</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setOpenMenuMapId(null);
                  setConfirmDeleteMapId(menuMap.id);
                }}
                className="w-full min-h-10 px-3 rounded-xl bg-rose-500/10 hover:bg-rose-500/20 text-xs font-bold text-rose-600 dark:text-rose-400 flex items-center gap-2.5"
              >
                <Trash2 className="w-4 h-4 shrink-0" />
                <span>Delete</span>
              </button>
            </div>
          </div>
        );
      })()}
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
