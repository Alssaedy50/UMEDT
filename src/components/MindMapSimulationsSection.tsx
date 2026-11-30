import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  Box,
  CheckCircle2,
  Copy,
  Download,
  FileArchive,
  HeartPulse,
  Link2,
  Play,
  RefreshCw,
  ShieldCheck,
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
  inspectSimulationZipPackage,
  installSimulationFromZipBytes
} from '../services/simulationZipService';
import {
  buildExternalAiSimulationPrompt,
  DEFAULT_CARDIAC_PROMPT_CONFIG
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

  // Academic hierarchy from UMEDT local storage
  const blocks = useMemo<MedicalBlock[]>(() => loadMedicalBlocks(), []);
  const subjects = useMemo<MedicalSubject[]>(() => loadMedicalSubjects(), []);

  // Library filters
  const [filterClassification, setFilterClassification] = useState<'all' | SimulationClassification>('all');
  const [filterTopicId, setFilterTopicId] = useState<string>(initialTopic?.id || 'all');
  const [filterBlockId, setFilterBlockId] = useState<string>('all');

  // ZIP Importer state
  const zipInputRef = useRef<HTMLInputElement | null>(null);
  const [pendingZipBytes, setPendingZipBytes] = useState<Uint8Array | null>(null);
  const [pendingZipFileName, setPendingZipFileName] = useState<string>('');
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

  // External AI Prompt Builder state
  const [promptConfig, setPromptConfig] = useState<SimulationPromptConfig>(() => ({
    ...DEFAULT_CARDIAC_PROMPT_CONFIG,
    topicName: initialTopic?.title || DEFAULT_CARDIAC_PROMPT_CONFIG.topicName
  }));
  const [generatedPrompt, setGeneratedPrompt] = useState<string>(() =>
    buildExternalAiSimulationPrompt(DEFAULT_CARDIAC_PROMPT_CONFIG)
  );

  // UMEDT-DATA remote simulation catalog (optional)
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
      if (filterClassification !== 'all' && sim.classification !== filterClassification) {
        return false;
      }
      if (filterTopicId !== 'all' && sim.academicLinks.topicId !== filterTopicId) {
        return false;
      }
      if (filterBlockId !== 'all' && sim.academicLinks.blockId !== filterBlockId) {
        return false;
      }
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
        showToast('تم تثبيت حزمة محاكاة الدورة القلبية 3D بنجاح (تعمل دون إنترنت 100%).');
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
    showToast(`تم تنزيل حزمة ${benchmark.fileName} الجاهزة للاستيراد.`);
  };

  const handleZipFilePicked = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;

    setIsInspecting(true);
    setInspection(null);
    setPendingZipFileName(file.name);
    try {
      const buf = await file.arrayBuffer();
      const bytes = new Uint8Array(buf);
      setPendingZipBytes(bytes);
      const result = await inspectSimulationZipPackage(bytes);
      setInspection(result);
      if (result.manifest?.academicDefaults) {
        setImportLinks((prev) => ({
          ...prev,
          academicLevel: prev.academicLevel || result.manifest?.academicDefaults?.academicLevel || '',
          academicTerm: prev.academicTerm || result.manifest?.academicDefaults?.academicTerm || ''
        }));
      }
    } catch {
      showToast('تعذر قراءة ملف ZIP المحدد.');
    } finally {
      setIsInspecting(false);
    }
  };

  const handleConfirmZipInstall = async (allowUpdate: boolean) => {
    if (!pendingZipBytes) return;
    setIsInstalling(true);
    try {
      const res = await installSimulationFromZipBytes({
        zipBytes: pendingZipBytes,
        academicLinks: importLinks,
        source: 'zip_import',
        sourceFileName: pendingZipFileName || 'simulation.zip',
        allowUpdate
      });
      if (res.status === 'installed') {
        showToast(`تم تثبيت المحاكاة «${res.record?.titleAr || res.record?.title}» محلياً بنجاح.`);
        setPendingZipBytes(null);
        setInspection(null);
        setSubView('library');
        await refreshSimulations();
      } else if (res.status === 'updated') {
        showToast(`تم تحديث المحاكاة «${res.record?.titleAr || res.record?.title}» بأمان.`);
        setPendingZipBytes(null);
        setInspection(null);
        setSubView('library');
        await refreshSimulations();
      } else if (res.status === 'skipped_duplicate') {
        showToast('المحاكاة مثبّتة مسبقاً. اختر «تحديث النسخة المثبّتة» لاستبدالها.');
      } else {
        showToast('تم رفض الحزمة لوجود أخطاء في التحقق أو الأمان.');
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
      for (const a of assets) {
        fileMap[a.path] = a.data;
      }
      const zipBytes = buildStandardZipArchive(fileMap);
      triggerLocalBlobDownload(zipBytes, `${sim.id}-v${sim.version}.zip`, 'application/zip');
      showToast('تم تصدير حزمة المحاكاة بصيغة ZIP.');
    } catch {
      showToast('تعذر تصدير حزمة المحاكاة.');
    }
  };

  const handleDeleteSimulation = async (simId: string) => {
    await deleteInstalledSimulation(simId);
    setPendingDeleteId(null);
    await refreshSimulations();
    showToast('تم حذف المحاكاة وجميع ملفاتها المحلية بأمان.');
  };

  const handleSaveEditedLinks = async (simId: string) => {
    await updateSimulationAcademicLinks(simId, editLinksDraft);
    setEditingLinksSimId(null);
    await refreshSimulations();
    showToast('تم تحديث الربط الأكاديمي للمحاكاة.');
  };

  const handleSyncRemoteCatalog = async () => {
    setIsSyncingCatalog(true);
    try {
      const { entries, fromCache } = await fetchUmedtDataSimulationCatalog();
      setRemoteCatalog(entries);
      if (entries.length === 0) {
        showToast(
          fromCache
            ? 'لا تتوفر حزم محاكاة منشورة في UMEDT-DATA حالياً أو الجهاز غير متصل.'
            : 'تم فحص UMEDT-DATA: لا توجد حزم محاكاة إضافية حالياً.'
        );
      } else {
        showToast(`تم تحديث فهرس محاكاة UMEDT-DATA (${entries.length} حزمة).`);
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
        showToast(`تم تنزيل وتثبيت «${entry.titleAr || entry.title}» للعمل دون إنترنت.`);
      } else {
        showToast('فشل التحقق الأمني من حزمة UMEDT-DATA.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'تعذر تنزيل الحزمة من UMEDT-DATA.');
    } finally {
      setDownloadingRemoteId(null);
    }
  };

  const handleRegeneratePrompt = (nextCfg: SimulationPromptConfig) => {
    setPromptConfig(nextCfg);
    setGeneratedPrompt(buildExternalAiSimulationPrompt(nextCfg));
  };

  const handleCopyPrompt = async () => {
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      showToast('تم نسخ برومبت المحاكاة ثلاثية الأبعاد — الصقه في أي أداة ذكاء اصطناعي خارجية.');
    } catch {
      showToast('تعذر النسخ التلقائي؛ يمكنك تحديد النص ونسخه يدوياً.');
    }
  };

  const handleDownloadPromptTxt = () => {
    const bytes = new TextEncoder().encode(generatedPrompt);
    triggerLocalBlobDownload(bytes, 'UMEDT-3D-Simulation-Prompt.txt', 'text/plain; charset=utf-8');
    showToast('تم حفظ ملف البرومبت بنجاح.');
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
      {/* Unified Action Row inside Mind Maps Page (matching exact Mind Map button system) */}
      <div className="flex flex-wrap items-center justify-between gap-2 rounded-2xl border border-slate-200 dark:border-slate-800 bg-slate-50/80 dark:bg-slate-950/60 p-3">
        <div className="flex flex-wrap items-center gap-2">
          <button
            type="button"
            onClick={() => setSubView('library')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'library'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Box className="w-3.5 h-3.5" />
            <span>مكتبة المحاكاة ({simulations.length})</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('import')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'import'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Upload className="w-3.5 h-3.5" />
            <span>استيراد حزمة ZIP</span>
          </button>

          <button
            type="button"
            onClick={() => setSubView('prompt')}
            className={`px-3 py-2 rounded-xl text-xs font-extrabold flex items-center gap-1.5 transition-colors ${
              subView === 'prompt'
                ? 'bg-emerald-600 text-white'
                : 'bg-white dark:bg-slate-800 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700'
            }`}
          >
            <Sparkles className="w-3.5 h-3.5" />
            <span>بناء برومبت AI خارجي</span>
          </button>
        </div>

        <div className="flex items-center gap-2">
          {!hasBenchmarkInstalled && (
            <button
              type="button"
              disabled={isInstalling}
              onClick={handleInstallCardiacBenchmark}
              className="px-3 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5 disabled:opacity-60"
            >
              <HeartPulse className="w-3.5 h-3.5" />
              <span>تثبيت محاكاة الدورة القلبية 3D</span>
            </button>
          )}
          <button
            type="button"
            disabled={isSyncingCatalog}
            onClick={handleSyncRemoteCatalog}
            className="px-2.5 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            title="فحص فهرس المحاكاة في UMEDT-DATA"
          >
            <RefreshCw className={`w-3.5 h-3.5 ${isSyncingCatalog ? 'animate-spin' : ''}`} />
            <span className="hidden sm:inline">UMEDT-DATA</span>
          </button>
        </div>
      </div>

      {/* ================= SUBVIEW 1: LIBRARY ================= */}
      {subView === 'library' && (
        <div className="space-y-4">
          {/* Filters Bar — matching Mind Maps sort/topic filter style */}
          <div className="flex flex-wrap items-center gap-2">
            <select
              value={filterClassification}
              onChange={(e) =>
                setFilterClassification(e.target.value as 'all' | SimulationClassification)
              }
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
            >
              <option value="all">كل التصنيفات ({simulations.length})</option>
              <option value="validated_simulation">محاكاة علمية موثّقة</option>
              <option value="educational_animation">أنيميشن تعليمي</option>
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

          {/* Empty State with Benchmark Quick-Install */}
          {filteredSimulations.length === 0 ? (
            <div className="rounded-2xl border border-dashed border-slate-300 dark:border-slate-700 bg-slate-50 dark:bg-slate-950/60 p-6 text-center space-y-3">
              <div className="w-12 h-12 rounded-2xl bg-emerald-500/15 text-emerald-600 dark:text-emerald-400 flex items-center justify-center mx-auto">
                <HeartPulse className="w-6 h-6" />
              </div>
              <div className="space-y-1">
                <h3 className="text-sm font-black text-slate-900 dark:text-white">
                  لا توجد محاكاة ثلاثية الأبعاد مثبّتة في هذا التصنيف
                </h3>
                <p className="text-xs text-slate-500 dark:text-slate-400 max-w-md mx-auto">
                  يمكنك تثبيت محاكاة الدورة القلبية المرجعية (تعمل دون إنترنت بالكامل)، أو بناء برومبت لأداة ذكاء اصطناعي خارجية ثم استيراد حزمة ZIP الناتجة.
                </p>
              </div>
              <div className="flex flex-wrap items-center justify-center gap-2 pt-1">
                <button
                  type="button"
                  disabled={isInstalling}
                  onClick={handleInstallCardiacBenchmark}
                  className="px-4 py-2.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <HeartPulse className="w-4 h-4" />
                  <span>تثبيت محاكاة الدورة القلبية 3D المرجعية</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('import')}
                  className="px-4 py-2.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <Upload className="w-4 h-4" />
                  <span>استيراد ملف ZIP</span>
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

                        <span
                          className={`shrink-0 px-2 py-0.5 rounded-lg text-[10px] font-extrabold border ${
                            sim.classification === 'validated_simulation'
                              ? 'bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 border-emerald-500/30'
                              : 'bg-sky-500/10 text-sky-700 dark:text-sky-300 border-sky-500/30'
                          }`}
                        >
                          {sim.classification === 'validated_simulation'
                            ? 'محاكاة علمية موثّقة'
                            : 'أنيميشن تعليمي'}
                        </span>
                      </div>

                      <p className="text-[11px] text-slate-600 dark:text-slate-300 leading-relaxed line-clamp-2">
                        {sim.manifest.summaryAr}
                      </p>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          v{sim.version}
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          {sim.manifest.structures.length} بنية تشريحية
                        </span>
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          {formatBytesReadable(sim.totalSizeBytes)} • محلي 100%
                        </span>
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

                      {/* Inline Academic Link Editor */}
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
                              <option value="">المستوى (اختياري)</option>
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
                              <option value="">الفصل (اختياري)</option>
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
                              <option value="">بدون بلوك محدد</option>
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
                              <option value="">بدون مادة محددة</option>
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
                              حفظ الربط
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

                    {/* Primary & Secondary Actions — identical visual rhythm to Mind Map cards */}
                    <div className="flex flex-wrap items-center gap-2 pt-2 border-t border-slate-100 dark:border-slate-800">
                      <button
                        type="button"
                        onClick={() => setActiveViewerSim(sim)}
                        className="flex-1 py-2 px-3 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center justify-center gap-1.5 transition-colors"
                      >
                        <Play className="w-3.5 h-3.5" />
                        <span>فتح والتفاعل معها</span>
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
                        title="تعديل الربط الأكاديمي"
                      >
                        <Link2 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportInstalledZip(sim)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 transition-colors"
                        title="تصدير حزمة ZIP"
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
                          title="حذف المحاكاة"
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

          {/* Optional UMEDT-DATA Remote Simulation Catalog */}
          {remoteCatalog.length > 0 && (
            <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-50/70 dark:bg-slate-950/60 p-3.5 space-y-2.5">
              <div className="text-xs font-black text-slate-800 dark:text-slate-100">
                حزم المحاكاة المتاحة في مستودع UMEDT-DATA ({remoteCatalog.length})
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
                            ? 'تحديث محلي'
                            : 'تنزيل وتثبيت'}
                      </button>
                    </div>
                  );
                })}
              </div>
            </div>
          )}
        </div>
      )}

      {/* ================= SUBVIEW 2: ZIP IMPORTER ================= */}
      {subView === 'import' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <FileArchive className="w-4 h-4 text-emerald-500" />
                استيراد حزمة محاكاة ثلاثية الأبعاد (.zip)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                يدعم HTML/JS/CSS وملفات GLB/GLTF والصور والصوتيات وبيانات JSON/CSV مع فحص أمني كامل للعمل دون إنترنت.
              </p>
            </div>
            <button
              type="button"
              onClick={handleDownloadBenchmarkZip}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500" />
              <span>تنزيل حزمة الدورة القلبية المرجعية (.zip)</span>
            </button>
          </div>

          <input
            ref={zipInputRef}
            type="file"
            accept=".zip,application/zip"
            onChange={handleZipFilePicked}
            className="hidden"
          />

          <button
            type="button"
            onClick={() => zipInputRef.current?.click()}
            className="w-full rounded-2xl border-2 border-dashed border-emerald-500/50 hover:border-emerald-500 bg-emerald-500/5 p-6 text-center transition-colors space-y-2"
          >
            <Upload className="w-7 h-7 text-emerald-500 mx-auto" />
            <div className="text-xs font-extrabold text-slate-800 dark:text-slate-100">
              {isInspecting
                ? 'جاري فحص الحزمة والتحقق من manifest.json والأمان...'
                : pendingZipFileName
                  ? `الملف المختار: ${pendingZipFileName} (انقر لتغييره)`
                  : 'اضغط لاختيار ملف حزمة محاكاة (.zip)'}
            </div>
          </button>

          {/* Academic Linking Before Installation */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
            <select
              value={importLinks.academicLevel || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, academicLevel: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">المستوى الأكاديمي (اختياري)</option>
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
              <option value="">الفصل الدراسي (اختياري)</option>
              <option value="1">الفصل الأول</option>
              <option value="2">الفصل الثاني</option>
            </select>

            <select
              value={importLinks.topicId || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, topicId: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">ربط بموضوع في UMEDT (اختياري)</option>
              {topics.map((t) => (
                <option key={t.id} value={t.id}>
                  {t.title}
                </option>
              ))}
            </select>
          </div>

          {/* Validation & Security Inspection Result */}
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
                    <div className="text-xs font-black text-slate-900 dark:text-white">
                      {inspection.manifest
                        ? `${inspection.manifest.titleAr || inspection.manifest.title} (v${inspection.manifest.version})`
                        : 'نتيجة فحص الحزمة'}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {inspection.fileCount} ملف • {formatBytesReadable(inspection.totalUncompressedBytes)} •{' '}
                      {inspection.valid ? 'جاهزة للعمل دون إنترنت 100%' : 'تم رصد أخطاء تمنع التثبيت'}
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
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  {inspection.existingMatch ? (
                    <button
                      type="button"
                      disabled={isInstalling}
                      onClick={() => handleConfirmZipInstall(true)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {isInstalling ? 'جاري التحديث...' : 'تحديث النسخة المثبّتة بأمان'}
                    </button>
                  ) : (
                    <button
                      type="button"
                      disabled={isInstalling}
                      onClick={() => handleConfirmZipInstall(false)}
                      className="px-4 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold disabled:opacity-60"
                    >
                      {isInstalling ? 'جاري التثبيت في IndexedDB...' : 'تثبيت الحزمة محلياً'}
                    </button>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      )}

      {/* ================= SUBVIEW 3: EXTERNAL AI PROMPT BUILDER ================= */}
      {subView === 'prompt' && (
        <div className="rounded-2xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 p-4 space-y-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div>
              <h3 className="text-sm font-black text-slate-900 dark:text-white flex items-center gap-2">
                <Sparkles className="w-4 h-4 text-emerald-500" />
                مولّد برومبت المحاكاة الطبية ثلاثية الأبعاد (لأدوات AI الخارجية)
              </h3>
              <p className="text-[11px] text-slate-500 dark:text-slate-400 mt-0.5">
                انسخ البرومبت لأي نموذج ذكاء اصطناعي خارجي لإنتاج حزمة ZIP محلية بالكامل ثم استوردها مباشرة هنا.
              </p>
            </div>
            <button
              type="button"
              onClick={() => handleRegeneratePrompt(DEFAULT_CARDIAC_PROMPT_CONFIG)}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold border border-slate-200 dark:border-slate-700"
            >
              تعبئة نموذج الدورة القلبية
            </button>
          </div>

          <div className="grid grid-cols-1 md:grid-cols-2 gap-3 text-xs">
            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                الموضوع الطبي (بالإنجليزية)
              </span>
              <input
                type="text"
                dir="ltr"
                value={promptConfig.medicalTopic}
                onChange={(e) =>
                  handleRegeneratePrompt({ ...promptConfig, medicalTopic: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                الموضوع الطبي (بالعربية)
              </span>
              <input
                type="text"
                value={promptConfig.medicalTopicAr}
                onChange={(e) =>
                  handleRegeneratePrompt({ ...promptConfig, medicalTopicAr: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
              />
            </label>

            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                التصنيف العلمي
              </span>
              <select
                value={promptConfig.classification}
                onChange={(e) =>
                  handleRegeneratePrompt({
                    ...promptConfig,
                    classification: e.target.value as SimulationClassification
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
              >
                <option value="validated_simulation">محاكاة علمية موثّقة (معادلات وقياسات دقيقة)</option>
                <option value="educational_animation">أنيميشن تعليمي تفاعلي</option>
              </select>
            </label>

            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                بيئة تشغيل الحزمة المستهدفة
              </span>
              <select
                value={promptConfig.targetRuntime}
                onChange={(e) =>
                  handleRegeneratePrompt({
                    ...promptConfig,
                    targetRuntime: e.target.value as SimulationPromptConfig['targetRuntime']
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 font-bold"
              >
                <option value="html-sandbox">حزمة HTML/JS/CSS/WebGL معزولة بالكامل</option>
                <option value="threejs-glb">نموذج GLB/GLTF ثلاثي الأبعاد مع Three.js الأصلي</option>
              </select>
            </label>

            <label className="space-y-1 md:col-span-2">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                البنى التشريحية القابلة للتحديد (Anatomical Structures)
              </span>
              <textarea
                rows={2}
                value={promptConfig.anatomicalStructures}
                onChange={(e) =>
                  handleRegeneratePrompt({ ...promptConfig, anatomicalStructures: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1 md:col-span-2">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                الآليات الفسيولوجية والمعادلات العلمية
              </span>
              <textarea
                rows={2}
                value={promptConfig.physiologicalMechanisms}
                onChange={(e) =>
                  handleRegeneratePrompt({
                    ...promptConfig,
                    physiologicalMechanisms: e.target.value
                  })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </label>

            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                المعادلات والمتغيرات الكمية
              </span>
              <textarea
                rows={2}
                dir="ltr"
                value={promptConfig.scientificEquations}
                onChange={(e) =>
                  handleRegeneratePrompt({ ...promptConfig, scientificEquations: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-mono"
              />
            </label>

            <label className="space-y-1">
              <span className="font-extrabold text-slate-700 dark:text-slate-200">
                مراحل الحركة وعناصر التحكم والأهداف التعليمية
              </span>
              <textarea
                rows={2}
                value={promptConfig.interactiveControls}
                onChange={(e) =>
                  handleRegeneratePrompt({ ...promptConfig, interactiveControls: e.target.value })
                }
                className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs"
              />
            </label>
          </div>

          <div className="space-y-2">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-xs font-black text-slate-800 dark:text-slate-100">
                البرومبت الجاهز للنسخ (متوافق مع معيار UMEDT Offline ZIP v1.0)
              </span>
              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={handleCopyPrompt}
                  className="px-3.5 py-2 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-xs font-extrabold flex items-center gap-1.5"
                >
                  <Copy className="w-3.5 h-3.5" />
                  <span>نسخ البرومبت</span>
                </button>
                <button
                  type="button"
                  onClick={handleDownloadPromptTxt}
                  className="px-3 py-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <Download className="w-3.5 h-3.5" />
                  <span>تنزيل TXT</span>
                </button>
              </div>
            </div>

            <textarea
              readOnly
              dir="ltr"
              rows={9}
              value={generatedPrompt}
              className="w-full rounded-2xl border border-slate-200 dark:border-slate-700 bg-slate-950 text-emerald-100 p-3 text-[11px] font-mono leading-relaxed"
            />
          </div>
        </div>
      )}
    </div>
  );
};
