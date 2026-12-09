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
  onSubPageOpenChange?: (isOpen: boolean) => void;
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
  if (sim.runtime === 'cardiac-cycle-v1') return 'Built-in 3D';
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
  onSubPageOpenChange,
  showToast
}) => {
  const [subView, setSubView] = useState<SimulationSubView>('library');
  const [simulations, setSimulations] = useState<InstalledSimulationRecord[]>(() =>
    loadCachedSimulationIndexSync()
  );
  const [activeViewerSim, setActiveViewerSim] = useState<InstalledSimulationRecord | null>(null);
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);
  const [editingLinksSimId, setEditingLinksSimId] = useState<string | null>(null);

  useEffect(() => {
    onSubPageOpenChange?.(
      Boolean(activeViewerSim) || subView !== 'library' || Boolean(editingLinksSimId)
    );
    return () => onSubPageOpenChange?.(false);
  }, [activeViewerSim, subView, editingLinksSimId, onSubPageOpenChange]);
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
        showToast('3D Cardiac Cycle simulation installed successfully.');
      } else {
        showToast('Failed to install benchmark package.');
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleDownloadBenchmarkZip = () => {
    const benchmark = buildCardiacCycleBenchmarkZip();
    triggerLocalBlobDownload(benchmark.zipBytes, benchmark.fileName, 'application/zip');
    showToast(`Downloaded ${benchmark.fileName}.`);
  };

  const runInspection = async (bytes: Uint8Array, fileName: string) => {
    setIsInspecting(true);
    setInspection(null);
    setPendingBytes(bytes);
    setPendingFileName(fileName);
    try {
      const result = await inspectSimulationImportInput(bytes, fileName);
      setInspection(result);
      setCustomTitleAr(result.manifest?.title || result.manifest?.titleAr || '');
      if (result.manifest?.academicDefaults) {
        setImportLinks((prev) => ({
          ...prev,
          academicLevel: prev.academicLevel || result.manifest?.academicDefaults?.academicLevel || '',
          academicTerm: prev.academicTerm || result.manifest?.academicDefaults?.academicTerm || ''
        }));
      }
    } catch {
      showToast('Failed to read the selected file.');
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
      showToast('Paste HTML or JSON code first.');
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
            ? `Updated "${res.record?.title || res.record?.titleAr}" successfully.`
            : `Installed "${res.record?.title || res.record?.titleAr}" locally.`
        );
        setPendingBytes(null);
        setPastedCode('');
        setInspection(null);
        setCustomTitleAr('');
        setSubView('library');
        await refreshSimulations();
      } else if (res.status === 'skipped_duplicate') {
        showToast('Simulation is already installed. Choose "Update Version" to replace it.');
      } else {
        showToast('File rejected due to security or structure validation errors.');
      }
    } finally {
      setIsInstalling(false);
    }
  };

  const handleExportInstalledZip = async (sim: InstalledSimulationRecord) => {
    try {
      const assets = await getSimulationAssets(sim.id);
      if (assets.length === 0) {
        showToast('No stored files found for this simulation.');
        return;
      }
      const fileMap: Record<string, Uint8Array> = {};
      for (const a of assets) fileMap[a.path] = a.data;
      const zipBytes = buildStandardZipArchive(fileMap);
      triggerLocalBlobDownload(zipBytes, `${sim.id}-v${sim.version}.zip`, 'application/zip');
      showToast('Exported package as ZIP.');
    } catch {
      showToast('Failed to export package.');
    }
  };

  const handleDeleteSimulation = async (simId: string) => {
    await deleteInstalledSimulation(simId);
    setPendingDeleteId(null);
    await refreshSimulations();
    showToast('Deleted simulation and all its local files.');
  };

  const handleSaveEditedLinks = async (simId: string) => {
    await updateSimulationAcademicLinks(simId, editLinksDraft);
    setEditingLinksSimId(null);
    await refreshSimulations();
    showToast('Updated academic links.');
  };

  const handleSyncRemoteCatalog = async () => {
    setIsSyncingCatalog(true);
    try {
      const { entries, fromCache } = await fetchUmedtDataSimulationCatalog();
      setRemoteCatalog(entries);
      if (entries.length === 0) {
        showToast(
          fromCache
            ? 'No additional simulation packages available in UMEDT-DATA right now.'
            : 'Checked: no new simulation packages available right now.'
        );
      } else {
        showToast(`Updated UMEDT-DATA catalog (${entries.length} packages).`);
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
        showToast(`Installed "${entry.title || entry.titleAr}" for offline use.`);
      } else {
        showToast('Security validation failed for UMEDT-DATA package.');
      }
    } catch (err) {
      showToast(err instanceof Error ? err.message : 'Failed to download package.');
    } finally {
      setDownloadingRemoteId(null);
    }
  };

  const handleCopyPrompt = async () => {
    if (!promptConfig.medicalTopicAr.trim() && !promptConfig.medicalTopic.trim()) {
      showToast('Enter a medical topic name first or choose a preset.');
      return;
    }
    try {
      await navigator.clipboard.writeText(generatedPrompt);
      showToast('Prompt copied! Paste it into ChatGPT, Gemini, or Claude, then import the resulting file.');
    } catch {
      setShowPromptPreview(true);
      showToast('Automatic copy failed; copy from the preview box below.');
    }
  };

  const handleDownloadPromptTxt = () => {
    const bytes = new TextEncoder().encode(generatedPrompt);
    triggerLocalBlobDownload(bytes, 'UMEDT-3D-Simulation-Prompt.txt', 'text/plain; charset=utf-8');
    showToast('Saved prompt as text file.');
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
            <span>Library ({simulations.length})</span>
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
            <span>Import</span>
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
            <span>AI Prompt Builder</span>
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
              <span>Install 3D Cardiac Cycle</span>
            </button>
          )}
          <button
            type="button"
            disabled={isSyncingCatalog}
            onClick={handleSyncRemoteCatalog}
            className="p-2 rounded-xl bg-white dark:bg-slate-900 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 border border-slate-200 dark:border-slate-700"
            title="Check UMEDT-DATA packages"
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
              <option value="all">All Types ({simulations.length})</option>
              <option value="validated_simulation">Validated Scientific Simulation</option>
              <option value="educational_animation">Educational 3D Model</option>
            </select>

            {blocks.length > 0 && (
              <select
                value={filterBlockId}
                onChange={(e) => setFilterBlockId(e.target.value)}
                className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500"
              >
                <option value="all">All Blocks</option>
                {blocks.map((b) => (
                  <option key={b.id} value={b.id}>
                    {b.titleEn || b.titleAr}
                  </option>
                ))}
              </select>
            )}

            <select
              value={filterTopicId}
              onChange={(e) => setFilterTopicId(e.target.value)}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs font-bold text-slate-700 dark:text-slate-200 outline-none focus:border-emerald-500 max-w-[220px]"
            >
              <option value="all">All Topics</option>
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
                  Install a 3D Medical Simulation to get started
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
                  <span>Install 3D Cardiac Cycle</span>
                </button>
                <button
                  type="button"
                  onClick={() => setSubView('import')}
                  className="px-4 py-2.5 rounded-xl bg-white dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-800 dark:text-slate-100 text-xs font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
                >
                  <Upload className="w-4 h-4" />
                  <span>Import</span>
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
                            <h4 dir="auto" className="text-sm font-black text-slate-900 dark:text-white leading-snug">
                              {sim.title || sim.titleAr}
                            </h4>
                            {sim.titleAr && sim.titleAr !== sim.title && (
                              <p
                                dir="auto"
                                style={{ unicodeBidi: 'isolate' }}
                                className="text-[11px] font-bold text-slate-500 dark:text-slate-400 truncate"
                              >
                                {sim.titleAr}
                              </p>
                            )}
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
                              ? 'Validated'
                              : 'Educational'}
                          </span>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5 text-[10px] text-slate-500 dark:text-slate-400 font-bold">
                        <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                          {formatBytesReadable(sim.totalSizeBytes)} • Local
                        </span>
                        {sim.manifest.structures.length > 0 && (
                          <span className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {sim.manifest.structures.length} structures
                          </span>
                        )}
                        {sim.academicLinks.academicLevel && (
                          <span className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300">
                            Level {sim.academicLinks.academicLevel}
                          </span>
                        )}
                        {linkedBlock && (
                          <span dir="auto" className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {linkedBlock.titleEn || linkedBlock.titleAr}
                          </span>
                        )}
                        {linkedSubject && (
                          <span dir="auto" className="px-2 py-0.5 rounded-lg bg-slate-100 dark:bg-slate-800">
                            {linkedSubject.titleEn || linkedSubject.titleAr}
                          </span>
                        )}
                        {linkedTopic && (
                          <span dir="auto" className="px-2 py-0.5 rounded-lg bg-emerald-500/10 text-emerald-700 dark:text-emerald-300 truncate max-w-[180px]">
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
                              <option value="">Level</option>
                              {['1', '2', '3', '4', '5', '6'].map((lvl) => (
                                <option key={lvl} value={lvl}>
                                  Level {lvl}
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
                              <option value="">Semester</option>
                              <option value="1">Semester 1</option>
                              <option value="2">Semester 2</option>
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
                              <option value="">No Block</option>
                              {blocks.map((b) => (
                                <option key={b.id} value={b.id}>
                                  {b.titleEn || b.titleAr}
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
                              <option value="">No Subject</option>
                              {subjects.map((s) => (
                                <option key={s.id} value={s.id}>
                                  {s.titleEn || s.titleAr}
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
                            <option value="">Unlinked from Topic</option>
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
                              Save
                            </button>
                            <button
                              type="button"
                              onClick={() => setEditingLinksSimId(null)}
                              className="px-3 py-1.5 rounded-lg bg-slate-200 dark:bg-slate-800 text-slate-700 dark:text-slate-200 text-[11px] font-bold"
                            >
                              Cancel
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
                        <span>Launch 3D Simulation</span>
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
                        title="Academic Links"
                      >
                        <Link2 className="w-4 h-4" />
                      </button>

                      <button
                        type="button"
                        onClick={() => handleExportInstalledZip(sim)}
                        className="p-2 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 transition-colors"
                        title="Export ZIP"
                      >
                        <Download className="w-4 h-4" />
                      </button>

                      {pendingDeleteId === sim.id ? (
                        <button
                          type="button"
                          onClick={() => handleDeleteSimulation(sim.id)}
                          className="px-2.5 py-2 rounded-xl bg-rose-600 text-white text-[11px] font-extrabold"
                        >
                          Confirm Delete
                        </button>
                      ) : (
                        <button
                          type="button"
                          onClick={() => setPendingDeleteId(sim.id)}
                          className="p-2 rounded-xl bg-rose-500/10 text-rose-600 dark:text-rose-400 hover:bg-rose-500/20 transition-colors"
                          title="Delete"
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
                Available UMEDT-DATA Packages ({remoteCatalog.length})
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
                        <div dir="auto" className="text-xs font-extrabold text-slate-900 dark:text-white truncate">
                          {entry.title || entry.titleAr}
                        </div>
                        <div dir="auto" className="text-[10px] text-slate-500 dark:text-slate-400 truncate">
                          v{entry.version} {entry.summaryAr ? `• ${entry.summaryAr}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        disabled={downloadingRemoteId === entry.id}
                        onClick={() => handleDownloadAndInstallRemote(entry)}
                        className="shrink-0 px-3 py-1.5 rounded-xl bg-emerald-600 hover:bg-emerald-500 text-white text-[11px] font-extrabold disabled:opacity-60"
                      >
                        {downloadingRemoteId === entry.id
                          ? 'Downloading...'
                          : isAlreadyInstalled
                            ? 'Update'
                            : 'Install'}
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
              Import Simulation (ZIP, HTML, or JSON)
            </h3>
            <button
              type="button"
              onClick={handleDownloadBenchmarkZip}
              className="px-3 py-1.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-[11px] font-extrabold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5 text-emerald-500" />
              <span>Download Sample ZIP</span>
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
              <span>Upload File (.zip / .html / .json)</span>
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
              <span>Paste HTML / JSON Code</span>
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
                    ? 'Inspecting file and running security check...'
                    : pendingFileName
                      ? `Selected file: ${pendingFileName} (Click to change)`
                      : 'Click to select a .zip, .html, or .json file'}
                </div>
              </button>
            </>
          ) : (
            <div className="space-y-2">
              <textarea
                rows={6}
                dir="ltr"
                placeholder="Paste complete HTML or JSON simulation code here..."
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
                {isInspecting ? 'Inspecting...' : 'Inspect Code & Prepare Install'}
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
              <option value="">Level (optional)</option>
              {['1', '2', '3', '4', '5', '6'].map((lvl) => (
                <option key={lvl} value={lvl}>
                  Level {lvl}
                </option>
              ))}
            </select>

            <select
              value={importLinks.academicTerm || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, academicTerm: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">Semester (optional)</option>
              <option value="1">Semester 1</option>
              <option value="2">Semester 2</option>
            </select>

            <select
              value={importLinks.topicId || ''}
              onChange={(e) => setImportLinks((p) => ({ ...p, topicId: e.target.value }))}
              className="px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-slate-50 dark:bg-slate-900 text-xs font-bold"
            >
              <option value="">Link to Topic (optional)</option>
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
                    <div dir="auto" className="text-xs font-black text-slate-900 dark:text-white flex items-center gap-1.5">
                      <span>{inspection.manifest?.title || inspection.manifest?.titleAr || 'Inspection Result'}</span>
                      {inspection.detectedFormat && (
                        <span className="px-1.5 py-0.5 rounded bg-slate-200 dark:bg-slate-800 text-[10px] font-black uppercase">
                          {inspection.detectedFormat}
                        </span>
                      )}
                    </div>
                    <div className="text-[11px] text-slate-500 dark:text-slate-400">
                      {inspection.fileCount} files • {formatBytesReadable(inspection.totalUncompressedBytes)} •{' '}
                      {inspection.valid ? 'Safe & 100% offline-ready' : 'File rejected due to errors'}
                    </div>
                  </div>
                </div>
                {inspection.valid && (
                  <span className="px-2 py-1 rounded-lg bg-emerald-500/15 text-emerald-700 dark:text-emerald-300 text-[10px] font-black flex items-center gap-1">
                    <ShieldCheck className="w-3.5 h-3.5" />
                    Safe Locally
                  </span>
                )}
              </div>

              {inspection.valid && (
                <input
                  type="text"
                  dir="auto"
                  value={customTitleAr}
                  onChange={(e) => setCustomTitleAr(e.target.value)}
                  placeholder="Simulation display name in library (editable)"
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
                    ? 'Installing...'
                    : inspection.existingMatch
                      ? 'Update Installed Version'
                      : 'Install Simulation Now'}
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
              1. Enter Medical Topic
            </div>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-2 px-2 text-slate-700 dark:text-slate-200">
              2. Copy Prompt to Any AI
            </div>
            <div className="rounded-xl bg-slate-100 dark:bg-slate-900 border border-slate-200 dark:border-slate-800 py-2 px-2 text-slate-700 dark:text-slate-200">
              3. Import Generated File
            </div>
          </div>

          {/* 1-Click Medical Specialty Presets */}
          <div className="space-y-1.5">
            <div className="text-[11px] font-extrabold text-slate-500 dark:text-slate-400">
              Or choose a ready-made preset in one click:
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

          {/* ONLY 1 Main Input Field */}
          <div className="space-y-2">
            <label className="block text-xs font-black text-slate-900 dark:text-white">
              Medical Topic to Simulate
            </label>
            <input
              type="text"
              dir="auto"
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
              <span>Include optional brief Arabic explanation notes in simulation data (3D UI stays English)</span>
            </label>
          </div>

          {/* Clear Visual Choice Chips */}
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                Output File Format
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
                Simulation Type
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
                  Scientific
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
                  3D Model
                </button>
              </div>
            </div>

            <div className="space-y-1.5">
              <div className="text-[11px] font-extrabold text-slate-600 dark:text-slate-300">
                3D Model Detail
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
                  High Precision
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
                  Lightweight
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
                Advanced Customization (optional — structures or equations)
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
                  dir="auto"
                  value={promptConfig.anatomicalStructures}
                  onChange={(e) =>
                    setPromptConfig((p) => ({ ...p, anatomicalStructures: e.target.value }))
                  }
                  placeholder="Specific anatomical structures (optional — leave blank for AI auto-selection)"
                  className="w-full px-3 py-2 rounded-xl border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-950 text-xs"
                />
                <input
                  type="text"
                  dir="auto"
                  value={promptConfig.physiologicalMechanisms}
                  onChange={(e) =>
                    setPromptConfig((p) => ({ ...p, physiologicalMechanisms: e.target.value }))
                  }
                  placeholder="Specific physiological mechanisms or phases (optional)"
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
              <span>Copy AI Prompt</span>
            </button>

            <button
              type="button"
              onClick={handleDownloadPromptTxt}
              className="py-2.5 px-3.5 rounded-xl bg-slate-100 dark:bg-slate-800 hover:bg-emerald-500/15 text-slate-700 dark:text-slate-200 text-xs font-bold flex items-center gap-1.5 border border-slate-200 dark:border-slate-700"
            >
              <Download className="w-3.5 h-3.5" />
              <span>Save TXT</span>
            </button>

            <button
              type="button"
              onClick={() => setShowPromptPreview((v) => !v)}
              className="py-2.5 px-3 rounded-xl bg-slate-100 dark:bg-slate-800 text-slate-600 dark:text-slate-300 text-xs font-bold border border-slate-200 dark:border-slate-700"
            >
              {showPromptPreview ? 'Hide Text' : 'Preview Prompt'}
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
