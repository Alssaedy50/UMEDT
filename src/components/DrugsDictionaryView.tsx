import React, { useEffect, useMemo, useRef, useState } from 'react';
import { BACK_PRIORITY, useAndroidBackHandler } from '../utils/androidBackManager';
import {
  Search,
  ScanBarcode,
  Star,
  X,
  Pill,
  Clock,
  Trash2,
  Upload,
  Image as ImageIcon,
  FileCheck2,
  ChevronRight,
  ChevronDown,
  Layers,
  HeartPulse,
  Stethoscope,
  LayoutList,
  GraduationCap,
  CheckSquare,
  Square,
  Share2,
  FileText,
  Send,
  Download,
  Archive,
  SlidersHorizontal,
  Camera,
  Copy,
  Info,
  FolderClosed,
  FolderOpen,
  Check
} from 'lucide-react';
import type { DrugRecord } from '../types/drug';
import {
  clearRecentDrugIds,
  deleteDrugById,
  DRUGS_UPDATED_EVENT,
  hydrateDrugsFromIndexedDb,
  loadDrugs,
  loadRecentDrugIds,
  recordRecentDrugId,
  searchDrugs,
  toggleFavoriteDrug
} from '../services/drugStorageService';
import {
  BEGINNER_STUDY_STEPS_GUIDE,
  classifyDrugBodySystem,
  detectInnStem,
  DrugSectionGroup,
  DrugStudyGroupingMode,
  groupDrugsByStudyMode,
  PACKAGING_IMAGES_GUIDANCE_AR,
  resolveDrugClassificationAxes
} from '../services/drugStudyOrganizerService';
import {
  renderDrugGroupImagesZipBytes,
  renderDrugGroupSheetAsPngBytes,
  renderDrugsAsPdfBytes,
  renderSingleDrugAsPngBytes
} from '../utils/drugExportHelper';
import {
  prepareAndDownloadFile,
  shareFileWithVerification
} from '../utils/downloadHelper';
import { sendInteractiveFileToTelegram } from '../services/telegramBackupService';
import { DrugProfileView } from './DrugProfileView';
import type { TopicArticle } from '../types/lexicon';

interface DrugsDictionaryViewProps {
  topics?: TopicArticle[];
  initialSelectedDrugId?: string | null;
  onInitialDrugConsumed?: () => void;
  onOpenTopic?: (topicId: string) => void;
  onToggleDrugTopicLink?: (drugId: string, topicId: string) => Promise<void> | void;
  onTriggerTTS: (text: string, key: string, lang?: string) => void;
  speakingKey?: string | null;
  onCopyToClipboard: (text: string, key: string, label?: string) => void;
  copiedId?: string | null;
  onOpenDrugImport?: () => void;
  onSubPageOpenChange?: (isOpen: boolean) => void;
  showToast: (message: string, type?: string) => void;
}

const GROUP_MODE_OPTIONS: Array<{
  id: DrugStudyGroupingMode;
  labelAr: string;
  icon: React.ComponentType<{ className?: string }>;
}> = [
  { id: 'all', labelAr: 'All', icon: LayoutList },
  { id: 'family', labelAr: 'Class', icon: Layers },
  { id: 'system', labelAr: 'System', icon: HeartPulse },
  { id: 'disease', labelAr: 'Disease', icon: Stethoscope }
];

