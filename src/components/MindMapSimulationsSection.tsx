import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  ChevronDown,
  ChevronUp,
  ClipboardPaste,
  Copy,
  Download,
  FileCode2,
  HeartPulse,
  Link2,
  Play,
  RefreshCw,
  ShieldCheck,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Upload
} from 'lucide-react';
import {
  DictionaryTerm,
  MedicalBlock,
  MedicalSubject,
  TopicArticle
} from '../types/lexicon';
import {
  InstalledSimulationRecord,
  SimulationAcademicLinks,
  SimulationClassification,
  SimulationImportFormat,
  SimulationPromptConfig,
  SimulationZipInspectionResult,
  UmedtDataSimulationCatalogEntry
} from '../types/simulation';
import {
  deleteInstalledSimulation,
  getSimulationAssets,
  listInstalledSimulations,
  loadCachedSimulationIndexSync,
  SIMULATIONS_UPDATED_EVENT,
  updateSimulationAcademicLinks
} from '../services/simulationStorageService';
import {
  buildCardiacCycleBenchmarkZip,
  buildStandardZipArchive,
  inspectSimulationImportInput,
  installSimulationFromInput,
  installSimulationFromZipBytes
} from '../services/simulationZipService';
import {
  buildExternalAiSimulationPrompt,
  DEFAULT_CARDIAC_PROMPT_CONFIG,
  MEDICAL_SIMULATION_PRESETS
} from '../services/simulationPromptService';
import {
  downloadUmedtDataSimulationZip,
  fetchUmedtDataSimulationCatalog,
  loadCachedRemoteSimulationCatalog
} from '../services/simulationCatalogService';
import { loadMedicalBlocks, loadMedicalSubjects } from '../services/learningHierarchyService';
import { SimulationFullScreenViewer } from './SimulationFullScreenViewer';

interface MindMapSimulationsSectionProps {
  topics: TopicArticle[];
  terms: DictionaryTerm[];
  initialTopic?: TopicArticle | null;
  onOpenTermDetail?: (term: DictionaryTerm) => void;
  onOpenLinkedTopic?: (topicId: string) => void;
  showToast: (msg: string) => void;
}

type SimulationSubView = 'library' | 'import' | 'prompt';