export const DrugsDictionaryView: React.FC<DrugsDictionaryViewProps> = ({
  topics = [],
  initialSelectedDrugId = null,
  onInitialDrugConsumed,
  onOpenTopic,
  onToggleDrugTopicLink,
  onTriggerTTS,
  speakingKey = null,
  onCopyToClipboard,
  copiedId = null,
  onOpenDrugImport,
  onSubPageOpenChange,
  showToast
}) => {
  const [drugs, setDrugs] = useState<DrugRecord[]>(() => loadDrugs());
  const [recentIds, setRecentIds] = useState<string[]>(() => loadRecentDrugIds());
  const [query, setQuery] = useState('');
  const [selectedClass, setSelectedClass] = useState('All');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [groupingMode, setGroupingMode] = useState<DrugStudyGroupingMode>('family');

  // Groups start COLLAPSED by default so categories are cleanly listed and drugs stay hidden inside
  const [expandedGroupKeys, setExpandedGroupKeys] = useState<Set<string>>(() => new Set());

  // Slide-over Side Drawer & Beginner Guide Modal
  const [isDrawerOpen, setIsDrawerOpen] = useState(false);
  const [classSearchQuery, setClassSearchQuery] = useState('');
  const [showBeginnerGuide, setShowBeginnerGuide] = useState(false);

  // Multi-select & Group Share/Export State
  const [selectionMode, setSelectionMode] = useState(false);
  const [selectedIds, setSelectedIds] = useState<Set<string>>(() => new Set());
  const [exportTargetGroup, setExportTargetGroup] = useState<{
    titleAr: string;
    drugs: DrugRecord[];
  } | null>(null);
  const [groupExportBusy, setGroupExportBusy] = useState<string | null>(null);

  const [selectedDrugId, setSelectedDrugId] = useState<string | null>(initialSelectedDrugId);

  useAndroidBackHandler(
    isDrawerOpen,
    () => {
      setIsDrawerOpen(false);
      return true;
    },
    BACK_PRIORITY.POPUP
  );

  useAndroidBackHandler(
    Boolean(selectedDrugId),
    () => {
      setSelectedDrugId(null);
      return true;
    },
    BACK_PRIORITY.SUBPAGE
  );

  useEffect(() => {
    if (initialSelectedDrugId) {
      setSelectedDrugId(initialSelectedDrugId);
      setRecentIds(recordRecentDrugId(initialSelectedDrugId));
      onInitialDrugConsumed?.();
    }
  }, [initialSelectedDrugId, onInitialDrugConsumed]);
  const [visibleLimit, setVisibleLimit] = useState(50);
  const searchInputRef = useRef<HTMLInputElement | null>(null);
  const cameraInputRef = useRef<HTMLInputElement | null>(null);

  const handleDrugCameraCapture = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    try {
      const winAny = window as unknown as {
        BarcodeDetector?: new (opts?: { formats?: string[] }) => { detect: (img: ImageBitmapSource) => Promise<Array<{ rawValue?: string }>> };
      };
      if (typeof winAny.BarcodeDetector === 'function' && typeof createImageBitmap === 'function') {
        const bmp = await createImageBitmap(file);
        const detector = new winAny.BarcodeDetector();
        const codes = await detector.detect(bmp);
        const val = codes?.[0]?.rawValue?.trim();
        if (val) {
          setQuery(val);
          setVisibleLimit(50);
          showToast(`تمت قراءة الرمز: ${val}`, 'success');
          return;
        }
      }
    } catch {
      // Fallback below
    }
    const baseName = file.name.replace(/\.[^.]+$/, '').replace(/[_-]+/g, ' ').trim();
    if (baseName && !/^\d+$/.test(baseName) && !/^IMG|^PXL|^DSC/i.test(baseName)) {
      setQuery(baseName);
      setVisibleLimit(50);
    } else {
      showToast('لم يتم التعرف على باركود واضح في الصورة', 'info');
    }
  };

  useEffect(() => {
    let active = true;
    void hydrateDrugsFromIndexedDb().then((loaded) => {
      if (active) setDrugs(loaded);
    });

    const handleUpdated = () => {
      setDrugs(loadDrugs());
    };
    window.addEventListener(DRUGS_UPDATED_EVENT, handleUpdated);
    return () => {
      active = false;
      window.removeEventListener(DRUGS_UPDATED_EVENT, handleUpdated);
    };
  }, []);

  // Reset expanded groups to collapsed whenever the user switches grouping mode
  useEffect(() => {
    setExpandedGroupKeys(new Set());
  }, [groupingMode]);

  useEffect(() => {
    if (!isDrawerOpen) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setIsDrawerOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [isDrawerOpen]);

  const drugClassCounts = useMemo(() => {
    const counts = new Map<string, number>();
    for (const d of drugs) {
      const axes = resolveDrugClassificationAxes(d);
      const uniqueForDrug = new Set(
        [
          ...axes.pharmacologicalClasses,
          ...axes.therapeuticClasses,
          ...axes.chemicalClasses
        ]
          .map((c) => c.trim())
          .filter(Boolean)
      );
      if (uniqueForDrug.size === 0 && d.drugClass?.trim()) {
        uniqueForDrug.add(d.drugClass.trim());
      }
      for (const cls of uniqueForDrug) {
        counts.set(cls, (counts.get(cls) || 0) + 1);
      }
    }
    return Array.from(counts.entries())
      .map(([name, count]) => ({ name, count }))
      .sort((a, b) => a.name.localeCompare(b.name));
  }, [drugs]);

  const filteredClassOptions = useMemo(() => {
    const q = classSearchQuery.trim().toLowerCase();
    if (!q) return drugClassCounts;
    return drugClassCounts.filter((c) => c.name.toLowerCase().includes(q));
  }, [drugClassCounts, classSearchQuery]);

  const filteredDrugs = useMemo(
    () =>
      searchDrugs(drugs, {
        query,
        drugClass: selectedClass,
        favoritesOnly
      }),
    [drugs, query, selectedClass, favoritesOnly]
  );

  const groupedSections: DrugSectionGroup[] = useMemo(
    () => groupDrugsByStudyMode(filteredDrugs, groupingMode),
    [filteredDrugs, groupingMode]
  );

  const recentDrugs = useMemo(() => {
    const map = new Map(drugs.map((d) => [d.id, d]));
    return recentIds.map((id) => map.get(id)).filter((d): d is DrugRecord => Boolean(d));
  }, [drugs, recentIds]);

  const activeDrug = useMemo(
    () => (selectedDrugId ? drugs.find((d) => d.id === selectedDrugId) || null : null),
    [drugs, selectedDrugId]
  );

  useEffect(() => {
    onSubPageOpenChange?.(
      Boolean(activeDrug) ||
        isDrawerOpen ||
        showBeginnerGuide ||
        Boolean(exportTargetGroup)
    );
    return () => onSubPageOpenChange?.(false);
  }, [
    activeDrug,
    isDrawerOpen,
    showBeginnerGuide,
    exportTargetGroup,
    onSubPageOpenChange
  ]);

  const selectedDrugsList = useMemo(() => {
    if (selectedIds.size === 0) return [];
    return drugs.filter((d) => selectedIds.has(d.id));
  }, [drugs, selectedIds]);

  const activeFiltersCount = (favoritesOnly ? 1 : 0) + (selectedClass !== 'All' ? 1 : 0);
  const isSearchActive = query.trim().length > 0;

  const isGroupExpanded = (groupKey: string): boolean => {
    if (isSearchActive) return true;
    return expandedGroupKeys.has(groupKey);
  };

  const toggleGroupExpand = (groupKey: string) => {
    setExpandedGroupKeys((prev) => {
      const next = new Set(prev);
      if (next.has(groupKey)) next.delete(groupKey);
      else next.add(groupKey);
      return next;
    });
  };

  const handleOpenDrug = (drug: DrugRecord) => {
    if (selectionMode) {
      toggleSelectDrug(drug.id);
      return;
    }
    const updatedRecent = recordRecentDrugId(drug.id);
    setRecentIds(updatedRecent);
    setSelectedDrugId(drug.id);
    window.scrollTo({ top: 0, behavior: 'smooth' });
  };

  const toggleSelectDrug = (drugId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(drugId)) next.delete(drugId);
      else next.add(drugId);
      return next;
    });
  };

  const handleToggleFav = async (drugId: string, e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    try {
      const next = await toggleFavoriteDrug(drugId);
      setDrugs(next);
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not update favorites.', 'error');
    }
  };

  const handleDelete = async (drugId: string) => {
    try {
      const next = await deleteDrugById(drugId);
      setDrugs(next);
      setSelectedDrugId(null);
      showToast('Drug deleted from local database.');
    } catch (error) {
      showToast(error instanceof Error ? error.message : 'Could not delete drug from persistent storage.', 'error');
    }
  };

  const handleRunGroupExport = async (
    targetDrugs: DrugRecord[],
    titleAr: string,
    format: 'pdf' | 'png' | 'zip',
    action: 'save' | 'share' | 'telegram'
  ) => {
    if (targetDrugs.length === 0) {
      showToast('Select at least one drug to share or export.', 'info');
      return;
    }
    const busyId = `${format}-${action}`;
    setGroupExportBusy(busyId);

    try {
      let bytes: Uint8Array;
      let ext: string;
      let mime: string;

      if (format === 'pdf') {
        bytes = await renderDrugsAsPdfBytes(targetDrugs, {
          titleAr,
          subtitleAr: `UMEDT Clinical Pharmacology · ${targetDrugs.length} drugs`
        });
        ext = 'pdf';
        mime = 'application/pdf';
      } else if (format === 'png') {
        bytes =
          targetDrugs.length === 1
            ? await renderSingleDrugAsPngBytes(targetDrugs[0])
            : await renderDrugGroupSheetAsPngBytes(targetDrugs, { titleAr });
        ext = 'png';
        mime = 'image/png';
      } else {
        bytes = await renderDrugGroupImagesZipBytes(targetDrugs, { titleAr });
        ext = 'zip';
        mime = 'application/zip';
      }

      const dateTag = new Date().toISOString().slice(0, 10);
      const fileName =
        targetDrugs.length === 1
          ? `UMEDT-${targetDrugs[0].genericName.replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`
          : `UMEDT-Drugs-${targetDrugs.length}-${dateTag}.${ext}`;

      if (action === 'save') {
        const res = await prepareAndDownloadFile({ filename: fileName, content: bytes, mime });
        showToast(res.messageAr, res.initiated ? 'success' : 'info');
      } else if (action === 'share') {
        const res = await shareFileWithVerification({
          filename: fileName,
          content: bytes,
          mime,
          title: titleAr,
          text: `${titleAr} (${targetDrugs.length} drugs)`
        });
        showToast(res.messageAr, res.initiated ? 'success' : 'info');
      } else {
        const res = await sendInteractiveFileToTelegram({
          fileName,
          content: bytes,
          mimeType: mime,
          titleAr,
          scopeLabel:
            format === 'pdf'
              ? 'Vector Drugs PDF'
              : format === 'png'
              ? 'Drug Card / Summary PNG'
              : 'Drug Cards Images ZIP Pack',
          recordsCount: targetDrugs.length
        });
        showToast(res.message, res.ok ? 'success' : 'info');
      }
      setExportTargetGroup(null);
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to export group.', 'info');
    } finally {
      setGroupExportBusy(null);
    }
  };

  if (activeDrug) {
    return (
      <DrugProfileView
        drug={activeDrug}
        allDrugs={drugs}
        topics={topics}
        onSelectDrug={handleOpenDrug}
        onOpenTopic={onOpenTopic}
        onToggleTopicLink={onToggleDrugTopicLink}
        onBack={() => setSelectedDrugId(null)}
        onToggleFavorite={(id) => void handleToggleFav(id)}
        onDeleteDrug={(id) => void handleDelete(id)}
        onDrugUpdated={(updated) =>
          setDrugs((prev) => prev.map((d) => (d.id === updated.id ? updated : d)))
        }
        onTriggerTTS={onTriggerTTS}
        speakingKey={speakingKey}
        onCopyToClipboard={onCopyToClipboard}
        copiedId={copiedId}
        showToast={showToast}
      />
    );
  }

  const isDefaultView = query.trim() === '' && selectedClass === 'All' && !favoritesOnly;

  const renderDrugRow = (item: DrugRecord) => {
    const stem = detectInnStem(item.genericName);
    const sys = classifyDrugBodySystem(item);
    const isChecked = selectedIds.has(item.id);
    const doseMetaParts = [
      item.brandNames.slice(0, 2).join(', '),
      item.strengths.slice(0, 2).join(' / '),
      item.dosageForms[0]
    ].filter((part): part is string => Boolean(part && part.trim()));

    return (
      <div
        key={item.id}
        onClick={() => handleOpenDrug(item)}
        className={`px-3 py-2.5 hover:bg-slate-50 dark:hover:bg-slate-800/60 active:bg-emerald-500/10 cursor-pointer flex items-center justify-between gap-2.5 transition-colors group ${
          selectionMode && isChecked ? 'bg-emerald-500/5' : ''
        }`}
      >
        <div className="flex items-center shrink-0">
          {selectionMode ? (
            <button
              type="button"
              onClick={(e) => toggleSelectDrug(item.id, e)}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-emerald-600 dark:text-emerald-400"
              aria-label={`Select ${item.genericName}`}
            >
              {isChecked ? <CheckSquare className="w-4 h-4" /> : <Square className="w-4 h-4 text-slate-400" />}
            </button>
          ) : (
            <button
              type="button"
              onClick={(e) => void handleToggleFav(item.id, e)}
              className="h-8 w-8 rounded-lg flex items-center justify-center text-slate-400 hover:text-amber-500"
              title="Favorite"
            >
              <Star className={`w-4 h-4 ${item.favorite ? 'fill-amber-400 text-amber-400' : ''}`} />
            </button>
          )}
        </div>

        <div className="flex-1 min-w-0 space-y-0.5">
          {/* Row 1: Generic Name + Arabic Name + Stem */}
          <div className="flex items-baseline gap-1.5 flex-wrap">
            <span
              dir="ltr"
              className="text-sm font-black text-slate-900 dark:text-white group-hover:text-emerald-600 dark:group-hover:text-emerald-400 transition-colors"
            >
              {item.genericName}
            </span>
            {item.genericNameAr && (
              <span dir="auto" className="text-xs font-bold text-emerald-700 dark:text-emerald-400">
                {item.genericNameAr}
              </span>
            )}
            {stem && groupingMode !== 'family' && (
              <span dir="ltr" className="text-[10px] font-mono font-bold text-emerald-600 dark:text-emerald-400">
                {stem.stem}
              </span>
            )}
          </div>

          {/* Row 2: Clean LTR Multi-Axis Drug Classes */}
          {(() => {
            const axes = resolveDrugClassificationAxes(item);
            const summaryClasses =
              groupingMode === 'family'
                ? axes.therapeuticClasses.slice(0, 2)
                : [
                    ...axes.pharmacologicalClasses.slice(0, 2),
                    ...axes.therapeuticClasses.slice(0, 1)
                  ];
            const displayClasses = Array.from(new Set(summaryClasses)).filter(Boolean);
            const fallbackClass = groupingMode !== 'family' ? item.drugClass : '';
            const classLine = displayClasses.length > 0 ? displayClasses.join(' · ') : fallbackClass;
            if (!classLine) return null;
            return (
              <div dir="ltr" className="text-[11px] font-semibold text-slate-500 dark:text-slate-400 truncate text-left">
                {classLine}
              </div>
            );
          })()}

          {/* Row 3: Brands · Strengths · Dosage Form + Clean Icons */}
          <div className="flex items-center justify-between gap-2 flex-wrap">
            {doseMetaParts.length > 0 && (
              <div
                dir="ltr"
                className="text-[11px] text-slate-500 dark:text-slate-400 truncate text-left max-w-full"
              >
                {doseMetaParts.join(' · ')}
              </div>
            )}
            <div className="flex items-center gap-2 text-[10px] text-slate-400 shrink-0">
              {groupingMode === 'all' && <span>{sys.shortAr}</span>}
              {item.barcodes.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-emerald-600 dark:text-emerald-400 font-bold">
                  <ScanBarcode className="w-3 h-3" />
                  {item.barcodes.length}
                </span>
              )}
              {item.media.length > 0 && (
                <span className="inline-flex items-center gap-0.5 text-sky-600 dark:text-sky-400 font-bold">
                  <ImageIcon className="w-3 h-3" />
                  {item.media.length}
                </span>
              )}
              {item.verificationStatus === 'verified' && (
                <FileCheck2 className="w-3 h-3 text-emerald-600 shrink-0" />
              )}
            </div>
          </div>
        </div>

        {!selectionMode && (
          <ChevronRight className="w-4 h-4 text-slate-400 shrink-0 group-hover:text-emerald-600" />
        )}
      </div>
    );
  };

  return (
    <div className="space-y-3 w-full">
      {/* Row 1: Clean Search Bar with Integrated Small Icon Buttons (Hidden when Typing) */}
      <div className="space-y-2">
        <div className="relative w-full min-w-0">
          <Search className="w-4 h-4 text-emerald-600 dark:text-emerald-400 absolute left-3 top-1/2 -translate-y-1/2 pointer-events-none" />
          <input
            ref={searchInputRef}
            type="text"
            dir="auto"
            value={query}
            onChange={(e) => {
              setQuery(e.target.value);
              setVisibleLimit(50);
            }}
            placeholder="Search drugs, brands, or barcode..."
            aria-label="Search drugs database"
            className="w-full h-11 pl-9 pr-28 rounded-xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/15 text-xs sm:text-sm text-slate-900 dark:text-white placeholder-slate-400 outline-none transition-colors shadow-xs"
          />
          <input
            ref={cameraInputRef}
            type="file"
            accept="image/*"
            capture="environment"
            className="hidden"
            onChange={(e) => void handleDrugCameraCapture(e)}
          />
          <div className="absolute right-1.5 top-1/2 -translate-y-1/2 flex items-center gap-1">
            {!query.trim() ? (
              <>
                {drugs.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setIsDrawerOpen(true)}
                    className={`h-7 w-7 rounded-lg flex items-center justify-center transition-colors ${
                      activeFiltersCount > 0 || selectionMode
                        ? 'bg-emerald-600 text-white'
                        : 'text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800'
                    }`}
                    title="Filter"
                    aria-label="Filter drugs"
                  >
                    <SlidersHorizontal className="w-3.5 h-3.5" />
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => {
                    const text = filteredDrugs
                      .slice(0, 50)
                      .map((d) => `${d.genericName}${d.brandNames?.[0] ? ` (${d.brandNames[0]})` : ''}`)
                      .join('\n');
                    if (text) {
                      onCopyToClipboard(text, 'drugs-list-copy', 'تم نسخ قائمة الأدوية');
                    }
                  }}
                  className="h-7 w-7 rounded-lg text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center transition-colors"
                  title="Copy"
                  aria-label="Copy drugs"
                >
                  <Copy className="w-3.5 h-3.5" />
                </button>
                <button
                  type="button"
                  onClick={() => cameraInputRef.current?.click()}
                  className="h-7 w-7 rounded-lg text-emerald-600 dark:text-emerald-400 bg-emerald-500/10 hover:bg-emerald-500/20 flex items-center justify-center transition-colors"
                  title="Camera / Scan"
                  aria-label="Scan drug barcode or photo"
                >
                  <Camera className="w-3.5 h-3.5" />
                </button>
              </>
            ) : (
              <button
                type="button"
                onClick={() => {
                  setQuery('');
                  searchInputRef.current?.focus();
                }}
                aria-label="Clear search"
                className="h-7 w-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            )}
          </div>
        </div>

        {/* Row 2: Clean Equal 4-Column Study Organization Switcher */}
        {drugs.length > 0 && (
          <div className="grid grid-cols-4 gap-1 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200/80 dark:border-slate-800">
            {GROUP_MODE_OPTIONS.map((opt) => {
              const Icon = opt.icon;
              const active = groupingMode === opt.id;
              return (
                <button
                  key={opt.id}
                  type="button"
                  onClick={() => setGroupingMode(opt.id)}
                  className={`h-8 px-1.5 rounded-lg text-[11px] font-extrabold inline-flex items-center justify-center gap-1 transition-colors ${
                    active
                      ? 'bg-white dark:bg-slate-800 text-emerald-700 dark:text-emerald-400 shadow-2xs'
                      : 'text-slate-600 dark:text-slate-400 hover:text-slate-900 dark:hover:text-white'
                  }`}
                >
                  <Icon className="w-3.5 h-3.5 shrink-0" />
                  <span className="truncate">{opt.labelAr}</span>
                </button>
              );
            })}
          </div>
        )}

        {/* Thin Active Filter Strip (Only shown when a filter is active) */}
        {activeFiltersCount > 0 && (
          <div className="flex items-center justify-between gap-2 px-3 py-1.5 rounded-lg bg-emerald-500/10 border border-emerald-500/25 text-[11px]">
            <div className="flex items-center gap-1.5 min-w-0 truncate font-bold text-emerald-800 dark:text-emerald-200">
              <span>Active filter:</span>
              {favoritesOnly && <span>Favorites</span>}
              {favoritesOnly && selectedClass !== 'All' && <span>·</span>}
              {selectedClass !== 'All' && (
                <span dir="ltr" className="truncate">
                  {selectedClass}
                </span>
              )}
            </div>
            <button
              type="button"
              onClick={() => {
                setFavoritesOnly(false);
                setSelectedClass('All');
              }}
              className="font-extrabold text-emerald-700 dark:text-emerald-300 hover:underline shrink-0"
            >
              Clear
            </button>
          </div>
        )}
      </div>

      {/* Multi-Select Sticky Action Bar (Only when selectionMode is turned on from Side Drawer) */}
      {selectionMode && drugs.length > 0 && (
        <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/30 p-2.5 flex items-center justify-between gap-2 flex-wrap">
          <div className="flex items-center gap-2 text-xs font-extrabold text-emerald-800 dark:text-emerald-200">
            <span>Selected: {selectedIds.size}</span>
            <button
              type="button"
              onClick={() => setSelectedIds(new Set(filteredDrugs.map((d) => d.id)))}
              className="h-7 px-2 rounded-lg bg-white/80 dark:bg-slate-900 text-[11px] font-bold text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
            >
              All ({filteredDrugs.length})
            </button>
            <button
              type="button"
              onClick={() => {
                setSelectionMode(false);
                setSelectedIds(new Set());
              }}
              className="h-7 px-2 rounded-lg text-[11px] font-bold text-rose-600 hover:underline"
            >
              Done
            </button>
          </div>

          <button
            type="button"
            disabled={selectedDrugsList.length === 0}
            onClick={() =>
              setExportTargetGroup({
                titleAr: `Selected Drugs (${selectedDrugsList.length})`,
                drugs: selectedDrugsList
              })
            }
            className="h-8 px-3 rounded-lg bg-emerald-600 hover:bg-emerald-500 disabled:opacity-45 text-white text-[11px] font-extrabold inline-flex items-center gap-1.5"
          >
            <Share2 className="w-3.5 h-3.5" />
            <span>Save / Share</span>
          </button>
        </div>
      )}

      {/* Empty Database State */}
      {drugs.length === 0 ? (
        <div className="p-6 sm:p-8 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 text-center space-y-3 shadow-xs">
          <div className="w-12 h-12 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
            <Pill className="w-6 h-6" />
          </div>
          <div className="space-y-1 max-w-md mx-auto">
            <h3 className="text-sm sm:text-base font-extrabold text-slate-900 dark:text-white">
              Local Drugs Database is Empty
            </h3>
            <p className="text-xs text-slate-500 dark:text-slate-400 leading-relaxed">
              This section is dedicated exclusively to medications, separate from medical terms. Import drug packages in{' '}
              <span dir="ltr" className="font-mono font-bold text-emerald-700 dark:text-emerald-400">
                JSON · XLSX · ZIP
              </span>{' '}
              format from the Library for full offline access and search.
            </p>
          </div>
          {onOpenDrugImport && (
            <button
              type="button"
              onClick={onOpenDrugImport}
              className="h-10 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold inline-flex items-center gap-2 shadow-xs"
            >
              <Upload className="w-4 h-4" />
              <span>Import Drugs from Library</span>
            </button>
          )}
        </div>
      ) : (
        <div className="space-y-3">
          {/* Compact Recently Viewed Strip (Properly LTR-formatted strengths!) */}
          {isDefaultView && !selectionMode && recentDrugs.length > 0 && (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between px-1">
                <span className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400 flex items-center gap-1">
                  <Clock className="w-3 h-3 text-emerald-600" />
                  <span>Recently Viewed ({recentDrugs.length})</span>
                </span>
                <button
                  type="button"
                  onClick={() => {
                    clearRecentDrugIds();
                    setRecentIds([]);
                  }}
                  className="text-[11px] font-bold text-slate-400 hover:text-rose-500 inline-flex items-center gap-0.5"
                >
                  <Trash2 className="w-3 h-3" />
                  <span>Clear</span>
                </button>
              </div>
              <div className="flex items-center gap-1.5 overflow-x-auto pb-1 no-scrollbar">
                {recentDrugs.slice(0, 8).map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    onClick={() => handleOpenDrug(item)}
                    className="px-3 py-1.5 rounded-xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 hover:border-emerald-500 shrink-0 transition-colors max-w-[165px]"
                  >
                    <div dir="ltr" className="text-xs font-extrabold text-slate-900 dark:text-white text-left truncate">
                      {item.genericName}
                    </div>
                    <div dir="ltr" className="text-[10px] font-semibold text-emerald-600 dark:text-emerald-400 text-left truncate">
                      {item.strengths[0] || item.drugClass}
                    </div>
                  </button>
                ))}
              </div>
            </div>
          )}

          {/* Clean Subtle Status Line */}
          <div className="flex items-center justify-between gap-2 px-1 text-[11px] text-slate-500 dark:text-slate-400">
            <span className="font-bold">
              {groupingMode === 'all' ? (
                <>
                  Available drugs:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                    {filteredDrugs.length.toLocaleString()}
                  </strong>
                </>
              ) : (
                <>
                  Groups:{' '}
                  <strong className="text-emerald-600 dark:text-emerald-400 font-mono">
                    {groupedSections.length}
                  </strong>{' '}
                  · Total drugs:{' '}
                  <strong className="font-mono text-slate-700 dark:text-slate-200">
                    {filteredDrugs.length.toLocaleString()}
                  </strong>
                </>
              )}
            </span>

            {groupingMode !== 'all' && !isSearchActive && groupedSections.length > 0 && (
              <button
                type="button"
                onClick={() => {
                  if (expandedGroupKeys.size > 0) {
                    setExpandedGroupKeys(new Set());
                  } else {
                    setExpandedGroupKeys(new Set(groupedSections.map((g) => g.key)));
                  }
                }}
                className="font-bold text-emerald-600 dark:text-emerald-400 hover:underline"
              >
                {expandedGroupKeys.size > 0 ? 'Collapse All' : 'Expand All'}
              </button>
            )}
          </div>

          {filteredDrugs.length === 0 ? (
            <div className="p-6 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 text-center space-y-2">
              <Pill className="w-7 h-7 text-slate-400 mx-auto" />
              <p className="text-xs sm:text-sm font-extrabold text-slate-800 dark:text-slate-200">
                No drugs matched "{query}"
              </p>
              <p className="text-[11px] text-slate-500 dark:text-slate-400">
                Try searching by generic name, brand name, or therapeutic class.
              </p>
            </div>
          ) : groupingMode === 'all' ? (
            <>
              <div className="divide-y divide-slate-200/75 dark:divide-slate-800 rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs">
                {filteredDrugs.slice(0, visibleLimit).map(renderDrugRow)}
              </div>

              {filteredDrugs.length > visibleLimit && (
                <div className="flex justify-center pt-1">
                  <button
                    type="button"
                    onClick={() => setVisibleLimit((prev) => prev + 50)}
                    className="h-9 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold"
                  >
                    Show More ({filteredDrugs.length - visibleLimit} remaining)
                  </button>
                </div>
              )}
            </>
          ) : (
            /* COLLAPSIBLE CLASSIFIED GROUPS (Drugs Hidden Inside Until Group is Clicked!) */
            <div className="space-y-2">
              {groupedSections.map((group) => {
                const expanded = isGroupExpanded(group.key);
                return (
                  <div
                    key={group.key}
                    className="rounded-2xl bg-white dark:bg-slate-900 border border-slate-200/90 dark:border-slate-800 overflow-hidden shadow-xs"
                  >
                    <div className="px-3.5 py-3 flex items-center justify-between gap-2 hover:bg-slate-50/80 dark:hover:bg-slate-800/40 transition-colors">
                      <button
                        type="button"
                        onClick={() => toggleGroupExpand(group.key)}
                        aria-expanded={expanded}
                        className="flex-1 min-w-0 flex items-start gap-2.5 text-left"
                      >
                        <span className="mt-0.5 text-emerald-600 dark:text-emerald-400 shrink-0">
                          {expanded ? (
                            <FolderOpen className="w-4 h-4" />
                          ) : (
                            <FolderClosed className="w-4 h-4" />
                          )}
                        </span>

                        <div className="min-w-0 flex-1 space-y-0.5">
                          {group.hierarchyLevels && group.hierarchyLevels.length > 1 && (
                            <div
                              dir="ltr"
                              className="text-[10px] font-semibold text-slate-400 dark:text-slate-500 truncate text-left"
                            >
                              {group.hierarchyLevels.slice(0, -1).join(' › ')}
                            </div>
                          )}

                          <div className="flex items-center gap-1.5 flex-wrap">
                            <h3 dir="auto" className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white leading-snug">
                              {group.titleEn || group.titleAr}
                            </h3>
                            <span className="text-[11px] font-mono font-extrabold text-emerald-700 dark:text-emerald-400">
                              ({group.drugs.length})
                            </span>
                            {group.clueBadge && (
                              <span
                                dir="ltr"
                                className={`px-1.5 py-0.5 rounded-md text-[10px] font-mono font-bold ${
                                  group.dimension === 'chemical'
                                    ? 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                                    : group.dimension === 'therapeutic'
                                      ? 'bg-sky-500/10 text-sky-700 dark:text-sky-300'
                                      : 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300'
                                }`}
                              >
                                {group.clueBadge}
                              </span>
                            )}
                          </div>

                          {expanded && group.subtitleAr && (
                            <p dir="auto" className="text-[11px] text-emerald-800 dark:text-emerald-300 pt-1 leading-relaxed">
                              {group.subtitleAr}
                            </p>
                          )}
                        </div>
                      </button>

                      <div className="flex items-center gap-1 shrink-0">
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            setExportTargetGroup({
                              titleAr: group.titleEn || group.titleAr,
                              drugs: group.drugs
                            });
                          }}
                          className="h-8 w-8 rounded-lg hover:bg-emerald-500/10 text-slate-400 hover:text-emerald-600 flex items-center justify-center transition-colors"
                          title="Save or share this group"
                          aria-label={`Share group ${group.titleEn || group.titleAr}`}
                        >
                          <Share2 className="w-3.5 h-3.5" />
                        </button>

                        <button
                          type="button"
                          onClick={() => toggleGroupExpand(group.key)}
                          className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-500 flex items-center justify-center transition-colors"
                          aria-label={expanded ? 'Hide drugs' : 'Show drugs'}
                        >
                          {expanded ? (
                            <ChevronDown className="w-4 h-4 text-emerald-600" />
                          ) : (
                            <ChevronRight className="w-4 h-4" />
                          )}
                        </button>
                      </div>
                    </div>

                    {expanded && (
                      <div className="divide-y divide-slate-200/70 dark:divide-slate-800 border-t border-slate-200/70 dark:border-slate-800">
                        {group.drugs.map(renderDrugRow)}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          )}
        </div>
      )}

      {/* IN-PAGE POPUP CARD: Drug Filters, Class Picker, Study Guide & Group Tools */}
      {isDrawerOpen && (
        <div
          onClick={() => setIsDrawerOpen(false)}
          className="fixed inset-0 z-[105] bg-black/45 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            role="dialog"
            aria-modal="true"
            className="w-full max-w-md max-h-[82dvh] rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 shadow-2xl flex flex-col overflow-hidden"
          >
            <div className="px-4 py-3 border-b border-slate-200 dark:border-slate-800 flex items-center justify-between gap-2 shrink-0">
              <div className="text-xs sm:text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <SlidersHorizontal className="w-4 h-4 text-emerald-600" />
                <span>Drugs Filters & Tools</span>
              </div>
              <button
                type="button"
                onClick={() => setIsDrawerOpen(false)}
                aria-label="Close"
                className="h-7 w-7 rounded-lg border border-slate-200 dark:border-slate-700 hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center"
              >
                <X className="w-3.5 h-3.5" />
              </button>
            </div>

            <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
              {/* Quick Tools */}
              <div className="space-y-1.5">
                <div className="px-1 text-[10px] font-extrabold text-slate-400">Quick Tools</div>

                <button
                  type="button"
                  onClick={() => setFavoritesOnly((prev) => !prev)}
                  className={`w-full h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between transition-colors ${
                    favoritesOnly
                      ? 'bg-amber-500/15 border-amber-500/50 text-amber-800 dark:text-amber-300'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <Star className={`w-4 h-4 ${favoritesOnly ? 'fill-amber-400 text-amber-500' : 'text-amber-500'}`} />
                    <span>Show Favorites Only</span>
                  </span>
                  {favoritesOnly && <Check className="w-4 h-4 text-amber-600" />}
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setShowBeginnerGuide(true);
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2">
                    <GraduationCap className="w-4 h-4 text-emerald-600" />
                    <span>Beginner Pharmacology Study Guide</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setSelectionMode((prev) => {
                      if (prev) setSelectedIds(new Set());
                      return !prev;
                    });
                    setIsDrawerOpen(false);
                  }}
                  className={`w-full h-10 px-3 rounded-xl border text-xs font-extrabold flex items-center justify-between ${
                    selectionMode
                      ? 'bg-emerald-600 text-white border-emerald-600'
                      : 'bg-slate-50 dark:bg-slate-950 border-slate-200 dark:border-slate-800 text-slate-700 dark:text-slate-200'
                  }`}
                >
                  <span className="inline-flex items-center gap-2">
                    <CheckSquare className="w-4 h-4" />
                    <span>{selectionMode ? 'Exit Selection Mode' : 'Select Multiple Drugs to Share'}</span>
                  </span>
                </button>

                <button
                  type="button"
                  onClick={() => {
                    setIsDrawerOpen(false);
                    setExportTargetGroup({
                      titleAr:
                        selectedClass !== 'All'
                          ? `${selectedClass} Drugs`
                          : favoritesOnly
                          ? 'Favorite Drugs'
                          : 'Current Drugs List',
                      drugs: filteredDrugs
                    });
                  }}
                  className="w-full h-10 px-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 hover:border-emerald-500/50 text-xs font-extrabold text-slate-700 dark:text-slate-200 flex items-center justify-between"
                >
                  <span className="inline-flex items-center gap-2">
                    <Share2 className="w-4 h-4 text-emerald-600" />
                    <span>Export / Share List ({filteredDrugs.length})</span>
                  </span>
                  <ChevronRight className="w-4 h-4 text-slate-400" />
                </button>

                {onOpenDrugImport && (
                  <button
                    type="button"
                    onClick={() => {
                      setIsDrawerOpen(false);
                      onOpenDrugImport();
                    }}
                    className="w-full h-10 px-3 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-xs font-extrabold text-emerald-700 dark:text-emerald-300 flex items-center justify-between"
                  >
                    <span className="inline-flex items-center gap-2">
                      <Upload className="w-4 h-4" />
                      <span>Import New Drug Packages</span>
                    </span>
                    <ChevronRight className="w-4 h-4" />
                  </button>
                )}
              </div>

              {/* Clean Searchable Drug Class Filter (Replaces Clunky Native <select>) */}
              {drugClassCounts.length > 0 && (
                <div className="pt-3 border-t border-slate-200 dark:border-slate-800 space-y-2">
                  <div className="flex items-center justify-between px-1">
                    <span className="text-[10px] font-extrabold text-slate-400">
                      Filter by Class ({drugClassCounts.length})
                    </span>
                    {selectedClass !== 'All' && (
                      <button
                        type="button"
                        onClick={() => setSelectedClass('All')}
                        className="text-[10px] font-bold text-emerald-600 hover:underline"
                      >
                        Show All
                      </button>
                    )}
                  </div>

                  <input
                    type="text"
                    dir="auto"
                    value={classSearchQuery}
                    onChange={(e) => setClassSearchQuery(e.target.value)}
                    placeholder="Search drug class..."
                    className="w-full h-9 px-3 rounded-lg bg-slate-50 dark:bg-slate-950 border border-slate-200 dark:border-slate-800 text-xs outline-none focus:border-emerald-500"
                  />

                  <div className="space-y-1 max-h-64 overflow-y-auto pr-1">
                    <button
                      type="button"
                      onClick={() => {
                        setSelectedClass('All');
                        setIsDrawerOpen(false);
                      }}
                      className={`w-full px-3 py-2 rounded-lg text-xs font-bold flex items-center justify-between transition-colors ${
                        selectedClass === 'All'
                          ? 'bg-emerald-600 text-white'
                          : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                      }`}
                    >
                      <span>All Classes</span>
                      <span className="font-mono text-[11px]">{drugs.length}</span>
                    </button>

                    {filteredClassOptions.map((cls) => {
                      const active = selectedClass === cls.name;
                      return (
                        <button
                          key={cls.name}
                          type="button"
                          onClick={() => {
                            setSelectedClass(cls.name);
                            setIsDrawerOpen(false);
                          }}
                          className={`w-full px-3 py-2 rounded-lg text-xs font-semibold flex items-center justify-between gap-2 transition-colors ${
                            active
                              ? 'bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 font-extrabold'
                              : 'hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-700 dark:text-slate-200'
                          }`}
                        >
                          <span dir="ltr" className="truncate text-left flex-1">
                            {cls.name}
                          </span>
                          <span className="font-mono text-[10px] opacity-70 shrink-0">{cls.count}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Beginner Pharmacology Guide Modal (Opened on Demand from Side Drawer) */}
      {showBeginnerGuide && (
        <div
          onClick={() => setShowBeginnerGuide(false)}
          className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-lg max-h-[85dvh] overflow-y-auto rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-3.5 shadow-2xl"
          >
            <div className="flex items-center justify-between gap-2">
              <h3 className="text-sm font-extrabold text-slate-900 dark:text-white flex items-center gap-1.5">
                <GraduationCap className="w-4 h-4 text-emerald-600 dark:text-emerald-400" />
                <span>How to Study & Memorize Pharmacology</span>
              </h3>
              <button
                type="button"
                onClick={() => setShowBeginnerGuide(false)}
                className="h-8 w-8 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 flex items-center justify-center text-slate-400"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-2">
              {BEGINNER_STUDY_STEPS_GUIDE.map((item) => (
                <div
                  key={item.step}
                  className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 flex items-start gap-2.5"
                >
                  <span className="w-5 h-5 rounded-md bg-emerald-600 text-white text-[11px] font-black flex items-center justify-center shrink-0 mt-0.5">
                    {item.step}
                  </span>
                  <div className="space-y-0.5">
                    <div className="text-xs font-extrabold text-slate-900 dark:text-white">
                      {item.titleAr}
                    </div>
                    <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed">
                      {item.descAr}
                    </p>
                  </div>
                </div>
              ))}
            </div>

            <div className="p-3 rounded-xl bg-emerald-500/5 border border-emerald-500/20 flex items-start gap-2 text-[11px] text-slate-700 dark:text-slate-200 leading-relaxed">
              <Info className="w-4 h-4 text-emerald-600 shrink-0 mt-0.5" />
              <span>{PACKAGING_IMAGES_GUIDANCE_AR}</span>
            </div>
          </div>
        </div>
      )}

      {/* Group Export / Share Modal */}
      {exportTargetGroup && (
        <div
          onClick={() => !groupExportBusy && setExportTargetGroup(null)}
          className="fixed inset-0 z-[110] bg-black/60 backdrop-blur-xs flex items-center justify-center p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="w-full max-w-md rounded-2xl bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-800 p-4 sm:p-5 space-y-4 shadow-xl"
          >
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0">
                <h3 dir="auto" className="text-sm font-extrabold text-slate-900 dark:text-white truncate">
                  {exportTargetGroup.titleAr}
                </h3>
                <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                  Drugs count: {exportTargetGroup.drugs.length} · Text is selectable in PDF
                </p>
              </div>
              <button
                type="button"
                disabled={Boolean(groupExportBusy)}
                onClick={() => setExportTargetGroup(null)}
                className="h-7 w-7 rounded-lg hover:bg-slate-100 dark:hover:bg-slate-800 text-slate-400 flex items-center justify-center"
              >
                <X className="w-4 h-4" />
              </button>
            </div>

            <div className="space-y-3">
              {/* Vector PDF */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2">
                <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <FileText className="w-4 h-4 text-emerald-600" />
                  <span>Full Vector PDF (Searchable & Copyable)</span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'pdf', 'save')
                    }
                    className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'pdf', 'share')
                    }
                    className="h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'pdf', 'telegram')
                    }
                    className="h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Telegram</span>
                  </button>
                </div>
              </div>

              {/* High-Res PNG */}
              <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2">
                <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                  <ImageIcon className="w-4 h-4 text-emerald-600" />
                  <span>
                    {exportTargetGroup.drugs.length === 1
                      ? 'High-Resolution Card Image (PNG)'
                      : 'Visual Comparison & Study Sheet (PNG)'}
                  </span>
                </div>
                <div className="grid grid-cols-3 gap-1.5">
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'png', 'save')
                    }
                    className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Download className="w-3.5 h-3.5" />
                    <span>Save</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'png', 'share')
                    }
                    className="h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                    <span>Share</span>
                  </button>
                  <button
                    type="button"
                    disabled={Boolean(groupExportBusy)}
                    onClick={() =>
                      void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'png', 'telegram')
                    }
                    className="h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                  >
                    <Send className="w-3.5 h-3.5" />
                    <span>Telegram</span>
                  </button>
                </div>
              </div>

              {/* Multi-card Images ZIP Pack when > 1 drug */}
              {exportTargetGroup.drugs.length > 1 && (
                <div className="p-3 rounded-xl bg-slate-50 dark:bg-slate-950 border border-slate-200/80 dark:border-slate-800 space-y-2">
                  <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100 flex items-center gap-1.5">
                    <Archive className="w-4 h-4 text-emerald-600" />
                    <span>Individual Drug Card Images Pack (ZIP)</span>
                  </div>
                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      disabled={Boolean(groupExportBusy)}
                      onClick={() =>
                        void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'zip', 'save')
                      }
                      className="h-8 rounded-lg bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Download className="w-3.5 h-3.5" />
                      <span>Save ZIP</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(groupExportBusy)}
                      onClick={() =>
                        void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'zip', 'share')
                      }
                      className="h-8 rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Share2 className="w-3.5 h-3.5 text-emerald-600" />
                      <span>Share</span>
                    </button>
                    <button
                      type="button"
                      disabled={Boolean(groupExportBusy)}
                      onClick={() =>
                        void handleRunGroupExport(exportTargetGroup.drugs, exportTargetGroup.titleAr, 'zip', 'telegram')
                      }
                      className="h-8 rounded-lg bg-sky-600 hover:bg-sky-500 text-white text-[11px] font-extrabold inline-flex items-center justify-center gap-1"
                    >
                      <Send className="w-3.5 h-3.5" />
                      <span>Telegram</span>
                    </button>
                  </div>
                </div>
              )}

              {groupExportBusy && (
                <div className="text-center text-xs font-bold text-emerald-600 dark:text-emerald-400">
                  Preparing high-resolution file...
                </div>
              )}
            </div>
          </div>
        </div>
      )}


    </div>
  );
};