function formatBytesReadable(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 KB';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

function triggerLocalBlobDownload(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const copy = new Uint8Array(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  window.setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function formatBadgeLabel(sim: InstalledSimulationRecord): string {
  if (sim.runtime === 'cardiac-cycle-v1') return '3D مدمج';
  if (sim.sourceFormat === 'html' || sim.source === 'html_import') return 'HTML';
  if (sim.sourceFormat === 'json' || sim.source === 'json_import') return 'JSON';
  return 'ZIP';
}

export const MindMapSimulationsSection: React.FC<MindMapSimulationsSectionProps> = ({
  topics,
  terms,
  initialTopic,
  onOpenTermDetail,
  onOpenLinkedTopic,
  showToast
}) => {
  const [subView, setSubView] = useState<SimulationSubView>('library');
  const [simulations, setSimulations] = useState<InstalledSimulationRecord[]>(() =>
    loadCachedSimulationIndexSync()
  );
  const [activeViewerSim, setActiveViewerSim] = useState<InstalledSimulationRecord | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [editingLinksSimId, setEditingLinksSimId] = useState<string | null>(null);
  const [editLinksDraft, setEditLinksDraft] = useState<SimulationAcademicLinks>({});

  const blocks = useMemo<MedicalBlock[]>(() => loadMedicalBlocks(), []);
  const subjects = useMemo<MedicalSubject[]>(() => loadMedicalSubjects(), []);

  // Library filters
  const [filterClassification, setFilterClassification] = useState<'all' | SimulationClassification>('all');
  const [filterTopicId, setFilterTopicId] = useState<string>(initialTopic?.id || 'all');
  const [filterBlockId, setFilterBlockId] = useState<string>('all');

  // Unified Importer state (ZIP / HTML / JSON — File OR Direct Paste)
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [importInputMode, setImportInputMode] = useState<'file' | 'paste'>('file');
  const [pastedCode, setPastedCode] = useState<string>('');
  const [pendingBytes, setPendingBytes] = useState<Uint8Array | null>(null);
  const [pendingFileName, setPendingFileName] = useState<string>('');
  const [customTitleAr, setCustomTitleAr] = useState<string>('');
  const [inspection, setInspection] = useState<SimulationZipInspectionResult | null>(null);
  const [isInspecting, setIsInspecting] = useState(false);
  const [isInstalling, setIsInstalling] = useState(false);
  const [importLinks, setImportLinks] = useState<SimulationAcademicLinks>({
    academicLevel: '',
    academicTerm: '',
    blockId: initialTopic?.blockId || '',
    subjectId: initialTopic?.subjectId || '',
    topicId: initialTopic?.id || ''
  });

  // Streamlined External AI Prompt Builder state
  const [promptConfig, setPromptConfig] = useState<SimulationPromptConfig>(() => ({
    ...DEFAULT_CARDIAC_PROMPT_CONFIG,
    medicalTopic: initialTopic?.titleEn || initialTopic?.title || '',
    medicalTopicAr: '',
    anatomicalStructures: '',
    physiologicalMechanisms: '',
    scientificEquations: '',
    outputFormat: 'html',
    detailLevel: 'high',
    languageMode: 'english'
  }));
  const [showAdvancedPrompt, setShowAdvancedPrompt] = useState(false);
  const [showPromptPreview, setShowPromptPreview] = useState(false);

  const generatedPrompt = useMemo(
    () => buildExternalAiSimulationPrompt(promptConfig),
    [promptConfig]
  );

  // UMEDT-DATA remote simulation catalog
  const [remoteCatalog, setRemoteCatalog] = useState<UmedtDataSimulationCatalogEntry[]>(() =>
    loadCachedRemoteSimulationCatalog()
  );
  const [isSyncingCatalog, setIsSyncingCatalog] = useState(false);
  const [downloadingRemoteId, setDownloadingRemoteId] = useState<string | null>(null);

  const refreshSimulations = async () => {
    const list = await listInstalledSimulations();
    setSimulations(list);
  };

  useEffect(() => {
    refreshSimulations();
    const onUpdated = () => {
      refreshSimulations();
    };
    window.addEventListener(SIMULATIONS_UPDATED_EVENT, onUpdated);
    return () => window.removeEventListener(SIMULATIONS_UPDATED_EVENT, onUpdated);
  }, []);

  const hasBenchmarkInstalled = useMemo(
    () => simulations.some((s) => s.id === 'umedt-sim-cardiac-cycle-3d'),
    [simulations]
  );

  const filteredSimulations = useMemo(() => {
    return simulations.filter((sim) => {
      if (filterClassification !== 'all' && sim.classification !== filterClassification) return false;
      if (filterTopicId !== 'all' && sim.academicLinks.topicId !== filterTopicId) return false;
      if (filterBlockId !== 'all' && sim.academicLinks.blockId !== filterBlockId) return false;
      return true;
    });
  }, [simulations, filterClassification, filterTopicId, filterBlockId]);

  const handleInstallCardiacBenchmark = async () => {
    setIsInstalling(true);
    try {
      const benchmark = buildCardiacCycleBenchmarkZip();
      const result = await installSimulationFromZipBytes({
        zipBytes: benchmark.zipBytes,
        source: 'benchmark_zip',
        sourceFileName: benchmark.fileName,
        academicLinks: {
          academicLevel: '2',
          academicTerm: '1',
          topicId: initialTopic?.id || ''
        },
        allowUpdate: true
      });
      if (result.status === 'installed' || result.status === 'updated') {
        await refreshSimulations();
        showToast('تم تثبيت محاكاة الدورة القلبية ثلاثية الأبعاد بنجاح.');
      } else {
        showToast('تعذر تثبيت الحزمة المرجعية.');
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleDownloadBenchmarkZip = () => {
    const benchmark = buildCardiacCycleBenchmarkZip();
    triggerLocalBlobDownload(benchmark.zipBytes, benchmark.fileName, 'application/zip');
    showToast(`تم تنزيل ${benchmark.fileName}.`);
  };

  const runInspection = async (bytes: Uint8Array, fileName: string) => {
    setIsInspecting(true);
    setInspection(null);
    setPendingBytes(bytes);
    setPendingFileName(fileName);
    try {
      const result = await inspectSimulationImportInput(bytes, fileName);
      setInspection(result);
      setCustomTitleAr(result.manifest?.titleAr || result.manifest?.title || '');
      if (result.manifest?.academicDefaults) {
        setImportLinks((prev) => ({
          ...prev,
          academicLevel: prev.academicLevel || result.manifest?.academicDefaults?.academicLevel || '',
          academicTerm: prev.academicTerm || result.manifest?.academicDefaults?.academicTerm || ''
        }));
      }
    } catch {
      showToast('تعذر قراءة الملف المحدد.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleImportFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const buf = await file.arrayBuffer();
    await runInspection(new Uint8Array(buf), file.name);
  };

  const handleInspectPastedCode = async () => {
    const trimmed = pastedCode.trim();
    if (!trimmed) {
      showToast('الصق كود HTML أو JSON أولاً.');
      return;
    }
    const guessedName = trimmed.startsWith('{') ? 'pasted-simulation.json' : 'pasted-simulation.html';
    const bytes = new TextEncoder().encode(trimmed);
    await runInspection(bytes, guessedName);
  };

  const handleConfirmInstall = async (allowUpdate: boolean) => {
    if (!pendingBytes) return;
    setIsInstalling(true);
    try {
      const res = await installSimulationFromInput({
        bytes: pendingBytes,
        fileName: pendingFileName || 'simulation.html',
        customTitleAr: customTitleAr.trim() || undefined,
        academicLinks: importLinks,
        allowUpdate
      });
      if (res.status === 'installed' || res.status === 'updated') {
        showToast(
          res.status === 'updated'
            ? `تم تحديث «${res.record?.titleAr || res.record?.title}» بنجاح.`
            : `تم تثبيت «${res.record?.titleAr || res.record?.title}» محلياً بنجاح.`
        );
        setPendingBytes(null);
        setPastedCode('');
        setInspection(null);
        setCustomTitleAr('');
        setSubView('library');
        await refreshSimulations();
      } else if (res.status === 'skipped_duplicate') {
        showToast('المحاكاة مثبّتة مسبقاً. اختر «تحديث النسخة» لاستبدالها.');
      } else {
        showToast('تم رفض الملف لوجود أخطاء في الفحص الأمني أو البنية.');
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleExportInstalledZip = async (sim: InstalledSimulationRecord) => {
    try {
      const assets = await getSimulationAssets(sim.id);
      if (assets.length === 0) {
        showToast('لا توجد ملفات مخزّنة لهذه المحاكاة.');
        return;
      }
      const fileMap: Record<string, Uint8Array> = {};
      for (const a of assets) fileMap[a.path] = a.data;
      const zipBytes = buildStandardZipArchive(fileMap);
      triggerLocalBlobDownload(zipBytes, `${sim.id}-v${sim.version}.zip`, 'application/zip');
      showToast('تم تصدير الحزمة بصيغة ZIP.');
    } catch {
      showToast('تعذر تصدير الحزمة.');
    }
  };

  const handleDeleteSimulation = async (simId: string) => {
    await deleteInstalledSimulation(simId);
    setPendingDeleteId(null);
    await refreshSimulations();
    showToast('تم حذف المحاكاة وجميع ملفاتها المحلية.');
  };

  const handleSaveEditedLinks = async (simId: string) => {
    await updateSimulationAcademicLinks(simId, editLinksDraft);
    setEditingLinksSimId(null);
    await refreshSimulations();
    showToast('تم تحديث الربط الأكاديمي.');
  };

  const handleSyncRemoteCatalog = async () => {
    setIsSyncingCatalog(true);
    try {
      const { entries, fromCache } = await fetchUmedtDataSimulationCatalog();
      setRemoteCatalog(entries);
      if (entries.length === 0) {
        showToast(
          fromCache
            ? 'لا تتوفر حزم محاكاة إضافية في UMEDT-DATA حالياً.'
            : 'تم التحقق: لا توجد حزم محاكاة جديدة حالياً.'
        );
      } else {
        showToast(`تم تحديث فهرس UMEDT-DATA (${entries.length} حزمة).`);
      }
    } finally {
      setIsSyncingCatalog(false);
    }
  };

  const handleDownloadAndInstallRemote = async (entry: UmedtDataSimulationCatalogEntry) => {
    setDownloadingRemoteId(entry.id);
    try {
      const zipBytes = await downloadUmedtDataSimulationZip(entry);
      const res = await installSimulationFromZipBytes({
        zipBytes,
        academicLinks: entry.academicLinks,
        source: 'umedt_data_catalog',
        sourceFileName: entry.packagePath.split('/').pop(),
        allowUpdate: true
      });
      if (res.status === 'installed' || res.status === 'updated') {
        await refreshSimulations();
        showToast(`تم تثبيت «${entry.titleAr || entry.title}» للعمل دون إنترنت.`);
      } else {
        showToast('فشل التحقق الأمني من حزمة UMEDT-DATA.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنزيل الحزمة.');
    } finally {
      setDownloadingRemoteId(null);
    }
  };

  const handleCopyPrompt = async () => {
    if (!promptConfig.medicalTopicAr.trim() && !promptConfig.medicalTopic.trim()) {
      showToast('اكتب اسم الموضوع الطبي أولاً أو اختر أحد النماذج الجاهزة.');
      return;
    }
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      showToast('تم نسخ البرومبت الاحترافي! الصقه في ChatGPT أو Gemini أو Claude ثم استورد الملف الناتج.');
    } catch {
      setShowPromptPreview(true);
      showToast('تعذر النسخ التلقائي؛ يمكنك النسخ من مربع المعاينة أدناه.');
    }
  };

  const handleDownloadPromptTxt = () => {
    const bytes = new TextEncoder().encode(generatedPrompt);
    triggerLocalBlobDownload(bytes, 'UMEDT-3D-Simulation-Prompt.txt', 'text/plain; charset=utf-8');
    showToast('تم حفظ البرومبت كملف نصي.');
  };

  if (activeViewerSim) {
    return (
      <SimulationFullScreenViewer
        simulation={activeViewerSim}
        terms={terms}
        topics={topics}
        onClose={() => setActiveViewerSim(null)}
        onOpenTermDetail={onOpenTermDetail}
        onOpenLinkedTopic={onOpenLinkedTopic}
      />
    );
  }

  return (
    <div className="space-y-4">
      {/* Clean 3-Tab Navigation Strip */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/90 dark:bg-slate-950/70 p-2">
        <div className="flex flex-wrap items-center gap-1.5">
          <button
            type="button"
            onClick={() => setSubView('library')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'library'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>المكتبة ({simulations.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('import')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'import'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>استيراد</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('prompt')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'prompt'
                ? 'bg-emerald-600 text-white shadow-xs'
                : 'bg-white dark:bg-slate-900 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>توليد برومبت AI</span>
          </button>
        </div>

        <div className="flex items-center gap-1.5">
          {!hasBenchmarkInstalled && (
            <button
              type="button"
              disabled={isInstalling}
              onClick={handleInstallCardiacBenchmark}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <HeartPulse className="w-3.5 h-3.5" />
              <span>تثبيت الدورة القلبية 3D</span>
            </button>
          )}
          <button
            type="button"
            disabled={isSyncingCatalog}
            onClick={handleSyncRemoteCatalog}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
            title="فحص حزم UMEDT-DATA"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCatalog ? 'animate-spin' : ''}`} />
          </button>
        </div>
      </div>

      {/* ================= SUBVIEW 1: LIBRARY ================= */}
      {subView === 'library' && (
        <div className="space-y-4">
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterClassification}
              onChange={(e) =>
                setFilterClassification(e.target.value as 'all' | SimulationClassification)
              }
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
            >
              <option value="all">كل الأنواع ({simulations.length})</option>
              <option value="validated_simulation">محاكاة علمية موثّقة</option>
              <option value="educational_animation">مجسّم تعليمي</option>
            </select>

            {blocks.length > 0 && (
              <select
                value={filterBlockId}
                onChange={(e) => setFilterBlockId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="all">كل البلوكات</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.titleAr || b.titleEn}
                  </option>
                ))}
              </select>
            )}

            <select
              value={filterTopicId}
              onChange={(e) => setFilterTopicId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500 max-w-[220px]"
            >
              <option value="all">كل المواضيع</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          {filteredSimulations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <HeartPulse className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  ابدأ بتثبيت محاكاة ثلاثية الأبعاد
                </h3>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={handleInstallCardiacBenchmark}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <HeartPulse className="w-4 h-4" />
                  <span>تثبيت محاكاة الدورة القلبية 3D</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('import')}
                  className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <Upload className="w-4 h-4" />
                  <span>استيراد</span>
                </button>
              </div>
            </div>
          ) : (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
              {filteredSimulations.map((sim) => {
                const linkedTopic = sim.academicLinks.topicId
                  ? topics.find((t) => t.id === sim.academicLinks.topicId)
                  : null;
                const linkedBlock = sim.academicLinks.blockId
                  ? blocks.find((b) => b.id === sim.academicLinks.blockId)
                  : null;
                const linkedSubject = sim.academicLinks.subjectId
                  ? subjects.find((s) => s.id === sim.academicLinks.subjectId)
                  : null;
                const isEditingLinks = editingLinksSimId === sim.id;

                return (
                  <div
                    key={sim.id}
                    className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-3.5 shadow-sm hover:border-emerald-500/70 transition-colors flex flex-col justify-between gap-3"
                  >
                    <div className="space-y-2">
                      <div className="flex items-start justify-between gap-2">
                        <div className="flex items-start gap-2.5 min-w-0">
                          <div className="w-9 h-9 rounded-xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center shrink-0">
                            {sim.runtime === 'cardiac-cycle-v1' ? (
                              <HeartPulse className="w-5 h-5" />
                            ) : (
                              <Box className="w-5 h-5" />
                            )}
                          </div>
                          <div className="min-w-0">
                            <h4 className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                              {sim.titleAr || sim.title}
                            </h4>
                            <p
                              dir="auto"
                              style={{ unicodeBidi: 'isolate' }}
                              className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate"
                            >
                              {sim.title}
                            </p>
                          </div>
                        </div>

                        <div className="flex items-center gap-1 shrink-0">
                          <span className="px-1.5 py-0.5 rounded-md bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-[10px] font-black">
                            {formatBadgeLabel(sim)}
                          </span>
                          <span
                            className={`px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                              sim.classification === 'validated_simulation'
                                ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                                : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                            }`}
                          >
                            {sim.classification === 'validated_simulation'
                              ? 'علمية موثّقة'
                              : 'تعليمي'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          {formatBytesReadable(sim.totalSizeBytes)} • محلي
                        </span>
                        {sim.manifest.structures.length > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {sim.manifest.structures.length} بنية تشريحية
                          </span>
                        )}
                        {sim.academicLinks.academicLevel && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                            المستوى {sim.academicLinks.academicLevel}
                          </span>
                        )}
                        {linkedBlock && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {linkedBlock.titleAr || linkedBlock.titleEn}
                          </span>
                        )}
                        {linkedSubject && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {linkedSubject.titleAr || linkedSubject.titleEn}
                          </span>
                        )}
                        {linkedTopic && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 truncate max-w-[180px]">
                            {linkedTopic.title}
                          </span>
                        )}
                      </div>

                      {isEditingLinks && (
                        <div className="mt-2 p-2.5 rounded-xl bg-slate-50 dark:bg-slate-900 border border-slate-200 dark:border-slate-700 space-y-2">
                          <div className="grid grid-cols-2 gap-2">
                            <select
                              value={editLinksDraft.academicLevel || ''}
                              onChange={(e) =>
                                setEditLinksDraft((p) => ({ ...p, academicLevel: e.target.value }))
                              }
                              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                            >
                              <option value="">المستوى</option>
                              {['1', '2', '3', '4', '5', '6'].map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  المستوى {lvl}
                                </option>
                              ))}
                            </select>
                            <select
                              value={editLinksDraft.academicTerm || ''}
                              onChange={(e) =>
                                setEditLinksDraft((p) => ({ ...p, academicTerm: e.target.value }))
                              }
                              className="px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                            >
                              <option value="">الفصل</option>
                              <option value="1">الفصل الأول</option>
                              <option value="2">الفصل الثاني</option>
                            </select>
                          </div>
                          {blocks.length > 0 && (
                            <select
                              value={editLinksDraft.blockId || ''}
                              onChange={(e) =>
                                setEditLinksDraft((p) => ({ ...p, blockId: e.target.value }))
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                            >
                              <option value="">بدون بلوك</option>
                              {blocks.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.titleAr || b.titleEn}
                                </option>
                              ))}
                            </select>
                          )}
                          {subjects.length > 0 && (
                            <select
                              value={editLinksDraft.subjectId || ''}
                              onChange={(e) =>
                                setEditLinksDraft((p) => ({ ...p, subjectId: e.target.value }))
                              }
                              className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                            >
                              <option value="">بدون مادة</option>
                              {subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.titleAr || s.titleEn}
                                </option>
                              ))}
                            </select>
                          )}
                          <select
                            value={editLinksDraft.topicId || ''}
                            onChange={(e) =>
                              setEditLinksDraft((p) => ({ ...p, topicId: e.target.value }))
                            }
                            className="w-full px-2 py-1.5 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-[11px] font-bold"
                          >
                            <option value="">غير مرتبطة بموضوع</option>
                            {topics.map((t) => (
                              <option key={t.id} value={t.id}>
                                {t.title}
                              </option>
                            ))}
                          </select>
                          <div className="flex items-center gap-2">
                            <button
                              type="button"
                              onClick={() => handleSaveEditedLinks(sim.id)}
                              className="flex-1 py-1.5 rounded-lg bg-emerald-600 text-white text-[11px] font-extrabold"
                            >
                              حفظ
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingLinksSimId(null)}
                              className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                            >
                              إلغاء
                            </button>
                          </div>
                        </div>
                      )}
                    </div>

                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setActiveViewerSim(sim)}
                        className="flex-1 py-2.5 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>فتح المحاكاة 3D</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          if (isEditingLinks) {
                            setEditingLinksSimId(null);
                          } else {
                            setEditLinksDraft(sim.academicLinks || {});
                            setEditingLinksSimId(sim.id);
                          }
                        }}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 transition-colors"
                        title="ربط أكاديمي"
                      >
                        <Link2 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportInstalledZip(sim)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 transition-colors"
                        title="تصدير ZIP"
                      >
                        <Download className="w-4 h-4" />
                      </button>

                      {pendingDeleteId === sim.id ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteSimulation(sim.id)}
                          className="px-2.5 py-2 rounded-xl bg-rose-600 text-white text-[11px] font-extrabold"
                        >
                          تأكيد الحذف
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(sim.id)}
                          className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors"
                          title="حذف"
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  </div>
                );
              })}
            </div>
          )}

          {remoteCatalog.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2.5">
              <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                حزم UMEDT-DATA المتاحة ({remoteCatalog.length})
              </div>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-2.5">
                {remoteCatalog.map((entry) => {
                  const isAlreadyInstalled = simulations.some((s) => s.id === entry.id);
                  return (
                    <div
                      key={entry.id}
                      className="rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 p-3 flex items-center justify-between gap-2"
                    >
                      <div className="min-w-0">
                        <div className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {entry.titleAr || entry.title}
                        </div>
                        <div className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          v{entry.version} • {entry.summaryAr}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingRemoteId === entry.id}
                        onClick={() => handleDownloadAndInstallRemote(entry)}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold disabled:opacity-60"
                      >
                        {downloadingRemoteId === entry.id
                          ? 'جاري التنزيل...'
                          : isAlreadyInstalled
                            ? 'تحديث'
                            : 'تثبيت'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= SUBVIEW 2: UNIFIED IMPORTER (ZIP / HTML / JSON) ================= */}
      {subView === 'import' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
              <FileCode2 className="w-4 h-4 text-emerald-500" />
              استيراد محاكاة (ZIP أو HTML أو JSON)
            </h3>
            <button
              type="button"
              onClick={handleDownloadBenchmarkZip}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500" />
              <span>تنزيل نموذج ZIP تجريبي</span>
            </button>
          </div>

          {/* Toggle: Upload File vs Direct Paste */}
          <div className="grid grid-cols-2 gap-1.5 p-1 rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800">
            <button
              type="button"
              onClick={() => setImportInputMode('file')}
              className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                importInputMode === 'file'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <Upload className="w-3.5 h-3.5" />
              <span>رفع ملف (.zip / .html / .json)</span>
            </button>
            <button
              type="button"
              onClick={() => setImportInputMode('paste')}
              className={`py-2 rounded-lg text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors ${
                importInputMode === 'paste'
                  ? 'bg-emerald-600 text-white'
                  : 'text-slate-600 dark:text-slate-300'
              }`}
            >
              <ClipboardPaste className="w-3.5 h-3.5" />
              <span>لصق كود HTML / JSON مباشرة</span>
            </button>
          </div>

          {importInputMode === 'file' ? (
            <>
              <input
                ref={fileInputRef}
                type="file"
                accept=".zip,.html,.htm,.json,application/zip,text/html,application/json"
                onChange={handleImportFilePicked}
                className="hidden"
              />
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="w-full rounded-2xl border-2 border-dashed border-emerald-500/50 hover:border-emerald-500 bg-emerald-500/5 p-6 text-center transition-colors space-y-2"
              >
                <Upload className="w-7 h-7 text-emerald-500 mx-auto" />
                <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
                  {isInspecting
                    ? 'جاري فحص الملف والتحقق الأمني...'
                    : pendingFileName
                      ? `الملف المختار: ${pendingFileName} (اضغط لتغييره)`
                      : 'اضغط لاختيار ملف .zip أو .html أو .json'}
                </div>
              </button>
            </>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={6}
                dir="ltr"
                placeholder="الصق هنا كود HTML الكامل أو JSON الخاص بالمحاكاة..."
                value={pastedCode}
                onChange={(e) => setPastedCode(e.target.value)}
                className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 p-3 text-xs font-mono outline-none focus:border-emerald-500"
              />
              <button
                type="button"
                disabled={isInspecting || !pastedCode.trim()}
                onClick={handleInspectPastedCode}
                className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-50"
              >
                {isInspecting ? 'جاري الفحص...' : 'فحص الكود وتجهيز التثبيت'}
              </button>
            </div>
          )}

          {/* Optional Academic Linking */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
            <select
              value={importLinks.academicLevel || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, academicLevel: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">المستوى (اختياري)</option>
              {['1', '2', '3', '4', '5', '6'].map((lvl) => (
                <option key={lvl} value={lvl}>
                  المستوى {lvl}
                </option>
              ))}
            </select>

            <select
              value={importLinks.academicTerm || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, academicTerm: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">الفصل (اختياري)</option>
              <option value="1">الفصل الأول</option>
              <option value="2">الفصل الثاني</option>
            </select>

            <select
              value={importLinks.topicId || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, topicId: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">ربط بموضوع (اختياري)</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          {inspection && (
            <div
              className={`rounded-2xl border p-3.5 space-y-3 ${
                inspection.valid
                  ? 'border-emerald-500/50 bg-emerald-500/5'
                  : 'border-rose-500/50 bg-rose-500/5'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2">
                  {inspection.valid ? (
                    <CheckCircle2 className="w-5 h-5 text-emerald-500 shrink-0" />
                  ) : (
                    <AlertTriangle className="w-5 h-5 text-rose-500 shrink-0" />
                  )}
                  <div>
                    <div className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>{inspection.manifest?.titleAr || inspection.manifest?.title || 'نتيجة الفحص'}</span>
                      {inspection.detectedFormat && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-black uppercase">
                          {inspection.detectedFormat}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {inspection.fileCount} ملف • {formatBytesReadable(inspection.totalUncompressedBytes)} •{' '}
                      {inspection.valid ? 'آمنة وجاهزة دون إنترنت 100%' : 'تم رفض الملف لوجود أخطاء'}
                    </div>
                  </div>
                </div>
                {inspection.valid && (
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    آمنة محلياً
                  </span>
                )}
              </div>

              {inspection.valid && (
                <input
                  type="text"
                  value={customTitleAr}
                  onChange={(e) => setCustomTitleAr(e.target.value)}
                  placeholder="اسم المحاكاة في المكتبة (يمكنك تعديله)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 text-xs font-bold"
                />
              )}

              {inspection.issues.length > 0 && (
                <ul className="space-y-1 text-[11px]">
                  {inspection.issues.map((issue, idx) => (
                    <li
                      key={idx}
                      className={`px-2.5 py-1.5 rounded-xl font-bold ${
                        issue.severity === 'error'
                          ? 'bg-rose-500/10 text-rose-700 dark:text-rose-300'
                          : 'bg-amber-500/10 text-amber-700 dark:text-amber-300'
                      }`}
                    >
                      {issue.messageAr}
                    </li>
                  ))}
                </ul>
              )}

              {inspection.valid && (
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={() => handleConfirmInstall(Boolean(inspection.existingMatch))}
                  className="w-full sm:w-auto px-5 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-60"
                >
                  {isInstalling
                    ? 'جاري التثبيت...'
                    : inspection.existingMatch
                      ? 'تحديث النسخة المثبّتة'
                      : 'تثبيت المحاكاة الآن'}
                </button>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= SUBVIEW 3: STREAMLINED AI PROMPT BUILDER ================= */}
      {subView === 'prompt' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 space-y-4">
          {/* Quick 3-Step Visual Guide */}
          <div className="grid grid-cols-3 gap-2 text-center text-[11px] font-extrabold">
            <div className="rounded-xl bg-emerald-500/10 border border-emerald-500/25 py-2 px-2 text-emerald-700 dark:text-emerald-300">
              1. اكتب الموضوع الطبي
            </div>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-2 px-2 text-slate-700 dark:text-slate-200">
              2. انسخ البرومبت لأي AI
            </div>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-2 px-2 text-slate-700 dark:text-slate-200">
              3. استورد الملف الناتج
            </div>
          </div>

          {/* 1-Click Medical Specialty Presets */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
              أو اختر قالباً جاهزاً بنقرة واحدة:
            </div>
            <div className="flex flex-wrap gap-1.5">
              {MEDICAL_SIMULATION_PRESETS.map((preset) => (
                <button
                  key={preset.id}
                  type="button"
                  onClick={() =>
                    setPromptConfig((prev) => ({
                      ...prev,
                      ...preset.config
                    }))
                  }
                  className="px-2.5 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-900 hover:bg-emerald-500/15 border border-slate-200 dark:border-slate-700 hover:border-emerald-500/60 text-[11px] font-extrabold text-slate-700 dark:text-slate-200 transition-colors"
                >
                  {preset.labelAr}
                </button>
              ))}
            </div>
          </div>

          {/* ONLY 1 Main Input Field (English primary) */}
          <div className="space-y-2">
            <label className="block text-xs font-black text-slate-900 dark:text-white">
              اسم الموضوع الطبي المطلوب محاكاته (بالإنجليزية — الأساسي)
            </label>
            <input
              type="text"
              dir="ltr"
              value={promptConfig.medicalTopic}
              onChange={(e) =>
                setPromptConfig((prev) => ({
                  ...prev,
                  medicalTopic: e.target.value,
                  medicalTopicAr: ''
                }))
              }
              placeholder="e.g. Cardiac Cycle, Renal Nephron, Alveolar Gas Exchange, Synaptic Transmission..."
              className="w-full px-3.5 py-2.5 rounded-xl border border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-sm font-bold text-left outline-none focus:border-emerald-500"
            />
            <label className="inline-flex items-center gap-2 text-[11px] font-bold text-slate-700 dark:text-slate-300 cursor-pointer">
              <input
                type="checkbox"
                checked={promptConfig.languageMode === 'english_essential_ar'}
                onChange={(e) =>
                  setPromptConfig((prev) => ({
                    ...prev,
                    languageMode: e.target.checked ? 'english_essential_ar' : 'english'
                  }))
                }
                className="w-4 h-4 rounded text-emerald-600"
              />
              <span>إضافة شرح عربي مختصر للضرورة فقط (تبقى الواجهة والتسميات ثلاثية الأبعاد بالإنجليزية)</span>
            </label>
          </div>

          {/* Clear Visual Choice Chips (No Technical Jargon) */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                صيغة الملف الناتج
              </div>
              <div className="grid grid-cols-3 gap-1">
                {(
                  [
                    { id: 'html', label: 'HTML ⭐' },
                    { id: 'json', label: 'JSON' },
                    { id: 'zip', label: 'ZIP' }
                  ] as Array<{ id: SimulationImportFormat; label: string }>
                ).map((fmt) => (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setPromptConfig((p) => ({ ...p, outputFormat: fmt.id }))}
                    className={`py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                      promptConfig.outputFormat === fmt.id
                        ? 'bg-emerald-600 text-white border-emerald-500'
                        : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {fmt.label}
                  </button>
                ))}
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                نوع المحاكاة
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() =>
                    setPromptConfig((p) => ({ ...p, classification: 'validated_simulation' }))
                  }
                  className={`py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                    promptConfig.classification === 'validated_simulation'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  علمية دقيقة
                </button>
                <button
                  type="button"
                  onClick={() =>
                    setPromptConfig((p) => ({ ...p, classification: 'educational_animation' }))
                  }
                  className={`py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                    promptConfig.classification === 'educational_animation'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  مجسّم تعليمي
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                دقة النموذج ثلاثي الأبعاد
              </div>
              <div className="grid grid-cols-2 gap-1">
                <button
                  type="button"
                  onClick={() => setPromptConfig((p) => ({ ...p, detailLevel: 'high' }))}
                  className={`py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                    promptConfig.detailLevel === 'high'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  احترافي دقيق
                </button>
                <button
                  type="button"
                  onClick={() => setPromptConfig((p) => ({ ...p, detailLevel: 'light' }))}
                  className={`py-2 rounded-xl text-[11px] font-extrabold border transition-colors ${
                    promptConfig.detailLevel === 'light'
                      ? 'bg-emerald-600 text-white border-emerald-500'
                      : 'bg-slate-50 dark:bg-slate-900 text-slate-700 dark:text-slate-200 border-slate-200 dark:border-slate-700'
                  }`}
                >
                  خفيف وسريع
                </button>
              </div>
            </div>
          </div>

          {/* Optional Collapsed Advanced Customization */}
          <div className="rounded-xl border border-slate-200 dark:border-slate-800 bg-slate-50/70 dark:bg-slate-900/50">
            <button
              type="button"
              onClick={() => setShowAdvancedPrompt((v) => !v)}
              className="w-full px-3 py-2.5 flex items-center justify-between text-xs font-extrabold text-slate-700 dark:text-slate-200"
            >
              <span className="flex items-center gap-1.5">
                <SlidersHorizontal className="w-3.5 h-3.5 text-emerald-500" />
                تخصيص إضافي (اختياري — البنى التشريحية أو المعادلات)
              </span>
              {showAdvancedPrompt ? (
                <ChevronUp className="w-4 h-4" />
              ) : (
                <ChevronDown className="w-4 h-4" />
              )}
            </button>

            {showAdvancedPrompt && (
              <div className="px-3 pb-3 pt-1 space-y-2.5 border-t border-slate-200 dark:border-slate-800 text-xs">
                <input
                  type="text"
                  value={promptConfig.anatomicalStructures}
                  onChange={(e) =>
                    setPromptConfig((p) => ({ ...p, anatomicalStructures: e.target.value }))
                  }
                  placeholder="أجزاء تشريحية محددة (اختياري — اتركه فارغاً ليختارها الذكاء الاصطناعي تلقائياً)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  value={promptConfig.physiologicalMechanisms}
                  onChange={(e) =>
                    setPromptConfig((p) => ({ ...p, physiologicalMechanisms: e.target.value }))
                  }
                  placeholder="آليات فسيولوجية أو مراحل معينة (اختياري)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  dir="ltr"
                  value={promptConfig.scientificEquations}
                  onChange={(e) =>
                    setPromptConfig((p) => ({ ...p, scientificEquations: e.target.value }))
                  }
                  placeholder="Specific equations (optional)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-mono"
                />
              </div>
            )}
          </div>

          {/* Primary Action Bar */}
          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={handleCopyPrompt}
              className="flex-1 min-w-[180px] py-2.5 px-4 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-2 shadow-xs"
            >
              <Copy className="w-4 h-4" />
              <span>نسخ البرومبت الاحترافي</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPromptTxt}
              className="py-2.5 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5" />
              <span>حفظ TXT</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPromptPreview((v) => !v)}
              className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700"
            >
              {showPromptPreview ? 'إخفاء النص' : 'معاينة النص'}
            </button>
          </div>

          {showPromptPreview && (
            <textarea
              readOnly
              dir="ltr"
              rows={8}
              value={generatedPrompt}
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-100 p-3 text-[11px] font-mono leading-relaxed"
            />
          )}
        </div>
      )}
    </div>
  );
};
